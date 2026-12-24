// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — จ่ายค่าแพ็กเกจด้วย QR ที่ตรวจเงินเข้าเอง (Beam) ไม่ต้องแนบสลิป
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { MAIN_DB_KEY, normalizeDbKey } from "@/lib/db-registry";
import { getBillingConfig, nextExpiry, PaidPlan, Period, planOrder, service, setAccountPlan } from "@/lib/billing";
import { accountSubId } from "@/lib/plan-rules";
import { BeamCharge, BeamConfig, beamConfig, beamForAccount, createQrCharge, getCharge } from "@/lib/beam";

/**
 * ตาราง plan_charges ในฐานหลัก (docs/supabase_plan_charges.sql) — 1 แถว = QR 1 ใบ
 *   pending  = รอจ่าย
 *   received = เงินเข้าแล้ว กำลังเปิดแพ็กเกจ (เปิดไม่สำเร็จจะลองใหม่เองทุกครั้งที่ถาม / Beam แจ้งซ้ำ)
 *   paid     = เปิดแพ็กเกจแล้ว
 *   failed   = จ่ายไม่สำเร็จ
 * กันได้แพ็กเกจซ้ำ: plan_payments.trans_ref (UNIQUE) = เลขรายการของ Beam
 */

export const QR_MINUTES = 10;
const MAX_RECENT = 10;
const NOT_READY = "ระบบจ่ายด้วย QR ยังไม่พร้อม กรุณาใช้วิธีแนบสลิป";

type Main = NonNullable<ReturnType<typeof service>>;

export interface ChargeState {
  state: "pending" | "received" | "paid" | "failed" | "expired";
  plan: PaidPlan;
  period: Period;
  /** ใช้แพ็กเกจได้ถึงเมื่อไร (เมื่อ state = paid) */
  paidUntil: string | null;
}

/** ช่องทาง QR ที่บัญชีนี้ใช้ได้ · test = ไม่ใช่เงินจริง */
export async function qrGateway(main: Main, accountId: string): Promise<{ ready: boolean; test: "mock" | "playground" | null; needsSql?: boolean }> {
  const cfg = beamForAccount(accountId);
  if (!cfg) return { ready: false, test: null };
  const { error } = await main.from("plan_charges").select("id").limit(1);
  return { ready: !error, test: cfg.mode === "live" ? null : cfg.mode, needsSql: Boolean(error) };
}

export async function createPlanCharge(args: {
  owner: any;
  branchCount: number;
  plan: PaidPlan;
  period: Period;
  returnUrl?: string;
}): Promise<{ ok: true; id: string; qr: string; amount: number; expiresAt: string; testUrl?: string } | { ok: false; error: string; status?: number }> {
  const { owner, plan, period, branchCount } = args;
  const cfg = beamForAccount(String(owner.id));
  const main = service(MAIN_DB_KEY);
  if (!cfg || !main) return { ok: false, error: NOT_READY, status: 503 };
  const order = planOrder(await getBillingConfig(), plan, period, branchCount);
  if ("error" in order) return { ok: false, error: order.error };

  const now = Date.now();
  const { data: recent, error: recentErr } = await main
    .from("plan_charges")
    .select("id")
    .eq("account_id", owner.id)
    .gte("created_at", new Date(now - QR_MINUTES * 60_000).toISOString());
  if (recentErr) return { ok: false, error: NOT_READY, status: 503 };
  if ((recent || []).length >= MAX_RECENT) return { ok: false, error: "สร้าง QR บ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่", status: 429 };

  const id = `PK${randomBytes(12).toString("hex")}`;
  const expiresAt = new Date(now + QR_MINUTES * 60_000).toISOString();
  // บันทึกก่อนขอ QR — เงินเข้าแล้วต้องหาเจ้าของรายการเจอเสมอ
  const { error: insErr } = await main.from("plan_charges").insert({
    id,
    account_id: owner.id,
    db_key: normalizeDbKey(owner.data_db),
    branch_name: `ทั้งบัญชี (${branchCount} สาขา)`,
    plan,
    period,
    amount: order.price,
    mode: cfg.mode,
    status: "pending",
    qr_expires_at: expiresAt,
  });
  if (insErr) return { ok: false, error: NOT_READY, status: 503 };

  if (cfg.mode === "mock") {
    const qr = await QRCode.toDataURL("PAKDEE TEST - NOT A REAL PAYMENT", { margin: 1, width: 250 });
    return { ok: true, id, qr, amount: order.price, expiresAt };
  }
  try {
    const c = await createQrCharge(cfg, { referenceId: id, satang: Math.round(order.price * 100), expiresAt, returnUrl: args.returnUrl });
    const { error } = await main.from("plan_charges").update({ charge_id: c.chargeId, qr_expires_at: c.expiresAt }).eq("id", id);
    if (error) throw new Error(error.message);
    // โหมดทดสอบ: QR เป็นลิงก์หน้า "Mark as Succeeded" ของ Beam → ให้กดเปิดได้เลย
    const testUrl = cfg.mode === "playground" && /^https:\/\/([a-z0-9-]+\.)*beamcheckout\.com\//i.test(c.rawData) ? c.rawData : undefined;
    return { ok: true, id, qr: c.qr, amount: order.price, expiresAt: c.expiresAt, testUrl };
  } catch (e: any) {
    console.error("[BEAM] สร้าง QR ไม่สำเร็จ:", e?.message || e);
    await main.from("plan_charges").update({ status: "failed", error: String(e?.message || e).slice(0, 300) }).eq("id", id);
    return { ok: false, error: "สร้าง QR ไม่สำเร็จ กรุณาลองใหม่ หรือใช้วิธีแนบสลิป", status: 502 };
  }
}

