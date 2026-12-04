// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — ตรวจสลิปค่าแพ็กเกจ แล้วอัปเกรด/ต่ออายุ "บัญชี" (ทุกสาขา — แพ็กเกจต่อบัญชี 2026-12-04)
// ใช้ร่วมกัน: หน้าเว็บ (/api/billing "pay") และ LINE OA ของ PAKDEE (ส่งสลิปในแชต — /api/line/system-webhook)
import { createHash } from "node:crypto";
import { MAIN_DB_KEY, normalizeDbKey } from "@/lib/db-registry";
import { getBillingConfig, nextExpiry, PaidPlan, Period, service, setAccountPlan } from "@/lib/billing";
import { accountSubId, branchLimitOf } from "@/lib/plan-rules";
import { resolveSlip2goKey } from "@/lib/system-settings";
import { verifyWithSlip2Go } from "@/lib/slip2go";
import { validateImageSignature } from "@/lib/slip-verification";

export type PayResult =
  | { ok: true; plan: PaidPlan; period: Period; expiresAt: string; branch: string; amount: number }
  | { ok: false; error: string; status?: number };

/**
 * owner = แถว user_profiles ของเจ้าของ · branch = ป้ายชื่อในประวัติชำระ (เช่น "ทั้งบัญชี (2 สาขา)") · branchCount = จำนวนสาขาของบัญชี
 * ตรวจ: ยอดตรงราคา + เข้าพร้อมเพย์บริษัท + เลขธุรกรรมห้ามซ้ำ (plan_payments.trans_ref UNIQUE)
 */
export async function payPlanWithSlip(args: {
  owner: any;
  branch: { id: string; name: string };
  branchCount?: number;
  plan: PaidPlan;
  period: Period;
  image: Buffer;
  via: "web" | "line";
}): Promise<PayResult> {
  const { owner, branch, plan, period, image } = args;
  const main = service(MAIN_DB_KEY);
  if (!main) return { ok: false, error: "ระบบยังไม่พร้อม", status: 503 };
  const dbKey = normalizeDbKey(owner.data_db);
  const config = await getBillingConfig();
  const price = config.prices[plan]?.[period] || 0;
  if (!(price > 0)) return { ok: false, error: "ยังไม่ได้ตั้งราคาแพ็กเกจนี้ — กรุณาติดต่อทีมงาน PAKDEE" };
  // แพ็กเกจที่ซื้อต้องรองรับจำนวนสาขาที่มีอยู่ (STARTER 1 · PRO 3 · ELITE ไม่จำกัด)
  if ((args.branchCount || 0) > branchLimitOf(plan)) {
    return { ok: false, error: `บัญชีนี้มี ${args.branchCount} สาขา — แพ็กเกจ ${plan.toUpperCase()} ใช้ได้ ${branchLimitOf(plan)} สาขา เลือกแพ็กเกจที่ใหญ่กว่า` };
  }
  const pp = config.promptpayNumber;
  const receiverAccountType = pp.length === 10 ? "02001" : pp.length === 13 ? "02003" : undefined;
  if (!receiverAccountType) return { ok: false, error: "ยังไม่ได้ตั้งบัญชีรับเงิน — กรุณาติดต่อทีมงาน PAKDEE" };

  if (image.length > 5 * 1024 * 1024) return { ok: false, error: "รูปสลิปใหญ่เกิน 5MB" };
  const sig = validateImageSignature(image);
  if (!sig.isValid) return { ok: false, error: sig.error || "ไฟล์ไม่ใช่รูปภาพ" };
  const sha = createHash("sha256").update(image).digest("hex");

  const record = (status: "passed" | "failed", extra: Record<string, unknown>) =>
    main.from("plan_payments").insert({
      account_id: owner.id,
      paid_by: args.via === "line" ? `${owner.id} (LINE)` : owner.id,
      db_key: dbKey,
      property_id: accountSubId(owner.id),
      branch_name: branch.name,
      plan,
      period,
      amount: price,
      status,
      slip_sha256: sha,
      ...extra,
    });

  const { key } = await resolveSlip2goKey();
  const result = await verifyWithSlip2Go(key, { imageBuffer: image, expectedAmount: price, receiverAccount: pp, receiverAccountType });
  const paidSatang = Math.round(Number(result.amount) * 100);
  if (!result.success || !result.transRef || paidSatang !== Math.round(price * 100)) {
    const reason = result.success
      ? `ยอดในสลิป (฿${Number(result.amount || 0).toLocaleString()}) ไม่ตรงกับราคา ฿${price.toLocaleString()}`
      : result.error || "สลิปไม่ผ่านการตรวจสอบ";
    await record("failed", { error: reason });
    return { ok: false, error: reason };
  }

  const { data: sub } = await main.from("plan_subscriptions").select("*").eq("db_key", dbKey).eq("property_id", accountSubId(owner.id)).maybeSingle();
  const expiresAt = nextExpiry(period, sub, plan);
  // จองเลขธุรกรรมก่อน (UNIQUE) — กันสลิปเดียวใช้ซ้ำ
  const { error: insErr } = await record("passed", {
    trans_ref: result.transRef,
    sender_bank: result.senderBank || null,
    expires_at: expiresAt.toISOString(),
  });
  if (insErr) {
    if (/duplicate|unique/i.test(insErr.message)) return { ok: false, error: "สลิปนี้ถูกใช้ชำระไปแล้ว ใช้ซ้ำไม่ได้" };
    if (/plan_payments/.test(insErr.message)) return { ok: false, error: "ระบบชำระเงินยังไม่พร้อม — กรุณาติดต่อทีมงาน PAKDEE", status: 503 };
    return { ok: false, error: insErr.message, status: 500 };
  }
  const err = await setAccountPlan({ dbKey, accountId: owner.id, plan, period, expiresAt, by: "payment" });
  if (err) return { ok: false, error: `ชำระเงินสำเร็จแล้ว แต่อัปเกรดไม่สำเร็จ (${err}) — กรุณาติดต่อทีมงาน PAKDEE พร้อมสลิป`, status: 500 };
  return { ok: true, plan, period, expiresAt: expiresAt.toISOString(), branch: branch.name, amount: price };
}
