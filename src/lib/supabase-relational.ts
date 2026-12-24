import { supabase } from "@/lib/supabase";
import { accountBranchIds, getSessionUser } from "@/lib/branch-ownership";
import { MAIN_DB_KEY, currentDbKey } from "@/lib/db-registry";
import { invoiceMonth, thaiDate } from "@/lib/invoice-dates";
import {
  tenantTypeOf,
  Property,
  Room,
  Tenant,
  Invoice,
  ContractItem,
  RepairItem,
  ExpenseItem,
  DailyBooking,
  BranchSettingsDetail,
  ActivityLogItem,
  RoomStatus,
  PlanType,
} from "@/types/dormitory";

const SHORT_ID_REGEX = /^[A-Z]\d{4}$/i;

const shortIdRegistry: Record<string, Map<string, string>> = {};
const shortIdCounters: Record<string, number> = {};

function detectPrefix(rawId: string, fallbackSeed: string): string {
  const combined = `${rawId} ${fallbackSeed}`.toLowerCase();
  if (combined.includes("-item-") || combined.startsWith("item-") || combined.startsWith("m")) return "M";
  if (combined.startsWith("settings-") || combined.includes("settings-")) return "S";
  if (combined.startsWith("bldg-") || combined.includes("bldg-")) return "B";
  if (combined.startsWith("prop-") || combined.includes("prop-")) return "P";
  if (combined.startsWith("tenant-") || combined.startsWith("t-") || combined.includes("tenant-")) return "T";
  if (combined.startsWith("room-") || combined.startsWith("r-") || combined.includes("room-")) return "R";
  if (combined.startsWith("contract-") || combined.startsWith("cnt-") || combined.includes("contract-")) return "C";
  if (combined.startsWith("inv-") || combined.includes("inv-")) return "I";
  if (combined.startsWith("mtr-") || combined.includes("mtr-")) return "W";
  if (combined.startsWith("repair-") || combined.startsWith("rep-") || combined.includes("repair-")) return "F";
  if (combined.startsWith("exp-") || combined.includes("exp-")) return "E";
  if (combined.startsWith("daily-") || combined.startsWith("b-auto-") || combined.includes("daily-")) return "D";
  if (combined.startsWith("usr-") || combined.startsWith("user-") || combined.includes("user-")) return "U";
  if (combined.startsWith("log-") || combined.includes("log-")) return "L";
  if (combined.startsWith("slip-") || combined.includes("slip-")) return "K";
  return "X";
}

function registerShortId(prefix: string, rawKey: string, shortId: string): string {
  const upPrefix = prefix.toUpperCase();
  const upShort = shortId.toUpperCase();
  if (!shortIdRegistry[upPrefix]) {
    shortIdRegistry[upPrefix] = new Map<string, string>();
  }
  shortIdRegistry[upPrefix].set(rawKey, upShort);
  const num = parseInt(upShort.slice(1), 10);
  if (!isNaN(num) && num > (shortIdCounters[upPrefix] || 0)) {
    shortIdCounters[upPrefix] = num;
  }
  return upShort;
}

/**
 * Converts any string ID (e.g. "prop-1", "room-101", "t-123")
 * into a clean 5-character short ID (1 letter prefix + 4 digits, e.g. "P0001", "R0001", "T0001").
 */
export function toUuid(rawId: string | undefined | null, fallbackSeed = "pakdee-default"): string {
  const str = String(rawId || "").trim();
  if (SHORT_ID_REGEX.test(str)) {
    const up = str.toUpperCase();
    return registerShortId(up[0], str.toLowerCase(), up);
  }

  const input = (str || fallbackSeed).trim();
  const lowerInput = input.toLowerCase();
  const prefix = detectPrefix(str, fallbackSeed);

  if (!shortIdRegistry[prefix]) {
    shortIdRegistry[prefix] = new Map<string, string>();
  }
  const existing = shortIdRegistry[prefix].get(lowerInput);
  if (existing) return existing;

  // Well-known deterministic mappings
  const propMatch = lowerInput.match(/^(?:bldg-|settings-)?prop-(\d{1,4})$/);
  if (propMatch) {
    const n = parseInt(propMatch[1], 10);
    if (n >= 1 && n <= 9999) {
      return registerShortId(prefix, lowerInput, `${prefix}${String(n).padStart(4, "0")}`);
    }
  }
  const shortPropMatch = lowerInput.match(/^(?:bldg-|settings-)p(\d{4})$/);
  if (shortPropMatch) {
    return registerShortId(prefix, lowerInput, `${prefix}${shortPropMatch[1]}`);
  }
  if (lowerInput === "bldg-a") {
    return registerShortId("B", lowerInput, "B0001");
  }
  if (lowerInput === "usr-owner-01") {
    return registerShortId("U", lowerInput, "U0001");
  }
  if (lowerInput === "usr-mgr-01") {
    return registerShortId("U", lowerInput, "U0002");
  }

  // Sequential 4-digit assignment (0001..9999)
  const nextNum = Math.min(9999, (shortIdCounters[prefix] || 0) + 1);
  shortIdCounters[prefix] = nextNum;
  const generated = `${prefix}${String(nextNum).padStart(4, "0")}`;
  return registerShortId(prefix, lowerInput, generated);
}

/**
 * Formats a date string into YYYY-MM-DD for PostgreSQL DATE columns.
 */
