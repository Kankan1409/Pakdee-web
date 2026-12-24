"use client";

import { setSessionToken } from "@/lib/account-auth";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Crown,
  History,
  Download,
  RotateCcw,
  Database,
  ExternalLink,
  Plus,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  TerminalSquare,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import { PakdeeLogo } from "@/components/ui/pakdee-logo";
import { expandChange } from "@/lib/audit-log";
import { BillingPanel } from "./billing-panel";
import { copyText } from "@/lib/copy-text";

/**
 * หน้าผู้ดูแลระบบ PAKDEE (Developer Console) — /developer
 * จัดการลูกค้าทุกบัญชี ทุกฐานข้อมูล: เปลี่ยนรหัสผ่าน, เปิด/ปิดบัญชี, ตั้ง LINE OA, ดูฐานข้อมูล
 * เข้าได้ด้วยรหัส DEV_PANEL_CODE ใน .env (ตรวจฝั่งเซิร์ฟเวอร์ที่ /api/dev/line)
 */

interface BranchRow {
  propertyId: string;
  name: string;
  ownerId: string;
  ownerName: string;
  tokenTail: string;
  secretTail: string;
}
interface DbRow {
  key: string;
  host?: string;
  ref?: string;
  dashboardUrl?: string;
  projectName?: string;
  projectNameSource?: "supabase" | "manual" | "none";
  supabaseAccount?: string;
  error?: string;
  branches: BranchRow[];
}
interface AccountRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: string;
  active: boolean;
  db: string;
  createdAt: string;
  branchCount: number;
  lineConnected: boolean;
  /** ผู้ดูแล: เจ้าของ + สาขาที่ดูแล */
  ownerId?: string;
  ownerName?: string;
  allBranches?: boolean;
  branchNames?: string[];
}
interface ListResult {
  webhookUrl: string;
  slip2goConfigured: boolean;
  slip2goSource: "db" | "env" | "none";
  slip2goTail: string;
  accounts: AccountRow[];
  databases: DbRow[];
}

type Tab = "overview" | "accounts" | "line" | "databases" | "billing" | "logs";

interface DevLogRow {
  id: number | string;
  changes?: { field: string; from: any; to: any }[] | null;
  created_at: string;
  dev_name: string | null;
  action: string;
  target: string | null;
  detail: Record<string, any> | null;
  success: boolean;
  error: string | null;
  ip: string | null;
}

interface CustomerLogRow {
  id: number;
  db: string;
  created_at: string;
  property_id: string | null;
  branch_name: string;
  user_id: string | null;
  user_name: string;
  user_role: string;
  user_role_title: string;
  action: string;
  entity: string;
  entity_id: string | null;
  description: string;
  changes: { field: string; from: any; to: any }[] | null;
}
const CUSTOMER_ACTION_TH: Record<string, string> = {
  CREATE: "สร้าง",
  UPDATE: "แก้ไข",
  DELETE: "ลบ",
  SEND: "ส่ง LINE",
  PAYMENT: "รับชำระ",
  VERIFY: "ตรวจสลิป",
  RESET: "รีเซ็ตระบบ",
};
const CUSTOMER_ENTITY_TH: Record<string, string> = {
  SETTINGS: "ตั้งค่าหอพัก",
  CONTRACT: "สัญญาเช่า",
  ROOM: "ห้องพัก",
  TENANT: "ผู้เช่า",
  INVOICE: "ใบแจ้งหนี้",
  METER: "มิเตอร์",
  REPAIR: "แจ้งซ่อม",
  PROPERTY: "สาขา",
  SYSTEM: "ทั้งระบบ",
};

