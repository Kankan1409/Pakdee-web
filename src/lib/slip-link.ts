// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — ซื้อแพ็กเกจในคอม แล้วส่งสลิปจากมือถือด้วยการสแกน QR ไม่ต้องล็อกอินในมือถือ (ผู้ใช้ขอ 2026-12-24)
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { MAIN_DB_KEY, isReleasedDb, normalizeDbKey } from "@/lib/db-registry";
import { getBillingConfig, ownerBranches, PAID_PLANS, PaidPlan, Period, planOrder, service } from "@/lib/billing";
import { payPlanWithSlip } from "@/lib/billing-pay";
import { accountSubId } from "@/lib/plan-rules";

/**
 * ลิงก์ = ข้อมูลรายการ + ลายเซ็น (ไม่ต้องมีตารางเพิ่ม) · ใช้ได้ 30 นาที
 * คนที่ถือลิงก์ทำได้อย่างเดียวคือส่งสลิปให้รายการนี้ — ดูข้อมูลหรือเข้าบัญชีไม่ได้
 * ผลอยู่ใน plan_payments.paid_by = "U0001 (มือถือ <เลขรายการ>)" → หน้าคอมถามผลจากแถวนี้
 */
export const LINK_MINUTES = 30;
/** สลิปไม่ผ่านได้กี่ครั้งต่อ 1 ลิงก์ (กันใช้โควตาตรวจสลิปจนหมด) */
export const MAX_FAILED = 8;
/** ลงประวัติชำระแล้วแต่แพ็กเกจยังไม่เปิดเกินเวลานี้ = มีปัญหา ต้องติดต่อทีมงาน */
const STUCK_MS = 15_000;

type Main = NonNullable<ReturnType<typeof service>>;

export interface SlipLink {
  accountId: string;
  plan: PaidPlan;
  period: Period;
  id: string;
  expiresAt: number;
}

export interface SlipLinkState {
  state: "waiting" | "checking" | "paid" | "stuck";
  /** สลิปล่าสุดที่ไม่ผ่าน เพราะอะไร */
  error: string | null;
  failed: number;
  plan?: string;
  paidUntil?: string | null;
}

function secret(): string {
  const base = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return base ? createHash("sha256").update(`pakdee-slip-link:${base}`).digest("hex") : "";
}
const sign = (payload: string, key: string) => createHmac("sha256", key).update(payload).digest().subarray(0, 16);

export function createSlipLink(accountId: string, plan: PaidPlan, period: Period): { token: string; id: string; expiresAt: string } | null {
  const key = secret();
  if (!key) return null;
  const id = randomBytes(8).toString("hex");
  const expiresAt = Date.now() + LINK_MINUTES * 60_000;
  const payload = Buffer.from(JSON.stringify([accountId, plan, period, id, expiresAt]), "utf8").toString("base64url");
  return { token: `${payload}.${sign(payload, key).toString("base64url")}`, id, expiresAt: new Date(expiresAt).toISOString() };
}

/** ลายเซ็นไม่ถูก = null · หมดเวลาแล้วยังคืนข้อมูล (ผู้เรียกเช็ก expiresAt เอง) */
export function readSlipLink(token: unknown): SlipLink | null {
  const key = secret();
  const [payload, mac, extra] = String(token || "").split(".");
  if (!key || !payload || !mac || extra !== undefined) return null;
  const expected = sign(payload, key);
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const [accountId, plan, period, id, expiresAt] = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return { accountId, plan, period, id, expiresAt };
  } catch {
    return null;
  }
}

const paidBy = (accountId: string, id: string) => `${accountId} (มือถือ ${id})`;

// ลิงก์ที่กำลังตรวจสลิปอยู่ — กันกดส่งซ้อน + ให้หน้าคอมขึ้น "กำลังตรวจ"
const g = globalThis as unknown as { __pakdeeSlipBusy?: Set<string> };
const busy = (g.__pakdeeSlipBusy ||= new Set<string>());

export async function slipLinkState(main: Main, accountId: string, id: string): Promise<SlipLinkState | null> {
  if (!/^[0-9a-f]{16}$/.test(id)) return null;
  const checking = busy.has(id);
  const { data, error } = await main
    .from("plan_payments")
    .select("status, error, plan, db_key, expires_at, created_at")
    .eq("account_id", accountId)
    .eq("paid_by", paidBy(accountId, id))
    .order("created_at", { ascending: false })
    .limit(MAX_FAILED + 2);
  if (error) throw new Error("ตรวจผลไม่สำเร็จ กรุณาลองใหม่");
  const rows: any[] = data || [];
  const failed = rows.filter((r) => r.status !== "passed").length;
  const ok = rows.find((r) => r.status === "passed");
  if (!ok) return { state: checking ? "checking" : "waiting", error: rows[0]?.error || null, failed };

  // ลงประวัติแล้ว → ดูว่าแพ็กเกจเปิดจริงแล้ว
  const { data: sub } = await main
    .from("plan_subscriptions")
    .select("plan, expires_at")
    .eq("db_key", ok.db_key)
    .eq("property_id", accountSubId(accountId))
    .maybeSingle();
  const time = (v: unknown) => new Date(String(v || "")).getTime();
  const opened = sub?.plan === ok.plan && time(sub?.expires_at) === time(ok.expires_at);
  const state = opened ? "paid" : checking || Date.now() - time(ok.created_at) < STUCK_MS ? "checking" : "stuck";
  return { state, error: null, failed, plan: ok.plan, paidUntil: ok.expires_at };
}

