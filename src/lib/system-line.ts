// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — LINE OA ของ PAKDEE (ไม่ใช่ OA ของหอลูกค้า)
// ใช้: เตือนเจ้าของหอให้ต่ออายุแพ็กเกจ + รับสลิปในแชตแล้วต่ออายุอัตโนมัติ (ผู้ใช้เลือกแบบ ข 2026-12-03)
import { MAIN_DB_KEY, normalizeDbKey } from "@/lib/db-registry";
import { getBillingConfig, ownerAccountStatus, PaidPlan, service } from "@/lib/billing";
import { isAccountSubId, branchLockState, GRACE_DAYS, hasGrace } from "@/lib/plan-rules";
import { getSystemSetting, setSystemSetting } from "@/lib/system-settings";
import { generatePromptPayQRCodeUrl } from "@/lib/promptpay";
import { pushLineMessage } from "@/lib/line/line-client";

/**
 * ตั้งในหน้าผู้ดูแลระบบ → แพ็กเกจ & ราคา → "LINE OA ของ PAKDEE"
 *   system_settings "system_line_oa" = { token, secret, addFriendUrl }
 * Webhook ของ OA นี้ = <เว็บ>/api/line/system-webhook
 * ตาราง: owner_line_links / owner_line_codes / plan_reminder_logs (docs/supabase_plan_line.sql)
 */

export const SYSTEM_LINE_KEY = "system_line_oa";
export interface SystemLine {
  token: string;
  secret: string;
  addFriendUrl: string;
}

export async function getSystemLine(): Promise<SystemLine> {
  try {
    const c = JSON.parse((await getSystemSetting(SYSTEM_LINE_KEY)) || "{}");
    return { token: String(c.token || ""), secret: String(c.secret || ""), addFriendUrl: String(c.addFriendUrl || "") };
  } catch {
    return { token: "", secret: "", addFriendUrl: "" };
  }
}

/** undefined = ไม่แก้ · "" = ลบ */
export async function saveSystemLine(input: { token?: string; secret?: string; addFriendUrl?: string }): Promise<string | null> {
  const cur = await getSystemLine();
  const pick = (v: unknown, old: string) => (v === undefined || v === null ? old : String(v).trim());
  const next = {
    token: pick(input.token, cur.token),
    secret: pick(input.secret, cur.secret),
    addFriendUrl: pick(input.addFriendUrl, cur.addFriendUrl),
  };
  if (next.addFriendUrl && !/^https:\/\/(lin\.ee|line\.me)\//.test(next.addFriendUrl)) {
    return "ลิงก์เพิ่มเพื่อนต้องขึ้นต้นด้วย https://lin.ee/ หรือ https://line.me/";
  }
  return setSystemSetting(SYSTEM_LINE_KEY, JSON.stringify(next));
}

const tail = (v: string) => (v ? `…${v.slice(-4)}` : "");
export async function systemLineSummary() {
  const c = await getSystemLine();
  return { tokenTail: tail(c.token), secretTail: tail(c.secret), addFriendUrl: c.addFriendUrl, ready: Boolean(c.token && c.secret) };
}

// ---------------------------------------------------------------------------
// ผูก LINE เจ้าของหอ
// ---------------------------------------------------------------------------
export async function createLinkCode(accountId: string): Promise<{ code: string; expiresAt: string } | { error: string }> {
  const main = service(MAIN_DB_KEY);
  if (!main) return { error: "ระบบยังไม่พร้อม" };
  await main.from("owner_line_codes").delete().eq("account_id", accountId);
  for (let i = 0; i < 5; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const { error } = await main.from("owner_line_codes").insert({ code, account_id: accountId, expires_at: expiresAt });
    if (!error) return { code, expiresAt };
    if (/owner_line_codes/.test(error.message)) return { error: "ระบบเตือนทาง LINE ยังไม่พร้อม — กรุณาติดต่อทีมงาน PAKDEE" };
  }
  return { error: "สร้างรหัสไม่สำเร็จ ลองใหม่อีกครั้ง" };
}

export async function linkByCode(code: string, lineUserId: string, displayName: string): Promise<{ account?: any; error?: string }> {
  const main = service(MAIN_DB_KEY);
  if (!main) return { error: "ระบบยังไม่พร้อม" };
  const { data: row } = await main.from("owner_line_codes").select("*").eq("code", code).maybeSingle();
  if (!row || new Date(row.expires_at).getTime() < Date.now()) return { error: "รหัสไม่ถูกต้องหรือหมดอายุแล้ว — ขอรหัสใหม่ที่หน้า แพ็กเกจ & อัปเกรด" };
  const { data: account } = await main.from("user_profiles").select("*").eq("id", row.account_id).maybeSingle();
  if (!account) return { error: "ไม่พบบัญชี" };
  // LINE หนึ่งคนผูกได้บัญชีเดียว / บัญชีหนึ่งผูกได้ LINE เดียว (ผูกใหม่ = แทนของเดิม)
  await main.from("owner_line_links").delete().or(`account_id.eq.${account.id},line_user_id.eq.${lineUserId}`);
  const { error } = await main
    .from("owner_line_links")
    .insert({ account_id: account.id, line_user_id: lineUserId, display_name: displayName || "" });
  if (error) return { error: error.message };
  await main.from("owner_line_codes").delete().eq("code", code);
  return { account };
}

