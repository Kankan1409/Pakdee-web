import {
  Room,
  Property,
  Invoice,
  Tenant,
  RoomStatus,
  RepairItem,
  ContractItem,
  ExpenseItem,
  BroadcastItem,
  ActivityLogItem,
  BranchSettingsDetail,
  DailyBooking,
  defaultRoomTypes,
  LEGACY_SAMPLE_ROOM_TYPES,
  tenantTypeOf,
} from "@/types/dormitory";
import {
  initialProperty,
  initialRooms,
  initialRepairs,
  initialContracts,
  initialExpenses,
  initialBroadcasts,
  initialActivityLogs,
  initialBranchSettings,
} from "@/lib/defaults";
import { BranchItem } from "@/components/branch/branch-selector-view";
import { supabase } from "@/lib/supabase";
import { formatMeterTimestampThai } from "@/lib/utils";
import { nextContractNumber } from "@/lib/contract-number";
import { isInvoiceSeries, nextInvoiceNumber } from "@/lib/invoice-number";
import { thaiDate } from "@/lib/invoice-dates";
import { findRepairExpense, repairExpenseAction, repairExpenseOf } from "@/lib/repair-expense";
import { AuditChange, BRANCH_SECRET_FIELDS, BRANCH_SETTING_LABELS, CONTRACT_LABELS, diffFields, REPAIR_LABELS, writeAuditLog } from "@/lib/audit-log";
import { currentDbKey } from "@/lib/db-registry";
import { roomsWithBookings } from "@/lib/daily-availability";
import {
  syncKeyToRelationalTable,
  syncAllToRelationalTables,
  loadFromRelationalTables,
  loadCoreContextFromSupabase,
  syncMeterReadingsToSupabase,
  syncRoomsToSupabase,
  toUuid,
  deletePropertiesCascade,
  isColumnMissing,
  getRemoteShortIds,
} from "@/lib/supabase-relational";
import { branchOwnerKey, effectiveOwner, getSessionUser, isUnclaimedBranch, userOwnsBranch } from "@/lib/branch-ownership";
import { addBranchToStaffSession } from "@/lib/staff-client";
import { accountAuthHeader } from "@/lib/account-auth";

/**
 * PAKDEE LOCAL-FIRST DATABASE ENGINE
 * สถาปัตยกรรม Local Database ความเร็วสูง 100% พร้อม Multi-Branch Data Isolation
 * ข้อมูลแต่ละสาขา (ห้องพัก, บิล, สัญญา, แจ้งซ่อม, การตั้งค่า) แยกขาดจากกันเด็ดขาด
 * บันทึกและดึงข้อมูลจาก LocalStorage ทันที ไม่มี Network Latency
 * รองรับการย้ายขึ้น Supabase ในอนาคตผ่านสคริปต์ supabase_schema_complete.sql
 */
export const IS_LOCAL_MODE = false;

// Storage Keys - Dedicated Isolated Database for Port 3000 (Dev Environment)
const KEYS = {
  PROPERTIES: "pakdee_dev_properties",
  ACTIVE_PROPERTY_ID: "pakdee_dev_active_property_id",
  ROOMS: "pakdee_dev_rooms",
  TENANTS: "pakdee_dev_tenants",
  INVOICES: "pakdee_dev_invoices",
  PAYMENTS: "pakdee_dev_payments",
  RECEIPTS: "pakdee_dev_receipts",
  CONTRACTS: "pakdee_dev_contracts",
  REPAIRS: "pakdee_dev_repairs",
  EXPENSES: "pakdee_dev_expenses",
  BRANCH_SETTINGS: "pakdee_dev_branch_settings",
  BROADCASTS: "pakdee_dev_broadcasts",
  ACTIVITY_LOGS: "pakdee_dev_activity_logs",
  METER_READINGS: "pakdee_dev_meter_readings",
  DAILY_BOOKINGS: "pakdee_dev_daily_bookings",
};

// In-Memory Supabase Cloud Synchronized Cache — แยกต่อฐานข้อมูล (หลาย Supabase project ในเว็บเดียว)
// เซิร์ฟเวอร์อาจทำงานให้หลายฐานพร้อมกัน (LINE จากหอ A และหอ B) จึงต้องมีแคช/สถานะคนละชุด
interface DbRuntimeState {
  memoryDb: Record<string, any>;
  isServerSynced: boolean;
  activeInitPromise: Promise<boolean> | null;
  activeCoreInitPromise: Promise<boolean> | null;
  pendingServerSyncs: Map<string, Promise<void>>;
}
const dbStates = new Map<string, DbRuntimeState>();
function dbState(): DbRuntimeState {
  const key = currentDbKey();
  let st = dbStates.get(key);
  if (!st) {
    st = { memoryDb: {}, isServerSynced: false, activeInitPromise: null, activeCoreInitPromise: null, pendingServerSyncs: new Map() };
    dbStates.set(key, st);
  }
  return st;
}
/** แคชของฐานปัจจุบัน (ใช้เหมือน object ธรรมดา) */
const memoryDb: Record<string, any> = new Proxy({} as Record<string, any>, {
  get: (_t, p) => (dbState().memoryDb as any)[p],
  set: (_t, p, v) => { (dbState().memoryDb as any)[p] = v; return true; },
  deleteProperty: (_t, p) => { delete (dbState().memoryDb as any)[p]; return true; },
  has: (_t, p) => p in dbState().memoryDb,
  ownKeys: () => Reflect.ownKeys(dbState().memoryDb),
  getOwnPropertyDescriptor: (_t, p) => {
    const d = Object.getOwnPropertyDescriptor(dbState().memoryDb, p);
    return d ? { ...d, configurable: true } : undefined;
  },
});

const relationalSyncTimers: Record<string, ReturnType<typeof setTimeout>> = {};
const pendingRelationalValues: Record<string, any> = {};

function scheduleRelationalSync(normKey: string, value: any): void {
  if (normKey === "activity_logs" || normKey === "active_property_id") return;
  if (typeof window === "undefined") {
    const syncPromise = syncKeyToRelationalTable(normKey, value, memoryDb)
      .catch(() => {})
      .finally(() => {
        const pending = dbState().pendingServerSyncs;
        if (pending.get(normKey) === syncPromise) {
          pending.delete(normKey);
        }
      });
    dbState().pendingServerSyncs.set(normKey, syncPromise);
    return;
  }
  if (relationalSyncTimers[normKey]) {
    clearTimeout(relationalSyncTimers[normKey]);
  }
  pendingRelationalValues[normKey] = value;
  relationalSyncTimers[normKey] = setTimeout(() => {
    delete relationalSyncTimers[normKey];
    delete pendingRelationalValues[normKey];
    syncKeyToRelationalTable(normKey, value, memoryDb).catch(() => {});
  }, 1200);
}

/** Push every debounced change to Supabase right now and wait for it to finish. */
async function flushRelationalSync(): Promise<void> {
  const keys = Object.keys(relationalSyncTimers);
  for (const normKey of keys) {
    clearTimeout(relationalSyncTimers[normKey]);
    delete relationalSyncTimers[normKey];
    const value = pendingRelationalValues[normKey];
    delete pendingRelationalValues[normKey];
    try {
      await syncKeyToRelationalTable(normKey, value, memoryDb);
    } catch {}
  }
}

async function flushPendingServerSync(normKey?: string): Promise<void> {
  if (typeof window !== "undefined") return;
  if (normKey) {
    await (dbState().pendingServerSyncs.get(normKey) || Promise.resolve());
    return;
  }
  await Promise.all(Array.from(dbState().pendingServerSyncs.values()));
}

// สิทธิ์เข้าถึงสาขาตามบัญชี: ดู src/lib/branch-ownership.ts
const getCurrentSessionUser = getSessionUser;

function nextShortId(prefix: string, localIds: (string | undefined)[]): string {
  const p = prefix.toUpperCase().slice(0, 1);
  // รวมรหัสที่มีใน Supabase ของทุกบัญชี (เครื่องนี้โหลดเฉพาะข้อมูลของบัญชีตัวเอง
  // ถ้าดูแค่รหัสในเครื่อง จะออกรหัสซ้ำกับของบัญชีอื่นแล้ว upsert ทับแถวนั้น)
  const existingIds = [...localIds, ...getRemoteShortIds(p)];
  let maxNum = 0;
  for (const id of existingIds) {
    if (!id) continue;
    const m = id.match(new RegExp(`^${p}(\\d+)$`, "i"));
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum && n < 9999) maxNum = n;
    }
  }
  const next = maxNum > 0 ? maxNum + 1 : existingIds.length + 1;
  return `${p}${String(Math.min(next, 9999)).padStart(4, "0")}`;
}

// Sample values that older versions wrote into branch settings (and cached in the
// browser). They are not real data, so they must never be shown or saved again.
const LEGACY_SAMPLE_VALUES = new Set([
  "123/45 ซอยสุขุมวิท 71 แขวงพระโขนงเหนือ เขตวัฒนา กรุงเทพฯ 10110",
  "081-234-5678",
  "0812345678",
  "นายพักดี มีสุข",
  "0105566012345",
  "012-3-45678-9",
  "หอพัก พักดี แมนชั่น",
  "ธนาคารกสิกรไทย",
  "https://api.pakdee.app/webhook/line/branch-1",
]);
const LEGACY_SAMPLE_BRANCH_NAME = /^พักดี แมนชั่น(\s*\(.*\))?$/;
const LEGACY_SAMPLE_FIELDS = [
  "address",
  "phone",
  "ownerName",
  "ownerPhone",
  "taxId",
  "bankName",
  "bankAccountNumber",
  "bankAccountName",
  "promptpayNumber",
  "promptpayName",
  "lineWebhookUrl",
] as const;

/** Blanks sample/mock values left in branch settings by older versions. */
function stripLegacySampleSettings<T extends Record<string, any> | null>(settings: T): T {
  if (!settings || typeof settings !== "object") return settings;
  const cleaned: Record<string, any> = { ...settings };
  if (typeof cleaned.branchName === "string" && LEGACY_SAMPLE_BRANCH_NAME.test(cleaned.branchName.trim())) {
    cleaned.branchName = "";
  }
  for (const field of LEGACY_SAMPLE_FIELDS) {
    if (typeof cleaned[field] === "string" && LEGACY_SAMPLE_VALUES.has(cleaned[field].trim())) {
      cleaned[field] = "";
    }
  }
  // ประเภทห้องตัวอย่าง 4 แบบชุดเดิม (ผู้ใช้ขอล้างออก 2026-12-22) — ล้างเฉพาะอันที่ยังเหมือนตัวอย่างทุกช่อง
  if (Array.isArray(cleaned.roomTypes) && cleaned.roomTypes.length > 0) {
    const kept = cleaned.roomTypes.filter((rt: any) => !isLegacySampleRoomType(rt));
    if (kept.length !== cleaned.roomTypes.length) {
      if (kept.length > 0 && !kept.some((rt: any) => rt.isDefault)) kept[0] = { ...kept[0], isDefault: true };
      cleaned.roomTypes = kept;
    }
  }
  return cleaned as T;
}

function isLegacySampleRoomType(rt: any): boolean {
  if (!rt || typeof rt !== "object") return false;
  return LEGACY_SAMPLE_ROOM_TYPES.some(
    (s) =>
      String(rt.name || "").trim() === s.name &&
      Number(rt.monthlyRate) === s.monthlyRate &&
      Number(rt.dailyRate) === s.dailyRate &&
      String(rt.description || "").trim() === s.description
  );
}

function getLocal<T>(key: string, fallback: T): T {
  // 1. In-memory cache synced from Supabase Cloud has highest priority
  if (memoryDb[key] !== undefined && memoryDb[key] !== null) {
    return memoryDb[key] as T;
  }
  const normKey = key.replace(/^pakdee_(dev|test)_/, "");
  if (memoryDb[normKey] !== undefined && memoryDb[normKey] !== null) {
    return memoryDb[normKey] as T;
  }

  // 2. Client-side LocalStorage fallback
  if (typeof window === "undefined") return fallback;
  try {
    let raw = localStorage.getItem(key) || localStorage.getItem(normKey);
    if (!raw && key.startsWith("pakdee_dev_")) {
      const legacyKey = key.replace("pakdee_dev_", "pakdee_");
      raw = localStorage.getItem(legacyKey);
      if (raw) {
        localStorage.setItem(key, raw);
      }
    }
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    memoryDb[key] = parsed;
    return parsed;
  } catch {
    return fallback;
  }
}

function setLocal<T>(key: string, value: T): void {
  // 1. Immediately update in-memory cache
  memoryDb[key] = value;
  const normKey = key.replace(/^pakdee_(dev|test)_/, "");
  memoryDb[normKey] = value;

  // 2. Save to client LocalStorage (browser cache mirror)
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      if (normKey !== key) {
        localStorage.setItem(normKey, JSON.stringify(value));
      }
    } catch (e) {
      console.warn(`Failed to save to localStorage [${key}]:`, e);
    }
  }

  // 3. Persist directly to Supabase Relational Tables (pakdee_store removed)
  try {
    scheduleRelationalSync(normKey, value);
  } catch (err) {
    console.warn(`[Supabase Relational] Sync error [${normKey}]:`, err);
  }
}

// Realtime Channel Handle for Supabase Live Cloud Updates (Singleton Safe)
let realtimeChannel: any = null;

function setupRealtimeSync(): void {
  if (typeof window === "undefined") return;

  // 1. Check window global to survive Hot Module Reloading (HMR) and Fast Refresh
  if (realtimeChannel || (window as any).__PAKDEE_REALTIME_CHANNEL__) {
    realtimeChannel = realtimeChannel || (window as any).__PAKDEE_REALTIME_CHANNEL__;
    return;
  }

  try {
    // 2. Check if a channel with this topic is already active in Supabase client cache
    const existing = supabase
      .getChannels()
      .find((c: any) => c.topic === "realtime:pakdee_relational_changes" || c.topic === "pakdee_relational_changes");

    if (existing) {
      realtimeChannel = existing;
      (window as any).__PAKDEE_REALTIME_CHANNEL__ = existing;
      return;
    }

    // 3. Create fresh channel subscribing to public PostgreSQL relational changes
    const channel = supabase
      .channel("pakdee_relational_changes")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
        },
        (payload: any) => {
          if (payload?.table && typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("pakdee_db_updated", { detail: { table: payload.table, payload } })
            );
          }
        }
      )
      .subscribe((status: string) => {
        console.log("[Supabase Realtime] Relational subscription status:", status);
      });

    realtimeChannel = channel;
    (window as any).__PAKDEE_REALTIME_CHANNEL__ = channel;
  } catch (err: any) {
    console.warn("[Supabase Realtime] setup safely handled:", err?.message);
  }
}

const CACHE_DB_MARK = "pakdee_cache_db";
const DATA_KEY_NAMES = new Set(
  Object.values(KEYS).flatMap((k) => [k, k.replace(/^pakdee_(dev|test)_/, "")]).concat(["active_property_id"])
);

/**
 * localStorage เก็บข้อมูลหอของ "ฐานที่ใช้ล่าสุด" — ถ้าบัญชีที่ล็อกอินอยู่ใช้อีกฐาน ต้องล้างทิ้งก่อนโหลด
 * ไม่งั้นข้อมูลของฐานเดิมโผล่ หรือถูกบันทึกทับลงฐานใหม่ (ไม่ลบข้อมูลล็อกอิน)
 */
function clearBrowserCacheIfDbChanged(): void {
  if (typeof window === "undefined") return;
  try {
    const dbKey = currentDbKey();
    const cachedFor = localStorage.getItem(CACHE_DB_MARK);
    if (cachedFor === dbKey) return;
    if (cachedFor !== null) {
      for (const key of Object.keys(localStorage)) {
        if (
          key.startsWith("pakdee_dev_") ||
          key.startsWith("pakdee_test_") ||
          key.startsWith("branch_settings") ||
          DATA_KEY_NAMES.has(key)
        ) {
          localStorage.removeItem(key);
        }
      }
      for (const key of Object.keys(dbState().memoryDb)) delete dbState().memoryDb[key];
      if (realtimeChannel) {
        try { realtimeChannel.unsubscribe(); } catch {}
        realtimeChannel = null;
        (window as any).__PAKDEE_REALTIME_CHANNEL__ = null;
      }
    }
    localStorage.setItem(CACHE_DB_MARK, dbKey);
  } catch {}
}

function cacheRelationalEntries(entries: Record<string, any>): void {
  Object.entries(entries).forEach(([key, value]) => {
    memoryDb[key] = value;
    const canonicalKey = `pakdee_dev_${key}`;
    memoryDb[canonicalKey] = value;
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(canonicalKey, JSON.stringify(value));
        localStorage.setItem(key, JSON.stringify(value));
      } catch {}
    }
  });
}


/**
 * บันทึกการแก้ใบแจ้งซ่อม "แถวเดียว" ลงฐานข้อมูลทันที (รอผล) — เดิมรอซิงก์ทั้งตารางแบบหน่วงเวลา
 * แล้วบางครั้งไม่ถึงฐานข้อมูล: กดรับงาน/ปิดงานแล้วรีเฟรชกลับเป็น "รอดำเนินการ"
 */
async function saveRepairPatchToDb(id: string, patch: Partial<RepairItem>): Promise<void> {
  const row: Record<string, any> = {};
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.status === "completed") row.completed_at = new Date().toISOString();
  if (patch.status && patch.status !== "completed") row.completed_at = null;
  if (patch.title !== undefined) row.title = patch.title;
  if (patch.category !== undefined) row.category = patch.category;
  if (patch.technicianName !== undefined) row.technician_name = patch.technicianName || "";
  if (patch.cost !== undefined) row.cost = Number(patch.cost || 0);
  if (patch.tenantName !== undefined) row.tenant_name = patch.tenantName || "";
  const extra: Record<string, any> = {};
  if (patch.priority !== undefined) extra.priority = patch.priority;
  if (patch.technicianPhone !== undefined) extra.technician_phone = patch.technicianPhone || "";
  if (patch.appointmentAt !== undefined) extra.appointment_at = patch.appointmentAt || "";
  if (patch.workNotes !== undefined) extra.work_notes = patch.workNotes || "";
  if (patch.tenantPhone !== undefined) extra.tenant_phone = patch.tenantPhone || "";
  const dbId = toUuid(id);
  let { data, error } = await supabase.from("repairs").update({ ...row, ...extra }).eq("id", dbId).select("id");
  if (error && /column/i.test(error.message) && Object.keys(row).length) {
    // ยังไม่ได้รัน docs/supabase_repair_work_order.sql → บันทึกเฉพาะคอลัมน์หลัก
    ({ data, error } = await supabase.from("repairs").update(row).eq("id", dbId).select("id"));
  }
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error(`ไม่พบใบแจ้งซ่อม ${id} ในฐานข้อมูล (ลองรีเฟรชหน้า)`);
}