/** ค่าใน "ดูค่าที่เปลี่ยน": ว่าง → (ว่าง) · JSON แบบเก่าที่ถูกตัดท้าย (อ่านไม่ออก) → ข้อความแทน */
const showChangeValue = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return "(ว่าง)";
  if (/^[[{]/.test(s) && /"\w+":/.test(s)) return "(บันทึกแบบเก่า — ดูรายละเอียดไม่ได้)";
  return s;
};

/** แบ่งหน้าตาราง: "แสดง 1–20 จาก 135" + ก่อนหน้า / เลขหน้า / ถัดไป + จำนวนต่อหน้า */
function Pager({
  total,
  page,
  size,
  onPage,
  onSize,
}: {
  total: number;
  page: number;
  size: number;
  onPage: (p: number) => void;
  onSize: (n: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const cur = Math.min(page, pages);
  if (total === 0) return null;
  // เลขหน้าที่แสดง: หน้าแรก, รอบ ๆ หน้าปัจจุบัน, หน้าสุดท้าย
  const nums = Array.from(new Set([1, cur - 1, cur, cur + 1, pages].filter((n) => n >= 1 && n <= pages))).sort((a, b) => a - b);
  const btn = "min-w-[32px] h-8 px-2 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
  return (
    <div className="px-4 py-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2 text-[var(--muted)]">
        แสดง {(cur - 1) * size + 1}–{Math.min(cur * size, total)} จาก {total.toLocaleString()} รายการ
        <select
          value={size}
          onChange={(e) => onSize(Number(e.target.value))}
          className="px-2 py-1 rounded-lg bg-[var(--subtle)] border border-[var(--border)] cursor-pointer"
        >
          {[20, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n} / หน้า
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-1">
        <button className={btn + " border-[var(--border)]"} disabled={cur <= 1} onClick={() => onPage(cur - 1)}>
          ‹ ก่อนหน้า
        </button>
        {nums.map((n, i) => (
          <React.Fragment key={n}>
            {i > 0 && n - nums[i - 1] > 1 && <span className="px-1 text-[var(--muted)]">…</span>}
            <button
              className={btn + (n === cur ? " bg-emerald-600 border-emerald-600 text-white" : " border-[var(--border)]")}
              onClick={() => onPage(n)}
            >
              {n}
            </button>
          </React.Fragment>
        ))}
        <button className={btn + " border-[var(--border)]"} disabled={cur >= pages} onClick={() => onPage(cur + 1)}>
          ถัดไป ›
        </button>
      </div>
    </div>
  );
}

/** วันที่ (เวลาไทย) ของ log เป็น yyyy-mm-dd */
const bkkDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
const inDateRange = (iso: string, from: string, to: string) => {
  const d = bkkDay(iso);
  return (!from || d >= from) && (!to || d <= to);
};

/** ชื่อการกระทำใน log (ภาษาไทย) */
const ACTION_LABELS: Record<string, string> = {
  login: "เข้าสู่ระบบ",
  login_failed: "ใส่รหัสผิด",
  save: "ตั้ง LINE OA",
  setPassword: "เปลี่ยนรหัสผ่านลูกค้า",
  setActive: "เปิด/ปิดบัญชี",
  testDb: "ทดสอบฐานใหม่",
  addDb: "เพิ่มฐานข้อมูล",
  resetDb: "คืนฐาน (ล้างข้อมูล)",
  exportDb: "Export สำรอง",
  setDbName: "ตั้งชื่อ/บัญชีฐาน",
  setSlip2go: "ตั้งคีย์ Slip2Go",
  billingSetConfig: "ตั้งราคาแพ็กเกจ",
  billingSetPlan: "ตั้งแพ็กเกจให้สาขา",
  systemLineSave: "ตั้ง LINE OA ของ PAKDEE",
  impersonate: "เข้าบัญชีลูกค้า",
  inAccount: "แก้ในบัญชีลูกค้า",
};
const DANGER_ACTIONS = new Set(["resetDb", "setPassword", "setActive", "login_failed", "addDb"]);

function describeLogDetail(l: DevLogRow): string {
  const d = l.detail || {};
  const parts: string[] = [];
  if (l.action === "setActive") parts.push(d.active ? "เปิดบัญชี" : "ปิดบัญชี");
  if (l.action === "save") {
    if (d.token) parts.push(`Token: ${d.token}`);
    if (d.secret) parts.push(`Secret: ${d.secret}`);
  }
  if (l.action === "setSlip2go" && d.key) parts.push(`คีย์: ${d.key}`);
  if (l.action === "exportDb" && d.format) parts.push(String(d.format));
  if (l.action === "setDbName") parts.push(`${d.field || ""}: ${d.value || "(ลบ)"}`);
  if ((l.action === "testDb" || l.action === "addDb") && d.project) parts.push(`project ${d.project}`);
  if (l.action === "testDb") parts.push(d.passed ? "ผ่าน" : "ไม่ผ่าน");
  if (d.backupFile) parts.push(`สำรองไว้: ${d.backupFile}`);
  if (d.envBackup) parts.push(`สำรอง .env: ${d.envBackup}`);
  if (l.action === "impersonate" && d.accountName) parts.push(`${d.accountName} (${d.accountRole || "-"}) · ใช้ได้ 8 ชม.`);
  if (l.action === "inAccount" && d.description) parts.push(String(d.description));
  if (l.action === "billingSetConfig") parts.push(`${d.prices || ""}${d.promptpay ? ` · พร้อมเพย์ ${d.promptpay}` : ""}`);
  if (l.action === "billingSetPlan") parts.push(`${d.plan}${d.period === "yearly" ? " รายปี" : d.period === "monthly" ? " รายเดือน" : ""} · หมดอายุ ${d.expiresAt}`);
  return parts.join(" · ");
}

const CODE_KEY = "pakdee_dev_code";

async function callDev(body: Record<string, unknown>) {
  const res = await fetch("/api/dev/line", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const thaiDate = (iso: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" })
    : "-";
};

function Badge({ tone, children }: { tone: "ok" | "warn" | "muted" | "info" | "danger"; children: React.ReactNode }) {
  const cls = {
    ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
    muted: "bg-[var(--subtle)] text-[var(--muted)] border-[var(--border)]",
    info: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
    danger: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
  }[tone];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cls}`}>{children}</span>;
}

export default function DeveloperConsolePage() {
  const [code, setCode] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [data, setData] = useState<ListResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>("overview");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [devName, setDevName] = useState("");
  // บันทึกการใช้งาน
  const [logs, setLogs] = useState<DevLogRow[]>([]);
  const [logDevs, setLogDevs] = useState<string[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsNeedSql, setLogsNeedSql] = useState(false);
  const [logsError, setLogsError] = useState("");
  const [logDevFilter, setLogDevFilter] = useState("all");
  const [logSearch, setLogSearch] = useState("");
  // แบ่งหน้า log (ทั้ง dev และลูกค้า) — เปลี่ยนตัวกรอง/แท็บ = กลับหน้า 1
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(20);
  const [logKind, setLogKind] = useState<"dev" | "customer">("dev");
  // สิ่งที่ dev แก้ในบัญชีลูกค้า (จาก log ลูกค้า บทบาท dev) — แสดงรวมในตาราง log dev
  const [devInAccount, setDevInAccount] = useState<DevLogRow[]>([]);
  // กรองวันที่ (yyyy-mm-dd ตามเวลาไทย) — ว่าง = ไม่จำกัด
  const [logFrom, setLogFrom] = useState("");
  const [logTo, setLogTo] = useState("");
  const [custLogs, setCustLogs] = useState<CustomerLogRow[]>([]);
  const [custMissing, setCustMissing] = useState<string[]>([]);
  const [custRoleFilter, setCustRoleFilter] = useState("all");
  const [openChanges, setOpenChanges] = useState<number | null>(null);

  // modals
  const [lineEdit, setLineEdit] = useState<{ db: string; branch: BranchRow } | null>(null);
  const [lineForm, setLineForm] = useState({ token: "", secret: "", applyToAll: false });
  const [pwdEdit, setPwdEdit] = useState<AccountRow | null>(null);
  const [pwdForm, setPwdForm] = useState({ pwd: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  // ตัวช่วยเพิ่มฐานข้อมูลใหม่
  const [addDbOpen, setAddDbOpen] = useState(false);
  const [setupSql, setSetupSql] = useState("");
  const [sqlCopied, setSqlCopied] = useState(false);
  const [newDb, setNewDb] = useState({ key: "", url: "", anonKey: "", secretKey: "" });
  const [dbTest, setDbTest] = useState<{ ok: boolean; problems: string[]; tables: number } | null>(null);
  const [dbBusy, setDbBusy] = useState(false);
  const [dbDone, setDbDone] = useState<{ key: string; backup: string } | null>(null);
  const [slip2goInput, setSlip2goInput] = useState("");
  const [slip2goBusy, setSlip2goBusy] = useState(false);
  const [slip2goError, setSlip2goError] = useState("");
  const [modalError, setModalError] = useState("");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  const load = useCallback(async (c: string, login = false) => {
    setLoading(true);
    setError("");
    try {
      // login = true → บันทึก log "เข้าสู่ระบบ" (กดรีเฟรชข้อมูลไม่บันทึก)
      const d = await callDev({ code: c, action: "list", login });
      if (login) {
        const who = await callDev({ code: c, action: "whoami" }).catch(() => null);
        setDevName(who?.dev || "");
      }
      setData(d);
      setCode(c);
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLogs = useCallback(async () => {
    if (!code) return;
    setLogsLoading(true);
    setLogsError("");
    try {
      if (logKind === "customer") {
        const r = await callDev({ code, action: "customerLogs", from: logFrom, to: logTo });
        setCustLogs(r.logs || []);
        setCustMissing(r.missingDbs || []);
        if (r.errors?.length) setLogsError(r.errors.join(" · "));
      } else {
        const [r, c] = await Promise.all([
          callDev({ code, action: "logs", from: logFrom, to: logTo }),
          callDev({ code, action: "customerLogs", from: logFrom, to: logTo }).catch(() => ({ logs: [] })),
        ]);
        setDevInAccount(
          ((c.logs || []) as CustomerLogRow[])
            .filter((l) => l.user_role === "dev")
            .map((l) => {
              const dev = l.user_role_title.match(/^ผู้ดูแลระบบ (.+) ทำแทน$/)?.[1] || l.user_name.match(/^dev (.+?) \(/)?.[1] || "";
              const account = l.user_name.match(/\(ในบัญชี (.+)\)$/)?.[1] || "";
              return {
                id: `c-${l.db}-${l.id}`,
                created_at: l.created_at,
                dev_name: dev,
                action: "inAccount",
                target: `บัญชี ${l.user_id || "-"}${account ? ` (${account})` : ""} · ${l.branch_name || l.property_id || "-"}`,
                detail: { description: l.description },
                changes: l.changes,
                success: true,
                error: null,
                ip: null,
              };
            })
        );
        setLogs(r.logs || []);
        setLogDevs(r.devs || []);
        setLogsNeedSql(Boolean(r.needsSql));
        if (r.error) setLogsError(r.error);
      }
    } catch (e: any) {
      setLogsError(e.message);
    } finally {
      setLogsLoading(false);
    }
  }, [code, logKind, logFrom, logTo]);
  useEffect(() => {
    setLogPage(1);
  }, [logKind, logFrom, logTo, logSearch, logDevFilter, custRoleFilter, logPageSize]);
  useEffect(() => {
    if (tab === "logs") void loadLogs();
  }, [tab, loadLogs]);

  // ไม่จำรหัสไว้ในเบราว์เซอร์: เปิด/รีเฟรชหน้าต้องใส่รหัสใหม่ทุกครั้ง (เดิมจำไว้ในแท็บ → เด้งเข้าเอง)
  // ล้างรหัสที่หน้าเก่าเคยจำไว้ด้วย
  useEffect(() => {
    try {
      sessionStorage.removeItem(CODE_KEY);
    } catch {}
  }, []);

  const logout = () => {
    setData(null);
    setCode("");
    setCodeInput("");
  };

  const stats = useMemo(() => {
    if (!data) return null;
    const branches = data.databases.flatMap((d) => d.branches);
    const usedDbs = new Set(data.accounts.map((a) => a.db));
    return {
      accounts: data.accounts.filter((a) => a.role !== "manager").length, // เฉพาะเจ้าของ (ผู้ดูแลอยู่ใต้เจ้าของ)
      activeAccounts: data.accounts.filter((a) => a.active && a.role !== "manager").length,
      dbs: data.databases.length,
      freeDbs: data.databases.filter((d) => !usedDbs.has(d.key)).length,
      branches: branches.length,
      lineConnected: branches.filter((b) => b.tokenTail && b.secretTail).length,
    };
  }, [data]);

  // ตัวกรองแท็บบัญชีลูกค้า
  const [accStatus, setAccStatus] = useState("all"); // all | active | closed | released
  const [accDb, setAccDb] = useState("all");
  const [accLine, setAccLine] = useState("all"); // all | connected | missing | none
  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = data?.accounts || [];
    // แสดงเฉพาะบัญชีเจ้าของ — ผู้ดูแลอยู่ใต้เจ้าของ (dev เข้าบัญชีเจ้าของในชื่อตัวเองอยู่แล้ว ไม่ต้องเข้าบัญชีผู้ดูแล)
    return all.filter((a) => {
      if (a.role === "manager") return false;
      const staffNames = all.filter((s) => s.role === "manager" && s.ownerId === a.id).flatMap((s) => [s.name, s.id, s.phone]);
      const released = a.db.startsWith("released:");
      if (accStatus === "active" && (!a.active || released)) return false;
      if (accStatus === "closed" && (a.active || released)) return false;
      if (accStatus === "released" && !released) return false;
      if (accDb !== "all" && a.db !== accDb) return false;
      if (accLine === "connected" && !(a.branchCount > 0 && a.lineConnected)) return false;
      if (accLine === "missing" && !(a.branchCount > 0 && !a.lineConnected)) return false;
      if (accLine === "none" && a.branchCount !== 0) return false;
      return !q || [a.id, a.name, a.phone, a.email, a.db, ...(a.branchNames || []), ...staffNames].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [data, search, accStatus, accDb, accLine]);
  const ownerAccountsCount = (data?.accounts || []).filter((a) => a.role !== "manager").length;
  const staffOf = (ownerId: string) => (data?.accounts || []).filter((s) => s.role === "manager" && s.ownerId === ownerId);
  const accFiltersOn = accStatus !== "all" || accDb !== "all" || accLine !== "all";

  // ---------- actions ----------
  const saveLine = async (clear = false) => {
    if (!lineEdit) return;
    setBusy(true);
    setModalError("");
    try {
      // ค่าปกติ = เฉพาะสาขานี้ (แต่ละสาขามี OA ของตัวเองได้) · ติ๊ก = ใช้ OA เดียวกันทุกสาขาของเจ้าของ
      const body: Record<string, unknown> = {
        code,
        action: "save",
        db: lineEdit.db,
        propertyId: lineEdit.branch.propertyId,
        applyToAll: lineForm.applyToAll,
      };
      if (clear) {
        body.lineChannelAccessToken = "";
        body.lineChannelSecret = "";
      } else {
        if (lineForm.token.trim()) body.lineChannelAccessToken = lineForm.token.trim();
        if (lineForm.secret.trim()) body.lineChannelSecret = lineForm.secret.trim();
      }
      await callDev(body);
      setLineEdit(null);
      showToast(clear ? "ลบ LINE OA แล้ว" : "บันทึก LINE OA แล้ว — รีสตาร์ทเว็บเพื่อให้ระบบตั้ง Webhook ให้ OA นี้");
      await load(code);
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async () => {
    if (!pwdEdit) return;
    if (pwdForm.pwd.length < 6) return setModalError("รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร");
    if (pwdForm.pwd !== pwdForm.confirm) return setModalError("ยืนยันรหัสผ่านไม่ตรงกัน");
    setBusy(true);
    setModalError("");
    try {
      await callDev({ code, action: "setPassword", accountId: pwdEdit.id, newPassword: pwdForm.pwd });
      showToast(`เปลี่ยนรหัสผ่านของ ${pwdEdit.name} แล้ว`);
      setPwdEdit(null);
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setBusy(false);
    }
  };

  /** dev เข้าบัญชีลูกค้าแทน: ได้กุญแจชั่วคราว 8 ชม. (ไม่ใช้รหัสลูกค้า) แล้วเปิดหน้าเว็บลูกค้าในแท็บใหม่ */
  const enterAccount = async (a: AccountRow) => {
    if (
      !window.confirm(
        `เข้าบัญชี ${a.name} (${a.id})?\n\n• เปิดหน้าเว็บของลูกค้าในแท็บใหม่ (ใช้ได้ 8 ชั่วโมง)\n• บัญชีที่ล็อกอินค้างไว้ในเบราว์เซอร์นี้จะถูกออก\n• ทุกการแก้ไขบันทึกว่า "${devName || "dev"}" ทำแทน`
      )
    )
      return;
    try {
      const r = await callDev({ code, action: "impersonate", accountId: a.id });
      localStorage.setItem("pakdee_auth_session_v1", JSON.stringify(r.session));
      setSessionToken(r.token);
      window.open("/branches", "_blank");
    } catch (e: any) {
      window.alert(`เข้าบัญชีไม่ได้: ${e.message}`);
    }
  };

  const toggleActive = async (a: AccountRow) => {
    const next = !a.active;
    if (!window.confirm(next ? `เปิดใช้งานบัญชี ${a.name}? (ล็อกอินได้ + LINE OA กลับมาทำงาน)` : `ปิดบัญชี ${a.name}? 

• ล็อกอินไม่ได้
• LINE OA ของบัญชีนี้หยุด (บอทไม่ตอบ ไม่ส่งบิล/ใบเสร็จ/แจ้งเตือน)
• ข้อมูลหอไม่ถูกลบ เปิดบัญชีแล้วกลับมาใช้ได้ทันที`)) return;
    try {
      await callDev({ code, action: "setActive", accountId: a.id, active: next });
      showToast(next ? `เปิดบัญชี ${a.name} แล้ว` : `ปิดบัญชี ${a.name} แล้ว — LINE OA หยุดทำงาน`);
      await load(code);
    } catch (e: any) {
      showToast("ไม่สำเร็จ: " + e.message);
    }
  };

  const openAddDb = async () => {
    setAddDbOpen(true);
    setDbTest(null);
    setDbDone(null);
    setModalError("");
    setNewDb({ key: "", url: "", anonKey: "", secretKey: "" });
    if (!setupSql) {
      try {
        const r = await callDev({ code, action: "setupSql" });
        setSetupSql(r.sql || "");
      } catch (e: any) {
        setModalError("โหลด SQL ไม่สำเร็จ: " + e.message);
      }
    }
  };

  const copySetupSql = async () => {
    if (await copyText(setupSql)) {
      setSqlCopied(true);
      setTimeout(() => setSqlCopied(false), 2000);
    } else {
      setModalError("คัดลอกอัตโนมัติไม่ได้ — เปิดไฟล์ docs/setup_new_database.sql แล้วคัดลอกเอง");
    }
  };

  const testNewDb = async () => {
    setDbBusy(true);
    setModalError("");
    try {
      const r = await callDev({ code, action: "testDb", ...newDb });
      setDbTest(r.result);
      if (!newDb.key && r.suggestedKey) setNewDb((s) => ({ ...s, key: r.suggestedKey }));
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setDbBusy(false);
    }
  };

  const addNewDb = async () => {
    setDbBusy(true);
    setModalError("");
    try {
      const r = await callDev({ code, action: "addDb", ...newDb });
      setDbDone({ key: r.key, backup: r.backup });
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setDbBusy(false);
    }
  };

  const saveSlip2go = async (clear = false) => {
    if (clear && !window.confirm("ลบคีย์ Slip2Go ที่ตั้งในหน้านี้? (ถ้ามีคีย์ใน .env ระบบจะกลับไปใช้คีย์นั้น)")) return;
    setSlip2goBusy(true);
    setSlip2goError("");
    try {
      await callDev({ code, action: "setSlip2go", key: clear ? "" : slip2goInput.trim() });
      setSlip2goInput("");
      showToast(clear ? "ลบคีย์ Slip2Go แล้ว" : "บันทึกคีย์ Slip2Go แล้ว — ใช้กับทุกสาขาทันที");
      await load(code);
    } catch (e: any) {
      setSlip2goError(e.message);
    } finally {
      setSlip2goBusy(false);
    }
  };

  // ชื่อ project ใน Supabase (ตั้งเองเมื่อไม่มี SUPABASE_ACCESS_TOKEN)
  const [dbNameEdit, setDbNameEdit] = useState<{ key: string; field: "name" | "account"; value: string } | null>(null);
  const [dbNameBusy, setDbNameBusy] = useState(false);
  const saveDbName = async () => {
    if (!dbNameEdit) return;
    setDbNameBusy(true);
    try {
      await callDev({ code, action: "setDbName", db: dbNameEdit.key, field: dbNameEdit.field, name: dbNameEdit.value });
      setDbNameEdit(null);
      showToast(dbNameEdit.field === "account" ? "บันทึกบัญชี Supabase แล้ว" : "บันทึกชื่อฐานแล้ว");
      await load(code);
    } catch (e: any) {
      window.alert(e.message);
    } finally {
      setDbNameBusy(false);
    }
  };

  // ---------- Export สำรอง / คืนฐาน (ล้างข้อมูลหอ ให้ลูกค้าใหม่ใช้) ----------
  const [exportingDb, setExportingDb] = useState<string | null>(null);
  const exportDb = async (dbKey: string, format: "xlsx" | "json" = "xlsx") => {
    setExportingDb(`${dbKey}:${format}`);
    try {
      const res = await fetch("/api/dev/line", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, action: "exportDb", db: dbKey, format }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const name =
        res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] || `pakdee-backup-${dbKey}.${format}`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      showToast(`ดาวน์โหลดไฟล์สำรองฐาน ${dbKey} แล้ว`);
    } catch (e: any) {
      window.alert(`Export ไม่สำเร็จ: ${e.message}`);
    } finally {
      setExportingDb(null);
    }
  };

  const [resetTarget, setResetTarget] = useState<string | null>(null);
  const [resetConfirmName, setResetConfirmName] = useState("");
  const [resetConfirmCode, setResetConfirmCode] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetDone, setResetDone] = useState<{ db: string; backupFile: string; counts: Record<string, number> } | null>(null);
  const openReset = (dbKey: string) => {
    setResetTarget(dbKey);
    setResetConfirmName("");
    setResetConfirmCode("");
    setResetError("");
    setResetDone(null);
  };
  const runReset = async () => {
    if (!resetTarget) return;
    setResetBusy(true);
    setResetError("");
    try {
      const r = await callDev({ code, action: "resetDb", db: resetTarget, confirm: resetConfirmName, confirmCode: resetConfirmCode });
      setResetDone({ db: resetTarget, backupFile: r.backupFile, counts: r.counts || {} });
      await load(code);
    } catch (e: any) {
      setResetError(e.message);
    } finally {
      setResetBusy(false);
    }
  };

  const copyWebhook = async () => {
    if (!data?.webhookUrl) return;
    if (await copyText(data.webhookUrl)) {
      showToast("คัดลอก Webhook URL แล้ว");
    } else {
      window.prompt("คัดลอก Webhook URL:", data.webhookUrl);
    }
  };

  const input = "w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-emerald-500/30";

  // ---------- หน้าใส่รหัส ----------
  if (!data) {
    return (
      <main className="min-h-screen bg-[var(--background,#f8fafc)] flex items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load(codeInput, true);
          }}
          className="w-full max-w-sm bg-[var(--card)] rounded-2xl border border-[var(--border)] shadow-sm p-6 space-y-4"
        >
          <PakdeeLogo size="sm" showText subtitle="Developer Console" />
          <div>
            <h1 className="text-base font-bold text-[var(--foreground)]">เข้าสู่หน้าผู้ดูแลระบบ</h1>
            <p className="text-xs text-[var(--muted)] mt-1">จัดการบัญชีลูกค้า รหัสผ่าน และ LINE OA ทุกฐานข้อมูล</p>
          </div>
          <input
            type="password"
            autoFocus
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="รหัสผู้ดูแลระบบของคุณ"
            className={input + " text-sm"}
          />
          {error && <div className="text-xs text-rose-600">{error}</div>}
          <button
            type="submit"
            disabled={loading || !codeInput}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-sm font-semibold disabled:opacity-40"
          >
            {loading ? "กำลังตรวจ..." : "เข้าสู่ระบบผู้ดูแล"}
          </button>
          <a href="/login" className="flex items-center justify-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--foreground)]">
            <ArrowLeft className="w-3.5 h-3.5" /> กลับหน้าเข้าสู่ระบบ
          </a>
        </form>
      </main>
    );
  }

  const nav: { id: Tab; label: string; icon: React.ElementType; badge?: string }[] = [
    { id: "overview", label: "ภาพรวมระบบ", icon: LayoutDashboard },
    { id: "accounts", label: "บัญชีลูกค้า", icon: Users, badge: String(data.accounts.filter((a) => a.role !== "manager").length) },
    { id: "line", label: "LINE OA", icon: MessageSquare, badge: `${stats?.lineConnected}/${stats?.branches}` },
    { id: "databases", label: "ฐานข้อมูล", icon: Database, badge: String(data.databases.length) },
    { id: "billing", label: "แพ็กเกจ & ราคา", icon: Crown },
    { id: "logs", label: "บันทึกการใช้งาน", icon: History },
  ];
  const tabTitle = nav.find((n) => n.id === tab)?.label || "";

  // ---------- หน้าหลัก ----------
  return (
    <div className="min-h-screen flex bg-[var(--background,#f8fafc)] text-[var(--foreground)]">
      {/* Sidebar */}
      <aside className="w-64 shrink-0 hidden md:flex flex-col border-r border-[var(--border)] bg-[var(--sidebar)]">
        <div className="px-4 py-4 border-b border-[var(--border)]">
          <PakdeeLogo size="sm" showText subtitle="Developer Console" />
        </div>
        <div className="px-3 pt-3">
          <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--subtle)] flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <TerminalSquare className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold">{devName || "ผู้ดูแลระบบ PAKDEE"}</div>
              <div className="text-[10px] text-[var(--muted)]">
                {devName ? "เข้าสู่ระบบอยู่ · " : ""}
                {data.databases.length} ฐาน · {data.accounts.filter((a) => a.role !== "manager").length} บัญชี
              </div>
            </div>
          </div>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1">
          <div className="px-3 mb-1.5 text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">จัดการระบบ</div>
          {nav.map((n) => {
            const Icon = n.icon;
            const active = tab === n.id;
            return (
              <button
                key={n.id}
                onClick={() => setTab(n.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition cursor-pointer ${
                  active
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-sm"
                    : "text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--subtle)]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  {n.label}
                </span>
                {n.badge && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--subtle)] border border-[var(--border)]">{n.badge}</span>}
              </button>
            );
          })}
        </nav>
        <div className="p-3 border-t border-[var(--border)] space-y-1">
          <button onClick={logout} className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] text-rose-600 hover:bg-rose-500/10 cursor-pointer">
            <LogOut className="w-4 h-4" /> ออกจากหน้าผู้ดูแล
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-10 px-5 py-3 border-b border-[var(--border)] bg-[var(--card)]/90 backdrop-blur flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-full border border-[var(--border)] font-semibold">ผู้ดูแลระบบ</span>
            <span className="text-[var(--muted)]">/</span>
            <span className="font-bold">{tabTitle}</span>
          </div>
          <div className="flex items-center gap-2">
            {/* เมนูบนมือถือ */}
            <select value={tab} onChange={(e) => setTab(e.target.value as Tab)} className="md:hidden px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs">
              {nav.map((n) => (
                <option key={n.id} value={n.id}>{n.label}</option>
              ))}
            </select>
            <button onClick={() => load(code)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--subtle)] cursor-pointer">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> ซิงค์สด
            </button>
          </div>
        </header>

        <main className="p-5 space-y-5">
          {/* Banner */}
          <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs flex flex-wrap items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <b className="text-emerald-700 dark:text-emerald-400">เชื่อมต่อฐานข้อมูล {data.databases.filter((d) => !d.error).length}/{data.databases.length} ฐาน</b>
            <span className="text-[var(--muted)]">| {data.databases.map((d) => `${d.key} (${d.host})`).join(" · ")}</span>
          </div>

          {/* KPI */}
          {stats && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: "บัญชีลูกค้า", value: stats.accounts, sub: `เปิดใช้งาน ${stats.activeAccounts} บัญชี`, dot: "bg-emerald-500" },
                { label: "ฐานข้อมูล", value: stats.dbs, sub: stats.freeDbs > 0 ? `ว่าง ${stats.freeDbs} ฐาน (รับลูกค้าใหม่ได้)` : "ไม่มีฐานว่าง — ลูกค้าใหม่สมัครไม่ได้", dot: stats.freeDbs > 0 ? "bg-blue-500" : "bg-rose-500" },
                { label: "สาขาทั้งหมด", value: stats.branches, sub: "รวมทุกฐาน", dot: "bg-violet-500" },
                { label: "LINE OA เชื่อมแล้ว", value: `${stats.lineConnected}/${stats.branches}`, sub: data.slip2goConfigured ? "Slip2Go: ตั้งคีย์กลางแล้ว" : "Slip2Go: ยังไม่ได้ตั้งคีย์", dot: "bg-[#06C755]" },
              ].map((k) => (
                <div key={k.label} className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-xs">
                  <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                    {k.label} <span className={`w-2 h-2 rounded-full ${k.dot}`} />
                  </div>
                  <div className="text-2xl font-bold mt-1.5">{k.value}</div>
                  <div className="text-[11px] text-[var(--muted)] mt-1">{k.sub}</div>
                </div>
              ))}
            </div>
          )}

          {/* ---------- ภาพรวม ---------- */}
          {tab === "overview" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
                <h3 className="text-sm font-bold">Webhook URL (ใช้ร่วมกันทุก LINE OA)</h3>
                <div className="flex gap-2">
                  <input readOnly value={data.webhookUrl || "ยังไม่รู้ที่อยู่สาธารณะ — รันเว็บด้วย npm run dev (มี tunnel)"} className={input + " font-mono text-emerald-700"} />
                  <button onClick={copyWebhook} disabled={!data.webhookUrl} className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-[var(--muted)]">ที่อยู่ tunnel เปลี่ยนทุกครั้งที่รีสตาร์ท — npm run dev ตั้ง Webhook ให้ทุก OA ที่บันทึกไว้ให้อัตโนมัติ</p>
              </section>
              <section className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">ตรวจสลิป Slip2Go (คีย์กลาง ใช้ร่วมกันทุกสาขา ทุกฐาน)</h3>
                  {data.slip2goSource === "db" ? (
                    <Badge tone="ok">ตั้งในหน้านี้ {data.slip2goTail}</Badge>
                  ) : data.slip2goSource === "env" ? (
                    <Badge tone="info">ใช้คีย์ใน .env {data.slip2goTail}</Badge>
                  ) : (
                    <Badge tone="warn">ยังไม่ได้ตั้ง</Badge>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={slip2goInput}
                    onChange={(e) => setSlip2goInput(e.target.value)}
                    placeholder="Slip2Go Secret Key จาก slip2go.com (ใส่ใหม่เพื่อเปลี่ยน)"
                    className={input + " font-mono"}
                    autoComplete="off"
                  />
                  <button
                    onClick={() => saveSlip2go()}
                    disabled={slip2goBusy || !slip2goInput.trim()}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    {slip2goBusy ? "กำลังบันทึก..." : "บันทึก"}
                  </button>
                </div>
                {slip2goError && <div className="text-xs text-rose-600">{slip2goError}</div>}
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-[var(--muted)]">
                    ลำดับที่ใช้: คีย์ที่ตั้งในหน้านี้ → <code>SLIP2GO_SECRET_KEY</code> ใน .env · ไม่มีคีย์ = สลิปรอแอดมินตรวจเอง
                  </p>
                  {data.slip2goSource === "db" && (
                    <button onClick={() => saveSlip2go(true)} disabled={slip2goBusy} className="text-[11px] text-rose-600 hover:underline whitespace-nowrap cursor-pointer">
                      ลบคีย์
                    </button>
                  )}
                </div>
              </section>
              <section className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
                <h3 className="text-sm font-bold">ต้องดำเนินการ</h3>
                <ul className="space-y-2 text-xs">
                  {stats && stats.freeDbs === 0 && (
                    <li className="flex items-start gap-2 text-rose-600"><X className="w-4 h-4 shrink-0" /> ไม่มีฐานว่าง — สร้างฐานใหม่ก่อนรับลูกค้าคนถัดไป (docs/วิธีเพิ่มฐานข้อมูลลูกค้าใหม่.pdf)</li>
                  )}
                  {data.accounts.filter((a) => a.branchCount > 0 && !a.lineConnected).map((a) => (
                    <li key={a.id} className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                      <MessageSquare className="w-4 h-4 shrink-0" /> {a.name} ({a.id}) ยังไม่ได้ตั้ง LINE OA
                    </li>
                  ))}
                  {data.accounts.filter((a) => !a.active).map((a) => (
                    <li key={a.id} className="flex items-start gap-2 text-[var(--muted)]"><UserX className="w-4 h-4 shrink-0" /> {a.name} ({a.id}) ถูกปิดบัญชีอยู่</li>
                  ))}
                  {stats && stats.freeDbs > 0 && data.accounts.every((a) => a.branchCount === 0 || a.lineConnected) && data.accounts.every((a) => a.active) && (
                    <li className="flex items-start gap-2 text-emerald-600"><CheckCircle2 className="w-4 h-4 shrink-0" /> เรียบร้อยทุกอย่าง</li>
                  )}
                </ul>
              </section>
            </div>
          )}

          {/* ---------- บัญชีลูกค้า ---------- */}
          {tab === "accounts" && (
            <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
              <div className="p-3 border-b border-[var(--border)] bg-[var(--subtle)] flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหาชื่อ เบอร์ อีเมล รหัสบัญชี สาขา..." className={input + " pl-9 bg-[var(--card)]"} />
                </div>
                <div className="flex flex-wrap items-center gap-2 mr-auto">
                  {(
                    [
                      [accStatus, setAccStatus, [["all", "ทุกสถานะ"], ["active", "เปิดใช้งาน"], ["closed", "ปิดบัญชี"], ["released", "คืนฐานแล้ว"]]],
                      [
                        accDb,
                        setAccDb,
                        [
                          ["all", "ทุกฐาน"],
                          ...Array.from(new Set((data?.accounts || []).map((a) => a.db).filter((d) => !d.startsWith("released:")))).map((d) => [d, `ฐาน ${d}`]),
                        ],
                      ],
                      [accLine, setAccLine, [["all", "LINE OA ทั้งหมด"], ["connected", "เชื่อมแล้ว"], ["missing", "ยังไม่ตั้ง"], ["none", "ยังไม่มีสาขา"]]],
                    ] as [string, (v: string) => void, string[][]][]
                  ).map(([value, setter, opts], i) => (
                    <select
                      key={i}
                      value={value}
                      onChange={(e) => setter(e.target.value)}
                      className={`px-3 py-2 rounded-xl border text-xs cursor-pointer bg-[var(--card)] ${
                        value !== "all" ? "border-emerald-500 text-emerald-700 font-semibold" : "border-[var(--border)]"
                      }`}
                    >
                      {opts.map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                  ))}
                  {accFiltersOn && (
                    <button
                      onClick={() => {
                        setAccStatus("all");
                        setAccDb("all");
                        setAccLine("all");
                      }}
                      className="px-2 py-1.5 text-xs text-rose-600 cursor-pointer"
                    >
                      ล้างตัวกรอง
                    </button>
                  )}
                </div>
                <span className="text-xs text-[var(--muted)] whitespace-nowrap">
                  {filteredAccounts.length}
                  {filteredAccounts.length !== ownerAccountsCount ? ` / ${ownerAccountsCount}` : ""} บัญชีเจ้าของ
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[860px]">
                  <thead className="text-[11px] text-[var(--muted)] border-b border-[var(--border)]">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold">บัญชี</th>
                      <th className="px-4 py-3 text-left font-semibold">ติดต่อ</th>
                      <th className="px-4 py-3 text-left font-semibold">ฐานข้อมูล</th>
                      <th className="px-4 py-3 text-left font-semibold">สาขา</th>
                      <th className="px-4 py-3 text-left font-semibold">LINE OA</th>
                      <th className="px-4 py-3 text-left font-semibold">สถานะ</th>
                      <th className="px-4 py-3 text-right font-semibold">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {filteredAccounts.map((a) => (
                      <tr key={a.id} className="hover:bg-[var(--subtle)]/60">
                        <td className="px-4 py-3">
                          <div className="font-semibold flex items-center gap-1.5">
                            {a.name}
                            {a.role === "manager" ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 text-[10px] font-semibold">ผู้ดูแล</span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-700 text-[10px] font-semibold">เจ้าของ</span>
                            )}
                          </div>
                          <div className="text-[10px] text-[var(--muted)] font-mono">{a.id} · สมัคร {thaiDate(a.createdAt)}</div>
                          {staffOf(a.id).length > 0 && (
                            <div className="mt-1 space-y-0.5">
                              {staffOf(a.id).map((s) => (
                                <div key={s.id} className="text-[10px] text-amber-700 flex items-center gap-1">
                                  <span className="px-1 rounded bg-amber-500/10 font-semibold">ผู้ดูแล</span>
                                  {s.name} <span className="font-mono text-[var(--muted)]">{s.id} · {s.phone}</span>
                                  {!s.active && <span className="text-rose-600">(ปิดบัญชี)</span>}
                                  <span className="text-[var(--muted)]">· {s.allBranches ? "ทุกสาขา" : (s.branchNames || []).join(", ") || "-"}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div>{a.phone || "-"}</div>
                          <div className="text-[10px] text-[var(--muted)]">{a.email}</div>
                        </td>
                        <td className="px-4 py-3">{a.db.startsWith("released:") ? <Badge tone="danger">คืนฐาน {a.db.slice(9)} แล้ว</Badge> : <Badge tone="info">{a.db}</Badge>}</td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">
                            {a.branchCount}
                            <span className="ml-1 text-[10px] font-normal text-[var(--muted)]">
                              {a.role === "manager" ? (a.allBranches ? "ดูแลทุกสาขา" : "ที่ดูแล") : "ที่เป็นเจ้าของ"}
                            </span>
                          </div>
                          {(a.branchNames || []).length > 0 && (
                            <div className="text-[10px] text-[var(--muted)] max-w-[180px] truncate" title={(a.branchNames || []).join(", ")}>
                              {(a.branchNames || []).join(", ")}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {a.branchCount === 0 ? (
                            <Badge tone="muted">ยังไม่มีสาขา</Badge>
                          ) : a.lineConnected ? (
                            <Badge tone="ok">{a.role === "manager" ? "ใช้ของเจ้าของ" : "เชื่อมแล้ว"}</Badge>
                          ) : (
                            <Badge tone="warn">ยังไม่ตั้ง</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3">{a.active ? <Badge tone="ok">เปิดใช้งาน</Badge> : <Badge tone="danger">ปิดบัญชี</Badge>}</td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            {!a.db.startsWith("released:") && (
                              <button
                                onClick={() => enterAccount(a)}
                                title="เปิดหน้าเว็บของลูกค้าในบัญชีนี้ (8 ชม.) — ทุกการแก้ไขบันทึกว่า dev ทำแทน"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-700 cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5" /> เข้าบัญชีนี้
                              </button>
                            )}
                            <button
                              onClick={() => {
                                setPwdEdit(a);
                                setPwdForm({ pwd: "", confirm: "" });
                                setModalError("");
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] font-semibold hover:bg-[var(--subtle)] cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" /> รหัสผ่าน
                            </button>
                            <button
                              onClick={() => setTab("line")}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] font-semibold hover:bg-[var(--subtle)] cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" /> LINE
                            </button>
                            <button
                              onClick={() => toggleActive(a)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer ${
                                a.active ? "border border-rose-200 text-rose-600 hover:bg-rose-500/10" : "bg-emerald-600 text-white"
                              }`}
                            >
                              {a.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                              {a.active ? "ปิดบัญชี" : "เปิดบัญชี"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredAccounts.length === 0 && (
                      <tr><td colSpan={7} className="px-4 py-10 text-center text-[var(--muted)]">ไม่พบบัญชี</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* ---------- LINE OA ---------- */}
          {tab === "line" && (
            <div className="space-y-4">
              {data.databases.map((db) => (
                <section key={db.key} className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
                  <div className="px-4 py-3 bg-[var(--subtle)] border-b border-[var(--border)] flex items-center justify-between">
                    <div className="text-sm font-bold">ฐาน {db.key} <span className="text-xs font-normal text-[var(--muted)] font-mono">{db.host}</span></div>
                    <div className="text-[11px] text-[var(--muted)]">{data.accounts.filter((a) => a.db === db.key).map((a) => a.name).join(", ") || "ยังไม่มีบัญชี (ฐานว่าง)"}</div>
                  </div>
                  {db.error && <div className="px-4 py-2 text-xs text-rose-600">{db.error}</div>}
                  {db.branches.length === 0 ? (
                    <div className="px-4 py-6 text-xs text-[var(--muted)] text-center">ยังไม่มีสาขาในฐานนี้</div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead className="text-[11px] text-[var(--muted)] border-b border-[var(--border)]">
                        <tr>
                          <th className="px-4 py-2.5 text-left font-semibold">สาขา</th>
                          <th className="px-4 py-2.5 text-left font-semibold">เจ้าของ</th>
                          <th className="px-4 py-2.5 text-left font-semibold">Channel Access Token</th>
                          <th className="px-4 py-2.5 text-left font-semibold">Channel Secret</th>
                          <th className="px-4 py-2.5" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {db.branches.map((b) => (
                          <tr key={b.propertyId}>
                            <td className="px-4 py-3"><div className="font-semibold">{b.name}</div><div className="text-[10px] text-[var(--muted)] font-mono">{b.propertyId}</div></td>
                            <td className="px-4 py-3">{b.ownerName || "—"} <span className="text-[10px] text-[var(--muted)] font-mono">{b.ownerId}</span></td>
                            <td className="px-4 py-3">{b.tokenTail ? <Badge tone="ok">{b.tokenTail}</Badge> : <Badge tone="muted">ยังไม่ตั้ง</Badge>}</td>
                            <td className="px-4 py-3">{b.secretTail ? <Badge tone="ok">{b.secretTail}</Badge> : <Badge tone="muted">ยังไม่ตั้ง</Badge>}</td>
                            <td className="px-4 py-3 text-right">
                              <button
                                onClick={() => {
                                  setLineEdit({ db: db.key, branch: b });
                                  setLineForm({ token: "", secret: "", applyToAll: false });
                                  setModalError("");
                                }}
                                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer"
                              >
                                ตั้งค่า
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              ))}
            </div>
          )}

          {/* ---------- ฐานข้อมูล ---------- */}
          {tab === "databases" && (
            <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold">ฐานข้อมูลทั้งหมด <span className="text-xs font-normal text-[var(--muted)]">ลูกค้า 1 คน = 1 ฐาน · ฐานว่างพร้อมให้ลูกค้าใหม่สมัคร</span></div>
                <button onClick={openAddDb} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold shadow-sm cursor-pointer">
                  <Plus className="w-4 h-4" /> เพิ่มฐานข้อมูลใหม่
                </button>
              </div>
              <table className="w-full text-xs">
                <thead className="text-[11px] text-[var(--muted)] bg-[var(--subtle)] border-b border-[var(--border)]">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold">ฐาน / ชื่อใน Supabase</th>
                    <th className="px-4 py-3 text-left font-semibold">Supabase project</th>
                    <th className="px-4 py-3 text-left font-semibold">บัญชี Supabase (เมลที่สร้างฐาน)</th>
                    <th className="px-4 py-3 text-left font-semibold">ลูกค้าที่ใช้ฐานนี้ (เมล / เบอร์)</th>
                    <th className="px-4 py-3 text-left font-semibold">สาขาในฐานนี้</th>
                    <th className="px-4 py-3 text-left font-semibold">สถานะ</th>
                    <th className="px-4 py-3 text-right font-semibold">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.databases.map((d) => {
                    const owners = data.accounts.filter((a) => a.db === d.key && a.role !== "manager"); // ไม่นับผู้ดูแล (src/lib/staff.ts)
                    const orphanBranches = d.branches.filter((b) => !owners.some((a) => String(a.id) === String(b.ownerId)));
                    const editing = dbNameEdit?.key === d.key && dbNameEdit.field === "name";
                    const editingAccount = dbNameEdit?.key === d.key && dbNameEdit.field === "account";
                    return (
                      <tr key={d.key} className="align-top">
                        {/* ฐาน + ชื่อ project จริงใน Supabase */}
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold">{d.key}</div>
                          {editing ? (
                            <div className="mt-1.5 flex items-center gap-1">
                              <input
                                autoFocus
                                value={dbNameEdit.value}
                                onChange={(e) => setDbNameEdit({ key: d.key, field: "name", value: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") saveDbName();
                                  if (e.key === "Escape") setDbNameEdit(null);
                                }}
                                placeholder="ชื่อ project ใน Supabase"
                                className="w-40 px-2 py-1 rounded-lg border border-[var(--border)] bg-transparent text-xs"
                              />
                              <button onClick={saveDbName} disabled={dbNameBusy} className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50">
                                บันทึก
                              </button>
                              <button onClick={() => setDbNameEdit(null)} className="p-1 rounded-lg text-[var(--muted)] cursor-pointer">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="mt-1 flex items-center gap-1.5">
                              <span className={d.projectName ? "font-semibold" : "text-[var(--muted)] italic"}>
                                {d.projectName || "ยังไม่ได้ตั้งชื่อ"}
                              </span>
                              {d.projectNameSource !== "supabase" && (
                                <button
                                  onClick={() => setDbNameEdit({ key: d.key, field: "name", value: d.projectName || "" })}
                                  className="text-[11px] text-emerald-600 hover:underline cursor-pointer"
                                >
                                  {d.projectName ? "แก้" : "ตั้งชื่อ"}
                                </button>
                              )}
                            </div>
                          )}
                          <div className="text-[10px] text-[var(--muted)] mt-0.5">
                            {d.projectNameSource === "supabase" ? "ดึงจาก Supabase อัตโนมัติ" : d.projectNameSource === "manual" ? "ตั้งเองในหน้านี้" : ""}
                          </div>
                        </td>
                        {/* รหัส project + ลิงก์ Dashboard */}
                        <td className="px-4 py-3">
                          <div className="font-mono">{d.ref || d.host}</div>
                          {d.dashboardUrl && (
                            <a href={d.dashboardUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] text-emerald-600 hover:underline">
                              เปิด Dashboard <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </td>
                        {/* บัญชี Supabase ที่สร้าง project (พิมพ์ตั้งเอง) */}
                        <td className="px-4 py-3">
                          {editingAccount ? (
                            <div className="flex items-center gap-1">
                              <input
                                autoFocus
                                type="email"
                                value={dbNameEdit.value}
                                onChange={(e) => setDbNameEdit({ key: d.key, field: "account", value: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") saveDbName();
                                  if (e.key === "Escape") setDbNameEdit(null);
                                }}
                                placeholder="เมลที่ล็อกอิน Supabase"
                                className="w-48 px-2 py-1 rounded-lg border border-[var(--border)] bg-transparent text-xs"
                              />
                              <button onClick={saveDbName} disabled={dbNameBusy} className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50">
                                บันทึก
                              </button>
                              <button onClick={() => setDbNameEdit(null)} className="p-1 rounded-lg text-[var(--muted)] cursor-pointer">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <span className={d.supabaseAccount ? "font-semibold" : "text-[var(--muted)] italic"}>
                                {d.supabaseAccount || "ยังไม่ได้ใส่"}
                              </span>
                              <button
                                onClick={() => setDbNameEdit({ key: d.key, field: "account", value: d.supabaseAccount || "" })}
                                className="text-[11px] text-emerald-600 hover:underline cursor-pointer"
                              >
                                {d.supabaseAccount ? "แก้" : "ใส่เมล"}
                              </button>
                            </div>
                          )}
                        </td>
                        {/* ลูกค้า: ชื่อ + เมล/เบอร์ที่สมัครเว็บ */}
                        <td className="px-4 py-3">
                          {owners.length === 0 ? (
                            <span className="text-[var(--muted)]">—</span>
                          ) : (
                            <div className="space-y-2">
                              {owners.map((a) => (
                                <div key={a.id}>
                                  <div className="font-semibold">
                                    {a.name} <span className="font-mono font-normal text-[var(--muted)]">({a.id})</span>
                                  </div>
                                  <div className="text-[11px] text-[var(--muted)]">
                                    {a.email || "ไม่มีเมล"}
                                    {a.phone ? ` · ${a.phone}` : ""}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        {/* สาขา (แยกตามเจ้าของ) */}
                        <td className="px-4 py-3">
                          {d.branches.length === 0 ? (
                            <span className="text-[var(--muted)]">ยังไม่มีสาขา</span>
                          ) : (
                            <div className="space-y-2">
                              {owners.map((a) => {
                                const mine = d.branches.filter((b) => String(b.ownerId) === String(a.id));
                                if (mine.length === 0) return null;
                                return (
                                  <div key={a.id}>
                                    {owners.length > 1 && <div className="text-[10px] text-[var(--muted)]">{a.name}</div>}
                                    <div className="flex flex-wrap gap-1">
                                      {mine.map((b) => (
                                        <span key={b.propertyId} className="px-2 py-0.5 rounded-md bg-[var(--subtle)] border border-[var(--border)] text-[11px]">
                                          {b.name} <span className="font-mono text-[var(--muted)]">{b.propertyId}</span>
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                              {orphanBranches.length > 0 && (
                                <div>
                                  <div className="text-[10px] text-amber-600">ไม่มีเจ้าของ / เจ้าของอยู่ฐานอื่น</div>
                                  <div className="flex flex-wrap gap-1">
                                    {orphanBranches.map((b) => (
                                      <span key={b.propertyId} className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-[11px]">
                                        {b.name} <span className="font-mono text-[var(--muted)]">{b.propertyId}</span>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {d.error ? (
                            <Badge tone="danger">เชื่อมต่อไม่ได้</Badge>
                          ) : owners.length && owners.every((a) => !a.active) ? (
                            <Badge tone="warn">บัญชีถูกปิด</Badge>
                          ) : owners.length ? (
                            <Badge tone="info">มีเจ้าของแล้ว</Badge>
                          ) : (
                            <Badge tone="ok">ว่าง — รับลูกค้าใหม่ได้</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-end gap-1.5">
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => exportDb(d.key, "xlsx")}
                                disabled={Boolean(exportingDb) || Boolean(d.error)}
                                title="Excel — เปิดอ่านง่าย 1 ตาราง = 1 แผ่นงาน"
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
                              >
                                <Download className="w-3.5 h-3.5" /> {exportingDb === `${d.key}:xlsx` ? "กำลัง export..." : "Excel"}
                              </button>
                              <button
                                onClick={() => exportDb(d.key, "json")}
                                disabled={Boolean(exportingDb) || Boolean(d.error)}
                                title="JSON — ครบทุกช่อง ใช้กู้คืนข้อมูล"
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
                              >
                                <Download className="w-3.5 h-3.5" /> {exportingDb === `${d.key}:json` ? "กำลัง export..." : "JSON"}
                              </button>
                            </div>
                            {d.key !== "main" && !d.error && owners.every((a) => !a.active) && (owners.length > 0 || d.branches.length > 0) && (
                              <button
                                onClick={() => openReset(d.key)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-300 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" /> คืนฐาน
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="px-4 py-3 border-t border-[var(--border)] text-[11px] text-[var(--muted)] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" /> กด "เพิ่มฐานข้อมูลใหม่" แล้วทำตามขั้นตอน · ฉบับเอกสาร: docs/วิธีเพิ่มฐานข้อมูลลูกค้าใหม่.pdf · ปุ่ม "คืนฐาน" ขึ้นเมื่อบัญชีเจ้าของถูกปิดแล้วเท่านั้น
              </div>
            </section>
          )}

          {/* ---------- แพ็กเกจ & ราคา ---------- */}
          {tab === "billing" && <BillingPanel call={(b) => callDev({ code, ...b })} toast={showToast} />}

          {/* ---------- บันทึกการใช้งาน (ใครทำอะไร) ---------- */}
          {tab === "logs" && (
            <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--subtle)] border border-[var(--border)] mr-auto">
                  {([
                    ["dev", "ผู้ดูแลระบบ (dev)"],
                    ["customer", "ลูกค้า (เจ้าของ / ผู้ดูแล)"],
                  ] as const).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => {
                        setLogKind(k);
                        setLogsError("");
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        logKind === k ? "bg-[var(--card)] shadow-sm text-emerald-600" : "text-[var(--muted)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-[var(--muted)]">วันที่</span>
                  <input
                    type="date"
                    value={logFrom}
                    max={logTo || undefined}
                    onChange={(e) => setLogFrom(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs"
                  />
                  <span className="text-[var(--muted)]">ถึง</span>
                  <input
                    type="date"
                    value={logTo}
                    min={logFrom || undefined}
                    onChange={(e) => setLogTo(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs"
                  />
                  {[
                    ["วันนี้", 0],
                    ["7 วัน", 6],
                    ["30 วัน", 29],
                  ].map(([label, back]) => (
                    <button
                      key={String(label)}
                      type="button"
                      onClick={() => {
                        const today = bkkDay(new Date().toISOString());
                        const start = new Date(`${today}T00:00:00Z`);
                        start.setUTCDate(start.getUTCDate() - Number(back));
                        setLogFrom(start.toISOString().slice(0, 10));
                        setLogTo(today);
                      }}
                      className="px-2 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-semibold cursor-pointer hover:bg-[var(--subtle)]"
                    >
                      {label}
                    </button>
                  ))}
                  {(logFrom || logTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogFrom("");
                        setLogTo("");
                      }}
                      className="px-2 py-1.5 rounded-lg text-[11px] text-rose-600 cursor-pointer"
                    >
                      ล้าง
                    </button>
                  )}
                </div>
                {logKind === "customer" ? (
                  <select
                    value={custRoleFilter}
                    onChange={(e) => setCustRoleFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs cursor-pointer"
                  >
                    <option value="all">ทุกคน</option>
                    <option value="owner">เจ้าของ</option>
                    <option value="manager">ผู้จัดการ/ผู้ดูแล</option>
                    <option value="system">ระบบอัตโนมัติ / LINE</option>
                    <option value="dev">dev ทำแทนลูกค้า</option>
                  </select>
                ) : (
                <select
                  value={logDevFilter}
                  onChange={(e) => setLogDevFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs cursor-pointer"
                >
                  <option value="all">ทุกคน</option>
                  {Array.from(new Set([...logDevs, ...logs.map((l) => l.dev_name || "").filter(Boolean)])).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                  <option value="__unknown">ใส่รหัสผิด (ไม่รู้ว่าใคร)</option>
                </select>
                )}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                  <input
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="ค้นหา บัญชี ฐาน การกระทำ..."
                    className="pl-8 pr-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs w-56"
                  />
                </div>
                <button
                  onClick={loadLogs}
                  disabled={logsLoading}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${logsLoading ? "animate-spin" : ""}`} /> รีเฟรช
                </button>
              </div>

              {logKind === "customer" ? (
                <>
                  {custMissing.length > 0 && (
                    <div className="px-4 py-3 text-xs bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-400">
                      ฐาน {custMissing.join(", ")} ยังไม่ได้สร้างตาราง log ลูกค้า — รัน <code className="font-mono">docs/supabase_audit_logs.sql</code> ใน SQL Editor ของฐานนั้น
                    </div>
                  )}
                  {logsError && <div className="px-4 py-3 text-xs text-rose-600">{logsError}</div>}
                  {(() => {
                    const q = logSearch.trim().toLowerCase();
                    const rows = custLogs.filter((l) => {
                      if (!inDateRange(l.created_at, logFrom, logTo)) return false;
                      if (custRoleFilter !== "all" && l.user_role !== custRoleFilter) return false;
                      if (!q) return true;
                      return [l.user_name, l.user_id, l.user_role_title, l.branch_name, l.db, l.description, l.entity_id, JSON.stringify(l.changes || "")]
                        .join(" ")
                        .toLowerCase()
                        .includes(q);
                    });
                    return (
                      <>
                      <table className="w-full text-xs">
                        <thead className="text-[11px] text-[var(--muted)] bg-[var(--subtle)] border-b border-[var(--border)]">
                          <tr>
                            <th className="px-4 py-3 text-left font-semibold">เวลา</th>
                            <th className="px-4 py-3 text-left font-semibold">ผู้ทำ</th>
                            <th className="px-4 py-3 text-left font-semibold">ฐาน / สาขา</th>
                            <th className="px-4 py-3 text-left font-semibold">การกระทำ</th>
                            <th className="px-4 py-3 text-left font-semibold">รายละเอียด</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {rows.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-8 text-center text-[var(--muted)]">
                                {logsLoading ? "กำลังโหลด..." : "ยังไม่มีบันทึก"}
                              </td>
                            </tr>
                          ) : (
                            rows.slice((logPage - 1) * logPageSize, logPage * logPageSize).map((l) => {
                              const key = l.id * 100 + l.db.length;
                              const hasChanges = Array.isArray(l.changes) && l.changes.length > 0;
                              return (
                                <tr key={`${l.db}-${l.id}`} className={l.action === "RESET" ? "bg-rose-500/5" : "align-top"}>
                                  <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px]">
                                    {new Date(l.created_at).toLocaleString("th-TH", {
                                      timeZone: "Asia/Bangkok",
                                      day: "2-digit",
                                      month: "2-digit",
                                      year: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                      second: "2-digit",
                                    })}
                                  </td>
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    <div className="font-semibold">{l.user_name || "-"}</div>
                                    <div className="mt-0.5 flex items-center gap-1">
                                      <Badge tone={l.user_role === "owner" ? "info" : l.user_role === "manager" ? "warn" : l.user_role === "dev" ? "danger" : "muted"}>
                                        {l.user_role_title || l.user_role}
                                      </Badge>
                                      {l.user_id && <span className="font-mono text-[10px] text-[var(--muted)]">{l.user_id}</span>}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    <div className="font-mono font-bold">{l.db}</div>
                                    <div className="text-[11px] text-[var(--muted)]">
                                      {l.branch_name || "-"} {l.property_id ? <span className="font-mono">({l.property_id})</span> : null}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    <Badge tone={l.action === "RESET" || l.action === "DELETE" ? "danger" : l.action === "UPDATE" ? "warn" : "info"}>
                                      {CUSTOMER_ACTION_TH[l.action] || l.action}
                                    </Badge>
                                    <div className="text-[11px] text-[var(--muted)] mt-0.5">{CUSTOMER_ENTITY_TH[l.entity] || l.entity}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div>{l.description}</div>
                                    {hasChanges && (
                                      <>
                                        <button
                                          onClick={() => setOpenChanges(openChanges === key ? null : key)}
                                          className="mt-1 text-[11px] text-emerald-600 hover:underline cursor-pointer"
                                        >
                                          {openChanges === key ? "ซ่อน" : `ดูค่าที่เปลี่ยน (${l.changes!.flatMap(expandChange).length})`}
                                        </button>
                                        {openChanges === key && (
                                          <table className="mt-2 w-full text-[11px] border border-[var(--border)] rounded-lg overflow-hidden">
                                            <thead className="bg-[var(--subtle)] text-[var(--muted)]">
                                              <tr>
                                                <th className="px-2 py-1.5 text-left font-semibold">ช่อง</th>
                                                <th className="px-2 py-1.5 text-left font-semibold">ค่าเดิม</th>
                                                <th className="px-2 py-1.5 text-left font-semibold">ค่าใหม่</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[var(--border)]">
                                              {l.changes!.flatMap(expandChange).map((c, i) => (
                                                <tr key={i}>
                                                  <td className="px-2 py-1.5 font-semibold ">{c.field}</td>
                                                  <td className="px-2 py-1.5 text-rose-600 break-all">{showChangeValue(c.from)}</td>
                                                  <td className="px-2 py-1.5 text-emerald-600 break-all">{showChangeValue(c.to)}</td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        )}
                                      </>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                      <Pager total={rows.length} page={logPage} size={logPageSize} onPage={setLogPage} onSize={setLogPageSize} />
                      </>
                    );
                  })()}
                </>
              ) : logsNeedSql ? (
                <div className="p-6 text-xs space-y-1">
                  <div className="font-bold text-amber-600">ยังไม่ได้สร้างตารางเก็บ log</div>
                  <div className="text-[var(--muted)]">
                    รัน <code className="font-mono">docs/supabase_dev_audit_logs.sql</code> ใน SQL Editor ของฐาน main แล้วกดรีเฟรช
                  </div>
                </div>
              ) : logsError ? (
                <div className="p-6 text-xs text-rose-600">{logsError}</div>
              ) : (
                (() => {
                  const q = logSearch.trim().toLowerCase();
                  const rows = [...logs, ...devInAccount]
                    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
                    .filter((l) => {
                    if (!inDateRange(l.created_at, logFrom, logTo)) return false;
                    if (logDevFilter === "__unknown" ? l.dev_name : logDevFilter !== "all" && l.dev_name !== logDevFilter) return false;
                    if (!q) return true;
                    return [l.dev_name, ACTION_LABELS[l.action] || l.action, l.target, describeLogDetail(l), l.error, l.ip]
                      .join(" ")
                      .toLowerCase()
                      .includes(q);
                  });
                  return (
                    <>
                    <table className="w-full text-xs">
                      <thead className="text-[11px] text-[var(--muted)] bg-[var(--subtle)] border-b border-[var(--border)]">
                        <tr>
                          <th className="px-4 py-3 text-left font-semibold">เวลา</th>
                          <th className="px-4 py-3 text-left font-semibold">ผู้ดูแล</th>
                          <th className="px-4 py-3 text-left font-semibold">การกระทำ</th>
                          <th className="px-4 py-3 text-left font-semibold">กับ</th>
                          <th className="px-4 py-3 text-left font-semibold">รายละเอียด</th>
                          <th className="px-4 py-3 text-left font-semibold">ผล</th>
                          <th className="px-4 py-3 text-left font-semibold">IP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {rows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-[var(--muted)]">
                              {logsLoading ? "กำลังโหลด..." : "ยังไม่มีบันทึก"}
                            </td>
                          </tr>
                        ) : (
                          rows.slice((logPage - 1) * logPageSize, logPage * logPageSize).map((l) => (
                            <tr key={l.id} className={l.success ? "" : "bg-rose-500/5"}>
                              <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px]">
                                {new Date(l.created_at).toLocaleString("th-TH", {
                                  timeZone: "Asia/Bangkok",
                                  day: "2-digit",
                                  month: "2-digit",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  second: "2-digit",
                                })}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap font-semibold">
                                {l.dev_name || <span className="text-rose-600">ไม่รู้ว่าใคร</span>}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <Badge tone={DANGER_ACTIONS.has(l.action) || l.action === "inAccount" ? "warn" : l.action === "login" ? "muted" : l.action === "impersonate" ? "danger" : "info"}>
                                  {ACTION_LABELS[l.action] || l.action}
                                </Badge>
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                {l.target || "—"}
                                {l.action === "impersonate" && !l.detail?.accountName && (() => {
                                  const id = String(l.target || "").replace(/^บัญชี /, "");
                                  const acc = data.accounts.find((a) => a.id === id);
                                  return acc ? <span className="text-[var(--muted)]"> ({acc.name})</span> : null;
                                })()}
                              </td>
                              <td className="px-4 py-3 text-[var(--muted)]">
                                {describeLogDetail(l) || "—"}
                                {Array.isArray(l.changes) && l.changes.length > 0 && (
                                  <details className="mt-1">
                                    <summary className="text-[11px] text-emerald-600 cursor-pointer">
                                      ดูค่าที่เปลี่ยน ({l.changes.flatMap(expandChange).length})
                                    </summary>
                                    <table className="mt-1 w-full text-[11px] border border-[var(--border)]">
                                      <tbody className="divide-y divide-[var(--border)]">
                                        {l.changes.flatMap(expandChange).map((c, i) => (
                                          <tr key={i}>
                                            <td className="px-2 py-1 font-semibold text-[var(--foreground)]">{c.field}</td>
                                            <td className="px-2 py-1 text-rose-600 break-all">{showChangeValue(c.from)}</td>
                                            <td className="px-2 py-1 text-emerald-600 break-all">{showChangeValue(c.to)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </details>
                                )}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                {l.success ? (
                                  <Badge tone="ok">สำเร็จ</Badge>
                                ) : (
                                  <span title={l.error || ""}>
                                    <Badge tone="danger">ไม่สำเร็จ</Badge>
                                  </span>
                                )}
                                {!l.success && l.error && <div className="text-[10px] text-rose-600 mt-1 max-w-[220px] truncate">{l.error}</div>}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-[var(--muted)]">{l.ip || "—"}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                    <Pager total={rows.length} page={logPage} size={logPageSize} onPage={setLogPage} onSize={setLogPageSize} />
                    </>
                  );
                })()
              )}
              <div className="px-4 py-3 border-t border-[var(--border)] text-[11px] text-[var(--muted)] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" /> ไม่เก็บรหัส กุญแจ หรือรหัสผ่านใน log · ลบ log จากหน้านี้ไม่ได้
              </div>
            </section>
          )}

          {/* ---------- คืนฐาน (ล้างข้อมูลหอทั้งหมด) ---------- */}
          {resetTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/60" onClick={() => !resetBusy && setResetTarget(null)} />
              <div className="relative w-full max-w-lg rounded-2xl bg-[var(--card)] border-2 border-rose-500/40 shadow-2xl p-6 space-y-4 text-xs max-h-[calc(100dvh-2rem)] overflow-y-auto">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold">คืนฐาน {resetTarget} ให้ลูกค้าใหม่</h3>
                  <button onClick={() => !resetBusy && setResetTarget(null)} className="p-1.5 rounded-lg text-[var(--muted)] cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {resetDone ? (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4" /> คืนฐาน {resetDone.db} แล้ว — ลูกค้าใหม่ที่สมัครจะได้ฐานนี้
                    </div>
                    <div>
                      ลบข้อมูลไป:{" "}
                      {Object.entries(resetDone.counts)
                        .filter(([, n]) => n > 0)
                        .map(([t, n]) => `${t} ${n}`)
                        .join(" · ") || "ไม่มีข้อมูล"}
                    </div>
                    <div>
                      ไฟล์สำรองบนเครื่องเซิร์ฟเวอร์: <code className="font-mono">{resetDone.backupFile}</code>
                    </div>
                    <div className="flex justify-end">
                      <button onClick={() => setResetTarget(null)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">
                        ปิด
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 space-y-1 text-rose-700 dark:text-rose-400">
                      <div className="font-bold">⚠ ลบข้อมูลหอในฐานนี้ทั้งหมด — กู้คืนจากหน้าเว็บไม่ได้</div>
                      <div>สาขา ห้อง ผู้เช่า สัญญา บิล สลิป มิเตอร์ แจ้งซ่อม รายจ่าย log · บัญชีเจ้าของเดิมจะล็อกอินไม่ได้อีก</div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] p-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold">1. แนะนำ: Export สำรองเก็บไว้ก่อน</div>
                        <div className="text-[var(--muted)]">ระบบสำรองไว้ในเครื่องเซิร์ฟเวอร์ (โฟลเดอร์ backups/) ให้อีกชุดอัตโนมัติ</div>
                      </div>
                      <div className="flex flex-col gap-1">
                        <button
                          onClick={() => exportDb(resetTarget, "xlsx")}
                          disabled={Boolean(exportingDb)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border)] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
                        >
                          <Download className="w-3.5 h-3.5" /> {exportingDb === `${resetTarget}:xlsx` ? "กำลัง export..." : "Excel"}
                        </button>
                        <button
                          onClick={() => exportDb(resetTarget, "json")}
                          disabled={Boolean(exportingDb)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border)] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
                        >
                          <Download className="w-3.5 h-3.5" /> {exportingDb === `${resetTarget}:json` ? "กำลัง export..." : "JSON"}
                        </button>
                      </div>
                    </div>
                    <label className="block space-y-1">
                      <span className="font-semibold">
                        2. พิมพ์ชื่อฐาน <code className="font-mono text-rose-600">{resetTarget}</code> เพื่อยืนยัน
                      </span>
                      <input
                        value={resetConfirmName}
                        onChange={(e) => {
                          setResetConfirmName(e.target.value);
                          setResetError("");
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-transparent font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-semibold">3. ใส่รหัสผู้ดูแลระบบอีกครั้ง</span>
                      <input
                        type="password"
                        autoComplete="off"
                        value={resetConfirmCode}
                        onChange={(e) => {
                          setResetConfirmCode(e.target.value);
                          setResetError("");
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-transparent"
                      />
                    </label>
                    {resetError && <div className="text-rose-600 font-semibold">{resetError}</div>}
                    <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                      <button onClick={() => setResetTarget(null)} disabled={resetBusy} className="px-4 py-2 rounded-xl border border-[var(--border)] font-semibold cursor-pointer">
                        ยกเลิก
                      </button>
                      <button
                        onClick={runReset}
                        disabled={resetBusy || resetConfirmName.trim() !== resetTarget || !resetConfirmCode}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-40 cursor-pointer"
                      >
                        {resetBusy ? "กำลังสำรองและล้างข้อมูล..." : "ยืนยันคืนฐาน"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Modal: เพิ่มฐานข้อมูลใหม่ (ทีละขั้น) */}
      {addDbOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => !dbBusy && setAddDbOpen(false)} />
          <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-[var(--card)] rounded-2xl shadow-2xl border border-[var(--border)]">
            <div className="sticky top-0 z-10 px-5 py-4 border-b border-[var(--border)] bg-[var(--card)] flex items-center justify-between">
              <h2 className="text-base font-bold flex items-center gap-2"><Database className="w-4 h-4 text-emerald-600" /> เพิ่มฐานข้อมูลใหม่</h2>
              <button onClick={() => setAddDbOpen(false)} className="p-1 rounded-lg hover:bg-[var(--subtle)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {dbDone ? (
              <div className="p-6 space-y-4 text-sm">
                <div className="flex items-center gap-2 text-emerald-600 font-bold text-base"><CheckCircle2 className="w-5 h-5" /> เพิ่มฐาน {dbDone.key} ลงไฟล์ .env แล้ว</div>
                <ol className="list-decimal pl-5 space-y-1.5 text-xs">
                  <li><b>รีสตาร์ทเว็บ:</b> ที่เทอร์มินัลกด Ctrl+C แล้ว <code>npm run dev</code></li>
                  <li>กลับมาหน้านี้ → แท็บฐานข้อมูล ฐาน {dbDone.key} จะขึ้นสถานะ <b>“ว่าง — รับลูกค้าใหม่ได้”</b></li>
                  <li>ลูกค้าใหม่สมัคร 1 คน จะได้ฐานนี้อัตโนมัติ</li>
                </ol>
                <p className="text-[11px] text-[var(--muted)]">สำรอง .env เดิมไว้ที่ไฟล์ {dbDone.backup} (ไม่ขึ้น GitHub)</p>
                <div className="flex justify-end"><button onClick={() => setAddDbOpen(false)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">เสร็จ</button></div>
              </div>
            ) : (
              <div className="p-5 space-y-5 text-xs">
                {/* ขั้น 1 */}
                <div className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">1</span>
                  <div className="space-y-1.5 flex-1">
                    <div className="font-bold text-sm">สร้าง project ใหม่ใน Supabase</div>
                    <p className="text-[var(--muted)]">ตั้งชื่อ เช่น pakdee-db3 · Region: Southeast Asia (Singapore) · จดรหัสผ่านฐานข้อมูลไว้ · แผนฟรีได้ 2 project ต่อบัญชี Supabase</p>
                    <a href="https://supabase.com/dashboard/new" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border)] font-semibold hover:bg-[var(--subtle)]">
                      เปิดหน้าสร้าง project <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
                {/* ขั้น 2 */}
                <div className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">2</span>
                  <div className="space-y-1.5 flex-1">
                    <div className="font-bold text-sm">สร้างตาราง (รัน SQL)</div>
                    <p className="text-[var(--muted)]">project ใหม่ → SQL Editor → New query → วาง SQL ที่คัดลอก → Run · ตอนท้ายต้องขึ้นรายชื่อ 17 ตาราง · <b className="text-rose-600">ห้ามรันกับฐานที่มีข้อมูลแล้ว</b></p>
                    <div className="flex items-center gap-2">
                      <button onClick={copySetupSql} disabled={!setupSql} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold disabled:opacity-40 cursor-pointer">
                        <Copy className="w-3.5 h-3.5" /> {sqlCopied ? "คัดลอกแล้ว ✓" : "คัดลอก SQL สร้างตาราง"}
                      </button>
                      <span className="text-[10px] text-[var(--muted)]">{setupSql ? `${setupSql.split("\n").length} บรรทัด` : "กำลังโหลด..."}</span>
                    </div>
                  </div>
                </div>
                {/* ขั้น 3 */}
                <div className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">3</span>
                  <div className="space-y-2 flex-1">
                    <div className="font-bold text-sm">ใส่กุญแจของฐานใหม่</div>
                    <p className="text-[var(--muted)]">project ใหม่ → Project Settings → API Keys</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="font-semibold">ชื่อฐาน</span>
                        <input value={newDb.key} onChange={(e) => setNewDb({ ...newDb, key: e.target.value })} placeholder="อัตโนมัติ เช่น db3" className={input + " font-mono"} />
                      </label>
                      <label className="space-y-1 sm:col-span-2">
                        <span className="font-semibold">Project URL</span>
                        <input value={newDb.url} onChange={(e) => { setNewDb({ ...newDb, url: e.target.value }); setDbTest(null); }} placeholder="https://xxxx.supabase.co" className={input + " font-mono"} />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span className="font-semibold">Publishable key <span className="font-normal text-[var(--muted)]">(sb_publishable_...)</span></span>
                      <input value={newDb.anonKey} onChange={(e) => { setNewDb({ ...newDb, anonKey: e.target.value }); setDbTest(null); }} className={input + " font-mono"} autoComplete="off" />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-semibold">Secret key <span className="font-normal text-[var(--muted)]">(sb_secret_... — ความลับ)</span></span>
                      <input type="password" value={newDb.secretKey} onChange={(e) => { setNewDb({ ...newDb, secretKey: e.target.value }); setDbTest(null); }} className={input + " font-mono"} autoComplete="off" />
                    </label>
                  </div>
                </div>
                {/* ขั้น 4 */}
                <div className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">4</span>
                  <div className="space-y-2 flex-1">
                    <div className="font-bold text-sm">ทดสอบ แล้วเพิ่มฐาน</div>
                    {dbTest && (
                      dbTest.ok ? (
                        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold">✓ เชื่อมต่อได้ · มีครบ {dbTest.tables} ตาราง · กุญแจถูกต้อง</div>
                      ) : (
                        <div className="px-3 py-2 rounded-lg bg-rose-500/10 text-rose-600 space-y-0.5">
                          {dbTest.problems.map((p) => <div key={p}>✗ {p}</div>)}
                        </div>
                      )
                    )}
                    {modalError && <div className="text-rose-600">{modalError}</div>}
                    <div className="flex flex-wrap gap-2">
                      <button onClick={testNewDb} disabled={dbBusy || !newDb.url || !newDb.anonKey || !newDb.secretKey} className="px-4 py-2 rounded-xl border border-[var(--border)] font-semibold disabled:opacity-40 cursor-pointer">
                        {dbBusy ? "กำลังทดสอบ..." : "ทดสอบการเชื่อมต่อ"}
                      </button>
                      <button onClick={addNewDb} disabled={dbBusy || !dbTest?.ok} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-40 cursor-pointer">
                        เพิ่มฐาน (บันทึกลง .env)
                      </button>
                    </div>
                    <p className="text-[10px] text-[var(--muted)]">ระบบสำรอง .env เดิมไว้ก่อนแก้ทุกครั้ง · ใช้ได้ตอนรันในเครื่อง (npm run dev) · เพิ่มแล้วต้องรีสตาร์ทเว็บ</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-[60] px-4 py-3 rounded-xl bg-[var(--card)] border border-emerald-500/40 shadow-lg text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {toast}
        </div>
      )}

      {/* Modal: LINE OA */}
      {lineEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => !busy && setLineEdit(null)} />
          <div className="relative w-full max-w-lg bg-[var(--card)] rounded-2xl p-5 space-y-4 shadow-2xl border border-[var(--border)] max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold">LINE OA — {lineEdit.branch.name}</h2>
                <p className="text-[11px] text-[var(--muted)] mt-1">ฐาน {lineEdit.db} · สาขา {lineEdit.branch.propertyId} · ช่องว่าง = ไม่เปลี่ยน · 1 OA ใช้ได้กับ 1 บัญชี</p>
              </div>
              <button onClick={() => setLineEdit(null)} className="p-1 rounded-lg hover:bg-[var(--subtle)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Channel Access Token (Long-lived) {lineEdit.branch.tokenTail && <span className="text-[var(--muted)] font-normal">ปัจจุบัน {lineEdit.branch.tokenTail}</span>}</span>
              <textarea rows={3} value={lineForm.token} onChange={(e) => setLineForm({ ...lineForm, token: e.target.value })} className={input + " font-mono"} autoComplete="off" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Channel Secret {lineEdit.branch.secretTail && <span className="text-[var(--muted)] font-normal">ปัจจุบัน {lineEdit.branch.secretTail}</span>}</span>
              <input value={lineForm.secret} onChange={(e) => setLineForm({ ...lineForm, secret: e.target.value })} className={input + " font-mono"} autoComplete="off" />
            </label>
            <label className="flex items-start gap-2 p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={lineForm.applyToAll}
                onChange={(e) => setLineForm({ ...lineForm, applyToAll: e.target.checked })}
                className="mt-0.5"
              />
              <span>
                <span className="font-semibold">ใช้ OA นี้กับทุกสาขาของเจ้าของคนนี้</span>
                <span className="block text-[var(--muted)]">
                  ไม่ติ๊ก = ตั้งเฉพาะสาขา "{lineEdit.branch.name}" (แต่ละสาขามี OA ของตัวเอง) · ติ๊ก = OA เดียว ผู้เช่าเลือกอาคารในแชต
                </span>
              </span>
            </label>
            {modalError && <div className="text-xs text-rose-600">{modalError}</div>}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
              {lineEdit.branch.tokenTail || lineEdit.branch.secretTail ? (
                <button disabled={busy} onClick={() => window.confirm(lineForm.applyToAll ? "ลบ LINE OA ของทุกสาขาของเจ้าของคนนี้?" : `ลบ LINE OA ของสาขา ${lineEdit.branch.name}?`) && saveLine(true)} className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 text-xs font-semibold cursor-pointer">
                  ลบ LINE OA
                </button>
              ) : <span />}
              <div className="flex gap-2">
                <button disabled={busy} onClick={() => setLineEdit(null)} className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer">ยกเลิก</button>
                <button disabled={busy || (!lineForm.token.trim() && !lineForm.secret.trim())} onClick={() => saveLine()} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">
                  {busy ? "กำลังบันทึก..." : "บันทึก"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: เปลี่ยนรหัสผ่าน */}
      {pwdEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => !busy && setPwdEdit(null)} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void savePassword();
            }}
            className="relative w-full max-w-md bg-[var(--card)] rounded-2xl p-5 space-y-4 shadow-2xl border border-[var(--border)]"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold">เปลี่ยนรหัสผ่าน — {pwdEdit.name}</h2>
                <p className="text-[11px] text-[var(--muted)] mt-1">{pwdEdit.id} · {pwdEdit.phone} · ลูกค้าต้องล็อกอินใหม่ด้วยรหัสนี้ (บอกลูกค้าเอง)</p>
              </div>
              <button type="button" onClick={() => setPwdEdit(null)} className="p-1 rounded-lg hover:bg-[var(--subtle)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)</span>
              <input type="text" value={pwdForm.pwd} onChange={(e) => setPwdForm({ ...pwdForm, pwd: e.target.value })} className={input} autoComplete="new-password" autoFocus />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">ยืนยันรหัสผ่านใหม่</span>
              <input type="text" value={pwdForm.confirm} onChange={(e) => setPwdForm({ ...pwdForm, confirm: e.target.value })} className={input} autoComplete="new-password" />
            </label>
            {modalError && <div className="text-xs text-rose-600">{modalError}</div>}
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" disabled={busy} onClick={() => setPwdEdit(null)} className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer">ยกเลิก</button>
              <button type="submit" disabled={busy || !pwdForm.pwd} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">
                {busy ? "กำลังบันทึก..." : "เปลี่ยนรหัสผ่าน"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