/** เงินเข้าแล้ว → ลงประวัติชำระ + เปิดแพ็กเกจ · เรียกซ้ำได้ ไม่ได้วันเพิ่มซ้ำ · คืนข้อความ error ถ้ายังเปิดไม่สำเร็จ */
async function openPlan(main: Main, row: any): Promise<string | null> {
  if (row.status === "paid") return null;
  if (row.status !== "received") {
    const paidAt = new Date().toISOString();
    const { error } = await main.from("plan_charges").update({ status: "received", paid_at: paidAt, error: null }).eq("id", row.id).neq("status", "paid");
    if (error) return error.message;
  }
  const ref = row.charge_id || row.id;
  const { data: sub, error: subErr } = await main
    .from("plan_subscriptions")
    .select("*")
    .eq("db_key", row.db_key)
    .eq("property_id", accountSubId(row.account_id))
    .maybeSingle();
  if (subErr) return subErr.message;
  let until = nextExpiry(row.period, sub, row.plan).toISOString();
  const { error: payErr } = await main.from("plan_payments").insert({
    account_id: row.account_id,
    paid_by: `${row.account_id} (${row.mode === "live" ? "QR" : "QR ทดสอบ"})`,
    db_key: row.db_key,
    property_id: accountSubId(row.account_id),
    branch_name: row.branch_name,
    plan: row.plan,
    period: row.period,
    amount: row.amount,
    status: "passed",
    trans_ref: ref,
    expires_at: until,
  });
  if (payErr) {
    if (!/duplicate|unique/i.test(payErr.message)) return payErr.message;
    // เคยลงประวัติแล้ว (Beam แจ้งซ้ำ / รอบก่อนเปิดแพ็กเกจไม่สำเร็จ) → ใช้วันหมดอายุเดิม ไม่บวกเพิ่ม
    const { data: old, error } = await main.from("plan_payments").select("expires_at").eq("trans_ref", ref).maybeSingle();
    if (error || !old?.expires_at) return error?.message || "ไม่พบประวัติชำระ";
    until = new Date(old.expires_at).toISOString();
  }
  const err = await setAccountPlan({ dbKey: row.db_key, accountId: row.account_id, plan: row.plan, period: row.period, expiresAt: new Date(until), by: "payment" });
  if (err) return err;
  const { error } = await main.from("plan_charges").update({ status: "paid", plan_expires_at: until, error: null }).eq("id", row.id);
  if (error) return error.message;
  row.status = "paid";
  row.plan_expires_at = until;
  return null;
}

async function tryOpen(main: Main, row: any): Promise<string | null> {
  const err = await openPlan(main, row).catch((e: any) => String(e?.message || e));
  if (err) {
    console.error(`[BEAM] เงินเข้าแล้วแต่เปิดแพ็กเกจไม่สำเร็จ (${row.id}):`, err);
    await main.from("plan_charges").update({ error: err.slice(0, 300) }).eq("id", row.id);
  }
  return err;
}

/** ผลจาก Beam (แจ้งเข้ามา / ถามเอง) → อัปเดตรายการ · คืน error = ให้ Beam แจ้งซ้ำ */
async function applyCharge(main: Main, cfg: BeamConfig, row: any, charge: BeamCharge): Promise<string | null> {
  if (row.status === "paid") return null;
  if (charge.status === "SUCCEEDED") {
    const matches =
      charge.referenceId === row.id &&
      (!row.charge_id || charge.chargeId === row.charge_id) &&
      charge.currency === "THB" &&
      Number(charge.amount) === Math.round(Number(row.amount) * 100) &&
      (!charge.merchantId || charge.merchantId === cfg.merchantId);
    if (!matches) {
      console.error(`[BEAM] ข้อมูลเงินเข้าไม่ตรงกับรายการ ${row.id} — ไม่เปิดแพ็กเกจ`);
      await main.from("plan_charges").update({ error: "ข้อมูลเงินเข้าไม่ตรงกับรายการ" }).eq("id", row.id);
      return null;
    }
    if (!row.charge_id) {
      const { error } = await main.from("plan_charges").update({ charge_id: charge.chargeId }).eq("id", row.id);
      if (error) return error.message;
      row.charge_id = charge.chargeId;
    }
    return tryOpen(main, row);
  }
  if (charge.status === "FAILED" && row.status === "pending") {
    const { error } = await main
      .from("plan_charges")
      .update({ status: "failed", error: String(charge.failureCode || "FAILED").slice(0, 300) })
      .eq("id", row.id)
      .eq("status", "pending");
    if (error) return error.message;
    row.status = "failed";
  }
  return null;
}