export async function getOwnerLink(accountId: string) {
  const main = service(MAIN_DB_KEY);
  if (!main) return null;
  const { data } = await main.from("owner_line_links").select("*").eq("account_id", accountId).maybeSingle();
  return data || null;
}

export async function unlinkOwner(accountId: string) {
  const main = service(MAIN_DB_KEY);
  if (!main) return "ระบบยังไม่พร้อม";
  const { error } = await main.from("owner_line_links").delete().eq("account_id", accountId);
  return error ? error.message : null;
}

export async function ownerByLineUser(lineUserId: string) {
  const main = service(MAIN_DB_KEY);
  if (!main) return null;
  const { data: link } = await main.from("owner_line_links").select("*").eq("line_user_id", lineUserId).maybeSingle();
  if (!link) return null;
  const { data: account } = await main.from("user_profiles").select("*").eq("id", link.account_id).maybeSingle();
  return account || null;
}

// ---------------------------------------------------------------------------
// สาขา + แพ็กเกจของเจ้าของ
// ---------------------------------------------------------------------------
export interface OwnerPlanBranch {
  id: string;
  name: string;
  plan: string;
  expiresAt: string | null;
  /** รอบที่ซื้อไว้ล่าสุด — ต่ออายุทาง LINE ใช้รอบเดิม (dev ตั้งให้ / ไม่รู้ = รายเดือน) */
  period?: "monthly" | "yearly";
  /** รอบจริงใน plan_subscriptions (รวม trial / manual / unpaid) — ใช้เช็กว่ามีผ่อนผัน 7 วันไหม */
  subPeriod?: string | null;
  /** อยู่ในช่วงทดลองฟรี (ต่ออายุ = ซื้อ Starter รายเดือน) */
  trial?: boolean;
}

export async function ownerPlanBranches(owner: any): Promise<OwnerPlanBranch[]> {
  const dbKey = normalizeDbKey(owner.data_db);
  const db = service(dbKey);
  const main = service(MAIN_DB_KEY);
  if (!db || !main) return [];
  // แพ็กเกจต่อบัญชี (2026-12-04): คืน 1 รายการ = ทั้งบัญชี (ต่ออายุครั้งเดียวใช้ทุกสาขา)
  const { account, branches } = await ownerAccountStatus(owner);
  if (branches.length === 0) return [];
  return [
    {
      id: "*",
      name: `ทั้งบัญชี (${branches.length} สาขา)`,
      plan: account.plan,
      expiresAt: account.expiresAt,
      period: account.period === "yearly" ? "yearly" : "monthly",
      subPeriod: account.period,
      trial: account.trial,
    },
  ];
}

/** สาขาที่จะต่ออายุเมื่อส่งสลิปในแชต = สาขาแพ็กเกจเสียเงินที่ "ใกล้หมดอายุที่สุด" */
export function pickRenewalBranch(branches: OwnerPlanBranch[]): OwnerPlanBranch | null {
  // ทุกแพ็กเกจต้องจ่าย (รวม Starter / ทดลองฟรี / หมดอายุแล้วที่ถูกล็อก) — ไม่มีวันหมดอายุ = ของเดิม ไม่ต้องต่อ
  const paid = branches.filter((b) => ["starter", "pro", "elite"].includes(b.plan) && b.expiresAt);
  paid.sort((a, b) => String(a.expiresAt).localeCompare(String(b.expiresAt)));
  return paid[0] || null;
}

const thaiDate = (iso: string) =>
  new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
const PLAN_NAME: Record<string, string> = { starter: "Starter", pro: "Pro", elite: "Elite" };