export function toPgDate(val: string | undefined | null, fallbackDate: string | null = null): string | null {
  if (!val) return fallbackDate;
  const trimmed = String(val).trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    let year = parseInt(isoMatch[1], 10);
    if (year > 2400) year -= 543;
    return `${year}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashMatch) {
    let year = parseInt(slashMatch[3], 10);
    if (year > 2400) year -= 543;
    const month = slashMatch[2].padStart(2, "0");
    const day = slashMatch[1].padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
  return fallbackDate;
}

/**
 * Formats a timestamp string into ISO 8601 for PostgreSQL TIMESTAMPTZ columns.
 */
export function toPgTimestamp(val: string | undefined | null, fallbackNow = false): string | null {
  if (!val) return fallbackNow ? new Date().toISOString() : null;
  const trimmed = String(val).trim();

  // (origin/main 2f42266) Handle ISO-like strings first (guard against Buddhist Era years > 2400)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?/);
  if (isoMatch) {
    let year = parseInt(isoMatch[1], 10);
    if (year > 2400) year -= 543;
    const h = isoMatch[4] || "00";
    const m = isoMatch[5] || "00";
    const s = isoMatch[6] || "00";
    const tz = isoMatch[7] || "+07:00";
    const parsed = new Date(`${year}-${isoMatch[2]}-${isoMatch[3]}T${h}:${m}:${s}${tz}`);
    if (!isNaN(parsed.getTime())) return parsed.toISOString();
  }

  // Handle Thai D/M/YYYY [HH:mm[:ss]] strings (avoid US M/D parsing and 2569 AD bug)
  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (slashMatch) {
    let year = parseInt(slashMatch[3], 10);
    if (year > 2400) year -= 543;
    const month = slashMatch[2].padStart(2, "0");
    const day = slashMatch[1].padStart(2, "0");
    const h = (slashMatch[4] || "00").padStart(2, "0");
    const m = (slashMatch[5] || "00").padStart(2, "0");
    const s = (slashMatch[6] || "00").padStart(2, "0");
    const parsed = new Date(`${year}-${month}-${day}T${h}:${m}:${s}+07:00`);
    if (!isNaN(parsed.getTime())) return parsed.toISOString();
  }

  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    if (d.getUTCFullYear() > 2400) {
      d.setUTCFullYear(d.getUTCFullYear() - 543);
    }
    return d.toISOString();
  }
  return fallbackNow ? new Date().toISOString() : null;
}

/** (origin/main 2f42266) "YYYY-MM" from a meter month value; converts Buddhist Era years. */
function normalizeMeterMonth(raw: any): string {
  const str = String(raw || "").trim();
  const match = str.match(/^(\d{4})-(\d{2})/);
  if (match) {
    let year = parseInt(match[1], 10);
    if (year > 2400) year -= 543;
    return `${year}-${match[2]}`;
  }
  return new Date().toISOString().slice(0, 7);
}

// Cache of columns that do not exist in the remote Supabase schema for each table (persisted across HMR)
const globalCacheKey = "__PAKDEE_MISSING_COLUMNS__";
const missingColumnsCache: Record<string, Set<string>> =
  (globalThis as any)[globalCacheKey] ||
  ((globalThis as any)[globalCacheKey] = {
    // All tenant columns (gender, age, tax_id, email, address, id_card_image_url, invoice_lang,
    // notes, updated_at) exist in the tenants table (checked 2026-11-12). They used to be
    // pre-marked as missing, so registration data never reached the database. safeUpsert
    // still strips any column that is really missing.
    tenants: new Set<string>(),
  });

/** true เมื่อ safeUpsert พบว่าตารางนี้ใน Supabase ยังไม่มีคอลัมน์นี้ (เช่น properties.owner_id ยังไม่ได้รัน SQL) */
export function isColumnMissing(table: string, column: string): boolean {
  return Boolean(missingColumnsCache[mcKey(table)]?.has(column));
}

/** แต่ละฐานอาจมีคอลัมน์ไม่ครบไม่เท่ากัน จึงจำแยกต่อฐาน (main ใช้ชื่อตารางเฉย ๆ เหมือนเดิม) */
function mcKey(table: string): string {
  const db = currentDbKey();
  return db === MAIN_DB_KEY ? table : `${db}:${table}`;
}

function stripMissingColumns(table: string, rows: Record<string, any>[]): Record<string, any>[] {
  const missing = missingColumnsCache[mcKey(table)];
  if (!missing || missing.size === 0) return rows;
  return rows.map((row) => {
    const copy: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) {
      if (!missing.has(k)) {
        copy[k] = v;
      }
    }
    return copy;
  });
}

/**
 * Schema-adaptive upsert that automatically strips any columns not present
 * in the target Supabase table and handles foreign-key / unique conflicts gracefully.
 */
export async function safeUpsert(
  table: string,
  rows: Record<string, any>[],
  onConflict = "id"
): Promise<boolean> {
  if (!rows || rows.length === 0) return true;
  if (!missingColumnsCache[mcKey(table)]) {
    missingColumnsCache[mcKey(table)] = new Set();
  }

  let currentConflict = onConflict;
  let currentRows = dedupeRows(stripMissingColumns(table, rows), onConflict);

  for (let attempt = 0; attempt < 12; attempt++) {
    const { error } = await supabase.from(table).upsert(currentRows, { onConflict: currentConflict });
    if (!error) return true;

    const msg = error.message || "";

    // 0. Same key twice in one batch ("ON CONFLICT DO UPDATE command cannot affect row a second time")
    if (msg.includes("cannot affect row a second time")) {
      currentRows = dedupeRows(currentRows, currentConflict);
      continue;
    }

    // 1. Missing column in PostgREST schema cache or PostgreSQL table
    const colMatch =
      msg.match(/Could not find the '([^']+)' column/i) ||
      msg.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
    if (colMatch && colMatch[1]) {
      const badCol = colMatch[1];
      missingColumnsCache[mcKey(table)].add(badCol);
      currentRows = stripMissingColumns(table, currentRows);
      continue;
    }

    // 2. ON CONFLICT target does not exist
    if (msg.includes("no unique or exclusion constraint") && currentConflict !== "id") {
      currentConflict = "id";
      continue;
    }

    // 3. Retry supported alternate unique keys
    if (msg.includes("duplicate key value violates unique constraint")) {
      if (table === "rooms" && currentConflict !== "property_id,room_number") {
        currentConflict = "property_id,room_number";
        continue;
      }
      // Bill/contract numbers are unique per branch only (both branches can have INV-202611-A1).
      // Falling back to the bare number used to overwrite the OTHER branch's row (2026-11-12 bug);
      // the per-branch keys come from docs/supabase_branch_isolation.sql.
      if (table === "contracts" && currentConflict !== "property_id,contract_number") {
        currentConflict = "property_id,contract_number";
        continue;
      }
      if (table === "invoices" && currentConflict !== "property_id,invoice_number") {
        currentConflict = "property_id,invoice_number";
        continue;
      }
      if (table === "branch_settings" && currentConflict !== "property_id") {
        currentConflict = "property_id";
        continue;
      }
    }

    // 4. Foreign Key constraint violation on nullable FK columns
    if (msg.includes("violates foreign key constraint")) {
      let fkFixed = false;
      const nullableFks = ["building_id", "current_tenant_id", "room_id", "tenant_id", "property_id"];
      for (const fkCol of nullableFks) {
        if (msg.includes(fkCol) && currentRows.some((r) => r[fkCol] !== null && r[fkCol] !== undefined)) {
          currentRows = currentRows.map((r) => ({ ...r, [fkCol]: null }));
          fkFixed = true;
          break;
        }
      }
      if (fkFixed) continue;
    }

    console.warn(`[Supabase Relational] Upsert ${table} failed:`, error.code, msg, error.details || "");
    return false;
  }
  console.warn(`[Supabase Relational] Upsert ${table} gave up after retries`);
  return false;
}

/**
 * Keeps one row per conflict key (the last one wins). Postgres rejects an upsert batch
 * that contains the same key twice, which fails the WHOLE batch with HTTP 400.
 */
function dedupeRows(rows: Record<string, any>[], conflict: string): Record<string, any>[] {
  const cols = conflict.split(",").map((c) => c.trim());
  const byKey = new Map<string, Record<string, any>>();
  const noKey: Record<string, any>[] = [];
  for (const r of rows) {
    if (cols.some((c) => r[c] === null || r[c] === undefined)) {
      noKey.push(r);
      continue;
    }
    byKey.set(cols.map((c) => String(r[c]).toLowerCase()).join("|"), r);
  }
  return [...byKey.values(), ...noKey];
}

/**
 * Deletes rows in `table` whose `id` is not in `keepIds` so deleted items in the app
 * are also removed from the corresponding Supabase relational table.
 */
// Tables whose rows belong to a branch (property) and must go when the branch is deleted.
// Order matters: children before parents (invoice_items/meter_readings cascade from invoices/rooms).
const BRANCH_CHILD_TABLES = [
  // payment_slips -> invoices is ON DELETE RESTRICT, so slips must go before their bills
  "payment_slips",
  "invoices",
  "contracts",
  "repairs",
  "expenses",
  // property_id on these three comes from docs/supabase_branch_isolation.sql (warn only if missing)
  "daily_bookings",
  "meter_readings",
  "rooms",
  "tenants",
  "branch_settings",
] as const;

/**
 * Permanently removes branches (properties) and every row that belongs to them.
 * Does not rely on the FK's ON DELETE rule, which on some databases is SET NULL and
 * would leave orphan rows (property_id = NULL) behind.
 */
export async function deletePropertiesCascade(propertyIds: string[]): Promise<void> {
  const ids = Array.from(new Set(propertyIds.filter(Boolean)));
  if (ids.length === 0) return;
  for (const table of BRANCH_CHILD_TABLES) {
    const { error } = await supabase.from(table).delete().in("property_id", ids);
    if (error) console.warn(`[Supabase Relational] Delete ${table} for branch failed:`, error.message);
  }
  const { error } = await supabase.from("properties").delete().in("id", ids);
  if (error) console.warn("[Supabase Relational] Delete properties failed:", error.message);
}

/**
 * Deletes rows that no longer exist locally.
 * Safety rules (2026-11-12 — bills/tenants of a new branch were disappearing):
 *  - Browser only. Server routes (LINE webhook, send-invoice, reminders) load their own copy of the
 *    data, which can be older than what the browser just saved; pruning from there deleted new rows.
 *  - Branch-scoped: when `scopePropertyIds` is given, only rows whose property_id is one of those
 *    branches can be deleted. Rows of other branches/accounts and rows without a branch are kept.
 */
export async function pruneOrphanRows(table: string, keepIds: string[], scopePropertyIds?: string[]): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    let existing: any[] | null = null;
    let scoped = false;
    if (scopePropertyIds) {
      const res = await supabase.from(table).select("id,property_id");
      if (!res.error) {
        existing = res.data || [];
        scoped = true;
      } else {
        // ตารางยังไม่มี property_id: แต่ละบัญชีโหลดเฉพาะข้อมูลของตัวเอง ถ้าลบแบบไม่จำกัดสาขา
        // จะลบข้อมูลของบัญชีอื่นทิ้ง → ข้ามการลบไปเลย (รัน docs/supabase_branch_isolation.sql ก่อน)
        return;
      }
    }
    if (!existing) {
      const { data, error } = await supabase.from(table).select("id");
      if (error) return;
      existing = data || [];
    }
    if (existing.length === 0) return;
    const keepSet = new Set(keepIds.map((id) => id.toLowerCase()));
    const scopeSet = new Set((scopePropertyIds || []).map((id) => id.toLowerCase()));
    let toDelete = existing
      .filter((row: any) => !scoped || scopeSet.has(String(row.property_id || "").toLowerCase()))
      .map((row: any) => String(row.id))
      .filter((id) => !keepSet.has(id.toLowerCase()));

    // Never delete a tenant that still has invoices: the FK is ON DELETE SET NULL, so the
    // bill (often still unpaid) would lose who owes it. Keep former tenants as history.
    if (table === "tenants" && toDelete.length > 0) {
      const { data: billed } = await supabase.from("invoices").select("tenant_id").in("tenant_id", toDelete);
      const billedSet = new Set((billed || []).map((r: any) => String(r.tenant_id).toLowerCase()));
      toDelete = toDelete.filter((id) => !billedSet.has(id.toLowerCase()));
    }

    if (table === "properties") {
      await deletePropertiesCascade(toDelete);
      return;
    }

    if (toDelete.length > 0) {
      if (table === "tenants") {
        await supabase.from("rooms").update({ current_tenant_id: null }).in("current_tenant_id", toDelete);
      }
      await supabase.from(table).delete().in("id", toDelete);
    }
  } catch {}
}

// ============================================================================
// INDIVIDUAL TABLE SYNC FUNCTIONS (WEB APP -> SUPABASE RELATIONAL TABLES)
// ============================================================================

export async function syncPropertiesToSupabase(properties: Property[]): Promise<void> {
  const rows = properties.map((p) => ({
    id: toUuid(p.id, `prop-${p.name}`),
    name: p.name || "",
    address: p.address || "",
    phone: p.phone || "",
    promptpay_number: p.promptpayNumber || "",
    promptpay_name: p.promptpayName || "",
    electric_rate: Number(p.electricRate ?? 8),
    water_rate: Number(p.waterRate ?? 18),
    // ไม่ส่ง plan จากเบราว์เซอร์: แพ็กเกจเปลี่ยนได้เฉพาะเซิร์ฟเวอร์ (ซื้อแพ็กเกจ / dev ตั้งให้ — src/lib/billing.ts)
    // เดิมส่งค่าจากแคชเครื่อง → แคชเก่าทับแพ็กเกจที่เพิ่งซื้อ / ลูกค้าแก้ localStorage เป็น ELITE เองได้
    // สาขาใหม่ได้ค่าเริ่มต้นของตาราง (docs/supabase_plan_default.sql = STARTER)
    // Which account owns this branch — keeps branches separate between accounts/devices
    owner_id: (p as any).ownerId || null,
    owner_phone: (p as any).ownerPhone || null,
    updated_at: new Date().toISOString(),
  }));

  await safeUpsert("properties", rows, "id");
  // (buildings table removed 2026-11-12 — rooms belong to a branch directly via rooms.property_id)
}

export async function syncBranchSettingsToSupabase(
  propertyId: string,
  settings: BranchSettingsDetail
): Promise<void> {
  if (!propertyId || !settings) return;
  const propUuid = toUuid(propertyId);
  const row = {
    id: toUuid(settings.id || `settings-${propertyId}`),
    property_id: propUuid,
    branch_name: settings.branchName || "",
    address: settings.address || "",
    phone: settings.phone || "",
    owner_name: settings.ownerName || "",
    owner_phone: settings.ownerPhone || "",
    tax_id: settings.taxId || "",
    water_rate: Number(settings.waterRate ?? 18),
    electric_rate: Number(settings.electricRate ?? 8),
    use_min_water: Boolean(settings.useMinWater),
    min_water_units: Number(settings.minWaterUnits ?? 5),
    min_water_fee: Number(settings.minWaterFee ?? 100),
    use_min_electric: Boolean(settings.useMinElectric),
    min_electric_units: Number(settings.minElectricUnits ?? 10),
    min_electric_fee: Number(settings.minElectricFee ?? 150),
    common_fee: Number(settings.commonFee ?? 300),
    internet_fee: Number(settings.internetFee ?? 0),
    parking_fee: Number(settings.parkingFee ?? 0),
    bill_cycle_day: Number(settings.billCycleDay ?? 25),
    bill_due_day: Number(settings.billDueDay ?? 5),
    late_fee_per_day: Number(settings.lateFeePerDay ?? 50),
    bank_name: settings.bankName || "",
    bank_account_number: settings.bankAccountNumber || "",
    bank_account_name: settings.bankAccountName || "",
    promptpay_number: settings.promptpayNumber || "",
    promptpay_name: settings.promptpayName || "",
    // LINE OA token/secret: ตั้งได้จากหน้า dev (/dev → /api/dev/line) เท่านั้น — หน้าเว็บลูกค้าไม่ส่งค่าเหล่านี้
    // (เดิมส่งทุกครั้งที่บันทึกตั้งค่า → ค่าที่ค้างในเครื่องลูกค้าเขียนทับค่าที่ dev เพิ่งตั้ง)
    signature_url: settings.signatureUrl || "",
    stamp_url: settings.stampUrl || "",
    contract_terms: settings.contractTerms || "",
    // JSONB column (docs/supabase_branch_notification_settings.sql); stripped by safeUpsert if missing
    notification_settings: settings.notificationSettings ?? null,
    // JSONB (docs/supabase_branch_room_types.sql): ประเภทห้อง + ราคา — เดิมเก็บแค่ในเบราว์เซอร์
    // รีเฟรชแล้วราคากลับเป็นค่าเริ่มต้น; ถ้ายังไม่ได้รัน SQL safeUpsert จะตัดคอลัมน์นี้ทิ้งเอง
    room_types: Array.isArray(settings.roomTypes) && settings.roomTypes.length > 0 ? settings.roomTypes : null,
    // docs/supabase_branch_rental_mode.sql — ยังไม่รัน SQL = safeUpsert ตัดทิ้ง (เก็บในเครื่องไปก่อน)
    rental_mode: settings.rentalMode || "both",
    // รูปสาขา (data URL ย่อเหลือด้านยาวสุด 512px ตอนอัปโหลด) — docs/supabase_branch_image.sql · ยังไม่รัน SQL = safeUpsert ตัดทิ้ง
    // เดิมไม่ได้ส่งเลย → รูปอยู่แค่ในเบราว์เซอร์ รีเฟรช (โหลดใหม่จากฐาน) แล้วรูปหาย
    image_url: settings.imageUrl || "",
    // ข้อสัญญาที่ล็อกไว้ (JSONB — docs/supabase_branch_contract_clauses.sql) · ยังไม่รัน SQL = safeUpsert ตัดทิ้ง
    contract_clauses: Array.isArray(settings.contractClauses) && settings.contractClauses.length > 0 ? settings.contractClauses : null,
    lease_conditions: settings.leaseConditions && typeof settings.leaseConditions === "object" ? settings.leaseConditions : null,
    updated_at: new Date().toISOString(),
  };

  await safeUpsert("branch_settings", [row], "property_id");
}

/**
 * Merges explicit tenants from KEYS.TENANTS with any active currentTenant on rooms
 * and active contracts so no tenant is ever missing from `public.tenants`.
 */
export function collectUnifiedTenants(
  rawTenants: Tenant[],
  rawRooms: Room[] = [],
  rawContracts: ContractItem[] = []
): Tenant[] {
  const byKey = new Map<string, Tenant>();

  // One row per tenant id. Two registry entries with the same name are two different people
  // (e.g. a daily guest and a monthly tenant, or two guests called "พีบี"): they used to be
  // merged here, and the merged-away row was then deleted from Supabase by pruneOrphanRows.
  for (const t of rawTenants || []) {
    if (!t || !t.fullName) continue;
    const id = toUuid(t.id || `tenant-${t.fullName}-${t.phone}`);
    const prev = byKey.get(id);
    byKey.set(id, { ...(prev || {}), ...t, id, tenantType: tenantTypeOf(t.tenantType ? t : prev || t) });
  }

  for (const r of rawRooms || []) {
    if (r?.currentTenant?.fullName) {
      const ct = r.currentTenant;
      const uuid = toUuid(ct.id || `tenant-${r.propertyId || "prop-1"}-${r.roomNumber}-${ct.fullName}`);
      const roomBranch = ct.propertyId || r.propertyId || "prop-1";
      // By id. Older room copies may carry a temporary id: then the same name counts only within
      // the same branch AND the same room (never phone, never another room's tenant).
      const existing = byKey.get(uuid) || Array.from(byKey.values()).find(
        (x) =>
          x.fullName.trim() === ct.fullName.trim() &&
          (x.propertyId || "prop-1") === roomBranch &&
          (x.roomId === r.id || x.roomNumber === r.roomNumber)
      );
      if (existing) {
        byKey.set(toUuid(existing.id), {
          ...existing,
          ...ct,
          id: toUuid(existing.id),
          // The registry entry decides monthly/daily; a room copy never changes it.
          tenantType: tenantTypeOf(existing.tenantType ? existing : ct),
          idCard:
            ct.idCard && ct.idCard !== "-"
              ? ct.idCard
              : existing.idCard && existing.idCard !== "-"
              ? existing.idCard
              : ct.idCard || "-",
          lineId: ct.lineId || ct.lineUserId || existing.lineId || existing.lineUserId,
          lineUserId: ct.lineUserId || existing.lineUserId,
          emergencyContact: ct.emergencyContact || existing.emergencyContact,
          vehiclePlate: ct.vehiclePlate || existing.vehiclePlate,
          propertyId: ct.propertyId || r.propertyId || existing.propertyId || "prop-1",
          roomId: r.id,
          roomNumber: r.roomNumber,
        });
      } else {
        byKey.set(uuid, {
          ...ct,
          id: uuid,
          tenantType: ct.tenantType || (r.status === "daily" ? "daily" : tenantTypeOf(ct)),
          propertyId: ct.propertyId || r.propertyId || "prop-1",
          roomId: r.id,
          roomNumber: r.roomNumber,
        });
      }
    }
  }

  for (const c of rawContracts || []) {
    if (c && c.tenantName && c.status !== "terminated" && c.status !== "expired") {
      // Contract → tenant by tenant_id. Legacy contracts without one: a monthly tenant with the
      // same name in the same branch (daily guests are never a contract's tenant).
      const alreadyExists = c.tenantId
        ? byKey.has(toUuid(c.tenantId))
        : Array.from(byKey.values()).some(
            (x) =>
              x.fullName.trim() === c.tenantName.trim() &&
              (x.propertyId || "prop-1") === (c.propertyId || "prop-1") &&
              tenantTypeOf(x) === "monthly"
          );
      if (!alreadyExists) {
        const uuid = c.tenantId
          ? toUuid(c.tenantId)
          : toUuid(`tenant-contract-${c.propertyId || "prop-1"}-${c.roomNumber}-${c.tenantName}`);
        byKey.set(uuid, {
          id: uuid,
          tenantType: "monthly",
          propertyId: c.propertyId || "prop-1",
          roomNumber: c.roomNumber,
          fullName: c.tenantName,
          phone: c.tenantPhone || "-",
          idCard: "-",
          depositAmount: c.depositAmount,
          hasTv: c.hasTv,
          tvRentalFee: c.tvRentalFee,
          hasFridge: c.hasFridge,
          fridgeRentalFee: c.fridgeRentalFee,
          hasCommonFee: c.hasCommonFee,
          commonFee: c.commonFee,
          hasWifi: c.hasWifi,
          wifiFee: c.wifiFee,
          hasParking: c.hasParking,
          parkingFee: c.parkingFee,
          additionalFees: c.additionalFees,
        });
      }
    }
  }

  return Array.from(byKey.values());
}

export async function syncTenantsToSupabase(
  tenants: Tenant[],
  rooms: Room[] = [],
  contracts: ContractItem[] = []
): Promise<void> {
  const unified = collectUnifiedTenants(tenants, rooms, contracts);
  const rows = unified.map((t) => ({
    id: toUuid(t.id, `tenant-${t.fullName}-${t.phone}`),
    // Branch of this tenant (docs/supabase_branch_isolation.sql; stripped by safeUpsert if missing).
    // Placeholder "prop-1" is not a real branch, so it is not sent.
    ...(t.propertyId && t.propertyId !== "prop-1" ? { property_id: toUuid(t.propertyId) } : {}),
    // monthly / daily (docs/supabase_tenant_links.sql; stripped by safeUpsert if missing)
    tenant_type: tenantTypeOf(t),
    full_name: t.fullName || "ไม่ระบุชื่อ",
    phone: t.phone || "-",
    id_card: (t.idCard || "").slice(0, 20),
    gender: (t.gender || "MALE").slice(0, 10),
    age: Number(t.age || 25),
    line_id: t.lineId || t.lineUserId || "",
    // LINE display name only — never the LINE user ID (that lives in line_id)
    Line_Acc: t.Line_Acc || t.lineAcc || t.lineDisplayName || null,
    tax_id: t.taxId || "",
    email: t.email || "",
    address: t.address || "",
    emergency_contact: t.emergencyContact || "",
    vehicle_plate: t.vehiclePlate || "",
    id_card_image_url: t.idCardImageUrl || "",
    invoice_lang: (t.invoiceLang || "TH").slice(0, 10),
    // วันย้ายเข้า/ออก (docs/supabase_tenant_move_dates.sql; stripped by safeUpsert if missing) — ส่งเมื่อรู้ค่าเท่านั้น
    ...(t.moveInDate ? { move_in_date: String(t.moveInDate).slice(0, 10) } : {}),
    ...(t.moveOutDate ? { move_out_date: String(t.moveOutDate).slice(0, 10) } : {}),
    notes: t.notes || (t.roomNumber ? `ห้อง ${t.roomNumber}` : ""),
    updated_at: new Date().toISOString(),
  }));

  await safeUpsert("tenants", rows, "id");
  // Pruning is done once by syncKeyToRelationalTable("tenants") (branch-scoped). It used to run
  // here as well, i.e. on every rooms sync too, unscoped.
}

export async function syncRoomsToSupabase(
  rooms: Room[],
  tenants: Tenant[] = [],
  contracts: ContractItem[] = []
): Promise<void> {
  // (buildings table removed 2026-11-12 — no building rows / building_id any more)

  // 2. Ensure tenants referenced by rooms exist in public.tenants first
  const unifiedTenants = collectUnifiedTenants(tenants, rooms, contracts);
  if (unifiedTenants.length > 0) {
    await syncTenantsToSupabase(tenants, rooms, contracts);
  }

  // 3. Map rooms to public.rooms schema
  const rows = rooms.map((r) => {
    const propId = r.propertyId || "prop-1";
    let tenantUuid: string | null = null;
    if (r.currentTenant?.fullName) {
      const matched = unifiedTenants.find(
        (t) =>
          (r.currentTenant?.id && toUuid(t.id) === toUuid(r.currentTenant.id)) ||
          t.fullName.trim() === r.currentTenant?.fullName.trim()
      );
      tenantUuid = matched
        ? toUuid(matched.id)
        : toUuid(r.currentTenant.id || `tenant-${propId}-${r.roomNumber}-${r.currentTenant.fullName}`);
    }

    return {
      id: toUuid(r.id, `room-${propId}-${r.roomNumber}`),
      property_id: toUuid(propId),
      room_number: String(r.roomNumber),
      floor: Number(r.floor || 1),
      type: (r.type || "Standard").slice(0, 50),
      monthly_rate: Number(r.monthlyRate || 0),
      daily_rate: Number(r.dailyRate || 0),
      rental_type: r.rentalType === "monthly" || r.rentalType === "daily" ? r.rentalType : null,
      status: (r.status || "vacant").slice(0, 30),
      current_electric_meter: Number(r.currentElectricMeter || 0),
      current_water_meter: Number(r.currentWaterMeter || 0),
      current_tenant_id: tenantUuid,
      lease_end_date: toPgDate(r.leaseEndDate, null),
      updated_at: new Date().toISOString(),
    };
  });

  await safeUpsert("rooms", rows, "id");
}

export async function syncContractsToSupabase(
  contracts: ContractItem[],
  rooms: Room[] = [],
  tenants: Tenant[] = []
): Promise<void> {
  // Ensure any tenant named in contracts is synced to public.tenants
  if (contracts.length > 0) {
    await syncTenantsToSupabase(tenants, rooms, contracts);
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const nextYearStr = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);

  const rows = contracts.map((c) => {
    const propId = c.propertyId || "prop-1";
    const matchedRoom = rooms.find(
      (r) => (r.propertyId || "prop-1") === propId && r.roomNumber === c.roomNumber
    );
    const roomUuid = matchedRoom ? toUuid(matchedRoom.id) : null;

    return {
      id: toUuid(c.id, `contract-${c.contractNumber}`),
      property_id: toUuid(propId),
      contract_number: c.contractNumber || `CT-${c.roomNumber}-${Date.now()}`,
      room_id: roomUuid,
      // ผู้เช่าของสัญญา (docs/supabase_tenant_links.sql; stripped by safeUpsert if missing)
      ...(c.tenantId ? { tenant_id: toUuid(c.tenantId) } : {}),
      room_number: String(c.roomNumber || ""),
      tenant_name: c.tenantName || "ไม่ระบุชื่อ",
      tenant_phone: c.tenantPhone || "-",
      start_date: toPgDate(c.startDate, todayStr)!,
      end_date: toPgDate(c.endDate, nextYearStr)!,
      monthly_rent: Number(c.monthlyRent || 0),
      deposit_amount: Number(c.depositAmount || 0),
      advance_rent: Number(c.advanceRent || 0),
      status: (c.status || "active").slice(0, 30),
      terms_text: c.terms || (c.clauses ? JSON.stringify(c.clauses) : ""),
      signed_at: toPgTimestamp(c.signedAt, false),
      // Signatures (docs/supabase_contract_signing.sql). Only sent when present so a device
      // without the signature in memory never erases one saved by another device / the tenant.
      ...(c.signatureUrl ? { tenant_signature_url: c.signatureUrl } : {}),
      ...(c.landlordSignatureUrl ? { landlord_signature_url: c.landlordSignatureUrl } : {}),
      // Contract revisions + fee details (docs/supabase_contract_revisions.sql; stripped by safeUpsert if missing)
      revision: Number(c.revision || 0),
      root_contract_number: c.rootContractNumber || null,
      previous_contract_number: c.previousContractNumber || null,
      ...(c.supersededBy ? { superseded_by: c.supersededBy } : {}),
      contract_details: {
        hasTv: c.hasTv,
        tvRentalFee: c.tvRentalFee,
        hasFridge: c.hasFridge,
        fridgeRentalFee: c.fridgeRentalFee,
        hasCommonFee: c.hasCommonFee,
        commonFee: c.commonFee,
        hasWifi: c.hasWifi,
        wifiFee: c.wifiFee,
        hasParking: c.hasParking,
        parkingFee: c.parkingFee,
        additionalFees: c.additionalFees,
        paymentDueDay: c.paymentDueDay,
        lateFeePerDay: c.lateFeePerDay,
        electricalEquipmentFee: c.electricalEquipmentFee,
        furnitureFee: c.furnitureFee,
        isContinuous: c.isContinuous,
        noticeDays: c.noticeDays,
        depositRefundDays: c.depositRefundDays,
        overdueGraceDays: c.overdueGraceDays,
        allowPets: c.allowPets,
        noSmoking: c.noSmoking,
        additionalRules: c.additionalRules,
        movedOutAt: c.movedOutAt,
      },
    };
  });

  await safeUpsert("contracts", rows, "id");
}

/** หน้าเว็บฟัง event นี้เพื่อเด้งเตือน (src/app/page.tsx) */
export const INVOICE_SAVE_PROBLEM_EVENT = "pakdee_invoice_save_problem";

function reportInvoiceProblem(message: string): void {
  console.warn("[Supabase Relational] Invoice problem:", message);
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(INVOICE_SAVE_PROBLEM_EVENT, { detail: { message } }));
}

const INVOICE_SAVE_FAILED_MESSAGE =
  "บันทึกบิลลงฐานข้อมูลไม่สำเร็จ บิลล่าสุดอาจยังไม่ถูกเก็บ กรุณาเช็กอินเทอร์เน็ต อย่าเพิ่งรีเฟรชหน้า แล้วลองบันทึกอีกครั้ง";

/** รหัสรายการในบิล = รหัสบิล + ลำดับ (I0002-1, I0002-2) จึงไม่ชนกับบิลอื่น (PK-26) */
function invoiceItemId(invoiceId: string, index: number): string {
  return `${invoiceId}-${index + 1}`;
}

/** ลำดับของรายการจากรหัสแบบใหม่ หรือ 0 ถ้าเป็นรหัสเก่า (M0001) */
function invoiceItemOrder(itemId: unknown, invoiceId: string): number {
  const id = String(itemId || "").toLowerCase();
  const prefix = `${invoiceId.toLowerCase()}-`;
  return id.startsWith(prefix) ? Number(id.slice(prefix.length)) || 0 : 0;
}

// บิลที่เตือนว่ายอดไม่ตรงไปแล้ว (เตือนครั้งเดียวต่อยอดเดิม ไม่เด้งซ้ำทุกครั้งที่บันทึก)
const warnedInvoiceTotals = new Set<string>();

function warnInvoiceTotalMismatch(invoices: Invoice[]): void {
  const lines: string[] = [];
  for (const inv of invoices) {
    const total = Number(inv.totalAmount) || 0;
    const sum = (inv.items || []).reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
    if (Math.abs(total - sum) < 0.01) continue;
    const key = `${currentDbKey()}|${inv.id}|${total}|${sum}`;
    if (warnedInvoiceTotals.has(key)) continue;
    warnedInvoiceTotals.add(key);
    lines.push(`${inv.invoiceNumber} (ยอดบิล ฿${total.toLocaleString()} แต่รายการรวม ฿${sum.toLocaleString()})`);
  }
  if (lines.length === 0) return;
  const more = lines.length > 3 ? ` และอีก ${lines.length - 3} ใบ` : "";
  reportInvoiceProblem(`ยอดบิลไม่ตรงกับรายการในบิล: ${lines.slice(0, 3).join(", ")}${more} กรุณาตรวจบิลก่อนส่งให้ผู้เช่า`);
}

/**
 * ลบรายการเก่าที่ไม่อยู่ในบิลแล้ว (คำนวณบิลใหม่แล้วรายการน้อยลง / รหัสเก่าแบบ M0001)
 * - เฉพาะเบราว์เซอร์ เหมือน pruneOrphanRows: ฝั่งเซิร์ฟเวอร์อาจถือข้อมูลเก่ากว่า
 * - keepByInvoice มีเฉพาะบิลที่มีรายการ: บิลที่รายการว่างอาจแค่โหลดมาไม่ครบ ห้ามลบ
 */
async function deleteStaleInvoiceItems(keepByInvoice: Map<string, Set<string>>): Promise<boolean> {
  if (typeof window === "undefined") return true;
  const invoiceIds = Array.from(keepByInvoice.keys());
  const chunks: string[][] = [];
  for (let i = 0; i < invoiceIds.length; i += 100) chunks.push(invoiceIds.slice(i, i + 100));

  const results = await Promise.all(
    chunks.map((ids) =>
      selectAllRows((from, to) =>
        supabase.from("invoice_items").select("id,invoice_id").in("invoice_id", ids).order("id").range(from, to)
      )
    )
  );
  if (results.some((r) => r.error)) return false;

  const stale = results
    .flatMap((r) => r.data || [])
    .filter((row: any) => {
      const keep = keepByInvoice.get(String(row.invoice_id));
      return keep !== undefined && !keep.has(String(row.id));
    })
    .map((row: any) => String(row.id));
  for (let i = 0; i < stale.length; i += 100) {
    const { error } = await supabase.from("invoice_items").delete().in("id", stale.slice(i, i + 100));
    if (error) return false;
  }
  return true;
}

/**
 * @param scopePropertyIds สาขาของบัญชีนี้ — ลบรายการเก่าและเตือนเฉพาะบิลของสาขาเหล่านี้ (ไม่ส่ง = ไม่ลบ ไม่เตือน)
 */
export async function syncInvoicesToSupabase(
  invoices: Invoice[],
  rooms: Room[] = [],
  tenants: Tenant[] = [],
  scopePropertyIds?: string[]
): Promise<void> {
  const scopeSet = new Set((scopePropertyIds || []).map((id) => id.toLowerCase()));
  const inScope = (inv: Invoice) => scopeSet.has(toUuid(inv.propertyId || "prop-1").toLowerCase());
  const keepByInvoice = new Map<string, Set<string>>();
  const todayStr = new Date().toISOString().slice(0, 10);
  const unifiedTenants = collectUnifiedTenants(tenants, rooms);

  const invoiceRows: Record<string, any>[] = [];
  const itemRows: Record<string, any>[] = [];

  for (const inv of invoices) {
    const propId = inv.propertyId || "prop-1";
    const invUuid = toUuid(inv.id, `inv-${inv.invoiceNumber}`);
    const matchedRoom = rooms.find(
      (r) => (r.propertyId || "prop-1") === propId && r.roomNumber === inv.roomNumber
    );
    // Resolve the invoice's tenant, most reliable first:
    // 1) stored tenantId  2) same name (prefer same room)  3) the room's current tenant
    // Daily bills are named "<guest> (รายวัน)"; compare without that suffix so they link to the guest
    const invName = (inv.tenantName || "").replace(/\s*\(รายวัน\)\s*$/, "").trim();
    const sameName = (t: Tenant) => Boolean(invName) && t.fullName.trim() === invName;
    const roomTenant = matchedRoom?.currentTenant;
    const matchedTenant =
      (inv.tenantId ? unifiedTenants.find((t) => toUuid(t.id) === toUuid(inv.tenantId)) : undefined) ||
      unifiedTenants.find((t) => sameName(t) && t.roomNumber === inv.roomNumber) ||
      unifiedTenants.find(sameName) ||
      (roomTenant
        ? unifiedTenants.find(
            (t) =>
              (roomTenant.id && toUuid(t.id) === toUuid(roomTenant.id)) ||
              (roomTenant.fullName && t.fullName.trim() === roomTenant.fullName.trim())
          )
        : undefined);

    const billingMonth = invoiceMonth(inv) || todayStr.slice(0, 7);

    invoiceRows.push({
      id: invUuid,
      property_id: toUuid(propId),
      invoice_number: inv.invoiceNumber || `INV-${inv.roomNumber}-${Date.now()}`,
      room_id: matchedRoom ? toUuid(matchedRoom.id) : null,
      tenant_id: matchedTenant ? toUuid(matchedTenant.id) : null,
      // Name/phone as written on the bill, kept even if the tenant record is later removed
      tenant_name: inv.tenantName || null,
      tenant_phone: inv.tenantPhone || null,
      billing_month: billingMonth,
      due_date: toPgDate(inv.dueDate, todayStr)!,
      total_amount: Number(inv.totalAmount || 0),
      status: (inv.status || "unpaid").slice(0, 30),
      slip_url: inv.slipUrl || "",
      paid_at: toPgTimestamp(inv.paidAt, inv.status === "paid"),
      // Payment method + slip details for the receipt (docs/supabase_invoice_payment_method.sql;
      // stripped by safeUpsert if missing). Only sent when known so nothing is erased.
      ...(inv.paymentMethod ? { payment_method: inv.paymentMethod } : {}),
      // สถานะส่ง LINE (docs/supabase_invoice_line_status.sql; safeUpsert ตัดทิ้งถ้ายังไม่รัน SQL)
      ...(inv.lineDeliveryStatus ? { line_delivery_status: inv.lineDeliveryStatus } : {}),
      ...(inv.lineSentAt ? { line_sent_at: inv.lineSentAt } : {}),
      ...(inv.lineDeliveryStatus ? { line_delivery_error: inv.lineDeliveryError || null } : {}),
      ...(inv.slipTransRef ? { slip_trans_ref: inv.slipTransRef } : {}),
      ...(inv.slipBank ? { slip_bank: inv.slipBank } : {}),
    });

    if (inv.items?.length && inScope(inv)) {
      keepByInvoice.set(invUuid, new Set(inv.items.map((_, idx) => invoiceItemId(invUuid, idx))));
    }
    (inv.items || []).forEach((item, idx) => {
      itemRows.push({
        // ไม่ใช้ item.id เดิม: รหัสเก่า (M0001) ออกจากตัวนับในเบราว์เซอร์และซ้ำกับบิลอื่นได้ (PK-26)
        id: invoiceItemId(invUuid, idx),
        invoice_id: invUuid,
        name: item.name || "รายการค่าใช้จ่าย",
        units: item.units !== undefined ? Number(item.units) : null,
        rate: item.rate !== undefined ? Number(item.rate) : null,
        amount: Number(item.amount || 0),
        meter_prev: item.meterPrev !== undefined ? Number(item.meterPrev) : null,
        meter_curr: item.meterCurr !== undefined ? Number(item.meterCurr) : null,
      });
    });
  }

  // ลบรายการเก่าได้ก็ต่อเมื่อรายการใหม่บันทึกสำเร็จแล้วเท่านั้น
  const saved =
    (await safeUpsert("invoices", invoiceRows, "id")) &&
    (await safeUpsert("invoice_items", itemRows, "id")) &&
    (await deleteStaleInvoiceItems(keepByInvoice));
  if (!saved) reportInvoiceProblem(INVOICE_SAVE_FAILED_MESSAGE);
  warnInvoiceTotalMismatch(invoices.filter(inScope));
}

export async function syncMeterReadingsToSupabase(
  readings: any[],
  rooms: Room[] = []
): Promise<void> {
  const rows = (readings || []).map((m, idx) => {
    const propId = m.property_id || "prop-1";
    const matchedRoom = rooms.find(
      (r) =>
        r.id === m.room_id ||
        toUuid(r.id) === toUuid(m.room_id) ||
        ((r.propertyId || "prop-1") === propId && r.roomNumber === m.room_number)
    );
    const roomUuid = matchedRoom ? toUuid(matchedRoom.id) : toUuid(m.room_id || `room-${m.room_number}`);
    const monthStr = normalizeMeterMonth(m.reading_month ?? m.billing_month).slice(0, 10);
    const elecPrev = Number(m.electric_prev || 0);
    const elecCurr = Number(m.electric_curr || 0);
    const elecUnits = Number(m.electric_units ?? Math.max(0, elecCurr - elecPrev)) || Math.max(0, elecCurr - elecPrev);
    const waterPrev = Number(m.water_prev || 0);
    const waterCurr = Number(m.water_curr || 0);
    const waterUnits = Number(m.water_units ?? Math.max(0, waterCurr - waterPrev)) || Math.max(0, waterCurr - waterPrev);

    return {
      id: toUuid(m.id || `mtr-${roomUuid}-${monthStr}-${idx}`),
      room_id: roomUuid,
      // Branch (docs/supabase_branch_isolation.sql; stripped by safeUpsert if missing)
      ...((matchedRoom?.propertyId || m.property_id) && (matchedRoom?.propertyId || m.property_id) !== "prop-1"
        ? { property_id: toUuid(matchedRoom?.propertyId || m.property_id) }
        : {}),
      // Include both schemas; safeUpsert automatically strips whichever column does not exist.
      reading_month: monthStr,
      billing_month: monthStr,
      electric_prev: elecPrev,
      electric_curr: elecCurr,
      electric_units: elecUnits,
      water_prev: waterPrev,
      water_curr: waterCurr,
      water_units: waterUnits,
      recorded_at: toPgTimestamp(m.recorded_at, true)!,
      // ย้อนกลับแล้ว (docs/supabase_meter_void.sql; ไม่มีคอลัมน์ = safeUpsert ตัดทิ้ง) — ส่งเฉพาะแถวที่ถูกยกเลิก
      // ไม่ส่ง null ทับ: กันเครื่องที่ยังไม่รู้ว่าถูกยกเลิก ไปล้างเครื่องหมายในฐาน
      ...(m.voided_at ? { voided_at: toPgTimestamp(m.voided_at, true), voided_by: m.voided_by || null } : {}),
    };
  });

  // แยกส่ง: ถ้าส่งรวมกัน supabase-js จะเติม voided_at = null ให้แถวที่ไม่มีคีย์ → ล้างเครื่องหมายยกเลิกที่เครื่องอื่นทำไว้
  const normal = rows.filter((r: any) => !("voided_at" in r));
  const voided = rows.filter((r: any) => "voided_at" in r);
  await safeUpsert("meter_readings", normal, "id");
  if (voided.length > 0) await safeUpsert("meter_readings", voided, "id");
}

export async function syncRepairsToSupabase(repairs: RepairItem[]): Promise<void> {
  const rows = (repairs || []).map((r) => ({
    id: toUuid(r.id, `repair-${r.roomNumber}-${r.title}`),
    property_id: toUuid(r.propertyId || "prop-1"),
    room_number: String(r.roomNumber || ""),
    tenant_name: r.tenantName || "",
    category: (r.category || "other").slice(0, 50),
    title: r.title || "แจ้งซ่อม",
    description: r.description || "",
    status: (r.status || "pending").slice(0, 30),
    technician_name: r.technicianName || "",
    cost: Number(r.cost || 0),
    reported_at: toPgTimestamp(r.reportedAt, true)!,
    completed_at: toPgTimestamp(r.completedAt, r.status === "completed"),
    // รูปแจ้งซ่อม (docs/supabase_repair_photos.sql; stripped by safeUpsert if missing) — ส่งเมื่อมีรูปเท่านั้น
    ...(r.photos && r.photos.length ? { photos: r.photos } : {}),
    // ใบงานช่าง (docs/supabase_repair_work_order.sql; stripped by safeUpsert if missing)
    priority: (r.priority || "normal").slice(0, 20),
    tenant_phone: r.tenantPhone || "",
    technician_phone: r.technicianPhone || "",
    appointment_at: r.appointmentAt || "",
    work_notes: r.workNotes || "",
  }));

  await safeUpsert("repairs", rows, "id");
}

export async function syncExpensesToSupabase(expenses: ExpenseItem[]): Promise<void> {
  const todayStr = new Date().toISOString().slice(0, 10);
  const rows = (expenses || []).map((e) => ({
    id: toUuid(e.id, `exp-${e.title}-${e.date}`),
    property_id: toUuid(e.propertyId || "prop-1"),
    title: e.title || "รายจ่าย",
    category: (e.category || "other").slice(0, 50),
    amount: Number(e.amount || 0),
    expense_date: toPgDate(e.date, todayStr)!,
    notes: e.notes || (e.paidTo ? `จ่ายให้: ${e.paidTo}` : ""),
  }));

  await safeUpsert("expenses", rows, "id");
}

export async function syncDailyBookingsToSupabase(
  bookings: DailyBooking[],
  tenants: Tenant[] = [],
  rooms: Room[] = [],
  contracts: ContractItem[] = []
): Promise<void> {
  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  // The guest's tenant row must exist before daily_bookings.tenant_id can point to it.
  // Only send tenant_id for tenants we know, so one unknown id does not make the FK
  // fallback in safeUpsert clear tenant_id on every booking in the batch.
  const known = new Set(collectUnifiedTenants(tenants, rooms, contracts).map((t) => toUuid(t.id)));
  if ((bookings || []).some((b) => b.tenantId && known.has(toUuid(b.tenantId)))) {
    await syncTenantsToSupabase(tenants, rooms, contracts);
  }

  const rows = (bookings || []).map((b) => ({
    id: toUuid(b.id, `daily-${b.roomNumber}-${b.checkInDate}`),
    // Branch (docs/supabase_branch_isolation.sql; stripped by safeUpsert if missing)
    ...(b.propertyId && b.propertyId !== "prop-1" ? { property_id: toUuid(b.propertyId) } : {}),
    // Guest in the tenant registry + ID card / plate / room deposit (docs/supabase_tenant_links.sql)
    ...(b.tenantId && known.has(toUuid(b.tenantId)) ? { tenant_id: toUuid(b.tenantId) } : {}),
    id_card: (b.idCard || "").slice(0, 20),
    vehicle_plate: b.vehiclePlate || "",
    room_deposit: Number(b.roomDeposit || 0),
    room_number: String(b.roomNumber || ""),
    guest_name: b.guestName || "ไม่ระบุชื่อ",
    guest_phone: b.guestPhone || "-",
    check_in_date: toPgDate(b.checkInDate, todayStr)!,
    check_in_time: (b.checkInTime || "14:00").slice(0, 10),
    check_out_date: toPgDate(b.checkOutDate, tomorrowStr)!,
    check_out_time: (b.checkOutTime || "12:00").slice(0, 10),
    nights: Number(b.nights || 1),
    daily_rate: Number(b.dailyRate || 0),
    total_room_price: Number(b.totalRoomPrice || 0),
    key_deposit: Number(b.keyDeposit ?? 0),
    // เก็บเงินรายวัน 3 ช่วง (docs/supabase_daily_payments.sql — ไม่มีคอลัมน์ = safeUpsert ตัดออก ข้อมูลอยู่ในเครื่อง)
    booking_fee: Number(b.bookingFee || 0),
    booking_fee_paid_at: b.bookingFeePaidAt || null,
    check_in_paid_at: b.checkInPaidAt || null,
    status: (b.status || "confirmed").slice(0, 30),
  }));

  await safeUpsert("daily_bookings", rows, "id");
}

export async function syncActivityLogsToSupabase(logs: ActivityLogItem[]): Promise<void> {
  const rows = (logs || []).slice(0, 50).map((l, idx) => ({
    id: toUuid(l.id, `log-${idx}-${l.description}`),
    user_name: l.userName || "เจ้าของหอพัก",
    action: (l.action || "UPDATE").slice(0, 20),
    entity: (l.entity || "ROOM").slice(0, 30),
    description: l.description || "",
    // ผูก log กับสาขา (→ บัญชี) — ถ้ายังไม่ได้รัน docs/supabase_account_scope.sql คอลัมน์นี้จะถูกตัดทิ้งเอง
    property_id: l.propertyId && l.propertyId !== "prop-1" ? toUuid(l.propertyId) : null,
  }));

  await safeUpsert("activity_logs", rows, "id");
}

/**
 * Dispatches any normalized store key update to its corresponding relational table(s) in Supabase.
 */
export async function syncKeyToRelationalTable(
  normKey: string,
  value: any,
  memoryDb: Record<string, any>
): Promise<void> {
  try {
    const rooms: Room[] = Array.isArray(memoryDb["rooms"]) ? memoryDb["rooms"] : [];
    const tenants: Tenant[] = Array.isArray(memoryDb["tenants"]) ? memoryDb["tenants"] : [];
    const contracts: ContractItem[] = Array.isArray(memoryDb["contracts"]) ? memoryDb["contracts"] : [];
    // ขอบเขตการลบ (prune) = เฉพาะสาขาของบัญชีที่ล็อกอิน (+ สาขาเก่าที่ยังไม่มีเจ้าของ)
    // ไม่แตะแถวของบัญชีอื่นเด็ดขาด แม้ในแคชเครื่องจะยังมีสาขาของบัญชีอื่นค้างอยู่
    const scope: string[] = Array.from(
      accountBranchIds(Array.isArray(memoryDb["properties"]) ? memoryDb["properties"] : [], getSessionUser())
    )
      .map((id) => toUuid(id))
      .filter(Boolean);

    if (normKey === "properties" && Array.isArray(value)) {
      // No auto-prune here: another device/account may have created branches this device
      // hasn't loaded yet. Branches are removed only by an explicit deleteBranch().
      await syncPropertiesToSupabase(value);
    } else if (normKey.startsWith("branch_settings_") && value && typeof value === "object") {
      const propId = normKey.replace("branch_settings_", "");
      await syncBranchSettingsToSupabase(propId, value);
    } else if (normKey === "tenants" && Array.isArray(value)) {
      await syncTenantsToSupabase(value, rooms, contracts);
      const unified = collectUnifiedTenants(value, rooms, contracts);
      await pruneOrphanRows("tenants", unified.map((t) => toUuid(t.id, `tenant-${t.fullName}-${t.phone}`)), scope);
    } else if (normKey === "rooms" && Array.isArray(value)) {
      await syncRoomsToSupabase(value, tenants, contracts);
      await pruneOrphanRows("rooms", value.map((r: any) => toUuid(r.id, `room-${r.propertyId || "prop-1"}-${r.roomNumber}`)), scope);
    } else if (normKey === "contracts" && Array.isArray(value)) {
      await syncContractsToSupabase(value, rooms, tenants);
      await pruneOrphanRows("contracts", value.map((c: any) => toUuid(c.id, `contract-${c.contractNumber}`)), scope);
    } else if (normKey === "invoices" && Array.isArray(value)) {
      await syncInvoicesToSupabase(value, rooms, tenants, scope);
      await pruneOrphanRows("invoices", value.map((inv: any) => toUuid(inv.id, `inv-${inv.invoiceNumber}`)), scope);
    } else if (normKey === "meter_readings" && Array.isArray(value)) {
      await syncMeterReadingsToSupabase(value, rooms);
    } else if (normKey === "repairs" && Array.isArray(value)) {
      await syncRepairsToSupabase(value);
      // ไม่ลบใบแจ้งซ่อมที่เครื่องนี้ไม่รู้จัก: ผู้เช่าแจ้งซ่อมผ่าน LINE (เซิร์ฟเวอร์บันทึกตรง) หลังหน้าเว็บโหลดไปแล้ว
      // เดิม prune ทำให้ใบแจ้งซ่อมใหม่จาก LINE ถูกลบทิ้งเมื่อแอดมินแก้ใบอื่น (ระบบไม่มีปุ่มลบใบแจ้งซ่อม)
    } else if (normKey === "expenses" && Array.isArray(value)) {
      await syncExpensesToSupabase(value);
      await pruneOrphanRows("expenses", value.map((e: any) => toUuid(e.id, `exp-${e.title}-${e.date}`)), scope);
    } else if (normKey === "daily_bookings" && Array.isArray(value)) {
      await syncDailyBookingsToSupabase(value, tenants, rooms, contracts);
      await pruneOrphanRows("daily_bookings", value.map((b: any) => toUuid(b.id, `daily-${b.roomNumber}-${b.checkInDate}`)), scope);
    } else if (normKey === "activity_logs" && Array.isArray(value)) {
      await syncActivityLogsToSupabase(value);
    }
  } catch (e: any) {
    console.warn(`[Supabase Relational] Sync warning for [${normKey}]:`, e?.message);
    if (normKey === "invoices") reportInvoiceProblem(INVOICE_SAVE_FAILED_MESSAGE);
  }
}

let isFullSyncRunning = false;

/**
 * Synchronizes the entire in-memory database state into all separate Supabase relational tables
 * sequentially in topological foreign-key order without flooding connection pool.
 */
export async function syncAllToRelationalTables(memoryDb: Record<string, any>): Promise<void> {
  if (isFullSyncRunning) return;
  isFullSyncRunning = true;
  try {
    const properties: Property[] = Array.isArray(memoryDb["properties"]) ? memoryDb["properties"] : [];
    const rooms: Room[] = Array.isArray(memoryDb["rooms"]) ? memoryDb["rooms"] : [];
    const rawTenants: Tenant[] = Array.isArray(memoryDb["tenants"]) ? memoryDb["tenants"] : [];
    const contracts: ContractItem[] = Array.isArray(memoryDb["contracts"]) ? memoryDb["contracts"] : [];
    const invoices: Invoice[] = Array.isArray(memoryDb["invoices"]) ? memoryDb["invoices"] : [];
    const meterReadings: any[] = Array.isArray(memoryDb["meter_readings"]) ? memoryDb["meter_readings"] : [];
    const repairs: RepairItem[] = Array.isArray(memoryDb["repairs"]) ? memoryDb["repairs"] : [];
    const expenses: ExpenseItem[] = Array.isArray(memoryDb["expenses"]) ? memoryDb["expenses"] : [];
    const dailyBookings: DailyBooking[] = Array.isArray(memoryDb["daily_bookings"]) ? memoryDb["daily_bookings"] : [];
    const activityLogs: ActivityLogItem[] = Array.isArray(memoryDb["activity_logs"]) ? memoryDb["activity_logs"] : [];

    // 1. Properties & Buildings
    if (properties.length > 0) {
      await syncPropertiesToSupabase(properties);
    }

    // 2. Branch Settings for each property
    for (const p of properties) {
      const bSettings = memoryDb[`branch_settings_${p.id}`] || memoryDb["branch_settings"];
      if (bSettings) {
        await syncBranchSettingsToSupabase(p.id, bSettings);
      }
    }

    // 3. Tenants (merged from tenants + rooms.currentTenant + contracts)
    await syncTenantsToSupabase(rawTenants, rooms, contracts);

    // 4. Rooms
    await syncRoomsToSupabase(rooms, rawTenants, contracts);

    // 5. Dependent tables sequentially to avoid connection pool saturation
    await syncContractsToSupabase(contracts, rooms, rawTenants);
    await syncInvoicesToSupabase(invoices, rooms, rawTenants);
    await syncMeterReadingsToSupabase(meterReadings, rooms);
    await syncRepairsToSupabase(repairs);
    await syncExpensesToSupabase(expenses);
    await syncDailyBookingsToSupabase(dailyBookings, rawTenants, rooms, contracts);
    await syncActivityLogsToSupabase(activityLogs);
  } catch (e: any) {
    console.warn("[Supabase Relational] Full relational sync warning:", e?.message);
  } finally {
    isFullSyncRunning = false;
  }
}

/**
 * Core context (properties, branch_settings, tenants, rooms) for server endpoints such as
 * /api/line/broadcast — used by DatabaseService.initCoreOnly (origin/main 2f42266).
 * Merge fix: origin/main implemented this with a new mapper built on older code (no short ids,
 * branch filters, notification/signature fields). To keep one mapping, it reuses
 * loadFromRelationalTables and returns only the core keys.
 */
export async function loadCoreContextFromSupabase(
  existingMemoryDb: Record<string, any> = {}
): Promise<{ hasCoreData: boolean; data: Record<string, any> }> {
  // Only the 4 core tables are queried (server endpoints do not need bills, meters, logs, ...)
  const { hasRelationalData, data } = await loadFromRelationalTables(existingMemoryDb, { coreOnly: true });
  const core: Record<string, any> = {};
  for (const [key, value] of Object.entries(data || {})) {
    if (key === "properties" || key === "tenants" || key === "rooms" || key.startsWith("branch_settings")) {
      core[key] = value;
    }
  }
  return { hasCoreData: hasRelationalData, data: core };
}

const SELECT_PAGE_SIZE = 1000;

/** อ่านทุกแถว: Supabase ส่งให้สูงสุด 1,000 แถวต่อครั้ง (query ต้องเรียงลำดับคงที่ เช่น order("id")) */
async function selectAllRows(
  page: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>
): Promise<{ data: any[] | null; error: any }> {
  const rows: any[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + SELECT_PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if ((data || []).length < SELECT_PAGE_SIZE) return { data: rows, error: null };
  }
}

/** อ่านค่าที่แคชไว้ใน localStorage ของเบราว์เซอร์ (ฝั่งเซิร์ฟเวอร์ = undefined) */
function readCachedValue(key: string): any {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(`pakdee_dev_${key}`) || localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Loads data directly from the separate Supabase relational tables and merges with
 * any extended JSON fields in memoryDb.
 */
export async function loadFromRelationalTables(
  existingMemoryDb: Record<string, any>,
  options: { coreOnly?: boolean } = {}
): Promise<{ hasRelationalData: boolean; data: Record<string, any> }> {
  const nonCore = (query: () => PromiseLike<any>): PromiseLike<any> =>
    options.coreOnly ? Promise.resolve({ data: null, error: null }) : query();
  const result: Record<string, any> = {};
  let hasRelationalData = false;

  try {
    const [
      propsRes,
      settingsRes,
      tenantsRes,
      roomsRes,
      contractsRes,
      invoicesRes,
      invoiceItemsRes,
      metersRes,
      repairsRes,
      expensesRes,
      dailyRes,
      logsRes,
    ] = await Promise.all([
      supabase.from("properties").select("*"),
      supabase.from("branch_settings").select("*"),
      supabase.from("tenants").select("*"),
      supabase.from("rooms").select("*"),
      // coreOnly: the other tables are not queried (loadCoreContextFromSupabase does not return them)
      nonCore(() => supabase.from("contracts").select("*")),
      nonCore(() => selectAllRows((from, to) => supabase.from("invoices").select("*").order("id").range(from, to))),
      nonCore(() => selectAllRows((from, to) => supabase.from("invoice_items").select("*").order("id").range(from, to))),
      nonCore(() => supabase.from("meter_readings").select("*").order("recorded_at", { ascending: false })),
      nonCore(() => supabase.from("repairs").select("*")),
      nonCore(() => supabase.from("expenses").select("*")),
      nonCore(() => supabase.from("daily_bookings").select("*")),
      nonCore(() => supabase.from("activity_logs").select("*").order("created_at", { ascending: false }).limit(50)),
    ]);

    const responses = { properties: propsRes, branch_settings: settingsRes,
      tenants: tenantsRes, rooms: roomsRes, contracts: contractsRes,
      invoices: invoicesRes, invoice_items: invoiceItemsRes, meter_readings: metersRes,
      repairs: repairsRes, expenses: expensesRes, daily_bookings: dailyRes, activity_logs: logsRes };
    for (const [table, response] of Object.entries(responses)) {
      if (response.error) throw new Error(`[Supabase ${table}] ${response.error.message}`, { cause: response.error });
    }

    const propRows = propsRes.data || [];
    const roomRows = roomsRes.data || [];
    const tenantRows = tenantsRes.data || [];
    const contractRows = contractsRes.data || [];

    // Supabase Cloud is the authoritative Single Source of Truth (including when tables are intentionally emptied)
    hasRelationalData = true;


    // Map properties (use authoritative 5-character IDs directly from Supabase)
    const existingProps: Property[] = Array.isArray(existingMemoryDb["properties"])
      ? existingMemoryDb["properties"]
      : [];
    const defaultPropId = propRows[0]?.id ? String(propRows[0].id) : "P0001";
    // Rows whose branch no longer exists (property_id NULL or unknown) are leftovers from a
    // deleted branch. Skip them instead of attaching them to the first branch.
    const knownBranchIds = new Set(propRows.map((row: any) => String(row.id).toLowerCase()));
    const belongsToKnownBranch = (row: any) => knownBranchIds.has(String(row?.property_id || "").toLowerCase());
    const uuidToPropId = new Map<string, string>();
    for (const ep of existingProps) {
      uuidToPropId.set(toUuid(ep.id).toLowerCase(), ep.id);
    }
    /** Local branch id for a row's property_id, or undefined when empty/unknown. */
    const branchOf = (rawPropertyId: unknown): string | undefined => {
      const key = String(rawPropertyId || "").toLowerCase();
      if (!key || !knownBranchIds.has(key)) return undefined;
      return uuidToPropId.get(key) || String(rawPropertyId);
    };

    result["properties"] = propRows.map((row: any) => {
      const origId = String(row.id);
      uuidToPropId.set(origId.toLowerCase(), origId);
      const existingMatch = existingProps.find((p) => p.id === origId);
      const ownerFields: Record<string, string> = {};
      const ownerId = row.owner_id ?? (existingMatch as any)?.ownerId;
      const ownerPhone = row.owner_phone ?? (existingMatch as any)?.ownerPhone;
      if (ownerId) ownerFields.ownerId = String(ownerId);
      if (ownerPhone) ownerFields.ownerPhone = String(ownerPhone);
      return {
        ...(existingMatch || {}),
        ...ownerFields,
        id: origId,
        name: row.name,
        address: row.address || "",
        phone: row.phone || "",
        promptpayNumber: row.promptpay_number || "",
        promptpayName: row.promptpay_name || "",
        electricRate: Number(row.electric_rate ?? 8),
        waterRate: Number(row.water_rate ?? 18),
        plan: (row.plan || "pro") as PlanType,
      } satisfies Property;
    });

    // แถวที่ไม่รู้สาขา: เดิมโยนเข้า "สาขาแรกในฐานข้อมูล" ซึ่งอาจเป็นของบัญชีอื่น
    // - เบราว์เซอร์ + ตารางมีคอลัมน์ property_id แต่เป็น NULL → ไม่ผูกกับสาขาไหน (ไม่โชว์ และไม่ถูกลบ)
    // - ตารางยังไม่มีคอลัมน์ property_id (ยังไม่รัน SQL) → สาขาแรกของบัญชีนี้ (พฤติกรรมเดิม แต่ไม่ข้ามบัญชี)
    // - ฝั่งเซิร์ฟเวอร์ → สาขาแรกเหมือนเดิม
    const isBrowser = typeof window !== "undefined";
    const accountDefaultPropId = isBrowser
      ? Array.from(accountBranchIds(result["properties"], getSessionUser()))[0] || ""
      : defaultPropId;
    const fallbackPropFor = (row: any): string =>
      isBrowser && row && Object.prototype.hasOwnProperty.call(row, "property_id") ? "" : accountDefaultPropId;

    // Map branch_settings
    if (settingsRes.data && settingsRes.data.length > 0) {
      for (const sRow of settingsRes.data) {
        // Skip settings left over from a deleted branch (property_id NULL or unknown).
        // Previously they fell back to the FIRST branch and overwrote its real name/settings.
        const rawPropId = String(sRow.property_id || "").toLowerCase();
        if (!rawPropId || !knownBranchIds.has(rawPropId)) continue;
        const propId = uuidToPropId.get(rawPropId) || String(sRow.property_id);
        // ค่าที่ฐานข้อมูลไม่มีคอลัมน์ (เช่น คีย์ตรวจสลิป, ประเภทห้องถ้ายังไม่รัน SQL) อยู่แค่ในเครื่อง:
        // ตอนรีเฟรช memoryDb ยังว่าง จึงต้องอ่านจาก localStorage ด้วย ไม่งั้นค่าพวกนี้ถูกเขียนทับหาย
        const existingSetting = existingMemoryDb[`branch_settings_${propId}`] || readCachedValue(`branch_settings_${propId}`) || {};
        result[`branch_settings_${propId}`] = {
          ...existingSetting,
          id: String(sRow.id),
          branchName: sRow.branch_name || existingSetting.branchName || "",
          address: sRow.address ?? existingSetting.address ?? "",
          phone: sRow.phone ?? existingSetting.phone ?? "",
          ownerName: sRow.owner_name ?? existingSetting.ownerName ?? "",
          ownerPhone: sRow.owner_phone ?? existingSetting.ownerPhone ?? "",
          taxId: sRow.tax_id ?? existingSetting.taxId ?? "",
          waterRate: Number(sRow.water_rate ?? existingSetting.waterRate ?? 18),
          electricRate: Number(sRow.electric_rate ?? existingSetting.electricRate ?? 8),
          useMinWater: Boolean(sRow.use_min_water ?? existingSetting.useMinWater),
          minWaterUnits: Number(sRow.min_water_units ?? existingSetting.minWaterUnits ?? 5),
          minWaterFee: Number(sRow.min_water_fee ?? existingSetting.minWaterFee ?? 100),
          useMinElectric: Boolean(sRow.use_min_electric ?? existingSetting.useMinElectric),
          minElectricUnits: Number(sRow.min_electric_units ?? existingSetting.minElectricUnits ?? 10),
          minElectricFee: Number(sRow.min_electric_fee ?? existingSetting.minElectricFee ?? 150),
          commonFee: Number(sRow.common_fee ?? existingSetting.commonFee ?? 300),
          internetFee: Number(sRow.internet_fee ?? existingSetting.internetFee ?? 0),
          parkingFee: Number(sRow.parking_fee ?? existingSetting.parkingFee ?? 0),
          billCycleDay: Number(sRow.bill_cycle_day ?? existingSetting.billCycleDay ?? 25),
          billDueDay: Number(sRow.bill_due_day ?? existingSetting.billDueDay ?? 5),
          lateFeePerDay: Number(sRow.late_fee_per_day ?? existingSetting.lateFeePerDay ?? 50),
          bankName: sRow.bank_name ?? existingSetting.bankName ?? "",
          bankAccountNumber: sRow.bank_account_number ?? existingSetting.bankAccountNumber ?? "",
          bankAccountName: sRow.bank_account_name ?? existingSetting.bankAccountName ?? "",
          promptpayNumber: sRow.promptpay_number ?? existingSetting.promptpayNumber ?? "",
          promptpayName: sRow.promptpay_name ?? existingSetting.promptpayName ?? "",
          lineChannelAccessToken: sRow.line_channel_access_token ?? existingSetting.lineChannelAccessToken ?? "",
          lineChannelSecret: sRow.line_channel_secret ?? existingSetting.lineChannelSecret ?? "",
          signatureUrl: sRow.signature_url ?? existingSetting.signatureUrl ?? "",
          stampUrl: sRow.stamp_url ?? existingSetting.stampUrl ?? "",
          contractTerms: sRow.contract_terms ?? existingSetting.contractTerms ?? "",
          notificationSettings:
            sRow.notification_settings && typeof sRow.notification_settings === "object"
              ? sRow.notification_settings
              : existingSetting.notificationSettings,
          roomTypes:
            Array.isArray(sRow.room_types) && sRow.room_types.length > 0 ? sRow.room_types : existingSetting.roomTypes,
          rentalMode:
            sRow.rental_mode === "monthly" || sRow.rental_mode === "daily" || sRow.rental_mode === "both"
              ? sRow.rental_mode
              : existingSetting.rentalMode,
          // ฐานยังไม่มีคอลัมน์ image_url (ยังไม่รัน SQL) → ใช้รูปที่ค้างในเครื่อง
          // (มีคอลัมน์แล้ว = ใช้ค่าจากฐานเสมอ ลบรูปจากเครื่องอื่นจะได้หายด้วย)
          imageUrl: ("image_url" in sRow ? sRow.image_url : existingSetting.imageUrl) || undefined,
          contractClauses:
            Array.isArray(sRow.contract_clauses) && sRow.contract_clauses.length > 0
              ? sRow.contract_clauses
              : existingSetting.contractClauses,
          leaseConditions:
            sRow.lease_conditions && typeof sRow.lease_conditions === "object"
              ? sRow.lease_conditions
              : existingSetting.leaseConditions,
        } satisfies BranchSettingsDetail;
      }
    }

    // Map tenants
    const existingTenants: Tenant[] = Array.isArray(existingMemoryDb["tenants"])
      ? existingMemoryDb["tenants"]
      : [];
    const tenantByUuid = new Map<string, Tenant>();
    const mappedTenants: Tenant[] = tenantRows.map((tRow: any) => {
      const rowUuid = String(tRow.id).toLowerCase();
      // Same row only (by id). Matching by name mixed up two people with the same name.
      const existingMatch = existingTenants.find((et) => toUuid(et.id).toLowerCase() === rowUuid);
      const dbType = tRow.tenant_type === "daily" || tRow.tenant_type === "monthly" ? tRow.tenant_type : undefined;
      const mapped: Tenant = {
        ...(existingMatch || {}),
        id: String(tRow.id),
        // monthly / daily: tenants.tenant_type (docs/supabase_tenant_links.sql) → legacy note mark
        tenantType: dbType || tenantTypeOf({ tenantType: existingMatch?.tenantType, notes: tRow.notes || existingMatch?.notes }),
        // Branch: tenants.property_id (docs/supabase_branch_isolation.sql) → branch of the room the
        // tenant lives in → value on this device → first branch (legacy rows only)
        propertyId:
          branchOf(tRow.property_id) ||
          branchOf(roomRows.find((r: any) => String(r.current_tenant_id || "").toLowerCase() === rowUuid)?.property_id) ||
          (existingMatch?.propertyId && /^[A-Z]\d{4}$/i.test(existingMatch.propertyId) ? existingMatch.propertyId : fallbackPropFor(tRow)),
        fullName: tRow.full_name || "ไม่ระบุชื่อ",
        phone: tRow.phone || "-",
        idCard: tRow.id_card || existingMatch?.idCard || "",
        gender: (tRow.gender || existingMatch?.gender || "MALE") as "MALE" | "FEMALE" | "OTHER",
        age: Number(tRow.age ?? existingMatch?.age ?? 25),
        lineId: tRow.line_id ?? existingMatch?.lineId ?? "",
        // LINE user id (tenants.line_id holds it once the tenant binds LINE) — restored from origin/main
        lineUserId:
          existingMatch?.lineUserId ||
          (typeof tRow.line_id === "string" && tRow.line_id.trim().startsWith("U") ? tRow.line_id.trim() : undefined),
        Line_Acc: tRow.Line_Acc ?? tRow.line_acc ?? tRow.line_Acc ?? tRow.LineAcc ?? existingMatch?.Line_Acc ?? existingMatch?.lineAcc ?? "",
        lineAcc: tRow.Line_Acc ?? tRow.line_acc ?? tRow.line_Acc ?? tRow.LineAcc ?? existingMatch?.Line_Acc ?? existingMatch?.lineAcc ?? "",
        taxId: tRow.tax_id || existingMatch?.taxId || "",
        email: tRow.email || existingMatch?.email || "",
        address: tRow.address || existingMatch?.address || "",
        emergencyContact: tRow.emergency_contact || existingMatch?.emergencyContact || "",
        vehiclePlate: tRow.vehicle_plate || existingMatch?.vehiclePlate || "",
        idCardImageUrl: tRow.id_card_image_url || existingMatch?.idCardImageUrl || "",
        invoiceLang: (tRow.invoice_lang || existingMatch?.invoiceLang || "TH") as "TH" | "EN",
        moveInDate: tRow.move_in_date ? String(tRow.move_in_date).slice(0, 10) : existingMatch?.moveInDate,
        moveOutDate: tRow.move_out_date ? String(tRow.move_out_date).slice(0, 10) : existingMatch?.moveOutDate,
        // An empty DB value must not wipe a local note that has not been uploaded yet.
        notes: tRow.notes || existingMatch?.notes || "",
      };
      tenantByUuid.set(rowUuid, mapped);
      return mapped;
    });
    result["tenants"] = mappedTenants;

    // Map rooms
    const existingRooms: Room[] = Array.isArray(existingMemoryDb["rooms"])
      ? existingMemoryDb["rooms"]
      : [];
    const uuidToRoomNumber = new Map<string, string>();
    result["rooms"] = roomRows.filter(belongsToKnownBranch).map((rRow: any) => {
      const rowUuid = String(rRow.id).toLowerCase();
      const propId = uuidToPropId.get(String(rRow.property_id || "").toLowerCase()) || String(rRow.property_id || fallbackPropFor(rRow));
      const existingRoom = existingRooms.find(
        (er) =>
          toUuid(er.id).toLowerCase() === rowUuid ||
          ((er.propertyId || defaultPropId) === propId && er.roomNumber === rRow.room_number)
      );
      uuidToRoomNumber.set(rowUuid, rRow.room_number);
      const linkedTenant = rRow.current_tenant_id
        ? tenantByUuid.get(String(rRow.current_tenant_id).toLowerCase()) || existingRoom?.currentTenant
        : rRow.status === "occupied" || rRow.status === "overdue"
          ? existingRoom?.currentTenant
          : undefined;
      if (linkedTenant) {
        linkedTenant.propertyId = propId;
      }

      return {
        ...(existingRoom || {}),
        id: String(rRow.id),
        propertyId: propId,
        buildingId: rRow.building_id ? String(rRow.building_id) : "B0001",
        roomNumber: String(rRow.room_number),
        floor: Number(rRow.floor || 1),
        type: rRow.type || existingRoom?.type || "Standard",
        monthlyRate: Number(rRow.monthly_rate ?? existingRoom?.monthlyRate ?? 4000),
        dailyRate: Number(rRow.daily_rate ?? existingRoom?.dailyRate ?? 650),
        rentalType:
          "rental_type" in rRow
            ? rRow.rental_type === "monthly" || rRow.rental_type === "daily"
              ? rRow.rental_type
              : undefined
            : existingRoom?.rentalType,
        status: (rRow.status || "vacant") as RoomStatus,
        currentElectricMeter: Number(rRow.current_electric_meter ?? existingRoom?.currentElectricMeter ?? 0),
        currentWaterMeter: Number(rRow.current_water_meter ?? existingRoom?.currentWaterMeter ?? 0),
        currentTenant: linkedTenant,
        leaseEndDate: rRow.lease_end_date || existingRoom?.leaseEndDate || undefined,
      } satisfies Room;
    });

    // Map contracts
    const existingContracts: ContractItem[] = Array.isArray(existingMemoryDb["contracts"])
      ? existingMemoryDb["contracts"]
      : [];
    result["contracts"] = contractRows.filter(belongsToKnownBranch).map((cRow: any) => {
      const rowUuid = String(cRow.id).toLowerCase();
      const propId = uuidToPropId.get(String(cRow.property_id || "").toLowerCase()) || String(cRow.property_id || fallbackPropFor(cRow));
      const existingContract = existingContracts.find(
        (ec) => toUuid(ec.id).toLowerCase() === rowUuid || (ec.contractNumber === cRow.contract_number && (ec.propertyId || defaultPropId) === propId)
      );
      let parsedClauses = existingContract?.clauses;
      if (!parsedClauses && cRow.terms_text && String(cRow.terms_text).trim().startsWith("[")) {
        try {
          parsedClauses = JSON.parse(cRow.terms_text);
        } catch {}
      }
      return {
        ...(existingContract || {}),
        id: String(cRow.id),
        propertyId: propId,
        contractNumber: cRow.contract_number,
        tenantId: cRow.tenant_id ? String(cRow.tenant_id) : existingContract?.tenantId,
        roomNumber: String(cRow.room_number),
        tenantName: cRow.tenant_name,
        tenantPhone: cRow.tenant_phone,
        startDate: cRow.start_date,
        endDate: cRow.end_date,
        monthlyRent: Number(cRow.monthly_rent || 0),
        depositAmount: Number(cRow.deposit_amount || 0),
        advanceRent: Number(cRow.advance_rent || 0),
        status: (cRow.status || "active") as ContractItem["status"],
        clauses: parsedClauses,
        createdAt: cRow.created_at ? String(cRow.created_at).slice(0, 10) : existingContract?.createdAt || new Date().toISOString().slice(0, 10),
        signedAt: cRow.signed_at || existingContract?.signedAt,
        signatureUrl: cRow.tenant_signature_url || existingContract?.signatureUrl,
        landlordSignatureUrl: cRow.landlord_signature_url || existingContract?.landlordSignatureUrl,
        // fee details from the DB fill in what this device does not have in memory
        ...(cRow.contract_details && typeof cRow.contract_details === "object"
          ? Object.fromEntries(
              Object.entries(cRow.contract_details).filter(
                ([k, v]) => v !== undefined && v !== null && (existingContract as any)?.[k] === undefined
              )
            )
          : {}),
        revision: cRow.revision ?? existingContract?.revision,
        rootContractNumber: cRow.root_contract_number || existingContract?.rootContractNumber,
        previousContractNumber: cRow.previous_contract_number || existingContract?.previousContractNumber,
        supersededBy: cRow.superseded_by || existingContract?.supersededBy,
      } satisfies ContractItem;
    });

    // Map invoices & invoice_items
    const existingInvoices: Invoice[] = Array.isArray(existingMemoryDb["invoices"])
      ? existingMemoryDb["invoices"]
      : [];
    const invRows = invoicesRes.data || [];
    const itemRowsByInvoice = new Map<string, any[]>();
    for (const it of invoiceItemsRes.data || []) {
      const key = String(it.invoice_id).toLowerCase();
      const list = itemRowsByInvoice.get(key);
      if (list) list.push(it);
      else itemRowsByInvoice.set(key, [it]);
    }
    /** รายการของบิลตามลำดับ — ถ้ามีรหัสแบบใหม่แล้ว ไม่นับแถวรหัสเก่าที่ยังลบไม่หมด (ไม่งั้นรายการซ้ำ) */
    const itemRowsOf = (invoiceId: string): any[] => {
      const rows = itemRowsByInvoice.get(invoiceId) || [];
      const current = rows.filter((it) => invoiceItemOrder(it.id, invoiceId) > 0);
      if (current.length === 0) return rows;
      return current.sort((a, b) => invoiceItemOrder(a.id, invoiceId) - invoiceItemOrder(b.id, invoiceId));
    };
    result["invoices"] = invRows.filter(belongsToKnownBranch).map((iRow: any) => {
      const rowUuid = String(iRow.id).toLowerCase();
      const propId = uuidToPropId.get(String(iRow.property_id || "").toLowerCase()) || String(iRow.property_id || fallbackPropFor(iRow));
      const existingInv = existingInvoices.find(
        (ei) => toUuid(ei.id).toLowerCase() === rowUuid || (ei.invoiceNumber === iRow.invoice_number && (ei.propertyId || defaultPropId) === propId)
      );
      const relItems = itemRowsOf(rowUuid).map((it: any) => ({
        id: String(it.id),
        name: it.name,
        units: it.units !== null && it.units !== undefined ? Number(it.units) : undefined,
        rate: it.rate !== null && it.rate !== undefined ? Number(it.rate) : undefined,
        amount: Number(it.amount || 0),
        meterPrev: it.meter_prev !== null && it.meter_prev !== undefined ? Number(it.meter_prev) : undefined,
        meterCurr: it.meter_curr !== null && it.meter_curr !== undefined ? Number(it.meter_curr) : undefined,
      }));
      const linkedTenant = iRow.tenant_id
        ? tenantByUuid.get(String(iRow.tenant_id).toLowerCase())
        : undefined;
      const roomNumber =
        existingInv?.roomNumber ||
        (iRow.room_id ? uuidToRoomNumber.get(String(iRow.room_id).toLowerCase()) : "") ||
        (() => { const p = String(iRow.invoice_number || "").split("-"); return (p.length >= 4 && p[1] === "D") ? p[3] : p.length >= 3 ? p[2] : p.pop() || ""; })() ||
        "";

      return {
        ...(existingInv || {}),
        id: String(iRow.id),
        propertyId: propId,
        invoiceNumber: iRow.invoice_number,
        roomNumber,
        tenantName: existingInv?.tenantName || iRow.tenant_name || linkedTenant?.fullName || "ผู้เช่า",
        tenantPhone: existingInv?.tenantPhone || iRow.tenant_phone || linkedTenant?.phone || "-",
        // วันที่ออกจริง = วันที่บันทึกบิลครั้งแรก (เดิมเติม "-25" ต่อท้ายรอบบิล)
        billingDate: (iRow.created_at && thaiDate(iRow.created_at)) || existingInv?.billingDate || "",
        billingMonth: iRow.billing_month || existingInv?.billingMonth,
        dueDate: iRow.due_date,
        totalAmount: Number(iRow.total_amount || 0),
        status: (iRow.status || "unpaid") as Invoice["status"],
        slipUrl: iRow.slip_url || existingInv?.slipUrl,
        paidAt: iRow.paid_at || existingInv?.paidAt,
        paymentMethod: iRow.payment_method || existingInv?.paymentMethod,
        lineDeliveryStatus: iRow.line_delivery_status || existingInv?.lineDeliveryStatus,
        lineSentAt: iRow.line_sent_at || existingInv?.lineSentAt,
        lineDeliveryError: iRow.line_delivery_error || existingInv?.lineDeliveryError,
        slipTransRef: iRow.slip_trans_ref || existingInv?.slipTransRef,
        slipBank: iRow.slip_bank || existingInv?.slipBank,
        items: relItems.length > 0 ? relItems : existingInv?.items || [],
      } satisfies Invoice;
    });

    // Map meter_readings (from origin/main 2f42266: keep local ids, room's branch/tenant, B.E.-safe month/time)
    if (metersRes.data) {
      const existingMeters: any[] = Array.isArray(existingMemoryDb["meter_readings"])
        ? existingMemoryDb["meter_readings"]
        : [];
      const mappedRooms: Room[] = Array.isArray(result["rooms"]) ? result["rooms"] : [];
      result["meter_readings"] = metersRes.data.map((mRow: any) => {
        const rowUuid = String(mRow.id || "").toLowerCase();
        const rUuid = String(mRow.room_id || "").toLowerCase();
        const room = mappedRooms.find((r) => toUuid(r.id).toLowerCase() === rUuid);
        const existingMeter = existingMeters.find((em) => toUuid(em.id).toLowerCase() === rowUuid);
        const elecPrev = Number(mRow.electric_prev ?? existingMeter?.electric_prev ?? 0);
        const elecCurr = Number(mRow.electric_curr ?? existingMeter?.electric_curr ?? 0);
        const waterPrev = Number(mRow.water_prev ?? existingMeter?.water_prev ?? 0);
        const waterCurr = Number(mRow.water_curr ?? existingMeter?.water_curr ?? 0);
        const elecUnits = Number(mRow.electric_units ?? 0) || Math.max(0, elecCurr - elecPrev);
        const waterUnits = Number(mRow.water_units ?? 0) || Math.max(0, waterCurr - waterPrev);
        const rawRecordedAt = mRow.recorded_at || existingMeter?.recorded_at || "";
        const normalizedRecordedAt = toPgTimestamp(rawRecordedAt, false) || rawRecordedAt;

        return {
          id: existingMeter?.id || String(mRow.id),
          property_id: room?.propertyId || existingMeter?.property_id || fallbackPropFor(mRow),
          room_id: existingMeter?.room_id || String(mRow.room_id || ""),
          room_number: room?.roomNumber || uuidToRoomNumber.get(rUuid) || mRow.room_number || existingMeter?.room_number || "",
          tenant_name: mRow.tenant_name || room?.currentTenant?.fullName || existingMeter?.tenant_name || "",
          billing_month: normalizeMeterMonth(mRow.reading_month ?? mRow.billing_month ?? existingMeter?.billing_month),
          electric_prev: elecPrev,
          electric_curr: elecCurr,
          electric_units: elecUnits,
          water_prev: waterPrev,
          water_curr: waterCurr,
          water_units: waterUnits,
          recorded_at: normalizedRecordedAt,
          // ย้อนกลับแล้ว = ยังเก็บไว้ แต่ไม่นับ/ไม่ใช้ออกบิล
          voided_at: mRow.voided_at || existingMeter?.voided_at || null,
          voided_by: mRow.voided_by || existingMeter?.voided_by || null,
        };
      });
    }

    // Map repairs
    if (repairsRes.data) {
      const existingRepairs: RepairItem[] = Array.isArray(existingMemoryDb["repairs"])
        ? existingMemoryDb["repairs"]
        : [];
      result["repairs"] = repairsRes.data.filter(belongsToKnownBranch).map((rRow: any) => {
        const rowUuid = String(rRow.id).toLowerCase();
        const propId = uuidToPropId.get(String(rRow.property_id || "").toLowerCase()) || String(rRow.property_id || fallbackPropFor(rRow));
        const existingRep = existingRepairs.find((er) => toUuid(er.id).toLowerCase() === rowUuid);
        return {
          ...(existingRep || {}),
          id: String(rRow.id),
          propertyId: propId,
          roomNumber: String(rRow.room_number),
          category: (rRow.category || "other") as RepairItem["category"],
          title: rRow.title,
          description: rRow.description || "",
          priority: (rRow.priority || existingRep?.priority || "normal") as RepairItem["priority"],
          status: (rRow.status || "pending") as RepairItem["status"],
          cost: Number(rRow.cost || 0),
          technicianName: rRow.technician_name || existingRep?.technicianName,
          reportedAt: existingRep?.reportedAt || rRow.reported_at,
          completedAt: existingRep?.completedAt || rRow.completed_at,
          photos: Array.isArray(rRow.photos) && rRow.photos.length ? rRow.photos : existingRep?.photos,
          tenantName: rRow.tenant_name || existingRep?.tenantName,
          tenantPhone: rRow.tenant_phone || existingRep?.tenantPhone,
          technicianPhone: rRow.technician_phone || existingRep?.technicianPhone,
          appointmentAt: rRow.appointment_at || existingRep?.appointmentAt,
          workNotes: rRow.work_notes || existingRep?.workNotes,
        } satisfies RepairItem;
      });
    }

    // Map expenses
    if (expensesRes.data) {
      const existingExpenses: ExpenseItem[] = Array.isArray(existingMemoryDb["expenses"])
        ? existingMemoryDb["expenses"]
        : [];
      result["expenses"] = expensesRes.data.filter(belongsToKnownBranch).map((eRow: any) => {
        const rowUuid = String(eRow.id).toLowerCase();
        const propId = uuidToPropId.get(String(eRow.property_id || "").toLowerCase()) || String(eRow.property_id || fallbackPropFor(eRow));
        const existingExp = existingExpenses.find((ee) => toUuid(ee.id).toLowerCase() === rowUuid);
        return {
          ...(existingExp || {}),
          id: String(eRow.id),
          propertyId: propId,
          category: (eRow.category || "other") as ExpenseItem["category"],
          title: eRow.title,
          amount: Number(eRow.amount || 0),
          date: eRow.expense_date,
          paidTo: existingExp?.paidTo || eRow.notes || "-",
          notes: eRow.notes || "",
        } satisfies ExpenseItem;
      });
    }

    // Map daily_bookings
    if (dailyRes.data) {
      const existingDaily: DailyBooking[] = Array.isArray(existingMemoryDb["daily_bookings"])
        ? existingMemoryDb["daily_bookings"]
        : [];
      result["daily_bookings"] = dailyRes.data.map((dRow: any) => {
        const rowUuid = String(dRow.id).toLowerCase();
        const existingDb = existingDaily.find((ed) => toUuid(ed.id).toLowerCase() === rowUuid);
        return {
          ...(existingDb || {}),
          id: String(dRow.id),
          // Branch: daily_bookings.property_id (docs/supabase_branch_isolation.sql) → this device → first branch
          propertyId:
            branchOf(dRow.property_id) ||
            (existingDb?.propertyId && /^[A-Z]\d{4}$/i.test(existingDb.propertyId) ? existingDb.propertyId : fallbackPropFor(dRow)),
          tenantId: dRow.tenant_id ? String(dRow.tenant_id) : existingDb?.tenantId,
          roomNumber: String(dRow.room_number),
          guestName: dRow.guest_name,
          guestPhone: dRow.guest_phone,
          idCard: dRow.id_card || existingDb?.idCard || "",
          vehiclePlate: dRow.vehicle_plate || existingDb?.vehiclePlate || "",
          roomDeposit: Number(dRow.room_deposit ?? existingDb?.roomDeposit ?? 0),
          checkInDate: dRow.check_in_date,
          checkInTime: dRow.check_in_time || "14:00",
          checkOutDate: dRow.check_out_date,
          checkOutTime: dRow.check_out_time || "12:00",
          nights: Number(dRow.nights || 1),
          dailyRate: Number(dRow.daily_rate || 0),
          totalRoomPrice: Number(dRow.total_room_price || 0),
          keyDeposit: Number(dRow.key_deposit ?? 0),
          bookingFee: Number(dRow.booking_fee ?? existingDb?.bookingFee ?? 0),
          bookingFeePaidAt: dRow.booking_fee_paid_at || existingDb?.bookingFeePaidAt || undefined,
          checkInPaidAt: dRow.check_in_paid_at || existingDb?.checkInPaidAt || undefined,
          status: (dRow.status || "confirmed") as DailyBooking["status"],
        } satisfies DailyBooking;
      });
    }

    // Map activity_logs
    if (logsRes.data) {
      result["activity_logs"] = logsRes.data.map((lRow: any) => ({
        id: String(lRow.id),
        propertyId: branchOf(lRow.property_id) || "",
        userName: lRow.user_name,
        action: lRow.action as ActivityLogItem["action"],
        entity: lRow.entity as ActivityLogItem["entity"],
        description: lRow.description,
        createdAt: lRow.created_at,
      }));
    }
  } catch (e: any) {
    console.warn("[Supabase Relational] Load from relational tables warning:", e?.message);
    throw e;
  }

  scopeLoadedDataToAccount(result);
  return { hasRelationalData, data: result };
}

/** ตารางที่ผูกกับสาขาด้วย propertyId (สาขา → บัญชีด้วย owner_id) */
const ACCOUNT_SCOPED_KEYS = [
  "tenants",
  "rooms",
  "contracts",
  "invoices",
  "meter_readings",
  "repairs",
  "expenses",
  "daily_bookings",
  "activity_logs",
];

/**
 * เบราว์เซอร์: เก็บไว้เฉพาะข้อมูลของบัญชีที่ล็อกอิน (สาขาของตัวเอง + สาขาเก่าที่ยังไม่มีเจ้าของ)
 * ข้อมูลของบัญชีอื่นไม่ถูกเก็บในหน่วยความจำ/localStorage ของเครื่องนี้เลย
 * แถวที่ไม่รู้ว่าเป็นของสาขาไหน (ไม่มี propertyId) ก็ไม่ถูกเก็บ — และไม่ถูกลบจาก Supabase (อยู่นอกขอบเขต prune)
 * ฝั่งเซิร์ฟเวอร์ (API/LINE webhook) ไม่มี session → ได้ข้อมูลทั้งหมดเหมือนเดิม แล้วกรองเองตามสาขา
 */
// รหัสสั้นของทุกแถวใน Supabase (ทุกบัญชี — เก็บแค่รหัส ไม่เก็บข้อมูล) แยกตามตัวอักษรนำหน้า
// ใช้ตอนออกรหัสใหม่ (T0005, I0012, ...) ไม่ให้ชนกับรหัสของบัญชีอื่นที่เครื่องนี้มองไม่เห็น
// (ชนกัน = upsert ทับแถวของบัญชีอื่น)
const remoteShortIds: Record<string, Set<string>> = {};

/** รหัสสั้นที่มีอยู่แล้วใน Supabase สำหรับตัวอักษรนำหน้านี้ (รวมของบัญชีอื่น) */
export function getRemoteShortIds(prefix: string): string[] {
  return Array.from(remoteShortIds[prefix.toUpperCase().slice(0, 1)] || []);
}

function rememberRemoteShortIds(result: Record<string, any>): void {
  for (const value of Object.values(result)) {
    if (!Array.isArray(value)) continue;
    for (const row of value) {
      const id = String(row?.id || "");
      const m = id.match(/^([A-Za-z])\d+$/);
      if (!m) continue;
      const p = m[1].toUpperCase();
      (remoteShortIds[p] ||= new Set()).add(id);
      toUuid(id); // ให้ตัวนับของ toUuid (รหัสที่แปลงจากรหัสยาว) ข้ามรหัสนี้ด้วย
    }
  }
}

function scopeLoadedDataToAccount(result: Record<string, any>): void {
  if (typeof window === "undefined") return;
  rememberRemoteShortIds(result);
  const allowed = accountBranchIds(Array.isArray(result["properties"]) ? result["properties"] : [], getSessionUser());
  if (Array.isArray(result["properties"])) {
    result["properties"] = result["properties"].filter((p: any) => allowed.has(String(p.id)));
  }
  for (const key of Object.keys(result)) {
    if (key.startsWith("branch_settings_") && !allowed.has(key.slice("branch_settings_".length))) {
      delete result[key];
    }
  }
  for (const key of ACCOUNT_SCOPED_KEYS) {
    if (Array.isArray(result[key])) {
      result[key] = result[key].filter((row: any) => {
        const branchId = row?.propertyId || row?.property_id; // meter_readings ใช้ property_id
        return Boolean(branchId) && allowed.has(String(branchId));
      });
    }
  }
}