/** Beam แจ้งผลเข้ามา (ตรวจลายเซ็นแล้ว) — รายการที่ไม่ใช่ของเรา = ข้าม */
export async function handleBeamCharge(charge: BeamCharge): Promise<string | null> {
  const cfg = beamConfig();
  const main = service(MAIN_DB_KEY);
  if (!cfg || !main) return "ระบบยังไม่พร้อม";
  const id = String(charge?.referenceId || "");
  if (!/^PK[0-9a-f]{24}$/.test(id)) return null;
  const { data: row, error } = await main.from("plan_charges").select("*").eq("id", id).maybeSingle();
  if (error) return error.message;
  // QR ทดสอบใช้เปิดแพ็กเกจตอนเป็นโหมดเงินจริงไม่ได้
  if (!row || row.mode !== cfg.mode) return null;
  return applyCharge(main, cfg, row, charge);
}

// ถาม Beam ไม่ถี่เกินไป (หน้าเว็บถามเราทุก 3 วินาที)
const lastAsked: Map<string, number> = (globalThis as any).__pakdeeBeamAsked || ((globalThis as any).__pakdeeBeamAsked = new Map());

/** หน้าเว็บถามผล · force = ลูกค้ากด "ตรวจอีกครั้ง" */
export async function planChargeState(accountId: string, id: string, force = false): Promise<ChargeState | null> {
  const main = service(MAIN_DB_KEY);
  if (!main) return null;
  const { data: row } = await main.from("plan_charges").select("*").eq("id", id).eq("account_id", accountId).maybeSingle();
  if (!row) return null;
  const now = Date.now();
  let expired = false;

  if (row.status === "received") await tryOpen(main, row);
  else if (row.status === "pending") {
    const late = now > new Date(row.qr_expires_at).getTime() + 15_000;
    const cfg = beamConfig();
    if (row.mode === "mock") expired = late;
    else if (cfg && cfg.mode === row.mode && row.charge_id && now - (lastAsked.get(id) || 0) >= (force ? 3_000 : 10_000)) {
      if (lastAsked.size > 500) lastAsked.clear();
      lastAsked.set(id, now);
      try {
        await applyCharge(main, cfg, row, await getCharge(cfg, row.charge_id));
        if (row.status === "pending") {
          const { data: fresh } = await main.from("plan_charges").select("status, plan_expires_at").eq("id", id).maybeSingle();
          if (fresh) Object.assign(row, fresh);
        }
        expired = late && row.status === "pending";
      } catch (e: any) {
        // ถามไม่ได้ = ยังไม่สรุป รอรอบหน้า / Beam แจ้งเข้ามาเอง
        console.warn("[BEAM] ถามผลไม่สำเร็จ:", e?.message || e);
      }
    }
  }
  return {
    state: expired ? "expired" : row.status,
    plan: row.plan,
    period: row.period,
    paidUntil: row.status === "paid" ? row.plan_expires_at : null,
  };
}

/** ปุ่ม "จำลองว่าจ่ายแล้ว" — โหมดจำลอง + บัญชีทดสอบเท่านั้น */
export async function simulatePaid(accountId: string, id: string): Promise<string | null> {
  const main = service(MAIN_DB_KEY);
  if (beamForAccount(accountId)?.mode !== "mock" || !main) return "ใช้ได้เฉพาะโหมดจำลอง";
  const { data: row } = await main.from("plan_charges").select("*").eq("id", id).eq("account_id", accountId).eq("mode", "mock").maybeSingle();
  if (!row) return "ไม่พบรายการ";
  return tryOpen(main, row);
}

/**
 * ตรวจรายการที่ยังค้างของบัญชี (24 ชม. ล่าสุด) ตอนเปิดหน้าแพ็กเกจ — เผื่อ Beam แจ้งมาไม่ถึง / ลูกค้าปิดหน้าไปหลังจ่าย
 * รอไม่เกิน 4 วินาที หน้าแพ็กเกจต้องเปิดได้แม้ Beam ล่ม
 */
export async function recheckOpenCharges(accountId: string): Promise<void> {
  const main = service(MAIN_DB_KEY);
  if (!main || !beamForAccount(accountId)) return;
  const work = (async () => {
    const { data } = await main
      .from("plan_charges")
      .select("id")
      .eq("account_id", accountId)
      .in("status", ["pending", "received"])
      .gte("created_at", new Date(Date.now() - 86400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(3);
    for (const r of data || []) await planChargeState(accountId, r.id);
  })().catch(() => {});
  await Promise.race([work, new Promise((r) => setTimeout(r, 4000))]);
}