/** ข้อความเตือนต่ออายุ + รูป QR ยอดที่ต้องจ่าย */
export async function renewalMessages(b: OwnerPlanBranch, daysLeft: number | null): Promise<any[]> {
  const cfg = await getBillingConfig();
  const period = b.period === "yearly" ? "yearly" : "monthly";
  const price = cfg.prices[b.plan as PaidPlan]?.[period] || 0;
  // รายเดือน / รายปี: หมดแล้วใช้ต่อได้อีก 7 วันก่อนล็อก (plan-rules.ts)
  const { graceUntil } = branchLockState({ expires_at: b.expiresAt, period: b.subPeriod });
  const when = graceUntil
    ? `หมดอายุแล้ว — ใช้ต่อได้ถึง ${thaiDate(graceUntil)} แล้วระบบจะล็อก`
    : daysLeft === null ? "" : daysLeft <= 0 ? "หมดอายุแล้ว (ระบบล็อกอยู่)" : `จะหมดอายุในอีก ${daysLeft} วัน`;
  const text =
    `🔔 ${b.trial ? "ทดลองใช้ฟรี" : `แพ็กเกจ ${PLAN_NAME[b.plan] || b.plan}`} ของ${b.id === "*" || isAccountSubId(b.id) ? "" : "สาขา "}"${b.name}" ${when}${b.expiresAt ? ` (${thaiDate(b.expiresAt)})` : ""}\n\n` +
    (price > 0 && cfg.promptpayNumber
      ? `ต่ออายุ ${period === "yearly" ? "1 ปี" : "1 เดือน"}: ฿${price.toLocaleString("th-TH")}\n` +
        `1) สแกน QR ด้านล่าง โอนยอดนี้พอดี\n` +
        `2) ส่งรูปสลิปกลับมาในแชตนี้\n` +
        `ระบบตรวจสลิปและต่ออายุให้ทันที ✅\n\n` +
        (hasGrace(b.subPeriod)
          ? `ถ้าไม่ต่อ: หมดอายุแล้วใช้ต่อได้อีก ${GRACE_DAYS} วัน จากนั้นระบบล็อกจนกว่าจะชำระ (ข้อมูลไม่หาย)`
          : `ถ้าไม่ต่อ: หมดอายุแล้วระบบล็อกจนกว่าจะชำระ (ข้อมูลไม่หาย)`)
      : `ต่ออายุได้ที่เมนู "แพ็กเกจ & อัปเกรด" ในเว็บ PAKDEE`);
  const msgs: any[] = [{ type: "text", text }];
  if (price > 0 && cfg.promptpayNumber) {
    const qr = generatePromptPayQRCodeUrl(cfg.promptpayNumber, price);
    if (qr) msgs.push({ type: "image", originalContentUrl: qr, previewImageUrl: qr });
  }
  return msgs;
}

// ---------------------------------------------------------------------------
// เตือนต่ออายุอัตโนมัติ (เรียกจาก src/instrumentation.ts ทุก 10 นาที)
// ---------------------------------------------------------------------------
const REMIND_DAYS = [7, 3, 1];

export async function runPlanRenewalReminders(): Promise<{ sent: number; skipped: number }> {
  const out = { sent: 0, skipped: 0 };
  // ส่งหลัง 09:00 น. เวลาไทยเท่านั้น
  const bkkHour = Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Bangkok", hour: "numeric", hour12: false }));
  if (bkkHour < 9) return out;
  const line = await getSystemLine();
  if (!line.token) return out;
  const main = service(MAIN_DB_KEY);
  if (!main) return out;
  const now = Date.now();
  const { data: subs, error } = await main
    .from("plan_subscriptions")
    .select("*")
    .in("plan", ["starter", "pro", "elite"])
    .not("expires_at", "is", null)
    .gt("expires_at", new Date(now).toISOString())
    .lte("expires_at", new Date(now + 7.5 * 86400_000).toISOString());
  if (error || !subs?.length) return out;

  for (const s of subs) {
    const daysLeft = Math.ceil((new Date(s.expires_at).getTime() - now) / 86400_000);
    const bucket = REMIND_DAYS.filter((d) => daysLeft <= d).pop(); // 1 / 3 / 7
    if (bucket === undefined) continue;
    // จองสิทธิ์ส่งก่อน (PK กันส่งซ้ำ) — มีแล้ว = เคยส่งรอบนี้ไปแล้ว
    const { error: logErr } = await main
      .from("plan_reminder_logs")
      .insert({ db_key: s.db_key, property_id: s.property_id, expires_at: s.expires_at, days_before: bucket });
    if (logErr) {
      out.skipped++;
      continue;
    }
    const link = s.account_id ? await getOwnerLink(String(s.account_id)) : null;
    const mark = (status: string, err?: string) =>
      main
        .from("plan_reminder_logs")
        .update({ status, error: err || null })
        .eq("db_key", s.db_key)
        .eq("property_id", s.property_id)
        .eq("expires_at", s.expires_at)
        .eq("days_before", bucket);
    if (!link) {
      await mark("no_line");
      out.skipped++;
      continue;
    }
    const db = service(normalizeDbKey(s.db_key));
    const accountRow = isAccountSubId(s.property_id);
    const { data: prop } = db && !accountRow ? await db.from("properties").select("id, name").eq("id", s.property_id).maybeSingle() : { data: null };
    const msgs = await renewalMessages(
      { id: String(s.property_id), name: accountRow ? "บัญชี PAKDEE ของคุณ (ทุกสาขา)" : String(prop?.name || s.property_id), plan: s.plan, expiresAt: s.expires_at, period: s.period === "yearly" ? "yearly" : "monthly", subPeriod: s.period, trial: s.period === "trial" },
      daysLeft
    );
    const r = await pushLineMessage(line.token, link.line_user_id, msgs);
    await mark(r.success ? "sent" : "failed", r.error);
    if (r.success) out.sent++;
    else out.skipped++;
  }
  return out;
}