type Opened = { ok: true; main: Main; link: SlipLink; owner: any; branchCount: number; amount: number; state: SlipLinkState };
type Refused = { ok: false; error: string; status: number };

async function openLink(token: unknown): Promise<Opened | Refused> {
  const link = readSlipLink(token);
  const main = service(MAIN_DB_KEY);
  if (!link) return { ok: false, error: "ลิงก์ไม่ถูกต้อง กรุณาสแกน QR ที่หน้าจอคอมอีกครั้ง", status: 404 };
  if (!main) return { ok: false, error: "ระบบยังไม่พร้อม", status: 503 };
  const { data: owner } = await main.from("user_profiles").select("*").eq("id", link.accountId).maybeSingle();
  if (!owner || owner.is_active !== true || isReleasedDb(owner.data_db) || (owner.role || "owner") !== "owner" || !PAID_PLANS.includes(link.plan)) {
    return { ok: false, error: "ลิงก์นี้ใช้ไม่ได้แล้ว", status: 404 };
  }
  const state = await slipLinkState(main, link.accountId, link.id);
  if (!state) return { ok: false, error: "ลิงก์ไม่ถูกต้อง", status: 404 };
  // จ่ายแล้วยังเปิดดูผลได้ แม้ลิงก์หมดเวลา
  const settled = state.state === "paid" || state.state === "stuck";
  if (!settled && link.expiresAt < Date.now()) {
    return { ok: false, error: "ลิงก์หมดเวลาแล้ว กดสร้าง QR ใหม่ที่หน้าจอคอม แล้วสแกนอีกครั้ง (ถ้าโอนแล้ว ไม่ต้องโอนซ้ำ)", status: 410 };
  }
  const branches = await ownerBranches(owner);
  const order = planOrder(await getBillingConfig(), link.plan, link.period, branches.length);
  if ("error" in order && !settled) return { ok: false, error: order.error, status: 400 };
  return { ok: true, main, link, owner, branchCount: branches.length, amount: "price" in order ? order.price : 0, state };
}

const view = (o: Opened, state: SlipLinkState) => ({
  ok: true as const,
  plan: o.link.plan,
  period: o.link.period,
  amount: o.amount,
  expiresAt: new Date(o.link.expiresAt).toISOString(),
  state: state.state,
  paidUntil: state.paidUntil || null,
});

/** มือถือเปิดลิงก์ */
export async function viewSlipLink(token: unknown) {
  const o = await openLink(token);
  return o.ok ? view(o, o.state) : o;
}

/** มือถือส่งสลิป → ตรวจแบบเดียวกับแนบในคอม */
export async function paySlipLink(token: unknown, image: Buffer) {
  const o = await openLink(token);
  if (!o.ok) return o;
  const { link, owner, branchCount } = o;
  if (o.state.state === "paid" || o.state.state === "stuck") return view(o, o.state);
  if (busy.has(link.id)) return { ok: false as const, error: "กำลังตรวจสลิปอยู่ กรุณารอสักครู่", status: 409 };
  if (o.state.failed >= MAX_FAILED) {
    return { ok: false as const, error: "สลิปไม่ผ่านหลายครั้งแล้ว กรุณาติดต่อทีมงาน PAKDEE พร้อมสลิป (ไม่ต้องโอนซ้ำ)", status: 429 };
  }
  busy.add(link.id);
  try {
    const r = await payPlanWithSlip({
      owner: { ...owner, data_db: normalizeDbKey(owner.data_db) },
      branch: { id: "*", name: `ทั้งบัญชี (${branchCount} สาขา)` },
      branchCount,
      plan: link.plan,
      period: link.period,
      image,
      via: "web",
      paidBy: paidBy(link.accountId, link.id),
    });
    if (!r.ok) return { ok: false as const, error: r.error, status: r.status || 400 };
    return view(o, { state: "paid", error: null, failed: 0, plan: r.plan, paidUntil: r.expiresAt });
  } finally {
    busy.delete(link.id);
  }
}