/**
 * ล้างข้อมูลหอพักที่เก็บไว้ในเบราว์เซอร์ (localStorage + แคชในหน่วยความจำ) — เรียกตอนไม่มีผู้ใช้ล็อกอิน
 * (ออกจากระบบ / หมดเวลา / ถูกเด้งจากเครื่องอื่น) เพื่อไม่ให้ข้อมูลผู้เช่า บิล สัญญา ค้างในเครื่อง (2026-12-23)
 * ข้อมูลจริงอยู่ใน Supabase — ล็อกอินใหม่จะโหลดกลับมาเอง · ค่าหน้าจอ (ธีม ฯลฯ) ไม่ถูกลบ
 */
export function clearLocalBusinessData() {
  dbStates.clear();
  if (typeof window === "undefined") return;
  try {
    if (realtimeChannel) {
      try { realtimeChannel.unsubscribe(); } catch {}
      realtimeChannel = null;
      (window as any).__PAKDEE_REALTIME_CHANNEL__ = null;
    }
    const keep = new Set(["pakdee_dev_code"]); // รหัสหน้าผู้ดูแลระบบ (/developer) ไม่ใช่ข้อมูลหอ
    const all = Object.keys(localStorage);
    const names = new Set<string>(DATA_KEY_NAMES);
    // ทุกตาราง (cacheRelationalEntries) เขียนทั้ง pakdee_dev_<ชื่อ> และ <ชื่อ> เปล่า
    for (const k of all) {
      const m = k.match(/^pakdee_(?:dev|test)_(.+)$/);
      if (m && !keep.has(k)) names.add(m[1]);
    }
    for (const k of all) {
      if (keep.has(k)) continue;
      if (
        k.startsWith("pakdee_dev_") ||
        k.startsWith("pakdee_test_") ||
        k.startsWith("branch_settings") ||
        names.has(k) ||
        k === CACHE_DB_MARK ||
        k === "pakdee_contract_print_draft" // ร่างสัญญา (มีชื่อ/เลขบัตรผู้เช่า)
      ) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export const DatabaseService = {
  /**
   * Initialize ONLY core context (properties, branch_settings, tenants, rooms) for fast API routes
   * such as /api/line/broadcast so they do not wait on heavy historical tables.
   */
  async initCoreOnly(): Promise<boolean> {
    const st = dbState();
    if (st.activeCoreInitPromise) return st.activeCoreInitPromise;
    st.activeCoreInitPromise = (async () => {
      try {
        const timeoutPromise = new Promise<{ hasCoreData: boolean; data: Record<string, any> }>((resolve) =>
          setTimeout(() => resolve({ hasCoreData: false, data: {} }), 2500)
        );
        const { hasCoreData, data } = await Promise.race([
          loadCoreContextFromSupabase(memoryDb),
          timeoutPromise,
        ]);
        if (hasCoreData && data) {
          cacheRelationalEntries(data);
          return true;
        }
        return false;
      } catch (err: any) {
        console.warn("[Supabase Core Init] warning:", err?.message);
        return false;
      } finally {
        st.activeCoreInitPromise = null;
      }
    })();
    return st.activeCoreInitPromise;
  },

  /**
   * Initialize and synchronize directly with Supabase Cloud (qygelgekosmklwrgnaxq)
   * Local file data/db_port3000.json is completely disabled.
   */
  async init(): Promise<boolean> {
    const st = dbState();
    if (st.activeInitPromise) {
      return st.activeInitPromise;
    }

    st.activeInitPromise = (async () => {
      try {
        // 0. เบราว์เซอร์เปลี่ยนไปใช้อีกฐาน (ล็อกอินบัญชีที่อยู่คนละฐาน) → ล้างข้อมูลหอที่แคชไว้ของฐานเดิม
        clearBrowserCacheIfDbChanged();
        // 1. Activate live real-time subscription on Supabase Cloud (browser only)
        if (typeof window !== "undefined") {
          setupRealtimeSync();
        }

        // 2. Query authoritative data DIRECTLY from Supabase Relational Tables
        try {
          const timeoutPromise = new Promise<{ hasRelationalData: boolean; data: Record<string, any> }>((resolve) =>
            setTimeout(() => resolve({ hasRelationalData: false, data: {} }), 3500)
          );
          const { hasRelationalData, data: relationalData } = await Promise.race([
            loadFromRelationalTables(memoryDb),
            timeoutPromise,
          ]);

          if (hasRelationalData && relationalData) {
            Object.entries(relationalData).forEach(([key, value]) => {
              memoryDb[key] = value;
              const canonicalKey = `pakdee_dev_${key}`;
              memoryDb[canonicalKey] = value;
              if (typeof window !== "undefined") {
                try {
                  localStorage.setItem(canonicalKey, JSON.stringify(value));
                  localStorage.setItem(key, JSON.stringify(value));
                } catch {}
              }
            });

            // ลบตั้งค่าสาขาที่ค้างในเครื่องแต่ไม่ใช่ของบัญชีนี้ (เช่น บัญชีก่อนหน้าที่เคยล็อกอินในเบราว์เซอร์เดียวกัน)
            if (typeof window !== "undefined") {
              const keepIds = new Set(
                (Array.isArray(relationalData["properties"]) ? relationalData["properties"] : []).map((p: any) => String(p.id))
              );
              const staleOf = (key: string) => {
                const m = key.match(/^(?:pakdee_(?:dev|test)_)?branch_settings_(.+)$/);
                return m && !keepIds.has(m[1]) ? key : null;
              };
              for (const key of Object.keys(memoryDb)) {
                if (staleOf(key)) delete memoryDb[key];
              }
              try {
                for (const key of Object.keys(localStorage)) {
                  if (staleOf(key)) localStorage.removeItem(key);
                }
              } catch {}
            }

            // Auto-heal activePropertyId if browser localStorage had a pre-migration ID
            const loadedProps: any[] = Array.isArray(relationalData["properties"]) ? relationalData["properties"] : [];
            const loadedRooms: any[] = Array.isArray(relationalData["rooms"]) ? relationalData["rooms"] : [];
            if (loadedProps.length > 0) {
              const currentActive = getLocal<string | null>(KEYS.ACTIVE_PROPERTY_ID, null);
              if (!currentActive || !loadedProps.some((p) => p.id === currentActive)) {
                const propWithRooms = loadedProps.find((p) => loadedRooms.some((r) => r.propertyId === p.id));
                const bestPropId = propWithRooms?.id || loadedProps[0].id;
                memoryDb[KEYS.ACTIVE_PROPERTY_ID] = bestPropId;
                memoryDb["active_property_id"] = bestPropId;
                if (typeof window !== "undefined") {
                  try {
                    localStorage.setItem(KEYS.ACTIVE_PROPERTY_ID, JSON.stringify(bestPropId));
                    localStorage.setItem("active_property_id", JSON.stringify(bestPropId));
                  } catch {}
                }
              }
            } else {
              memoryDb[KEYS.ACTIVE_PROPERTY_ID] = "";
              memoryDb["active_property_id"] = "";
              if (typeof window !== "undefined") {
                try {
                  localStorage.removeItem(KEYS.ACTIVE_PROPERTY_ID);
                  localStorage.removeItem("active_property_id");
                } catch {}
              }
            }

            cacheRelationalEntries(relationalData);
            st.isServerSynced = true;
            console.log(`[Supabase Relational Direct] Successfully loaded ${Object.keys(relationalData).length} entities directly from Supabase Relational Tables`);
            return true;
          }
        } catch (err: any) {
          console.warn("[Supabase Relational Direct] Load warning:", err?.message);
        }

        return false;
      } finally {
        st.activeInitPromise = null;
      }
    })();

    return st.activeInitPromise;
  },

  isServerSynced(): boolean {
    return dbState().isServerSynced;
  },

  /** Save all pending changes to Supabase, then reload everything fresh from Supabase. */
  async refreshFromServer(): Promise<boolean> {
    await flushRelationalSync();
    // A load that started before the flush would return data without the new changes,
    // so wait for it to finish and then start a fresh load.
    const pendingInit = dbState().activeInitPromise;
    if (pendingInit) {
      try {
        await pendingInit;
      } catch {}
    }
    return this.init();
  },

  /**
   * Atomically persist multiple keys to memory, localStorage, and Supabase Cloud
   */
  async persistBatch(data: Record<string, any>): Promise<boolean> {
    // 1. Update in-memory cache and localStorage
    Object.entries(data).forEach(([key, val]) => {
      memoryDb[key] = val;
      const normKey = key.replace(/^pakdee_(dev|test)_/, "");
      memoryDb[normKey] = val;
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(key, JSON.stringify(val));
          if (normKey !== key) {
            localStorage.setItem(normKey, JSON.stringify(val));
          }
        } catch {}
      }
    });

    // 2. Persist directly to Supabase Relational Tables (pakdee_store removed)
    try {
      Object.entries(data).forEach(([k, v]) => {
        const normKey = k.replace(/^pakdee_(dev|test)_/, "");
        scheduleRelationalSync(normKey, v);
      });
    } catch (e: any) {
      console.warn("[Supabase Relational Direct] Batch persist error:", e?.message);
    }

    return true;
  },

  // -------------------------------------------------------------
  // HELPER: ACTIVE PROPERTY & BRANCH SETTINGS KEYS
  // -------------------------------------------------------------
  getActivePropertyId(): string {
    const id = getLocal<string | null>(KEYS.ACTIVE_PROPERTY_ID, null);
    const props = getLocal<BranchItem[]>(KEYS.PROPERTIES, []);
    if (id && (props.length === 0 || props.some((p) => p.id === id))) return id;
    if (props.length > 0 && props[0].id) return props[0].id;
    return "P0001";
  },

  setActivePropertyId(id: string): void {
    setLocal(KEYS.ACTIVE_PROPERTY_ID, id);
  },

  /** ประเภทการเช่าของสาขา (src/lib/rental-mode.ts) จากตั้งค่าสาขาที่โหลดไว้ — ไม่มี = รายเดือน + รายวัน */
  getBranchRentalMode(propertyId: string): "both" | "monthly" | "daily" {
    const s = getLocal<Partial<BranchSettingsDetail> | null>(this.getBranchSettingsKey(propertyId), null);
    return s?.rentalMode === "monthly" || s?.rentalMode === "daily" ? s.rentalMode : "both";
  },

  getBranchSettingsKey(propertyId: string): string {
    if (!propertyId || propertyId === "prop-1") {
      return KEYS.BRANCH_SETTINGS;
    }
    return `${KEYS.BRANCH_SETTINGS}_${propertyId}`;
  },

  // -------------------------------------------------------------
  // 1. PROPERTIES & MULTI-BRANCH MANAGEMENT
  // -------------------------------------------------------------
  async getProperty(propertyId?: string): Promise<Property | null> {
    const properties = await this.getAllProperties();
    if (properties.length === 0) {
      return null;
    }

    const targetId = propertyId || this.getActivePropertyId();
    let found = properties.find((p) => p.id === targetId);
    if (!found) found = { ...properties[0] };
    else found = { ...found };

    // Synchronize rates and details from the branch-specific settings
    const branchSettingsKey = this.getBranchSettingsKey(found.id);
    const branchSettings = getLocal<BranchSettingsDetail | null>(branchSettingsKey, null);
    if (branchSettings) {
      if (branchSettings.electricRate !== undefined) found.electricRate = Number(branchSettings.electricRate);
      if (branchSettings.waterRate !== undefined) found.waterRate = Number(branchSettings.waterRate);
      if (branchSettings.branchName) found.name = branchSettings.branchName;
      if (branchSettings.address) found.address = branchSettings.address;
      if (branchSettings.phone) found.phone = branchSettings.phone;
      if (branchSettings.promptpayNumber) found.promptpayNumber = branchSettings.promptpayNumber;
      if (branchSettings.promptpayName) found.promptpayName = branchSettings.promptpayName;
      if (branchSettings.imageUrl) found.imageUrl = branchSettings.imageUrl;
    }

    return found;
  },

  async getAllProperties(): Promise<BranchItem[]> {
    if (!dbState().isServerSynced && typeof window !== "undefined") {
      await this.init();
    }
    const props = getLocal<BranchItem[] | null>(KEYS.PROPERTIES, null);
    const allRooms = this.getAllRawRooms();
    const allBookings = getLocal<DailyBooking[]>(KEYS.DAILY_BOOKINGS, []);
    const today = thaiDate();

    const sessionUser = getCurrentSessionUser();

    if (!props || props.length === 0) {
      return [];
    }

    // แต่ละบัญชีเห็นเฉพาะสาขาของตัวเอง (เดิม: สาขาที่ไม่มี owner_id โชว์ให้ทุกบัญชี
    // และจับคู่ด้วยเบอร์ติดต่อของสาขา → สองบัญชีเห็นสาขาเดียวกัน)
    const userScopedProps = props.filter((p: any) => {
      if (typeof window === "undefined") return true;
      return userOwnsBranch(p, sessionUser);
    });

    if (userScopedProps.length === 0) {
      return [];
    }

    // Accurately compute totalRooms, vacantRooms, occupiedRooms and synchronize rates from each branch's settings
    const refreshed = userScopedProps.map((p) => {
      // นับตามสถานะที่ผังห้องแสดง (จองล่วงหน้า = ยังว่าง)
      const branchRooms = roomsWithBookings(
        allRooms.filter((r) => (r.propertyId || "prop-1") === p.id),
        allBookings.filter((b) => (b.propertyId || "prop-1") === p.id),
        today
      );
      const bSettingsKey = this.getBranchSettingsKey(p.id);
      const bSettings = stripLegacySampleSettings(getLocal<BranchSettingsDetail | null>(bSettingsKey, null));

      const vacantCount = branchRooms.filter((r) => r.status === "vacant").length;
      const occupiedCount = branchRooms.filter((r) => r.status === "occupied" || r.status === "overdue" || r.status === "daily").length;
      const dailyCount = branchRooms.filter((r) => r.status === "daily").length;

      return {
        ...p,
        totalRooms: branchRooms.length,
        vacantRooms: vacantCount,
        occupiedRooms: occupiedCount,
        dailyRooms: dailyCount,
        electricRate: bSettings?.electricRate !== undefined ? Number(bSettings.electricRate) : p.electricRate,
        waterRate: bSettings?.waterRate !== undefined ? Number(bSettings.waterRate) : p.waterRate,
        name: bSettings?.branchName || p.name,
        address: bSettings?.address || p.address,
        phone: bSettings?.phone || p.phone,
        // ชื่อเจ้าของเก็บใน branch_settings เท่านั้น (ใช้ ?? : ลบชื่อในหน้าตั้งค่าแล้วต้องว่างตาม)
        ownerName: bSettings?.ownerName ?? p.ownerName,
        promptpayNumber: bSettings?.promptpayNumber || p.promptpayNumber,
        promptpayName: bSettings?.promptpayName || p.promptpayName,
        // รูปสาขาเก็บใน branch_settings (ตาราง properties ไม่มีคอลัมน์รูป → รีเฟรชแล้ว p.imageUrl หาย)
        imageUrl: bSettings?.imageUrl || p.imageUrl,
      };
    });

    return refreshed;
  },

  async updateProperty(propertyId: string, updates: Partial<Property>): Promise<boolean> {
    // ผู้ดูแลแก้พร้อมเพย์ไม่ได้ (src/lib/staff.ts)
    if (getCurrentSessionUser()?.role === "manager") {
      updates = { ...updates };
      delete (updates as any).promptpayNumber;
      delete (updates as any).promptpayName;
    }
    const rawProps = getLocal<BranchItem[]>(KEYS.PROPERTIES, []);
    let matched = false;
    const updated = rawProps.map((p) => {
      if (p.id === propertyId) {
        matched = true;
        return { ...p, ...updates };
      }
      return p;
    });

    if (!matched && updated.length > 0) {
      updated[0] = { ...updated[0], ...updates };
    }

    setLocal(KEYS.PROPERTIES, updated);

    // Also sync rates and details into branch-specific settings
    const targetId = matched ? propertyId : updated[0].id;
    const branchSettingsKey = this.getBranchSettingsKey(targetId);
    const currentSettings = getLocal<BranchSettingsDetail | null>(branchSettingsKey, null) || {
      ...initialBranchSettings,
      branchName: updates.name || "",
    };

    const settingsUpdates: Partial<BranchSettingsDetail> = {};
    if (updates.electricRate !== undefined) settingsUpdates.electricRate = Number(updates.electricRate);
    if (updates.waterRate !== undefined) settingsUpdates.waterRate = Number(updates.waterRate);
    if (updates.name) settingsUpdates.branchName = updates.name;
    if (updates.address) settingsUpdates.address = updates.address;
    if (updates.phone) settingsUpdates.phone = updates.phone;
    if (updates.ownerName !== undefined) settingsUpdates.ownerName = updates.ownerName;
    if (updates.promptpayNumber) settingsUpdates.promptpayNumber = updates.promptpayNumber;
    if (updates.promptpayName) settingsUpdates.promptpayName = updates.promptpayName;
    if (updates.imageUrl !== undefined) settingsUpdates.imageUrl = updates.imageUrl;

    setLocal(branchSettingsKey, { ...currentSettings, ...settingsUpdates });

    await this.logActivity("UPDATE", "SETTINGS", `อัปเดตข้อมูลสาขาหอพัก: ${updates.name || propertyId}`, targetId);
    return true;
  },

  async createBranch(branchData: {
    name: string;
    address: string;
    phone: string;
    ownerName?: string;
    promptpayNumber: string;
    promptpayName: string;
    electricRate: number;
    waterRate: number;
    initialRoomCount: number;
    imageUrl?: string;
    rentalMode?: "both" | "monthly" | "daily";
  }): Promise<BranchItem | null> {
    const rawProps = getLocal<BranchItem[]>(KEYS.PROPERTIES, []);
    // Include ids already in Supabase: another device may have created a branch this
    // device hasn't loaded yet. Without this both devices pick the same P000x and
    // overwrite each other's branch (the branch seems to "switch" between them).
    let remoteIds: string[] = [];
    try {
      const { data } = await supabase.from("properties").select("id");
      remoteIds = (data || []).map((r: any) => String(r.id));
    } catch {}
    const newId = nextShortId("P", [...rawProps.map((p) => p.id), ...remoteIds]);
    const sessionUser = getCurrentSessionUser();
    // ผู้ดูแลสร้างสาขา = สาขาของเจ้าของ (src/lib/staff.ts)
    const branchOwner = effectiveOwner(sessionUser);
    const newBranch: BranchItem & { ownerId?: string; ownerPhone?: string } = {
      id: newId,
      name: branchData.name,
      address: branchData.address,
      phone: branchData.phone,
      ownerName: branchData.ownerName,
      promptpayNumber: branchData.promptpayNumber,
      promptpayName: branchData.promptpayName,
      electricRate: branchData.electricRate,
      waterRate: branchData.waterRate,
      plan: "starter", // สาขาใหม่ = STARTER (ฟรี) — ซื้อ PRO/ELITE ในหน้าแพ็กเกจ (ค่าจริงในฐาน = ค่าเริ่มต้นของตาราง)
      totalRooms: 0,
      buildingName: "อาคาร 1",
      imageUrl: branchData.imageUrl || undefined,
      ownerId: branchOwner?.id || undefined,
      ownerPhone: branchOwner?.phone,
    };

    const updatedProps = [...rawProps, newBranch];

    // Seed branch-specific settings for isolation
    const newSettings: BranchSettingsDetail = {
      ...initialBranchSettings,
      id: `S${newId.slice(1)}`,
      branchName: branchData.name,
      address: branchData.address,
      phone: branchData.phone,
      ownerName: branchData.ownerName || "",
      promptpayNumber: branchData.promptpayNumber,
      promptpayName: branchData.promptpayName,
      electricRate: Number(branchData.electricRate),
      waterRate: Number(branchData.waterRate),
      imageUrl: branchData.imageUrl || undefined,
      rentalMode: branchData.rentalMode || "both",
    };

    // สาขาใหม่เริ่มต้นด้วย 0 ห้องเสมอ (ไม่สร้างห้องอัตโนมัติ ให้ผู้ใช้กดเพิ่มห้องเอง)
    const existingRooms = this.getAllRawRooms();

    await this.persistBatch({
      [KEYS.PROPERTIES]: updatedProps,
      [KEYS.ACTIVE_PROPERTY_ID]: newId,
      [this.getBranchSettingsKey(newId)]: newSettings,
      [KEYS.ROOMS]: existingRooms,
    });

    // ผู้ดูแลที่ดูแลเฉพาะบางสาขา: เพิ่มสาขาที่เพิ่งสร้างเข้ารายการของตัวเอง (บันทึกที่เซิร์ฟเวอร์ด้วย)
    if (sessionUser?.role === "manager" && !(sessionUser.assignedBranches || []).includes("all")) {
      await addBranchToStaffSession(newId);
    }

    await this.logActivity(
      "CREATE",
      "SETTINGS",
      `สร้างสาขาหอพักใหม่: ${branchData.name} (${branchData.initialRoomCount} ห้อง, ค่าไฟ ${branchData.electricRate} บ., ค่าน้ำ ${branchData.waterRate} บ.)`,
      newId
    );
    return newBranch;
  },

  /** สาขาเก่าที่ยังไม่มีเจ้าของ (ไม่มี owner_id/owner_phone) — ให้บัญชีกด "ยืนยันว่าเป็นสาขาของฉัน" */
  getUnclaimedBranches(): BranchItem[] {
    if (typeof window === "undefined") return [];
    return getLocal<BranchItem[]>(KEYS.PROPERTIES, []).filter((p) => isUnclaimedBranch(p));
  },

  /** ผูกสาขาที่ยังไม่มีเจ้าของเข้ากับบัญชีที่ล็อกอินอยู่ (บันทึก owner_id + owner_phone ลง Supabase) */
  async claimBranch(propertyId: string): Promise<{ ok: boolean; ownerColumnMissing?: boolean }> {
    const sessionUser = getCurrentSessionUser();
    if (!sessionUser?.id || sessionUser.role === "manager") return { ok: false };
    const rawProps = getLocal<BranchItem[]>(KEYS.PROPERTIES, []);
    const target = rawProps.find((p) => p.id === propertyId);
    if (!target || !isUnclaimedBranch(target)) return { ok: false }; // มีเจ้าของแล้ว ห้ามแย่ง
    const updated = rawProps.map((p) =>
      p.id === propertyId ? { ...p, ownerId: sessionUser.id, ownerPhone: sessionUser.phone || "" } : p
    );
    await this.persistBatch({ [KEYS.PROPERTIES]: updated });
    await flushRelationalSync();
    return { ok: true, ownerColumnMissing: this.isOwnerColumnMissing() };
  },

  /** properties.owner_id ยังไม่มีใน Supabase → การแยกบัญชีจะหายเมื่อเปิดจากเครื่องอื่น/ล้างแคช */
  isOwnerColumnMissing(): boolean {
    return isColumnMissing("properties", "owner_id") || isColumnMissing("properties", "owner_phone");
  },

  async deleteBranch(propertyId: string): Promise<boolean> {
    const rawProps = getLocal<BranchItem[]>(KEYS.PROPERTIES, []);
    const filteredProps = rawProps.filter((p) => p.id !== propertyId);
    setLocal(KEYS.PROPERTIES, filteredProps);

    // Clean up isolated data belonging to this branch
    const allRooms = this.getAllRawRooms();
    const allInvoices = this.getAllRawInvoices();
    const allContracts = getLocal<ContractItem[]>(KEYS.CONTRACTS, []);
    const allRepairs = getLocal<RepairItem[]>(KEYS.REPAIRS, []);
    const allExpenses = getLocal<ExpenseItem[]>(KEYS.EXPENSES, []);

    const batchPayload: Record<string, any> = {
      [KEYS.PROPERTIES]: filteredProps,
      [KEYS.ROOMS]: allRooms.filter((r) => (r.propertyId || "prop-1") !== propertyId),
      [KEYS.INVOICES]: allInvoices.filter((inv) => (inv.propertyId || "prop-1") !== propertyId),
      [KEYS.CONTRACTS]: allContracts.filter((c) => (c.propertyId || "prop-1") !== propertyId),
      [KEYS.REPAIRS]: allRepairs.filter((r) => (r.propertyId || "prop-1") !== propertyId),
      [KEYS.EXPENSES]: allExpenses.filter((e) => (e.propertyId || "prop-1") !== propertyId),
    };

    if (this.getActivePropertyId() === propertyId) {
      batchPayload[KEYS.ACTIVE_PROPERTY_ID] = filteredProps.length > 0 ? filteredProps[0].id : "";
      if (filteredProps.length > 0) {
        this.setActivePropertyId(filteredProps[0].id);
      } else {
        this.setActivePropertyId("");
      }
    }

    await this.persistBatch(batchPayload);

    // Permanently delete from Supabase PostgreSQL table 'properties'
    try {
      // Delete the branch and all its rows (settings, buildings, rooms, bills, ...) — nothing kept
      await deletePropertiesCascade([toUuid(propertyId), propertyId]);
    } catch (err: any) {
      console.warn("[Supabase Relational] Delete property warning:", err?.message);
    }

    // Remove branch-specific settings from local cache
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(this.getBranchSettingsKey(propertyId));
      } catch {}
    }

    const deletedName = rawProps.find((p) => p.id === propertyId)?.name;
    await this.logActivity("DELETE", "SETTINGS", `ลบสาขา ${deletedName ? `${deletedName} (${propertyId})` : propertyId}`, propertyId);
    return true;
  },

  // -------------------------------------------------------------
  // 2. ROOMS MANAGEMENT (BRANCH-ISOLATED)
  // -------------------------------------------------------------
  getAllRawRooms(): Room[] {
    const rooms = getLocal<Room[] | null>(KEYS.ROOMS, null);
    if (!rooms || rooms.length === 0) {
      return [];
    }

    // Auto migrate any legacy rooms missing propertyId into prop-1 and strip auto-seeded branch rooms
    let needsUpdate = false;
    const cleaned = rooms.filter((r) => {
      const isAutoSeededBranchRoom =
        /^room-prop-\d+-\d+$/.test(r.id) &&
        r.currentElectricMeter === 100 &&
        r.currentWaterMeter === 50 &&
        r.status === "vacant" &&
        !r.currentTenant;
      if (isAutoSeededBranchRoom) {
        needsUpdate = true;
        return false;
      }
      return true;
    });
    const migrated = cleaned.map((r) => {
      if (!r.propertyId) {
        needsUpdate = true;
        return { ...r, propertyId: "prop-1" };
      }
      return r;
    });
    if (needsUpdate) {
      setLocal(KEYS.ROOMS, migrated);
      return migrated;
    }
    return migrated;
  },

  async getRooms(propertyId?: string, buildingId?: string): Promise<Room[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const allRooms = this.getAllRawRooms();
    let branchRooms = allRooms.filter((r) => (r.propertyId || "prop-1") === targetPropId);

    if (buildingId) {
      branchRooms = branchRooms.filter((r) => r.buildingId === buildingId);
    }

    return branchRooms.sort((a, b) =>
      a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })
    );
  },

  async addRoom(roomData: {
    roomNumber: string;
    floor: number;
    type: string;
    monthlyRate: number;
    dailyRate?: number;
    rentalType?: "monthly" | "daily" | "both";
    status: RoomStatus;
    buildingId?: string;
    propertyId?: string;
  }): Promise<Room | null> {
    const propId = roomData.propertyId || this.getActivePropertyId();
    const allRooms = this.getAllRawRooms();

    const existingIdx = allRooms.findIndex(
      (r) => (r.propertyId || "prop-1") === propId && r.roomNumber === roomData.roomNumber
    );
    // เลขห้องซ้ำในสาขาเดียวกัน → ไม่บันทึก (เดิมเขียนทับห้องเดิม: สถานะว่าง ผู้เช่าหาย ราคาเปลี่ยน — 2026-12-23)
    const duplicate = allRooms.find(
      (r) => (r.propertyId || "prop-1") === propId && this.isRoomNumberMatch(r.roomNumber, roomData.roomNumber)
    );
    if (duplicate) {
      throw new Error(`ROOM_EXISTS:${duplicate.roomNumber}`);
    }

    const newRoom: Room = {
      id: existingIdx >= 0 ? allRooms[existingIdx].id : nextShortId("R", allRooms.map((r) => r.id)),
      propertyId: propId,
      buildingId: roomData.buildingId || (propId === "prop-1" || propId === "P0001" ? "B0001" : `B${propId.replace(/^[A-Za-z-]+/, "").padStart(4, "0").slice(-4)}`),
      roomNumber: roomData.roomNumber,
      floor: roomData.floor,
      type: roomData.type,
      monthlyRate: roomData.monthlyRate,
      dailyRate: roomData.dailyRate || 0,
      rentalType: roomData.rentalType,
      status: roomData.status || "vacant",
      currentElectricMeter: existingIdx >= 0 ? allRooms[existingIdx].currentElectricMeter : 0,
      currentWaterMeter: existingIdx >= 0 ? allRooms[existingIdx].currentWaterMeter : 0,
    };

    let updatedRooms: Room[];
    if (existingIdx >= 0) {
      updatedRooms = allRooms.map((r, idx) => (idx === existingIdx ? newRoom : r));
    } else {
      updatedRooms = [...allRooms, newRoom];
    }

    setLocal(KEYS.ROOMS, updatedRooms);

    // Guaranteed Host Machine Persistence: Explicitly await write to ensure file is written before any page refresh
    if (typeof window !== "undefined") {
      try {
        await fetch("/api/db", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...accountAuthHeader() },
          body: JSON.stringify({ key: KEYS.ROOMS, value: updatedRooms }),
          keepalive: true,
        });
      } catch (e) {
        console.warn("[HostDB] Await sync room failed:", e);
      }
    }

    await this.logActivity("CREATE", "ROOM", `เพิ่มห้องพัก ${newRoom.roomNumber} (ชั้น ${newRoom.floor})`, propId);
    return newRoom;
  },

  async addRoomsBatch(
    roomsList: {
      roomNumber: string;
      floor: number;
      type: string;
      monthlyRate: number;
      dailyRate?: number;
      rentalType?: "monthly" | "daily" | "both";
      status: RoomStatus;
      buildingId?: string;
      propertyId?: string;
    }[],
    propertyId?: string
  ): Promise<Room[]> {
    const propId = propertyId || this.getActivePropertyId();
    const allRooms = this.getAllRawRooms();
    const createdRooms: Room[] = [];

    let currentAll = [...allRooms];

    for (const rData of roomsList) {
      const existingIdx = currentAll.findIndex(
        (r) => (r.propertyId || "prop-1") === propId && r.roomNumber === rData.roomNumber
      );
      // ห้องเลขนี้มีอยู่แล้ว → ข้าม (เดิมเขียนทับเป็นห้องว่าง → ผู้เช่า/สถานะของห้องเดิมหาย — 2026-12-04)
      if (existingIdx >= 0) continue;

      const newRoom: Room = {
        id: existingIdx >= 0 ? currentAll[existingIdx].id : nextShortId("R", currentAll.map((r) => r.id)),
        propertyId: propId,
        buildingId: rData.buildingId || (propId === "prop-1" || propId === "P0001" ? "B0001" : `B${propId.replace(/^[A-Za-z-]+/, "").padStart(4, "0").slice(-4)}`),
        roomNumber: rData.roomNumber,
        floor: rData.floor,
        type: rData.type,
        monthlyRate: rData.monthlyRate,
        dailyRate: rData.dailyRate || 0,
        rentalType: rData.rentalType,
        status: rData.status || "vacant",
        currentElectricMeter: existingIdx >= 0 ? currentAll[existingIdx].currentElectricMeter : 0,
        currentWaterMeter: existingIdx >= 0 ? currentAll[existingIdx].currentWaterMeter : 0,
      };

      if (existingIdx >= 0) {
        currentAll[existingIdx] = newRoom;
      } else {
        currentAll.push(newRoom);
      }
      createdRooms.push(newRoom);
    }

    // 1. Immediately update in-memory and localStorage
    setLocal(KEYS.ROOMS, currentAll);

    // 2. Guaranteed Host Machine Persistence: Explicitly await write in ONE single atomic POST
    if (typeof window !== "undefined") {
      try {
        await fetch("/api/db", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...accountAuthHeader() },
          body: JSON.stringify({ key: KEYS.ROOMS, value: currentAll }),
          keepalive: true,
        });
      } catch (err) {
        console.warn("[HostDB] Batch sync rooms failed:", err);
      }
    }

    await this.logActivity(
      "CREATE",
      "ROOM",
      `เพิ่มห้องพักเป็นชุด ${createdRooms.length} ห้อง (${createdRooms.map((r) => r.roomNumber).join(", ")})`,
      propId
    );

    return createdRooms;
  },

  /** ตั้งประเภทการเช่าของห้อง (รายเดือน / รายวัน / ได้ทั้งคู่) — เลือกหลายห้องในผังห้อง (2026-12-23) */
  async updateRoomsRentalType(roomIds: string[], rentalType: "monthly" | "daily" | "both"): Promise<boolean> {
    const ids = new Set(roomIds);
    const allRooms = this.getAllRawRooms();
    const changed = allRooms.filter((r) => ids.has(r.id) && (r.rentalType || "both") !== rentalType);
    if (changed.length === 0) return true;
    setLocal(
      KEYS.ROOMS,
      allRooms.map((r) => (ids.has(r.id) ? { ...r, rentalType } : r))
    );
    const th = { monthly: "รายเดือน", daily: "รายวัน", both: "ได้ทั้งรายเดือนและรายวัน" } as const;
    await this.logActivity(
      "UPDATE",
      "ROOM",
      `ตั้งประเภทการเช่าห้อง ${changed.map((r) => r.roomNumber).join(", ")} เป็น${th[rentalType]}`,
      changed[0]?.propertyId
    );
    return true;
  },

  async updateRoomStatus(roomId: string, status: RoomStatus): Promise<boolean> {
    const allRooms = this.getAllRawRooms();
    const targetRoom = allRooms.find((r) => r.id === roomId || r.roomNumber === roomId);
    const updated = allRooms.map((r) => {
      if (r.id === roomId || r.roomNumber === roomId) {
        if (status === "vacant" || status === "cleaning") {
          return { ...r, status, currentTenant: undefined, leaseEndDate: undefined };
        }
        return { ...r, status };
      }
      return r;
    });
    setLocal(KEYS.ROOMS, updated);

    // If marked as vacant, detach room assignment from any daily guest in tenants registry
    if (status === "vacant" && targetRoom) {
      const allTenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
      const updatedTenants = allTenants.map((t) => {
        if (
          (t.propertyId || "prop-1") === (targetRoom.propertyId || "prop-1") &&
          (t.roomNumber === targetRoom.roomNumber || t.roomId === targetRoom.id) &&
          tenantTypeOf(t) === "daily"
        ) {
          return { ...t, roomNumber: undefined, roomId: undefined };
        }
        return t;
      });
      setLocal(KEYS.TENANTS, updatedTenants);
    }

    // Data Coherence: When a room becomes vacant or cleaning, automatically terminate active contracts for that room
    if ((status === "vacant" || status === "cleaning") && targetRoom?.roomNumber) {
      await this.terminateRoomContracts(targetRoom.roomNumber, targetRoom.propertyId);
    }

    if (targetRoom && targetRoom.status !== status) {
      const th: Record<string, string> = { vacant: "ว่าง", occupied: "มีผู้เช่า", overdue: "ค้างชำระ", cleaning: "ทำความสะอาด", maintenance: "ซ่อมบำรุง", daily: "รายวัน", reserved: "จองแล้ว" };
      await this.logActivity(
        "UPDATE",
        "ROOM",
        `เปลี่ยนสถานะห้อง ${targetRoom.roomNumber}: ${th[targetRoom.status] || targetRoom.status} → ${th[status] || status}`,
        targetRoom.propertyId,
        { entityId: targetRoom.roomNumber, changes: [{ field: "สถานะห้อง", from: th[targetRoom.status] || targetRoom.status, to: th[status] || status }] }
      );
    }
    return true;
  },

  async deleteRoom(roomId: string): Promise<{ success: boolean; error?: string }> {
    const allRooms = this.getAllRawRooms();
    const target = allRooms.find((r) => r.id === roomId);
    if (!target) return { success: false, error: "ไม่พบข้อมูลห้องพัก" };

    // Safety Guard: Check if room has active tenant
    if (target.status === "occupied" || target.status === "daily" || target.status === "overdue" || target.currentTenant) {
      return { success: false, error: `ไม่สามารถลบห้อง ${target.roomNumber} ได้เนื่องจากยังมีผู้เช่าพักอาศัยอยู่ กรุณาย้ายหรือเช็คเอาท์ผู้เช่าออกก่อน` };
    }

    const updated = allRooms.filter((r) => r.id !== roomId);
    setLocal(KEYS.ROOMS, updated);

    // Clean up any old invoices belonging to the deleted vacant room
    const allInvoices = this.getAllRawInvoices();
    const filteredInvoices = allInvoices.filter(
      (inv) => !(inv.roomNumber === target.roomNumber && (!inv.propertyId || !target.propertyId || inv.propertyId === target.propertyId))
    );
    if (filteredInvoices.length !== allInvoices.length) {
      setLocal(KEYS.INVOICES, filteredInvoices);
    }

    // 1. Permanently delete from Supabase PostgreSQL table 'rooms'
    try {
      const propId = target.propertyId || "prop-1";
      const roomUuid = toUuid(target.id, `room-${propId}-${target.roomNumber}`);

      // Unlink any invoices referencing this room to prevent FK restrict violations
      await supabase
        .from("invoices")
        .update({ room_id: null })
        .or(`room_id.eq.${roomUuid},room_id.eq.${target.id}`);

      // Match either exact UUID or target.id, or branch + room_number (buildings table removed)
      const { error: delErr, count } = await supabase
        .from("rooms")
        .delete({ count: "exact" })
        .or(`id.eq.${roomUuid},id.eq.${target.id},and(property_id.eq.${toUuid(propId)},room_number.eq.${target.roomNumber})`);

      if (delErr) {
        console.warn(`[Supabase Relational] Delete room ${target.roomNumber} warning:`, delErr.message);
      } else {
        console.log(`[Supabase Relational] Successfully deleted room ${target.roomNumber} from Supabase Cloud (rows affected: ${count})`);
      }
    } catch (err: any) {
      console.warn(`[Supabase Relational] Delete room ${target.roomNumber} error:`, err?.message);
    }

    await this.logActivity("DELETE", "ROOM", `ลบห้องพัก ${target?.roomNumber || roomId}`, target?.propertyId);
    return { success: true };
  },

  async deleteRooms(roomIds: string[]): Promise<{ success: boolean; error?: string }> {
    const allRooms = this.getAllRawRooms();
    const targets = allRooms.filter((r) => roomIds.includes(r.id));
    for (const room of targets) {
      if (room && (room.status === "occupied" || room.currentTenant)) {
        return { success: false, error: `ไม่สามารถลบห้อง ${room.roomNumber} ได้เนื่องจากมีผู้เช่าอยู่` };
      }
    }
    const updated = allRooms.filter((r) => !roomIds.includes(r.id));
    setLocal(KEYS.ROOMS, updated);

    // Permanently delete batch from Supabase PostgreSQL table 'rooms'
    try {
      const idsToDelete: string[] = [];
      targets.forEach((t) => {
        const propId = t.propertyId || "prop-1";
        idsToDelete.push(toUuid(t.id, `room-${propId}-${t.roomNumber}`));
        if (t.id) idsToDelete.push(t.id);
      });
      if (idsToDelete.length > 0) {
        // Unlink any invoices referencing these rooms to prevent FK restrict violations
        await supabase
          .from("invoices")
          .update({ room_id: null })
          .in("room_id", idsToDelete);
        const { error: delErr, count } = await supabase
          .from("rooms")
          .delete({ count: "exact" })
          .in("id", idsToDelete);
        if (delErr) {
          console.warn("[Supabase Relational] Batch delete rooms warning:", delErr.message);
        } else {
          console.log(`[Supabase Relational] Successfully deleted ${count} rooms from Supabase Cloud`);
        }
      }
    } catch (err: any) {
      console.warn("[Supabase Relational] Batch delete rooms error:", err?.message);
    }

    await this.logActivity(
      "DELETE",
      "ROOM",
      `ลบห้องพัก ${targets.length} ห้องพร้อมกัน: ${targets.map((t) => t.roomNumber).join(", ")}`,
      targets[0]?.propertyId
    );
    return { success: true };
  },

  async checkoutRoom(roomId: string): Promise<boolean> {
    const allRooms = this.getAllRawRooms();
    // บันทึกวันย้ายออกไว้ที่ตัวผู้เช่า (หน้า "ผู้เช่า" แสดงวันที่ออก แม้ไม่มีสัญญา)
    const room = allRooms.find((r) => r.id === roomId);
    const leaving = room?.currentTenant;
    if (leaving?.id) {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
      const allTenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
      setLocal(
        KEYS.TENANTS,
        allTenants.map((t) =>
          // บันทึกครั้งเดียว ห้ามเขียนทับ
          t.id === leaving.id ? { ...t, moveInDate: t.moveInDate || leaving.moveInDate, moveOutDate: t.moveOutDate || today } : t
        )
      );
    }
    const updated = allRooms.map((r) =>
      r.id === roomId
        ? { ...r, status: "cleaning" as RoomStatus, currentTenant: undefined, leaseEndDate: undefined }
        : r
    );
    setLocal(KEYS.ROOMS, updated);

    await this.logActivity("UPDATE", "ROOM", `สรุปย้ายออกห้อง ${room?.roomNumber || roomId} และส่งต่อแผนกแม่บ้าน`, room?.propertyId);
    return true;
  },

  // -------------------------------------------------------------
  // 3. METER READINGS (BRANCH-AWARE)
  // -------------------------------------------------------------
  async saveMeterReading(
    roomId: string,
    electricCurr: number,
    waterCurr: number,
    electricPrev: number,
    waterPrev: number,
    billingMonth: string = new Date().toISOString().slice(0, 7),
    propertyId?: string
  ): Promise<boolean> {
    await this.saveMeterReadingsBatch(
      [
        {
          roomId,
          electricCurr,
          waterCurr,
          electricPrev,
          waterPrev,
          billingMonth,
        },
      ],
      propertyId
    );
    return true;
  },

  async saveMeterReadingsBatch(
    readings: {
      roomId: string;
      roomNumber?: string;
      electricCurr: number;
      waterCurr: number;
      electricPrev: number;
      waterPrev: number;
      billingMonth?: string;
    }[],
    propertyId?: string
  ): Promise<any[]> {
    if (!readings || readings.length === 0) return [];
    const allRooms = this.getAllRawRooms();
    const defaultPropId = propertyId || this.getActivePropertyId();
    const nowIso = new Date().toISOString();
    const defaultMonth = nowIso.slice(0, 7);

    const readingByRoomId = new Map(readings.map((rd) => [rd.roomId, rd]));
    const updatedRooms = allRooms.map((r) => {
      const match = readingByRoomId.get(r.id);
      return match
        ? { ...r, currentElectricMeter: match.electricCurr, currentWaterMeter: match.waterCurr }
        : r;
    });
    setLocal(KEYS.ROOMS, updatedRooms);

    const history = getLocal<any[]>(KEYS.METER_READINGS, []);
    const newRecords = readings.map((rd, idx) => {
      const targetRoom = allRooms.find((r) => r.id === rd.roomId);
      const targetPropId = propertyId || targetRoom?.propertyId || defaultPropId;
      return {
        id: `mtr-${Date.now()}-${idx}-${rd.roomId}`,
        property_id: targetPropId,
        room_id: rd.roomId,
        room_number: rd.roomNumber || targetRoom?.roomNumber || "",
        tenant_name: targetRoom?.currentTenant?.fullName || "",
        billing_month: rd.billingMonth || defaultMonth,
        electric_prev: rd.electricPrev,
        electric_curr: rd.electricCurr,
        electric_units: Math.max(0, rd.electricCurr - rd.electricPrev),
        water_prev: rd.waterPrev,
        water_curr: rd.waterCurr,
        water_units: Math.max(0, rd.waterCurr - rd.waterPrev),
        recorded_at: nowIso,
      };
    });

    const nextHistory = [...newRecords, ...history];
    setLocal(KEYS.METER_READINGS, nextHistory);

    // Flush relational sync immediately so refreshing the browser preserves all new readings
    try {
      await syncRoomsToSupabase(updatedRooms);
      await syncMeterReadingsToSupabase(nextHistory, updatedRooms);
    } catch (err) {
      console.warn("[MeterBatch] Direct Supabase flush warning:", err);
    }

    const logDesc =
      readings.length === 1
        ? `จดมิเตอร์ห้อง ${newRecords[0].room_number}: ไฟ ${newRecords[0].electric_curr}, น้ำ ${newRecords[0].water_curr}`
        : `บันทึกเลขมิเตอร์ประจำรอบจำนวน ${readings.length} ห้อง`;
    await this.logActivity("UPDATE", "METER", logDesc, newRecords[0]?.property_id || defaultPropId);
    return newRecords;
  },

  /** ค่าปกติไม่รวมรายการที่ถูกย้อนกลับ (voided) — ออกบิล/นับยอดใช้แบบนี้; หน้าประวัติขอ includeVoided เพื่อโชว์ครบ */
  async getMeterReadings(propertyId?: string, opts?: { includeVoided?: boolean }): Promise<any[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const history = getLocal<any[]>(KEYS.METER_READINGS, []).filter((m) => opts?.includeVoided || !m.voided_at);
    const allRooms = this.getAllRawRooms();
    const roomById = new Map<string, Room>();
    for (const r of allRooms) {
      roomById.set(r.id, r);
      roomById.set(r.id.toLowerCase(), r);
      roomById.set(toUuid(r.id), r);
    }
    const roomByNum = new Map(
      allRooms
        .filter((r) => (r.propertyId || "prop-1") === targetPropId)
        .map((r) => [r.roomNumber, r])
    );

    return history
      .filter((m) => {
        const roomKey = String(m.room_id || "").toLowerCase();
        const matchedRoom = roomById.get(m.room_id) || roomById.get(roomKey);
        const propId = m.property_id || matchedRoom?.propertyId || "prop-1";
        return propId === targetPropId;
      })
      .map((m) => {
        const roomKey = String(m.room_id || "").toLowerCase();
        const matchedRoom =
          roomById.get(m.room_id) ||
          roomById.get(roomKey) ||
          roomByNum.get(m.room_number);
        const elecPrev = Number(m.electric_prev || 0);
        const elecCurr = Number(m.electric_curr || 0);
        const waterPrev = Number(m.water_prev || 0);
        const waterCurr = Number(m.water_curr || 0);
        return {
          ...m,
          property_id: m.property_id || matchedRoom?.propertyId || targetPropId,
          room_number: m.room_number || matchedRoom?.roomNumber || "",
          tenant_name: m.tenant_name || matchedRoom?.currentTenant?.fullName || "(ห้องว่าง)",
          electric_prev: elecPrev,
          electric_curr: elecCurr,
          electric_units: Number(m.electric_units ?? 0) || Math.max(0, elecCurr - elecPrev),
          water_prev: waterPrev,
          water_curr: waterCurr,
          water_units: Number(m.water_units ?? 0) || Math.max(0, waterCurr - waterPrev),
        };
      });
  },

  /**
   * ย้อนเลขมิเตอร์ที่บันทึกล่าสุดของห้อง (ผู้ใช้ยืนยันด้วยรหัสผ่านที่หน้าจดมิเตอร์แล้ว)
   * ไม่ลบอะไรทิ้ง (ผู้ใช้สั่ง "ต้องเก็บ log ทุกอย่างไว้"): รายการนั้นถูก "ยกเลิก" (voided_at / voided_by)
   * ยังอยู่ในประวัติ แต่ไม่นับยอด/ไม่ใช้ออกบิล + มิเตอร์ห้องกลับเป็นเลข "ก่อน" + บันทึก log
   * ต้องรัน docs/supabase_meter_void.sql ก่อน (ไม่มีคอลัมน์ = ไม่ย้อน เพื่อไม่ให้เครื่องกับฐานไม่ตรงกัน)
   * ผิดพลาด = throw Error ข้อความภาษาไทย
   */
  async undoMeterReading(readingId: string, roomId: string): Promise<{ electric: number; water: number }> {
    const history = getLocal<any[]>(KEYS.METER_READINGS, []);
    const target = history.find((m) => String(m.id) === String(readingId) && !m.voided_at);
    if (!target) throw new Error("ไม่พบรายการที่บันทึกไว้ — ลองรีเฟรชหน้าแล้วทำใหม่");
    const electric = Number(target.electric_prev || 0);
    const water = Number(target.water_prev || 0);
    const voidedAt = new Date().toISOString();
    const voidedBy = getSessionUser()?.name || "ผู้ใช้งาน";
    const sameReading = (m: any) =>
      m.room_id === target.room_id &&
      Number(m.electric_prev || 0) === electric &&
      Number(m.electric_curr || 0) === Number(target.electric_curr || 0) &&
      Number(m.water_prev || 0) === water &&
      Number(m.water_curr || 0) === Number(target.water_curr || 0);

    // 1) ทำเครื่องหมายในฐานก่อน — ทำไม่ได้ = หยุด ไม่แตะอะไรในเครื่อง
    const patch = { voided_at: voidedAt, voided_by: voidedBy };
    let { data, error } = await supabase
      .from("meter_readings")
      .update(patch)
      .or(`id.eq.${toUuid(readingId)},id.eq.${readingId}`)
      .select("id");
    if (!error && (!data || data.length === 0)) {
      // รหัสในเครื่องไม่ตรงกับในฐาน: หาแถวของห้องนี้ที่มีเลขชุดเดียวกันและยังไม่ถูกยกเลิก
      ({ data, error } = await supabase
        .from("meter_readings")
        .update(patch)
        .eq("room_id", toUuid(roomId))
        .eq("electric_prev", electric)
        .eq("electric_curr", Number(target.electric_curr || 0))
        .eq("water_prev", water)
        .eq("water_curr", Number(target.water_curr || 0))
        .is("voided_at", null)
        .select("id"));
    }
    if (error) {
      throw new Error(
        /voided/.test(error.message)
          ? "ฐานข้อมูลยังไม่รองรับการย้อนกลับ — รัน docs/supabase_meter_void.sql ใน Supabase ก่อน"
          : `ย้อนกลับไม่สำเร็จ: ${error.message}`
      );
    }

    // 2) เครื่องนี้: ทำเครื่องหมายยกเลิก (ไม่ลบ) + มิเตอร์ห้องกลับเป็นเลขเดิม
    setLocal(
      KEYS.METER_READINGS,
      history.map((m) =>
        !m.voided_at && (String(m.id) === String(readingId) || sameReading(m)) ? { ...m, ...patch } : m
      )
    );
    const allRooms = this.getAllRawRooms();
    const updatedRooms = allRooms.map((r) =>
      r.id === roomId ? { ...r, currentElectricMeter: electric, currentWaterMeter: water } : r
    );
    setLocal(KEYS.ROOMS, updatedRooms);
    try {
      await syncRoomsToSupabase(updatedRooms);
    } catch (err: any) {
      console.warn("[MeterUndo] room sync warning:", err?.message);
    }

    const room = allRooms.find((r) => r.id === roomId);
    await this.logActivity(
      "UPDATE",
      "METER",
      `ย้อนกลับเลขมิเตอร์ห้อง ${room?.roomNumber || target.room_number || ""} เมื่อ ${formatMeterTimestampThai(voidedAt)} โดย ${voidedBy} (ยืนยันด้วยรหัสผ่าน): ไฟ ${target.electric_curr} → ${electric}, น้ำ ${target.water_curr} → ${water} · รายการที่ยกเลิกบันทึกเมื่อ ${formatMeterTimestampThai(target.recorded_at)} (ยังเก็บไว้ในประวัติ)`,
      target.property_id || room?.propertyId || this.getActivePropertyId()
    );
    return { electric, water };
  },

  async getLatestMeterReading(roomId: string, billingMonth?: string): Promise<any | null> {
    const history = getLocal<any[]>(KEYS.METER_READINGS, []).filter((m) => !m.voided_at);
    const month = billingMonth || new Date().toISOString().slice(0, 7);
    const found = history.find((m) => m.room_id === roomId && m.billing_month === month);
    if (found) return found;
    return history.find((m) => m.room_id === roomId) || null;
  },

  // -------------------------------------------------------------
  // 4. TENANTS (BRANCH-ISOLATED)
  // -------------------------------------------------------------
  async getTenants(propertyId?: string): Promise<Tenant[]> {
    const tenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
    if (propertyId) {
      return tenants.filter((t) => (t.propertyId || "prop-1") === propertyId);
    }
    return tenants;
  },

  async createTenant(tenantData: Omit<Tenant, "id"> & { propertyId?: string }): Promise<Tenant | null> {
    const propId = tenantData.propertyId || this.getActivePropertyId();
    const current = await this.getTenants();
    const newTenant: Tenant = {
      id: nextShortId("T", current.map((t) => t.id)),
      propertyId: propId,
      ...tenantData,
    };
    setLocal(KEYS.TENANTS, [newTenant, ...current]);
    await this.logActivity("CREATE", "TENANT", `ลงทะเบียนผู้เช่าใหม่: ${newTenant.fullName} (${newTenant.phone})`, propId);
    return newTenant;
  },

  isRoomNumberMatch(roomA?: string, roomB?: string): boolean {
    // เดิมตัดตัวอักษรทิ้ง เทียบแต่ตัวเลข → A101 = B101 → LINE ส่งบิลห้องอื่นให้ผู้เช่า (PK-22, 2026-12-23)
    // ตอนนี้เทียบแบบเดียวกับตอนผูก LINE: ไม่สนตัวพิมพ์/ช่องว่างหน้าหลัง · ตัวเลขล้วนไม่สน 0 นำหน้า (0101 = 101)
    if (!roomA || !roomB) return false;
    const norm = (v: string) => {
      const clean = v.trim();
      return /^\d+$/.test(clean) ? String(Number(clean)) : clean.toLowerCase();
    };
    return norm(roomA) === norm(roomB);
  },

  /**
   * ตรวจก่อนผูก LINE กับห้อง (ยึดผู้เช่าที่ยังพักอยู่ในหน้าแผนผังเท่านั้น — ย้ายออกแล้วห้องว่าง ผูกใหม่ได้)
   * - room_taken: ห้องนี้ผูกกับ LINE คนอื่นอยู่
   * - line_taken: LINE นี้ผูกกับห้องอื่นที่ยังพักอยู่แล้ว
   */
  checkLineBindingConflict(
    propertyId: string,
    roomNumber: string,
    lineUserId: string
  ): { ok: true } | { ok: false; reason: "room_taken" | "line_taken"; roomNumber: string; propertyId?: string } {
    const propId = propertyId || this.getActivePropertyId() || "prop-1";
    const cleanRoom = roomNumber.trim();
    const norm = (num: string) => {
      const clean = (num || "").trim();
      return /^\d+$/.test(clean) ? String(Number(clean)) : clean.toLowerCase();
    };
    const allRooms = this.getAllRawRooms();
    const allTenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
    const boundLineOf = (r: Room): string | undefined => {
      const cur = r.currentTenant;
      if (!cur || r.status === "vacant") return undefined;
      return cur.lineUserId || allTenants.find((t) => t.id === cur.id)?.lineUserId || undefined;
    };
    const target = allRooms.find(
      (r) =>
        (r.propertyId || "prop-1") === (propId || "prop-1") &&
        (r.roomNumber.trim().toLowerCase() === cleanRoom.toLowerCase() || norm(r.roomNumber) === norm(cleanRoom))
    );

    if (target) {
      const bound = boundLineOf(target);
      if (bound && bound !== lineUserId) {
        return { ok: false, reason: "room_taken", roomNumber: target.roomNumber, propertyId: target.propertyId };
      }
    }
    const other = allRooms.find((r) => r !== target && boundLineOf(r) === lineUserId);
    if (other) {
      return { ok: false, reason: "line_taken", roomNumber: other.roomNumber, propertyId: other.propertyId };
    }
    return { ok: true };
  },

  async bindTenantLineUser(
    propertyId: string,
    roomNumber: string,
    lineUserId: string,
    lineDisplayName?: string
  ): Promise<Tenant | null> {
    const propId = propertyId || this.getActivePropertyId() || "prop-1";
    const cleanRoom = roomNumber.trim();
    const allRooms = this.getAllRawRooms();
    const allTenants = getLocal<Tenant[]>(KEYS.TENANTS, []);

    // 1. ค้นหาห้องจากหน้าแผนผัง (Room Matrix) เป็นความจริงหลัก (Single Source of Truth)
    const norm = (num: string) => {
      const clean = (num || "").trim();
      return /^\d+$/.test(clean) ? String(Number(clean)) : clean.toLowerCase();
    };
    const reqNorm = norm(cleanRoom);

    const roomMatch = allRooms.find(
      (r) =>
        (r.propertyId || "prop-1") === (propId || "prop-1") &&
        (r.roomNumber.trim().toLowerCase() === cleanRoom.toLowerCase() || norm(r.roomNumber) === reqNorm)
    );

    if (!roomMatch) {
      return null; // ไม่มีห้องนี้ในระบบ
    }

    // 2. ห้องไม่มีผู้เช่าปัจจุบัน → ผูกไม่ได้ (ไม่แตะแถวประวัติของผู้เช่าเก่า)
    //    เดิม: ล้างเลขห้อง/LINE ของทุกคนที่เคยอยู่ห้องนี้ → ประวัติการเข้าพักหาย
    if (!roomMatch.currentTenant) {
      return null;
    }

    // 3. ผูกกับ "ผู้เช่าปัจจุบันของห้องนี้" ด้วยรหัสเท่านั้น
    //    เดิมจับคู่ด้วยชื่อ/เลขห้องด้วย → คนเดิมย้าย 203 → 102 แล้วผูก LINE ใหม่ ระบบไปหยิบแถวห้อง 203
    //    มาเปลี่ยนเป็น 102 (ประวัติห้อง 203 หาย — ผู้ใช้แจ้ง 2026-12-03)
    const current = roomMatch.currentTenant;
    const activeName = current.fullName || lineDisplayName || `ผู้เช่าห้อง ${cleanRoom}`;
    const isPlaceholderLineName = (v?: string) => !v || /^ผู้เช่าห้อง\s/.test(v.trim());
    const updatedTenants = [...allTenants];
    let currentTenantIdx = current.id ? updatedTenants.findIndex((t) => t.id === current.id) : -1;
    if (currentTenantIdx === -1) {
      // ข้อมูลเก่าที่ห้องไม่มีรหัสผู้เช่า: ใช้แถวที่ผูกกับห้องนี้ (roomId) และยังไม่ย้ายออกเท่านั้น
      currentTenantIdx = updatedTenants.findIndex(
        (t) => (t.propertyId || "prop-1") === (roomMatch!.propertyId || "prop-1") && t.roomId === roomMatch!.id && !t.moveOutDate
      );
    }
    const previousRecord = currentTenantIdx !== -1 ? updatedTenants[currentTenantIdx] : undefined;
    const tenantId = previousRecord?.id || current.id || `t-${roomMatch.propertyId || "prop-1"}-${cleanRoom}`;
    const activePhone =
      (previousRecord?.phone && previousRecord.phone !== "-" ? previousRecord.phone : undefined) ||
      (current.phone && current.phone !== "-" ? current.phone : undefined) ||
      "-";
    const activeIdCard =
      (previousRecord?.idCard && previousRecord.idCard !== "-" ? previousRecord.idCard : undefined) ||
      (current.idCard && current.idCard !== "-" ? current.idCard : undefined) ||
      "-";

    // Line_Acc = the tenant's LINE display name. If the LINE profile could not be fetched,
    // keep the previously stored real name instead of writing a placeholder.
    const previousLineName = [previousRecord?.Line_Acc, previousRecord?.lineDisplayName].find(
      (v) => !isPlaceholderLineName(v)
    );
    const lineAccName = (!isPlaceholderLineName(lineDisplayName) ? lineDisplayName : undefined) || previousLineName;

    const targetTenant: Tenant = {
      ...current,
      ...(previousRecord || {}),
      id: tenantId,
      propertyId: roomMatch.propertyId || propId,
      roomId: roomMatch.id,
      roomNumber: roomMatch.roomNumber.trim() || cleanRoom,
      fullName: activeName,
      phone: activePhone,
      idCard: activeIdCard,
      lineId: lineUserId,
      lineUserId,
      lineDisplayName: lineAccName,
      Line_Acc: lineAccName,
      lineAcc: lineAccName,
      lineLinkedAt: new Date().toISOString(),
    };

    if (currentTenantIdx !== -1) {
      updatedTenants[currentTenantIdx] = targetTenant;
    } else {
      updatedTenants.push(targetTenant);
    }
    // ไม่ลบ/ไม่ปลดแถวอื่น — แถวประวัติผู้เช่าเก่าห้ามเปลี่ยนหรือหาย
    setLocal(KEYS.TENANTS, updatedTenants);

    // 6. อัปเดตสถานะห้องในหน้าแผนผัง (Room Matrix) ให้มี currentTenant ที่ผูก LINE สำเร็จ
    const updatedRooms = allRooms.map((r) => {
      if ((r.propertyId || "prop-1") === (roomMatch!.propertyId || "prop-1") && r.roomNumber.trim() === cleanRoom) {
        return {
          ...r,
          status: (r.status === "cleaning" ? "cleaning" : "occupied") as RoomStatus,
          currentTenant: {
            ...(r.currentTenant || {}),
            ...targetTenant,
          },
        };
      }
      return r;
    });
    setLocal(KEYS.ROOMS, updatedRooms);
    await flushPendingServerSync("tenants");
    await flushPendingServerSync("rooms");

    await this.logActivity("UPDATE", "TENANT", `ผูก LINE ผู้เช่าห้อง ${cleanRoom} (${activeName})`, propId);
    return targetTenant;
  },

  /**
   * ยกเลิกการผูก LINE ของผู้เช่า ("เตะ LINE ออก" — ผู้ใช้ขอ 2026-12-04)
   * ล้าง LINE ที่แถวผู้เช่า + ผู้เช่าปัจจุบันของห้อง → ระบบไม่ส่งบิล/สัญญาเข้า LINE นั้นอีก บอทถือว่ายังไม่ผูก
   * ผู้เช่าผูกใหม่ได้ (พิมพ์เลขห้องใน LINE OA) · แถวผู้เช่ายังอยู่ครบ เปลี่ยนแค่ช่อง LINE
   */
  async unbindTenantLine(tenantId: string): Promise<Tenant | null> {
    const allTenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
    const target = allTenants.find((t) => t.id === tenantId);
    if (!target) return null;
    const clearLine = <T extends Partial<Tenant>>(t: T): T => ({
      ...t,
      lineId: "",
      lineUserId: undefined,
      lineDisplayName: undefined,
      Line_Acc: "",
      lineAcc: "",
      lineLinkedAt: undefined,
    });
    const updated = clearLine(target) as Tenant;
    setLocal(KEYS.TENANTS, allTenants.map((t) => (t.id === tenantId ? updated : t)));
    const allRooms = this.getAllRawRooms();
    setLocal(
      KEYS.ROOMS,
      allRooms.map((r) => (r.currentTenant?.id === tenantId ? { ...r, currentTenant: clearLine(r.currentTenant) } : r))
    );
    await flushPendingServerSync("tenants");
    await flushPendingServerSync("rooms");
    const lineName = target.Line_Acc || target.lineAcc || target.lineDisplayName || "";
    await this.logActivity(
      "UPDATE",
      "TENANT",
      `ยกเลิกการผูก LINE ผู้เช่า ${target.fullName}${target.roomNumber ? ` ห้อง ${target.roomNumber}` : ""}${lineName ? ` (LINE: ${lineName})` : ""}`,
      target.propertyId
    );
    return updated;
  },

  async getTenantByLineUser(lineUserId: string, propertyId?: string): Promise<Tenant | null> {
    if (!lineUserId) return null;
    const propId = propertyId || this.getActivePropertyId() || "prop-1";
    const allTenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
    // ห้องที่ยังพักอยู่ก่อน (คนเดียวกันอาจมีแถวประวัติห้องเก่าที่ผูก LINE เดียวกันไว้ — ห้ามหยิบแถวเก่า)
    const allRooms = this.getAllRawRooms();
    const roomMatch = allRooms.find(
      (r) =>
        (r.propertyId || "prop-1") === propId &&
        r.currentTenant &&
        (r.currentTenant.lineUserId === lineUserId ||
          allTenants.find((t) => t.id === r.currentTenant!.id)?.lineUserId === lineUserId)
    );
    if (roomMatch && roomMatch.currentTenant) {
      const row = allTenants.find((t) => t.id === roomMatch.currentTenant!.id);
      return {
        ...roomMatch.currentTenant,
        ...(row || {}),
        propertyId: propId,
        roomId: roomMatch.id,
        roomNumber: roomMatch.roomNumber,
      };
    }
    // ไม่มีห้องที่พักอยู่ → แถวที่ยังไม่ย้ายออก
    const directMatch = allTenants.find(
      (t) => (t.propertyId || "prop-1") === propId && t.lineUserId === lineUserId && !t.moveOutDate
    );
    return directMatch || null;
  },

  async updateInvoiceLineStatus(
    invoiceId: string,
    status: "sent" | "failed" | "pending_link",
    timestamp?: string,
    error?: string
  ): Promise<Invoice | null> {
    const all = this.getAllRawInvoices();
    const idx = all.findIndex((i) => i.id === invoiceId);
    if (idx === -1) return null;

    const timeStr =
      timestamp ||
      new Date().toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" }) + " น.";
    all[idx] = {
      ...all[idx],
      lineDeliveryStatus: status,
      // เวลาที่ส่งถึงจริงครั้งล่าสุด — รอผูก/ล้มเหลว ไม่ทับเวลาเดิม
      lineSentAt: status === "sent" ? timeStr : all[idx].lineSentAt,
      lineDeliveryError: status === "failed" ? String(error || "").slice(0, 300) : undefined,
    };
    setLocal(KEYS.INVOICES, all);
    return all[idx];
  },

  async assignTenantToRoom(
    tenantId: string,
    roomId: string,
    leaseEndDate?: string,
    moveInDate?: string
  ): Promise<boolean> {
    const tenants = await this.getTenants();
    const tenant = tenants.find((t) => t.id === tenantId);
    if (!tenant) return false;

    const allRooms = this.getAllRawRooms();
    const targetRoom = allRooms.find((r) => r.id === roomId);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
    // วันย้ายเข้า: บันทึกครั้งเดียว (ห้ามเขียนทับประวัติ) — วันเริ่มสัญญา หรือวันนี้
    const enrichedTenant: Tenant = {
      ...tenant,
      roomId,
      roomNumber: targetRoom?.roomNumber || tenant.roomNumber,
      moveInDate: tenant.moveInDate || moveInDate || today,
    };

    const updatedTenants = tenants.map((t) => (t.id === tenantId ? enrichedTenant : t));
    setLocal(KEYS.TENANTS, updatedTenants);

    const updated = allRooms.map((r) =>
      r.id === roomId
        ? {
            ...r,
            status: "occupied" as RoomStatus,
            currentTenant: enrichedTenant,
            leaseEndDate: leaseEndDate || r.leaseEndDate || "",
          }
        : r
    );
    setLocal(KEYS.ROOMS, updated);
    return true;
  },

  // -------------------------------------------------------------
  // 5. INVOICES & BILLING (BRANCH-ISOLATED)
  // -------------------------------------------------------------
  getAllRawInvoices(): Invoice[] {
    const invoices = getLocal<Invoice[]>(KEYS.INVOICES, []);
    if (invoices.length === 0) {
      return [];
    }

    // Auto migrate any legacy invoices missing propertyId into prop-1 and sanitize 0-unit charges
    let needsUpdate = false;
    const migrated = invoices.map((inv) => {
      let updatedInv = inv;
      if (!inv.propertyId) {
        needsUpdate = true;
        updatedInv = { ...updatedInv, propertyId: "prop-1" };
      }
      // Defensive fix: If meter units is 0 (prev === curr), electric and water amount MUST be 0
      let itemsChanged = false;
      const sanitizedItems = (updatedInv.items || []).map((item) => {
        const isMeterZero = item.units === 0 || (item.meterPrev !== undefined && item.meterCurr !== undefined && item.meterPrev === item.meterCurr);
        const isUtility = item.name.includes("ค่าไฟ") || item.name.includes("ค่าน้ำ");
        if (isMeterZero && isUtility && item.amount > 0) {
          itemsChanged = true;
          return { ...item, amount: 0 };
        }
        return item;
      });
      if (itemsChanged) {
        needsUpdate = true;
        const newTotal = sanitizedItems.reduce((acc, it) => acc + (it.amount || 0), 0);
        updatedInv = {
          ...updatedInv,
          items: sanitizedItems,
          totalAmount: newTotal,
          remainingAmount: updatedInv.status === "paid" ? 0 : newTotal - (updatedInv.paidAmount || 0),
        };
      }
      return updatedInv;
    });
    if (needsUpdate) {
      setLocal(KEYS.INVOICES, migrated);
      return migrated;
    }
    return invoices;
  },

  async getInvoices(propertyId?: string): Promise<Invoice[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const allInvoices = this.getAllRawInvoices();
    return allInvoices.filter((inv) => (inv.propertyId || "prop-1") === targetPropId);
  },

  async createInvoice(invoiceData: {
    roomNumber: string;
    roomId: string;
    tenantId?: string;
    tenantName: string;
    tenantPhone: string;
    billingMonth: string;
    dueDate: string;
    totalAmount: number;
    propertyId?: string;
    status?: "unpaid" | "pending_review" | "paid" | "overdue" | "cancelled";
    items: {
      name: string;
      units?: number;
      rate?: number;
      amount: number;
      meterPrev?: number;
      meterCurr?: number;
    }[];
  }): Promise<boolean> {
    const propId = invoiceData.propertyId || this.getActivePropertyId();
    // ชุดเลขบิลของห้องนี้เดือนนี้: INV-<ปีเดือน>-<ห้อง>-001, -002 … (src/lib/invoice-number.ts)
    const seriesBase = `INV-${invoiceData.billingMonth.replace("-", "")}-${invoiceData.roomNumber}`;
    const allInvoices = this.getAllRawInvoices();
    const branchInvoices = allInvoices.filter((i) => (i.propertyId || "prop-1") === propId);

    // บิลเดิมของชุดนี้ที่ "ทับได้" (คำนวณซ้ำหลังบันทึกมิเตอร์ใหม่) — ใบล่าสุดของผู้เช่าคนเดิมที่ยังไม่จ่าย
    // กฎการเงิน: บิลที่ชำระแล้ว / จ่ายบางส่วน / ขอค้างชำระ / ยกยอดไปแล้ว / คนละผู้เช่า ห้ามทับเด็ดขาด → ออกใบใหม่ (ลำดับถัดไป)
    const overwritable = allInvoices
      .map((inv, idx) => ({ inv, idx }))
      .filter(
        ({ inv }) =>
          (inv.propertyId || "prop-1") === propId &&
          isInvoiceSeries(inv.invoiceNumber, seriesBase) &&
          !["paid", "partial", "deferred", "carried_forward", "cancelled"].includes(inv.status) &&
          inv.tenantName === invoiceData.tenantName
      )
      .sort((a, b) => String(b.inv.invoiceNumber).localeCompare(String(a.inv.invoiceNumber), undefined, { numeric: true }))[0];

    const existingIdx = overwritable ? overwritable.idx : -1;
    const isOverwrite = existingIdx >= 0;
    const finalInvoiceNumber = isOverwrite
      ? allInvoices[existingIdx].invoiceNumber
      : nextInvoiceNumber(branchInvoices.map((i) => i.invoiceNumber), seriesBase);

    // Newly generated or recalculated bills MUST start as "unpaid" so tenants can pay!
    const targetStatus = invoiceData.status || "unpaid";

    const newInvoice: Invoice = {
      id: isOverwrite ? allInvoices[existingIdx].id : nextShortId("I", allInvoices.map((i) => i.id)),
      propertyId: propId,
      invoiceNumber: finalInvoiceNumber,
      roomNumber: invoiceData.roomNumber,
      tenantId: invoiceData.tenantId,
      tenantName: invoiceData.tenantName,
      tenantPhone: invoiceData.tenantPhone,
      // คำนวณบิลเดิมซ้ำ = คงวันที่ออกครั้งแรก (เลขบิลเดิม)
      billingDate: (isOverwrite && allInvoices[existingIdx].billingDate) || thaiDate(),
      billingMonth: invoiceData.billingMonth,
      dueDate: invoiceData.dueDate,
      totalAmount: invoiceData.totalAmount,
      status: targetStatus,
      items: invoiceData.items,
      paidAt: targetStatus === "paid" ? (isOverwrite ? allInvoices[existingIdx].paidAt : new Date().toISOString()) : undefined,
    };

    let updated: Invoice[];
    if (isOverwrite) {
      updated = allInvoices.map((inv, idx) => (idx === existingIdx ? newInvoice : inv));
    } else {
      updated = [newInvoice, ...allInvoices];
    }

    setLocal(KEYS.INVOICES, updated);
    await this.persistBatch({ [KEYS.INVOICES]: updated });
    await this.logActivity(
      "CREATE",
      "INVOICE",
      `ออกใบแจ้งหนี้ ${finalInvoiceNumber} ห้อง ${invoiceData.roomNumber} (฿${invoiceData.totalAmount.toLocaleString()})`,
      propId
    );
    return true;
  },

  async createDirectInvoice(invoice: Invoice): Promise<boolean> {
    const propId = invoice.propertyId || this.getActivePropertyId();
    const allInvoices = this.getAllRawInvoices();
    const updated = [invoice, ...allInvoices.filter((i) => i.id !== invoice.id)];
    setLocal(KEYS.INVOICES, updated);
    await this.persistBatch({ [KEYS.INVOICES]: updated });
    await this.logActivity(
      "CREATE",
      "INVOICE",
      `ออกใบแจ้งหนี้/ใบสรุปยอด ${invoice.invoiceNumber} ห้อง ${invoice.roomNumber} (฿${invoice.totalAmount.toLocaleString()})`,
      propId
    );
    return true;
  },

  async updateInvoiceStatus(
    invoiceId: string,
    status: "paid" | "unpaid" | "overdue" | "partial" | "pending_review" | "cancelled" | "deferred" | "carried_forward",
    paidAmount?: number,
    extraData?: Partial<Invoice>
  ): Promise<boolean> {
    const allInvoices = this.getAllRawInvoices();
    const target = allInvoices.find((i) => i.id === invoiceId);
    if (!target) return false;

    const actualTotal = Number(target.totalAmount) || 0;
    const actualPaid = paidAmount !== undefined ? Number(paidAmount) : status === "paid" ? actualTotal : 0;
    const remaining = Math.max(0, actualTotal - actualPaid);
    const resolvedStatus = remaining === 0 && actualPaid > 0 ? "paid" : actualPaid > 0 ? "partial" : status;

    const updated = allInvoices.map((inv) =>
      inv.id === invoiceId
        ? {
            ...inv,
            status: resolvedStatus,
            paidAmount: actualPaid,
            remainingAmount: remaining,
            paidAt: actualPaid > 0 ? new Date().toLocaleString("th-TH") : inv.paidAt,
            ...(extraData || {}),
          }
        : inv
    );
    setLocal(KEYS.INVOICES, updated);
    await flushPendingServerSync("invoices");

    // Record into Payment Ledger if payment was made
    if (actualPaid > 0) {
      await this.recordPayment({
        invoiceId: target.id,
        propertyId: target.propertyId || this.getActivePropertyId(),
        roomNumber: target.roomNumber,
        tenantName: target.tenantName,
        amount: actualPaid,
        paymentMethod: extraData?.paymentMethod || "cash",
      });
    }

    await this.logActivity("PAYMENT", "INVOICE", `อัปเดตสถานะบิล ID ${invoiceId} เป็น "${resolvedStatus}" (ยอดชำระ ฿${actualPaid.toLocaleString()})`);
    return true;
  },

  // -------------------------------------------------------------
  // 5.5 PAYMENTS & RECEIPTS (FINANCIAL LEDGER)
  // -------------------------------------------------------------
  getAllRawPayments(): any[] {
    return getLocal<any[]>(KEYS.PAYMENTS, []);
  },

  async getPayments(propertyId?: string): Promise<any[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const all = this.getAllRawPayments();
    return all.filter((p) => (p.propertyId || "prop-1") === targetPropId);
  },

  async recordPayment(paymentData: {
    invoiceId: string;
    amount: number;
    propertyId?: string;
    roomNumber?: string;
    tenantName?: string;
    paymentMethod?: "transfer" | "cash" | "promptpay" | "credit_card";
    notes?: string;
  }): Promise<any> {
    const propId = paymentData.propertyId || this.getActivePropertyId();
    const all = this.getAllRawPayments();
    const idx = all.length + 1;
    const paymentId = `pmt-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const paymentNumber = `PMT-${new Date().getFullYear()}${(new Date().getMonth() + 1).toString().padStart(2, "0")}-${idx.toString().padStart(4, "0")}`;

    const newPayment = {
      id: paymentId,
      paymentNumber,
      propertyId: propId,
      invoiceId: paymentData.invoiceId,
      roomNumber: paymentData.roomNumber,
      tenantName: paymentData.tenantName,
      amount: paymentData.amount,
      paymentMethod: paymentData.paymentMethod || "promptpay",
      paidAt: new Date().toISOString(),
      receivedBy: "admin",
      status: "completed",
      notes: paymentData.notes,
      version: 1,
      createdAt: new Date().toISOString(),
    };

    const updatedPayments = [newPayment, ...all];
    setLocal(KEYS.PAYMENTS, updatedPayments);

    // Also auto-generate official Receipt
    const allReceipts = getLocal<any[]>(KEYS.RECEIPTS, []);
    const receiptNumber = `REC-${new Date().getFullYear()}${(new Date().getMonth() + 1).toString().padStart(2, "0")}-${(allReceipts.length + 1).toString().padStart(4, "0")}`;
    const newReceipt = {
      id: `rec-${Date.now()}`,
      receiptNumber,
      propertyId: propId,
      paymentId,
      invoiceId: paymentData.invoiceId,
      roomNumber: paymentData.roomNumber || "",
      tenantName: paymentData.tenantName || "",
      amount: paymentData.amount,
      issuedAt: new Date().toISOString(),
      issuedBy: "admin",
    };
    setLocal(KEYS.RECEIPTS, [newReceipt, ...allReceipts]);

    await this.persistBatch({
      [KEYS.PAYMENTS]: updatedPayments,
      [KEYS.RECEIPTS]: [newReceipt, ...allReceipts],
    });

    await this.logActivity("PAYMENT", "INVOICE", `บันทึกการรับเงิน ${paymentNumber} ยอด ฿${paymentData.amount.toLocaleString()} (ออกใบเสร็จ ${receiptNumber})`, propId);
    return newPayment;
  },

  // -------------------------------------------------------------
  // 6. CONTRACTS (BRANCH-ISOLATED)
  // -------------------------------------------------------------
  /** เลขบิลถัดไปที่ไม่ซ้ำในสาขา (base-001 / base-002 …) */
  nextInvoiceNumber(base: string, propertyId?: string): string {
    const propId = propertyId || this.getActivePropertyId();
    return nextInvoiceNumber(
      this.getAllRawInvoices()
        .filter((i) => (i.propertyId || "prop-1") === propId)
        .map((i) => i.invoiceNumber),
      base
    );
  },

  /** เลขที่สัญญาถัดไปของห้อง (CT-ปี-ห้อง-ลำดับ) — ไม่ซ้ำกับสัญญาทุกสาขาที่โหลดอยู่ */
  nextContractNumber(roomNumber: string): string {
    return nextContractNumber(getLocal<ContractItem[]>(KEYS.CONTRACTS, []), roomNumber);
  },

  async getContracts(propertyId?: string): Promise<ContractItem[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const all = getLocal<ContractItem[]>(KEYS.CONTRACTS, []);
    return all.filter((c) => (c.propertyId || "prop-1") === targetPropId);
  },

  async addContract(
    item: Omit<ContractItem, "id" | "createdAt" | "contractNumber"> & { propertyId?: string }
  ): Promise<ContractItem> {
    const propId = item.propertyId || this.getActivePropertyId();
    const all = getLocal<ContractItem[]>(KEYS.CONTRACTS, []);

    // ผู้เช่าของสัญญา: ใช้ tenantId ที่ส่งมา · ถ้าไม่มี หาผู้เช่ารายเดือนชื่อเดียวกันในสาขาเดียวกัน
    // (ไม่จับคู่ด้วยเลขห้องหรือเบอร์ — เดิมจับคู่ด้วยเลขห้อง ทำให้ผู้เข้าพักรายวันคนก่อนในห้องนั้น
    //  ถูกดึงมาเป็นผู้เช่ารายเดือนของสัญญาใหม่)
    const allRooms = this.getAllRawRooms();
    const allTenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
    const matchedTenant = item.tenantId
      ? allTenants.find((t) => t.id === item.tenantId)
      : allTenants.find(
          (t) =>
            (t.propertyId || "prop-1") === propId &&
            tenantTypeOf(t) !== "daily" &&
            t.fullName.trim() === (item.tenantName || "").trim()
        );
    const contractTenantId = matchedTenant?.id || item.tenantId || nextShortId("T", allTenants.map((t) => t.id));

    const newContract: ContractItem = {
      ...item,
      id: nextShortId("C", all.map((c) => c.id)),
      propertyId: propId,
      tenantId: contractTenantId,
      // เดิมสุ่ม 3 หลัก (เช่น -295) → ลำดับต่อห้องต่อปี -01, -02 (src/lib/contract-number.ts)
      contractNumber: this.nextContractNumber(item.roomNumber),
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setLocal(KEYS.CONTRACTS, [newContract, ...all]);

    const updatedRooms = allRooms.map((r) => {
      if ((r.propertyId || "prop-1") === propId && r.roomNumber === item.roomNumber) {
        const baseTenant = matchedTenant;
        return {
          ...r,
          status: "occupied" as RoomStatus,
          leaseEndDate: item.endDate,
          currentTenant: {
            ...(baseTenant || {}),
            id: contractTenantId,
            tenantType: "monthly" as const,
            propertyId: propId,
            roomId: r.id,
            roomNumber: r.roomNumber,
            fullName: item.tenantName || baseTenant?.fullName || "",
            phone: item.tenantPhone || baseTenant?.phone || "-",
            idCard: baseTenant?.idCard && baseTenant.idCard !== "-" ? baseTenant.idCard : "-",
          },
        };
      }
      return r;
    });
    setLocal(KEYS.ROOMS, updatedRooms);

    await this.logActivity("CREATE", "CONTRACT", `สร้างสัญญาเช่าห้อง ${item.roomNumber} ผู้เช่า: ${item.tenantName}`, propId);
    return newContract;
  },

  async updateContractStatus(id: string, status: ContractItem["status"]): Promise<boolean> {
    const all = getLocal<ContractItem[]>(KEYS.CONTRACTS, initialContracts);
    const target = all.find((c) => c.id === id);
    const endedNow = status === "terminated" || status === "expired";
    const updated = all.map((c) =>
      c.id === id
        ? { ...c, status, ...(endedNow && !c.movedOutAt ? { movedOutAt: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }) } : {}) }
        : c
    );
    setLocal(KEYS.CONTRACTS, updated);

    // If terminated or expired, mark room as vacant
    if (target && (status === "terminated" || status === "expired")) {
      const allRooms = this.getAllRawRooms();
      const targetPropId = target.propertyId || "prop-1";
      const updatedRooms = allRooms.map((r) => {
        if ((r.propertyId || "prop-1") === targetPropId && r.roomNumber === target.roomNumber) {
          return {
            ...r,
            status: "vacant" as RoomStatus,
            currentTenant: undefined,
            leaseEndDate: undefined,
          };
        }
        return r;
      });
      setLocal(KEYS.ROOMS, updatedRooms);
    }
    if (target && target.status !== status) {
      const statusTh: Record<string, string> = {
        active: "มีผลอยู่",
        pending_signature: "รอลงนาม",
        expired: "หมดอายุ",
        terminated: "ยกเลิก/สิ้นสุด",
        draft: "ฉบับร่าง",
        superseded: "ถูกแทนที่",
      };
      await this.logActivity(
        "UPDATE",
        "CONTRACT",
        `เปลี่ยนสถานะสัญญา ${target.contractNumber || id} ห้อง ${target.roomNumber}: ${statusTh[target.status] || target.status} → ${statusTh[status] || status}`,
        target.propertyId,
        {
          entityId: target.contractNumber || id,
          changes: [{ field: "สถานะสัญญา", from: statusTh[target.status] || target.status, to: statusTh[status] || status }],
        }
      );
    }
    return true;
  },

  async updateContractSignature(
    id: string,
    signatureUrl: string,
    landlordSignatureUrl?: string,
    signedAt?: string
  ): Promise<boolean> {
    const all = getLocal<ContractItem[]>(KEYS.CONTRACTS, initialContracts);
    const updated = all.map((c) =>
      c.id === id
        ? {
            ...c,
            signatureUrl,
            status: "active" as ContractItem["status"],
            signedAt: signedAt || new Date().toLocaleString("th-TH"),
            // สำเนาลายเซ็นผู้ให้เช่า ณ วันที่เซ็น (ถ้าส่งมา)
            ...(landlordSignatureUrl ? { landlordSignatureUrl } : {}),
          }
        : c
    );
    setLocal(KEYS.CONTRACTS, updated);
    await this.logActivity("UPDATE", "CONTRACT", `ลงนามสัญญาเช่าอิเล็กทรอนิกส์ (E-Signature) เรียบร้อยแล้ว`);
    return true;
  },

  /**
   * สร้างสัญญาฉบับแก้ไขจากฉบับเดิม (เช่น เพิ่มตู้เย็น) — ฉบับใหม่ "รอลงนาม" ส่วนฉบับเดิมยังใช้งานต่อ
   * จนกว่าผู้เช่าจะเซ็นฉบับใหม่ (ดู activateContractRevision) เลขสัญญา = เลขฉบับแรก + "-R<ครั้งที่>"
   */
  async createContractRevision(base: ContractItem, changes: Partial<ContractItem>): Promise<ContractItem> {
    const all = getLocal<ContractItem[]>(KEYS.CONTRACTS, []);
    // เลขฉบับแรก/ครั้งที่แก้ อ่านจากเลขสัญญาด้วย (…-R1, …-R2) เผื่อคอลัมน์ revision/root_contract_number
    // ยังไม่มีในฐานข้อมูล (ยังไม่รัน supabase_contract_revisions.sql) ซึ่งทำให้ค่าหายหลังโหลดใหม่ → เคยได้เลข -R1-R1
    const stripRev = (no: string) => (no || "").replace(/(-R\d+)+$/, "");
    const revOf = (c: ContractItem) => Number(c.revision || 0) || Number((c.contractNumber || "").match(/-R(\d+)$/)?.[1] || 0);
    const root = base.rootContractNumber || stripRev(base.contractNumber);
    const family = all.filter((c) => (c.rootContractNumber || stripRev(c.contractNumber)) === root);
    const revision = Math.max(0, ...family.map(revOf)) + 1;
    const revised: ContractItem = {
      ...base,
      ...changes,
      id: nextShortId("C", all.map((c) => c.id)),
      contractNumber: `${root}-R${revision}`,
      revision,
      rootContractNumber: root,
      previousContractNumber: base.contractNumber,
      supersededBy: undefined,
      status: "pending_signature",
      signatureUrl: undefined,
      signedAt: undefined,
      // ผู้ให้เช่าเป็นคนทำฉบับแก้ไขเอง: ใช้ลายเซ็นผู้ให้เช่าเดิม (เซ็นใหม่ได้ในหน้าดูสัญญา)
      landlordSignatureUrl: base.landlordSignatureUrl,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setLocal(KEYS.CONTRACTS, [revised, ...all]);
    await this.logActivity(
      "CREATE",
      "CONTRACT",
      `สร้างสัญญาฉบับแก้ไข ${revised.contractNumber} (แทน ${base.contractNumber}) ห้อง ${base.roomNumber}`,
      revised.propertyId,
      { entityId: revised.contractNumber, changes: diffFields(base as any, changes as any, CONTRACT_LABELS) }
    );
    return revised;
  },

  /**
   * ผู้เช่าเซ็นสัญญาฉบับแก้ไขแล้ว: ฉบับก่อนหน้าเป็น "ถูกแทนที่" และค่าบริการของห้อง/ผู้เช่า
   * (ทีวี ตู้เย็น ส่วนกลาง ไวไฟ ที่จอดรถ ค่าเช่า) เปลี่ยนตามฉบับใหม่ เพื่อให้บิลรอบถัดไปคิดถูก
   * คืนค่าสัญญาทั้งหมดหลังอัปเดต (หรือ null ถ้าไม่ใช่ฉบับแก้ไข)
   */
  async activateContractRevision(contractId: string): Promise<ContractItem[] | null> {
    const all = getLocal<ContractItem[]>(KEYS.CONTRACTS, []);
    const revised = all.find((c) => c.id === contractId);
    if (!revised?.previousContractNumber) return null;
    const updated = all.map((c) =>
      c.contractNumber === revised.previousContractNumber && c.status !== "superseded"
        ? { ...c, status: "superseded" as ContractItem["status"], supersededBy: revised.contractNumber }
        : c
    );
    setLocal(KEYS.CONTRACTS, updated);

    const fees = {
      hasTv: revised.hasTv,
      tvRentalFee: revised.tvRentalFee,
      hasFridge: revised.hasFridge,
      fridgeRentalFee: revised.fridgeRentalFee,
      hasCommonFee: revised.hasCommonFee,
      commonFee: revised.commonFee,
      hasWifi: revised.hasWifi,
      wifiFee: revised.wifiFee,
      hasParking: revised.hasParking,
      parkingFee: revised.parkingFee,
    };
    const propId = revised.propertyId || this.getActivePropertyId();
    const allRooms = this.getAllRawRooms();
    setLocal(
      KEYS.ROOMS,
      allRooms.map((r) =>
        (r.propertyId || "prop-1") === propId && r.roomNumber === revised.roomNumber
          ? {
              ...r,
              monthlyRate: Number(revised.monthlyRent) || r.monthlyRate,
              leaseEndDate: revised.endDate || r.leaseEndDate,
              currentTenant: r.currentTenant ? { ...r.currentTenant, ...fees } : r.currentTenant,
            }
          : r
      )
    );
    const allTenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
    setLocal(
      KEYS.TENANTS,
      allTenants.map((t) =>
        (t.propertyId || "prop-1") === propId && (t.roomNumber || "").trim() === revised.roomNumber
          ? { ...t, ...fees }
          : t
      )
    );
    await this.logActivity("UPDATE", "CONTRACT", `สัญญาฉบับแก้ไข ${revised.contractNumber} มีผลแล้ว (แทน ${revised.previousContractNumber})`, propId);
    return updated;
  },

  /** ผู้ให้เช่าลงนามในสัญญาฉบับนี้ (ไม่เปลี่ยนสถานะสัญญา) */
  async updateContractLandlordSignature(id: string, landlordSignatureUrl: string): Promise<boolean> {
    const all = getLocal<ContractItem[]>(KEYS.CONTRACTS, initialContracts);
    setLocal(
      KEYS.CONTRACTS,
      all.map((c) => (c.id === id ? { ...c, landlordSignatureUrl } : c))
    );
    await this.logActivity("UPDATE", "CONTRACT", `ผู้ให้เช่าลงนามในสัญญาเช่าอิเล็กทรอนิกส์`);
    return true;
  },

  async terminateRoomContracts(roomNumber: string, propertyId?: string): Promise<boolean> {
    const all = getLocal<ContractItem[]>(KEYS.CONTRACTS, initialContracts);
    const targetPropId = propertyId || this.getActivePropertyId();
    const updated = all.map((c) =>
      c.roomNumber === roomNumber && (!targetPropId || (c.propertyId || "prop-1") === targetPropId) && c.status === "active"
        ? {
            ...c,
            status: "terminated" as const,
            movedOutAt: c.movedOutAt || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }),
          }
        : c
    );
    setLocal(KEYS.CONTRACTS, updated);

    // Only reset tenant info, DO NOT overwrite room status if it was set to "cleaning"
    const allRooms = this.getAllRawRooms();
    const updatedRooms = allRooms.map((r) => {
      if ((!targetPropId || (r.propertyId || "prop-1") === targetPropId) && r.roomNumber === roomNumber) {
        return {
          ...r,
          // Preserve "cleaning" if already set, otherwise set to vacant
          status: (r.status === "cleaning" ? "cleaning" : "vacant") as RoomStatus,
          leaseEndDate: undefined,
          currentTenant: undefined,
        };
      }
      return r;
    });
    setLocal(KEYS.ROOMS, updatedRooms);

    return true;
  },

  // -------------------------------------------------------------
  // DAILY BOOKINGS (BRANCH-ISOLATED)
  // -------------------------------------------------------------
  async getDailyBookings(propertyId?: string): Promise<DailyBooking[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const all = getLocal<DailyBooking[]>(KEYS.DAILY_BOOKINGS, []);
    // คืนเฉพาะการจองที่มีจริงในฐานข้อมูล (เดิมสร้างการจองปลอมให้ห้องสถานะ "daily" ที่ไม่มีการจอง
    // ด้วยวันที่วันนี้/พรุ่งนี้ และมัดจำ 500 — ข้อมูลจำลองที่ไม่ได้มาจากผู้ใช้ จึงเอาออก)
    return all.filter((b) => (b.propertyId || "prop-1") === targetPropId);
  },

  async addDailyBooking(booking: DailyBooking, propertyId?: string): Promise<DailyBooking> {
    const propId = propertyId || this.getActivePropertyId();
    const all = getLocal<DailyBooking[]>(KEYS.DAILY_BOOKINGS, []);
    const item: DailyBooking = {
      ...booking,
      propertyId: propId,
    };
    const updatedBookings = [item, ...all];
    // ไม่แก้สถานะห้องตอนจอง: ห้องว่างจนถึงวันเช็คอิน (src/lib/daily-availability.ts)
    setLocal(KEYS.DAILY_BOOKINGS, updatedBookings);

    await this.logActivity("CREATE", "ROOM", `บันทึกการจองรายวันห้อง ${booking.roomNumber} (${booking.guestName})`, propId);
    return item;
  },

  /** การจองล่าสุดของห้องจากฐานข้อมูลโดยตรง (กันจองซ้อนจากเครื่องอื่น) · อ่านไม่ได้ = [] ใช้ข้อมูลในเครื่องตรวจแทน */
  async fetchRoomBookings(
    roomNumber: string,
    propertyId: string
  ): Promise<Pick<DailyBooking, "id" | "roomNumber" | "status" | "checkInDate" | "checkOutDate">[]> {
    try {
      // ส่งของที่ค้างในเครื่องก่อน เช่น การจองที่เพิ่งยกเลิก
      await flushRelationalSync();
      const { data, error } = await supabase
        .from("daily_bookings")
        .select("id, room_number, status, check_in_date, check_out_date")
        .eq("property_id", toUuid(propertyId))
        .eq("room_number", roomNumber);
      if (error) throw error;
      return (data || []).map((row: any) => ({
        id: String(row.id),
        roomNumber: String(row.room_number),
        status: (row.status || "confirmed") as DailyBooking["status"],
        checkInDate: String(row.check_in_date || ""),
        checkOutDate: String(row.check_out_date || ""),
      }));
    } catch (err: any) {
      console.warn("[DAILY BOOKING] read latest bookings failed:", err?.message || err);
      return [];
    }
  },

  /** ยกเลิกการจองที่ยังไม่เช็คอิน: เก็บรายการไว้เป็น "ยกเลิก" ไม่แตะใบเสร็จค่าจองและทะเบียนผู้เช่า */
  async cancelDailyBooking(id: string): Promise<boolean> {
    const all = getLocal<DailyBooking[]>(KEYS.DAILY_BOOKINGS, []);
    const target = all.find((b) => b.id === id);
    if (!target || target.status !== "confirmed") return false;
    setLocal(
      KEYS.DAILY_BOOKINGS,
      all.map((b) => (b.id === id ? { ...b, status: "cancelled" as const } : b))
    );

    // ห้องที่ถูกล็อกเป็น "รายวัน" ตั้งแต่วันจอง (ข้อมูลเก่า) และไม่มีใครพักอยู่ → กลับเป็นว่าง
    const branch = target.propertyId || "prop-1";
    const someoneStaying = all.some(
      (b) => (b.propertyId || "prop-1") === branch && b.roomNumber === target.roomNumber && b.status === "checked_in"
    );
    const allRooms = this.getAllRawRooms();
    const isLocked = (r: Room) =>
      (r.propertyId || "prop-1") === branch && r.roomNumber === target.roomNumber && r.status === "daily";
    if (!someoneStaying && allRooms.some(isLocked)) {
      setLocal(
        KEYS.ROOMS,
        allRooms.map((r) => (isLocked(r) ? { ...r, status: "vacant" as RoomStatus, currentTenant: undefined } : r))
      );
    }

    const fee = target.bookingFeePaidAt ? Number(target.bookingFee) || 0 : 0;
    await this.logActivity(
      "UPDATE",
      "ROOM",
      `ยกเลิกการจองรายวันห้อง ${target.roomNumber} (${target.guestName}) ${target.checkInDate} ถึง ${target.checkOutDate}${fee > 0 ? ` — ไม่คืนค่าจอง ${fee} บาท` : ""}`,
      target.propertyId,
      { entityId: id, changes: [{ field: "สถานะการจอง", from: "ยืนยันการจอง", to: "ยกเลิก" }] }
    );
    return true;
  },

  async updateDailyBooking(id: string, updates: Partial<DailyBooking>): Promise<boolean> {
    const all = getLocal<DailyBooking[]>(KEYS.DAILY_BOOKINGS, []);
    const updated = all.map((b) => (b.id === id ? { ...b, ...updates } : b));
    setLocal(KEYS.DAILY_BOOKINGS, updated);

    const target = all.find((b) => b.id === id);
    let updatedRooms: Room[] | null = null;
    if (target && updates.status === "checked_in") {
      const allRooms = this.getAllRawRooms();
      updatedRooms = allRooms.map((r) => {
        if ((r.propertyId || "prop-1") === (target.propertyId || "prop-1") && r.roomNumber === target.roomNumber) {
          return { ...r, status: "daily" as RoomStatus };
        }
        return r;
      });
      setLocal(KEYS.ROOMS, updatedRooms);

      // ผูกผู้เข้าพักกับห้องตอนเช็คอิน (ตอนจองยังไม่ผูก)
      const room = updatedRooms.find(
        (r) => (r.propertyId || "prop-1") === (target.propertyId || "prop-1") && r.roomNumber === target.roomNumber
      );
      if (room && target.tenantId) {
        const tenants = getLocal<Tenant[]>(KEYS.TENANTS, []);
        setLocal(
          KEYS.TENANTS,
          tenants.map((t) => (t.id === target.tenantId ? { ...t, roomNumber: room.roomNumber, roomId: room.id } : t))
        );
      }
    }

    if (target) {
      const changes = diffFields(target as any, updates as any, {
        guestName: "ชื่อผู้เข้าพัก",
        guestPhone: "เบอร์ผู้เข้าพัก",
        roomNumber: "ห้อง",
        checkInDate: "วันเช็กอิน",
        checkOutDate: "วันเช็กเอาต์",
        status: "สถานะการจอง",
        notes: "หมายเหตุ",
      });
      if (changes.length) {
        await this.logActivity(
          "UPDATE",
          "ROOM",
          `แก้ไขการจองรายวันห้อง ${target.roomNumber} (${target.guestName}): ${changes.map((c) => c.field).join(", ")}`,
          target.propertyId,
          { entityId: id, changes }
        );
      }
    }
    return true;
  },

  /**
   * บันทึกว่าผู้เข้าพักรายวันเช็คเอาท์แล้ว (วันที่ออกจริง) ลงใน notes ของทะเบียนผู้เช่า
   * เพราะการจองถูกลบตอนเช็คเอาท์ ทะเบียนผู้เช่าจึงต้องเก็บวันออกไว้เอง: "[เช็คเอาท์ YYYY-MM-DD]"
   */
  async markDailyGuestCheckedOut(booking: DailyBooking, checkoutDate: string): Promise<Tenant[]> {
    const all = getLocal<Tenant[]>(KEYS.TENANTS, []);
    const name = (booking.guestName || "").trim().toLowerCase();
    const branch = booking.propertyId || this.getActivePropertyId();
    const updated = all.map((t) => {
      if (t.notes?.includes("[เช็คเอาท์")) return t;
      // ผูกด้วย tenant_id ของการจอง · การจองเก่าที่ยังไม่มี tenant_id: ชื่อ + ห้อง + สาขาเดียวกัน (ไม่ใช้เบอร์)
      const isThisGuest = booking.tenantId
        ? t.id === booking.tenantId
        : tenantTypeOf(t) === "daily" &&
          (t.propertyId || "prop-1") === (branch || "prop-1") &&
          (t.fullName || "").trim().toLowerCase() === name &&
          (t.roomNumber === booking.roomNumber || Boolean(t.notes?.includes(`ห้อง ${booking.roomNumber}`)));
      if (isThisGuest) {
        return { ...t, tenantType: "daily" as const, notes: `${t.notes || ""} [เช็คเอาท์ ${checkoutDate}]`.trim() };
      }
      return t;
    });
    setLocal(KEYS.TENANTS, updated);
    await this.logActivity(
      "UPDATE",
      "TENANT",
      `เช็กเอาต์ผู้เข้าพักรายวันห้อง ${booking.roomNumber} (${booking.guestName}) วันที่ ${checkoutDate}`,
      branch
    );
    return updated;
  },

  async removeDailyBooking(id: string, roomNumber?: string): Promise<boolean> {
    const all = getLocal<DailyBooking[]>(KEYS.DAILY_BOOKINGS, []);
    const removed = all.filter((b) => (id ? b.id === id : Boolean(roomNumber) && b.roomNumber === roomNumber));
    const updated = all.filter((b) => {
      if (id) return b.id !== id;
      if (roomNumber) return b.roomNumber !== roomNumber;
      return true;
    });
    setLocal(KEYS.DAILY_BOOKINGS, updated);
    for (const b of removed) {
      await this.logActivity("DELETE", "ROOM", `ลบการจองรายวันห้อง ${b.roomNumber} (${b.guestName})`, b.propertyId, { entityId: b.id });
    }
    return true;
  },

  // -------------------------------------------------------------
  // 7. REPAIRS (BRANCH-ISOLATED)
  // -------------------------------------------------------------
  async getRepairs(propertyId?: string): Promise<RepairItem[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const all = getLocal<RepairItem[]>(KEYS.REPAIRS, []);
    return all.filter((r) => (r.propertyId || "prop-1") === targetPropId);
  },

  async addRepair(
    item: Omit<RepairItem, "id" | "reportedAt"> & { propertyId?: string }
  ): Promise<RepairItem> {
    const propId = item.propertyId || this.getActivePropertyId();
    const all = getLocal<RepairItem[]>(KEYS.REPAIRS, []);
    const newRepair: RepairItem = {
      ...item,
      id: nextShortId("F", all.map((r) => r.id)),
      propertyId: propId,
      reportedAt: new Date().toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) + " น.",
    };
    setLocal(KEYS.REPAIRS, [newRepair, ...all]);
    await this.logActivity("CREATE", "REPAIR", `แจ้งซ่อมห้อง ${item.roomNumber}: ${item.title}`, propId);
    return newRepair;
  },

  /** แก้ข้อมูลใบแจ้งซ่อม / ใบงานช่าง (ช่าง, นัดซ่อม, รายละเอียด, ความเร่งด่วน, ค่าใช้จ่าย) */
  async updateRepair(id: string, patch: Partial<Omit<RepairItem, "id">>): Promise<RepairItem | null> {
    const all = getLocal<RepairItem[]>(KEYS.REPAIRS, []);
    let updatedItem: RepairItem | null = null;
    const updated = all.map((r) => {
      if (r.id !== id) return r;
      const next: RepairItem = { ...r, ...patch };
      if (patch.status === "completed" && !r.completedAt) next.completedAt = new Date().toLocaleString("th-TH");
      updatedItem = next;
      return next;
    });
    if (!updatedItem) return null;
    // ลงฐานข้อมูลก่อน: ไม่สำเร็จ = ไม่เปลี่ยนอะไรในเครื่อง กดซ้ำได้ (รวมการลงรายจ่ายตอนปิดงาน)
    await saveRepairPatchToDb(id, patch);
    setLocal(KEYS.REPAIRS, updated);
    const before = all.find((r) => r.id === id);
    if (before) await this.syncRepairExpense(before, updatedItem);
    const changes = diffFields(before as any, patch as any, REPAIR_LABELS);
    if (before && changes.length) {
      await this.logActivity(
        "UPDATE",
        "REPAIR",
        `แก้ไขใบแจ้งซ่อม ${id} ห้อง ${before.roomNumber}: ${changes.map((c) => c.field).join(", ")}`,
        before.propertyId,
        { entityId: id, changes }
      );
    }
    return updatedItem;
  },

  /** แนบรูปเข้าใบแจ้งซ่อม (แจ้งซ่อมผ่าน LINE) */
  async addRepairPhotos(id: string, photoUrls: string[]): Promise<RepairItem | null> {
    if (!photoUrls.length) return null;
    const all = getLocal<RepairItem[]>(KEYS.REPAIRS, []);
    let updatedItem: RepairItem | null = null;
    const updated = all.map((r) => {
      if (r.id !== id) return r;
      updatedItem = { ...r, photos: [...(r.photos || []), ...photoUrls] };
      return updatedItem;
    });
    if (!updatedItem) return null;
    setLocal(KEYS.REPAIRS, updated);
    return updatedItem;
  },

  async updateRepairStatus(id: string, status: RepairItem["status"]): Promise<boolean> {
    const all = getLocal<RepairItem[]>(KEYS.REPAIRS, []);
    const updated = all.map((r) =>
      r.id === id
        ? {
            ...r,
            status,
            completedAt: status === "completed" ? new Date().toLocaleString("th-TH") : r.completedAt,
          }
        : r
    );
    await saveRepairPatchToDb(id, { status });
    setLocal(KEYS.REPAIRS, updated);
    const before = all.find((r) => r.id === id);
    if (before) await this.syncRepairExpense(before, { ...before, status });
    if (before && before.status !== status) {
      const changes = diffFields(before as any, { status } as any, REPAIR_LABELS);
      await this.logActivity("UPDATE", "REPAIR", `เปลี่ยนสถานะใบแจ้งซ่อม ${id} ห้อง ${before.roomNumber}`, before.propertyId, {
        entityId: id,
        changes,
      });
    }
    return true;
  },

  // -------------------------------------------------------------
  // 8. EXPENSES (BRANCH-ISOLATED)
  // -------------------------------------------------------------
  /** ปิดงานซ่อม / แก้ค่าซ่อม → รายจ่ายหมวดซ่อมบำรุงตามให้ (src/lib/repair-expense.ts) */
  async syncRepairExpense(before: RepairItem, after: RepairItem): Promise<void> {
    const all = getLocal<ExpenseItem[]>(KEYS.EXPENSES, []);
    const existing = findRepairExpense(all, after);
    const action = repairExpenseAction(before, after, existing);
    if (action === "create") {
      await this.addExpense(repairExpenseOf(after, thaiDate()));
    } else if (action === "delete" && existing) {
      await this.deleteExpense(existing.id, existing.propertyId);
    } else if (action === "update" && existing) {
      const amount = Number(after.cost) || 0;
      setLocal(KEYS.EXPENSES, all.map((e) => (e.id === existing.id ? { ...e, amount } : e)));
      await this.logActivity(
        "UPDATE",
        "SETTINGS",
        `แก้รายจ่าย: ${existing.title} (฿${existing.amount.toLocaleString()} → ฿${amount.toLocaleString()})`,
        existing.propertyId,
        { audit: false }
      );
    }
  },

  async getExpenses(propertyId?: string): Promise<ExpenseItem[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const all = getLocal<ExpenseItem[]>(KEYS.EXPENSES, []);
    return all.filter((e) => (e.propertyId || "prop-1") === targetPropId);
  },

  async addExpense(
    item: Omit<ExpenseItem, "id"> & { propertyId?: string }
  ): Promise<ExpenseItem> {
    const propId = item.propertyId || this.getActivePropertyId();
    const all = getLocal<ExpenseItem[]>(KEYS.EXPENSES, []);
    const newExpense: ExpenseItem = {
      ...item,
      id: nextShortId("E", all.map((e) => e.id)),
      propertyId: propId,
    };
    setLocal(KEYS.EXPENSES, [newExpense, ...all]);
    await this.logActivity("CREATE", "SETTINGS", `บันทึกรายจ่าย: ${item.title} (฿${item.amount.toLocaleString()})`, propId, { audit: false });
    return newExpense;
  },

  async deleteExpense(id: string, propertyId?: string): Promise<boolean> {
    const propId = propertyId || this.getActivePropertyId();
    const all = getLocal<ExpenseItem[]>(KEYS.EXPENSES, []);
    const target = all.find((e) => e.id === id);
    const updated = all.filter((e) => e.id !== id);
    setLocal(KEYS.EXPENSES, updated);

    // Permanently delete from Supabase PostgreSQL table 'expenses'
    try {
      const expUuid = toUuid(id);
      await supabase.from("expenses").delete().or(`id.eq.${expUuid},id.eq.${id}`);
    } catch (err: any) {
      console.warn("[Supabase Relational] Delete expense warning:", err?.message);
    }

    if (target) {
      await this.logActivity("DELETE", "SETTINGS", `ลบรายการรายจ่าย: ${target.title} (฿${target.amount.toLocaleString()})`, propId, { audit: false });
    }
    return true;
  },

  // -------------------------------------------------------------
  // 9. BROADCASTS & NOTIFICATIONS
  // -------------------------------------------------------------
  async getBroadcasts(propertyId?: string): Promise<BroadcastItem[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const all = getLocal<BroadcastItem[]>(KEYS.BROADCASTS, []);
    return all.filter((b) => (b.propertyId || "prop-1") === targetPropId);
  },

  async sendBroadcast(
    item: Omit<BroadcastItem, "id" | "sentAt" | "status"> & { propertyId?: string }
  ): Promise<BroadcastItem> {
    const propId = item.propertyId || this.getActivePropertyId();
    const all = getLocal<BroadcastItem[]>(KEYS.BROADCASTS, []);
    const newBroadcast: BroadcastItem = {
      ...item,
      id: "bc-" + Date.now(),
      propertyId: propId,
      sentAt: new Date().toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) + " น.",
      status: "sent",
    };
    setLocal(KEYS.BROADCASTS, [newBroadcast, ...all]);
    await this.logActivity("SEND", "ROOM", `ส่งบรอดแคสต์ LINE: ${item.title} (${item.recipientCount} ห้อง)`, propId);
    return newBroadcast;
  },

  // -------------------------------------------------------------
  // 10. ACTIVITY LOGS / AUDIT TRAIL
  // -------------------------------------------------------------
  async getActivityLogs(propertyId?: string): Promise<ActivityLogItem[]> {
    const targetPropId = propertyId || this.getActivePropertyId();
    const all = getLocal<ActivityLogItem[]>(KEYS.ACTIVITY_LOGS, []);
    return all.filter((l) => (l.propertyId || "prop-1") === targetPropId);
  },

  async logActivity(
    action: ActivityLogItem["action"],
    entity: ActivityLogItem["entity"],
    description: string,
    propertyId?: string,
    extra?: { changes?: AuditChange[]; entityId?: string; audit?: boolean }
  ): Promise<void> {
    const propId = propertyId || this.getActivePropertyId();
    // log ถาวรฝั่งลูกค้า (ใคร/บทบาท/ค่าก่อน-หลัง) — src/lib/audit-log.ts
    // ผู้ใช้กำหนด: เก็บทุกอย่าง ยกเว้นเรื่องเงิน/การคำนวณ/ใบเสร็จ
    // (บิล INVOICE, มิเตอร์ METER, รับชำระ PAYMENT, ตรวจสลิป VERIFY, รายจ่าย = audit: false)
    const moneyRelated =
      entity === "INVOICE" || entity === "METER" || action === "PAYMENT" || action === "VERIFY";
    if (extra?.audit !== false && (extra?.audit || !moneyRelated)) {
      await writeAuditLog({
        propertyId: propId,
        action,
        entity,
        description,
        changes: extra?.changes,
        entityId: extra?.entityId,
      });
    }
    const all = getLocal<ActivityLogItem[]>(KEYS.ACTIVITY_LOGS, initialActivityLogs);
    const newLog: ActivityLogItem = {
      id: nextShortId("L", all.map((l) => l.id)),
      propertyId: propId,
      userName: getSessionUser()?.name || "ผู้ใช้งาน",
      action,
      entity,
      description,
      createdAt: new Date().toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) + " น.",
    };
    setLocal(KEYS.ACTIVITY_LOGS, [newLog, ...all.slice(0, 49)]);
  },

  // -------------------------------------------------------------
  // 11. BRANCH SETTINGS 10 TABS (BRANCH-SPECIFIC)
  // -------------------------------------------------------------
  /**
   * LINE OA ใช้ร่วมกันทุกสาขาของเจ้าของเดียวกัน: สาขาที่ยังไม่ได้ตั้ง LINE OA ใช้ของสาขาอื่นของเจ้าของคนเดียวกัน
   * (คนละเจ้าของ = คนละ OA ไม่ยืมข้ามกัน)
   */
  sameOwnerBranchIds(propId: string, property?: Property | null): string[] {
    const allProps = getLocal<any[]>(KEYS.PROPERTIES, []) || [];
    const self = property || allProps.find((p) => p.id === propId);
    const key = branchOwnerKey(self);
    if (!key) return [];
    return allProps.filter((p) => p.id !== propId && branchOwnerKey(p) === key).map((p) => p.id);
  },

  async getBranchSettings(
    property?: Property | null,
    propertyId?: string
  ): Promise<BranchSettingsDetail> {
    const own = await this.getOwnBranchSettings(property, propertyId);
    if (String(own.lineChannelAccessToken || "").trim() && String(own.lineChannelSecret || "").trim()) return own;
    const propId = propertyId || property?.id || this.getActivePropertyId();
    for (const sibId of this.sameOwnerBranchIds(propId, property)) {
      const sib = getLocal<BranchSettingsDetail | null>(this.getBranchSettingsKey(sibId), null);
      const token = String(sib?.lineChannelAccessToken || "").trim();
      const secret = String(sib?.lineChannelSecret || "").trim();
      if (token && secret) return { ...own, lineChannelAccessToken: token, lineChannelSecret: secret };
    }
    return own;
  },

  /** ตั้งค่าของสาขานี้เอง (ไม่ยืม LINE OA จากสาขาอื่น) */
  async getOwnBranchSettings(
    property?: Property | null,
    propertyId?: string
  ): Promise<BranchSettingsDetail> {
    const propId = propertyId || property?.id || this.getActivePropertyId();
    const branchSettingsKey = this.getBranchSettingsKey(propId);
    let saved = stripLegacySampleSettings(getLocal<BranchSettingsDetail | null>(branchSettingsKey, null));
    if (!saved) {
      saved = stripLegacySampleSettings(getLocal<BranchSettingsDetail | null>(`${KEYS.BRANCH_SETTINGS}_${propId}`, null));
    }
    if (!saved) {
      saved = stripLegacySampleSettings(getLocal<BranchSettingsDetail | null>(KEYS.BRANCH_SETTINGS, null));
    }

    if (saved) {
      const roomTypes = saved.roomTypes && saved.roomTypes.length > 0 ? saved.roomTypes : defaultRoomTypes;
      if (property) {
        return {
          ...saved,
          roomTypes,
          branchName: saved.branchName || property.name,
          address: saved.address || property.address,
          phone: saved.phone || property.phone,
          promptpayNumber: saved.promptpayNumber || property.promptpayNumber,
          promptpayName: saved.promptpayName || property.promptpayName,
          electricRate: saved.electricRate !== undefined ? Number(saved.electricRate) : (property.electricRate ?? 8),
          waterRate: saved.waterRate !== undefined ? Number(saved.waterRate) : (property.waterRate ?? 18),
        };
      }
      return {
        ...saved,
        roomTypes,
      };
    }

    // Default template tailored for this specific branch
    const defaultSettings: BranchSettingsDetail = {
      ...initialBranchSettings,
      id: `settings-${propId}`,
      branchName: property?.name || "",
      address: property?.address || initialBranchSettings.address,
      phone: property?.phone || initialBranchSettings.phone,
      promptpayNumber: property?.promptpayNumber || initialBranchSettings.promptpayNumber,
      promptpayName: property?.promptpayName || initialBranchSettings.promptpayName,
      electricRate: property?.electricRate ?? 8,
      waterRate: property?.waterRate ?? 18,
    };
    setLocal(branchSettingsKey, defaultSettings);
    return defaultSettings;
  },

  async updateBranchSettings(
    updates: Partial<BranchSettingsDetail>,
    propertyId?: string,
    skipLineShare = false
  ): Promise<BranchSettingsDetail> {
    const propId = propertyId || this.getActivePropertyId();
    const branchSettingsKey = this.getBranchSettingsKey(propId);
    const current = await this.getOwnBranchSettings(null, propId);
    // ผู้ดูแลแก้บัญชีธนาคาร/พร้อมเพย์ไม่ได้ (src/lib/staff.ts) — ใช้ค่าเดิมเสมอ
    if (getCurrentSessionUser()?.role === "manager") {
      updates = { ...updates };
      for (const k of ["bankName", "bankAccountNumber", "bankAccountName", "promptpayNumber", "promptpayName"] as const) {
        delete (updates as any)[k];
      }
    }
    const updated = { ...current, ...updates };
    setLocal(branchSettingsKey, updated);

    // LINE OA เป็นของแต่ละสาขา (ผู้ใช้ขอ 2026-12-03) — ไม่คัดลอกไปสาขาอื่นของเจ้าของเดียวกันแล้ว
    // (ตั้ง OA ที่หน้าผู้ดูแลระบบ: เลือกได้ว่าเฉพาะสาขานี้ หรือทุกสาขาของเจ้าของ)
    // สาขาที่ยังไม่ตั้ง OA ยังยืม OA ของสาขาอื่นของเจ้าของเดียวกันตอนอ่าน (getBranchSettings) เหมือนเดิม
    void skipLineShare;

    // Synchronize to the corresponding branch in KEYS.PROPERTIES
    const propUpdates: Partial<Property> = {};
    if (updated.branchName) propUpdates.name = updated.branchName;
    if (updated.address) propUpdates.address = updated.address;
    if (updated.phone) propUpdates.phone = updated.phone;
    if (updated.promptpayNumber) propUpdates.promptpayNumber = updated.promptpayNumber;
    if (updated.promptpayName) propUpdates.promptpayName = updated.promptpayName;
    if (updated.electricRate !== undefined) propUpdates.electricRate = Number(updated.electricRate);
    if (updated.waterRate !== undefined) propUpdates.waterRate = Number(updated.waterRate);

    if (Object.keys(propUpdates).length > 0) {
      const allProps = await this.getAllProperties();
      const updatedProps = allProps.map((p) => (p.id === propId ? { ...p, ...propUpdates } : p));
      setLocal(KEYS.PROPERTIES, updatedProps);

      // Direct relational Supabase sync
      try {
        supabase
          .from("properties")
          .update({
            name: updated.branchName,
            address: updated.address,
            phone: updated.phone,
            promptpay_number: updated.promptpayNumber,
            promptpay_name: updated.promptpayName,
            electric_rate: updated.electricRate,
            water_rate: updated.waterRate,
          })
          .eq("id", toUuid(propId))
          .then(() => {});

        supabase
          .from("properties")
          .select("id")
          .eq("id", toUuid(propId))
          .maybeSingle()
          .then(({ data: propRow }: any) => {
            if (propRow?.id) {
              supabase
                .from("branch_settings")
                .upsert(
                  {
                    property_id: propRow.id,
                    branch_name: updated.branchName,
                    address: updated.address,
                    phone: updated.phone,
                    owner_name: updated.ownerName,
                    owner_phone: updated.ownerPhone,
                    tax_id: updated.taxId,
                    water_rate: updated.waterRate,
                    electric_rate: updated.electricRate,
                    use_min_water: Boolean(updated.useMinWater),
                    min_water_units: updated.minWaterUnits,
                    min_water_fee: updated.minWaterFee,
                    use_min_electric: Boolean(updated.useMinElectric),
                    min_electric_units: updated.minElectricUnits,
                    min_electric_fee: updated.minElectricFee,
                    common_fee: updated.commonFee,
                    internet_fee: updated.internetFee,
                    parking_fee: updated.parkingFee,
                    bill_cycle_day: updated.billCycleDay,
                    bill_due_day: updated.billDueDay,
                    late_fee_per_day: updated.lateFeePerDay,
                    bank_name: updated.bankName,
                    bank_account_number: updated.bankAccountNumber,
                    bank_account_name: updated.bankAccountName,
                    promptpay_number: updated.promptpayNumber,
                    promptpay_name: updated.promptpayName,
                    line_channel_access_token: updated.lineChannelAccessToken,
                    line_channel_secret: updated.lineChannelSecret,
                    contract_terms: updated.contractTerms,
                  },
                  { onConflict: "property_id" }
                )
                .then(({ error }: any) => {
                  if (error) console.warn("[Supabase Cloud] Relational branch_settings error:", error.message);
                });
            }
          });
      } catch (e: any) {
        console.warn("[Supabase Cloud] Relational sync skipped:", e?.message);
      }
    }

    // บันทึกว่าเปลี่ยนช่องไหน จากค่าอะไรเป็นค่าอะไร (กุญแจ/ลายเซ็นแสดงแค่ว่าเปลี่ยน)
    const changes = diffFields(current as any, updates as any, BRANCH_SETTING_LABELS, BRANCH_SECRET_FIELDS);
    if (changes.length > 0 && !skipLineShare) {
      await this.logActivity(
        "UPDATE",
        "SETTINGS",
        `แก้ไขตั้งค่าหอพักสาขา ${updated.branchName || propId}: ${changes.map((c) => c.field).join(", ")}`,
        propId,
        { changes, audit: true }
      );
    }
    return updated;
  },

  // -------------------------------------------------------------
  // 12. DATA RESET & SEEDING UTILITIES
  // -------------------------------------------------------------
  isLocalMode(): boolean {
    return IS_LOCAL_MODE;
  },

  async createStandardRooms(): Promise<Room[]> {
    const standardRooms = [...initialRooms];
    setLocal(KEYS.ROOMS, standardRooms);
    await this.logActivity("CREATE", "ROOM", "สร้างผังห้องมาตรฐาน 24 ห้อง");
    return standardRooms;
  },

  async clearAllData(): Promise<boolean> {
    const clearErrors: string[] = [];
    // บันทึกก่อนล้าง (audit_logs ไม่ถูกปุ่มนี้ลบ) — จะได้รู้ว่าใครกดรีเซ็ตระบบ เมื่อไร
    await writeAuditLog({
      propertyId: this.getActivePropertyId(),
      action: "RESET",
      entity: "SYSTEM",
      description:
        "กดปุ่ม \"รีเซ็ตระบบ\": ล้างห้อง ผู้เช่า สัญญา บิล สลิป มิเตอร์ แจ้งซ่อม รายจ่าย การจองรายวัน และประวัติการใช้งาน (activity_logs) ทั้งหมดในฐานนี้",
    });

    // 0) ลบสลิปโอนเงิน (payment_slips) ของทุกสาขาที่ผู้ใช้เห็น ผ่าน API ฝั่งเซิร์ฟเวอร์
    //    ต้องทำก่อน resetToCleanSlate (ใช้ session ใน localStorage) และก่อนลบ invoices (FK ผูกอยู่)
    try {
      const { requestPaymentSlips } = await import("@/lib/payment-slips-client");
      const branches = await this.getAllProperties();
      for (const b of branches) {
        try {
          await requestPaymentSlips(b.id, "clear");
        } catch (e: any) {
          clearErrors.push(`payment_slips (${b.id}): ${e?.message || e}`);
        }
      }
    } catch (e: any) {
      clearErrors.push(`payment_slips: ${e?.message || e}`);
    }

    this.resetToCleanSlate();
    const allKeysToReset = [
      KEYS.ROOMS,
      KEYS.TENANTS,
      KEYS.INVOICES,
      KEYS.CONTRACTS,
      KEYS.REPAIRS,
      KEYS.EXPENSES,
      KEYS.DAILY_BOOKINGS,
      KEYS.METER_READINGS,
      KEYS.PAYMENTS,
      KEYS.RECEIPTS,
      KEYS.BROADCASTS,
      KEYS.ACTIVITY_LOGS,
    ];

    const batchPayload: Record<string, any> = {};
    allKeysToReset.forEach((k) => {
      const normKey = k.replace(/^pakdee_(dev|test)_/, "");
      memoryDb[k] = [];
      memoryDb[normKey] = [];
      batchPayload[k] = [];
      batchPayload[normKey] = [];
    });

    await this.persistBatch(batchPayload);

    // Also clear all rows in separate Supabase relational tables in safe FK order
    try {
      // Unlink room_id on invoices first so rooms can be deleted without FK conflict
      await supabase
        .from("invoices")
        .update({ room_id: null })
        .neq("id", "00000000-0000-0000-0000-000000000000");

      const relationalTablesToClear = [
        "invoice_items",
        "invoices",
        "meter_readings",
        "repairs",
        "expenses",
        "daily_bookings",
        "contracts",
        "rooms",
        "tenants",
        "activity_logs",
      ];
      for (const table of relationalTablesToClear) {
        const { error } = await supabase
          .from(table)
          .delete()
          .neq("id", "00000000-0000-0000-0000-000000000000");
        // ตารางที่ไม่มีในฐานข้อมูล (เช่น daily_bookings) ข้ามได้ ส่วน error อื่นต้องแจ้ง ไม่เงียบ
        if (error && !["PGRST205", "42P01"].includes(String(error.code))) {
          clearErrors.push(`${table}: ${error.message}`);
        }
      }
    } catch (e: any) {
      clearErrors.push(`relational: ${e?.message || e}`);
    }

    if (clearErrors.length > 0) {
      console.error("[Supabase Relational] Clear all tables errors:", clearErrors);
      this.lastClearErrors = clearErrors;
      return false;
    }
    this.lastClearErrors = [];
    return true;
  },

  /** Errors from the last clearAllData() call (empty when everything was deleted) */
  lastClearErrors: [] as string[],

  resetToCleanSlate(): void {
    if (typeof window === "undefined") return;
    Object.values(KEYS).forEach((k) => {
      localStorage.removeItem(k);
      localStorage.removeItem(k.replace(/^pakdee_(dev|test)_/, ""));
    });
  },

  exportDatabaseToJson(): string {
    if (typeof window === "undefined") return "{}";
    const backup: Record<string, any> = {
      exportedAt: new Date().toISOString(),
      version: "1.0",
      data: {},
    };
    Object.entries(KEYS).forEach(([name, key]) => {
      backup.data[name] = getLocal(key, null);
    });
    return JSON.stringify(backup, null, 2);
  },

  importDatabaseFromJson(jsonStr: string): boolean {
    if (typeof window === "undefined") return false;
    try {
      const parsed = JSON.parse(jsonStr);
      const data = parsed.data || parsed;
      Object.entries(KEYS).forEach(([name, key]) => {
        if (data[name] !== undefined && data[name] !== null) {
          setLocal(key, data[name]);
        }
      });
      return true;
    } catch (e) {
      console.error("Import failed:", e);
      return false;
    }
  },
};
