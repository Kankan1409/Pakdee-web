import { effectiveOwner, userOwnsBranch } from "@/lib/branch-ownership";
import { guessAuditPage, normalizeAuditPage } from "@/lib/audit-pages";
import { isReleasedDb, normalizeDbKey } from "@/lib/db-registry";
import { parseStaffTags } from "@/lib/staff";

/**
 * log ลูกค้า (audit_logs) ทีละบัญชี สำหรับหน้าผู้ดูแลระบบ — ฝั่งเซิร์ฟเวอร์เท่านั้น (ใช้ service key)
 * 1 แถวเป็นของบัญชีเดียวเสมอ (logOwnerId) → log ของลูกค้าคนละรายไม่ปนกัน แม้อยู่ฐานเดียวกัน
 */

/** ดึงได้สูงสุดต่อครั้ง (เท่าเพดานของ Supabase) — เกิน = บอกให้เลือกช่วงวันที่ */
export const CUSTOMER_LOG_LIMIT = 1000;
/** log ที่หาเจ้าของไม่เจอ (เช่น สาขาถูกลบก่อนมีคอลัมน์ account_id) */
export const UNKNOWN_ACCOUNT = "__unknown";

export interface LogRange {
  from?: string;
  to?: string;
}
interface Profile {
  id: string;
  phone?: string | null;
  role?: string | null;
  data_db?: string | null;
  assigned_branch_ids?: string[] | null;
}
interface Branch {
  id: string;
  name: string;
  owner_id?: string | null;
  owner_phone?: string | null;
}

/** บัญชีเจ้าของ → ตัวเอง · ผู้ดูแล → เจ้าของที่สร้างบัญชี · ไม่รู้จัก → "" */
function ownerOfAccount(id: unknown, profiles: Profile[]): string {
  const p = id ? profiles.find((x) => String(x.id) === String(id)) : null;
  if (!p) return "";
  if (p.role !== "manager") return String(p.id);
  const ownerId = parseStaffTags(p.assigned_branch_ids as any).ownerId;
  return effectiveOwner({ id: String(p.id), role: "manager", ownerId })?.id || "";
}

const ownsBranch = (b: Branch, p: Profile) =>
  userOwnsBranch({ id: b.id, ownerId: b.owner_id || "", ownerPhone: b.owner_phone || "" }, { id: String(p.id), phone: p.phone || "" });

/** log แถวนี้เป็นของบัญชีเจ้าของไหน: account_id → คนที่ทำ → เจ้าของสาขา · "" = ไม่รู้ */
export function logOwnerId(
  row: { account_id?: string | null; user_id?: string | null; property_id?: string | null },
  profiles: Profile[],
  branches: Branch[]
): string {
  const known = ownerOfAccount(row.account_id, profiles) || ownerOfAccount(row.user_id, profiles);
  if (known) return known;
  const branch = branches.find((b) => String(b.id) === String(row.property_id || ""));
  const owner = branch && profiles.find((p) => p.role !== "manager" && ownsBranch(branch, p));
  return owner ? String(owner.id) : "";
}

/** ค่าที่ใส่ในตัวกรอง in.(...) ของ PostgREST */
const inList = (ids: string[]) => `(${ids.map((v) => `"${v.replace(/["\\]/g, "")}"`).join(",")})`;

async function readLogs(db: any, range: LogRange, orFilter: (withAccount: boolean) => string) {
  const run = (withAccount: boolean) => {
    let q = db.from("audit_logs").select("*");
    if (range.from) q = q.gte("created_at", range.from);
    if (range.to) q = q.lte("created_at", range.to);
    const filter = orFilter(withAccount);
    if (filter) q = q.or(filter);
    return q.order("created_at", { ascending: false }).limit(CUSTOMER_LOG_LIMIT);
  };
  const first = await run(true);
  // ยังไม่ได้รัน docs/supabase_audit_logs_account_page.sql → ใช้คนที่ทำ + สาขาแทน
  if (first.error && /account_id/.test(first.error.message)) return run(false);
  return first;
}

/** log ของบัญชีเดียว (หรือ UNKNOWN_ACCOUNT = แถวที่หาเจ้าของไม่เจอ จากทุกฐาน) ล่าสุดก่อน */
export async function readCustomerLogs(opts: {
  accountId: string;
  range?: LogRange;
  profiles: Profile[];
  dbKeys: string[];
  client: (dbKey: string) => any;
}) {
  const { accountId, profiles, client, range = {} } = opts;
  const unknown = accountId === UNKNOWN_ACCOUNT;
  const account = profiles.find((p) => String(p.id) === accountId && p.role !== "manager");
  if (!unknown && !account) return { ok: false as const, error: "ไม่พบบัญชีลูกค้านี้" };

  const logs: any[] = [];
  const missingDbs: string[] = [];
  const needsColumnsDbs: string[] = [];
  const errors: string[] = [];
  let branches: { id: string; name: string }[] = [];
  let truncated = false;
  const released = Boolean(account && isReleasedDb(account.data_db));
  const dbKeys = unknown ? opts.dbKeys : released ? [] : [normalizeDbKey(account!.data_db)];

  for (const key of dbKeys) {
    const db = client(key);
    if (!db) {
      errors.push(`${key}: ไม่มี service key ของฐานนี้`);
      continue;
    }
    const props = await db.from("properties").select("*");
    // อ่านสาขาไม่ได้ = บอกเจ้าของไม่ได้ → ไม่เดา
    if (props.error) {
      errors.push(`${key}: ${props.error.message}`);
      continue;
    }
    const all = (props.data || []) as Branch[];
    const mine = account ? all.filter((b) => ownsBranch(b, account)) : [];
    if (account) branches = mine.map((b) => ({ id: String(b.id), name: b.name }));

    const people = profiles.filter((p) => ownerOfAccount(p.id, profiles) === accountId).map((p) => String(p.id));
    const { data, error } = await readLogs(db, range, (withAccount) =>
      unknown
        ? ""
        : [
            ...(withAccount ? [`account_id.in.${inList(people)}`] : []),
            `user_id.in.${inList(people)}`,
            ...(mine.length ? [`property_id.in.${inList(mine.map((b) => String(b.id)))}`] : []),
          ].join(",")
    );
    if (error) {
      if (/audit_logs/.test(error.message)) missingDbs.push(key);
      else errors.push(`${key}: ${error.message}`);
      continue;
    }
    const rows = (data || []) as any[];
    if (rows.length >= CUSTOMER_LOG_LIMIT) truncated = true;
    if (rows.length && !("account_id" in rows[0])) needsColumnsDbs.push(key);
    const nameOf = new Map(all.map((b) => [String(b.id), b.name]));
    for (const l of rows) {
      // ตัวกรองข้างบนเผื่อกว้างไว้ — ตัดสินเจ้าของตรงนี้ที่เดียว
      if (logOwnerId(l, profiles, all) !== (unknown ? "" : accountId)) continue;
      const page = normalizeAuditPage(l.page);
      logs.push({
        ...l,
        db: key,
        branch_name: nameOf.get(String(l.property_id)) || "",
        page: page || guessAuditPage(l.entity, l.description),
        page_guessed: !page,
      });
    }
  }
  logs.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { ok: true as const, logs, branches, missingDbs, needsColumnsDbs, errors, truncated, released };
}
