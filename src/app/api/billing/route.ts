import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { isReleasedDb, MAIN_DB_KEY, normalizeDbKey } from "@/lib/db-registry";
import { accountSecretMatches, IMPERSONATION_PREFIX } from "@/lib/impersonation";
import { parseStaffTags } from "@/lib/staff";
import { applyExpiredPlans, getBillingConfig, nextExpiry, PaidPlan, Period, service, setBranchPlan } from "@/lib/billing";
import { resolveSlip2goKey } from "@/lib/system-settings";
import { verifyWithSlip2Go } from "@/lib/slip2go";
import { validateImageSignature } from "@/lib/slip-verification";

export const runtime = "nodejs";

/**
 * ซื้อแพ็กเกจต่อสาขา (หน้า "แพ็กเกจ & การชำระเงิน" ของเจ้าของหอ)
 *   status : ราคา + พร้อมเพย์บริษัท + แพ็กเกจ/วันหมดอายุของทุกสาขา + ประวัติชำระ
 *   pay    : ส่งรูปสลิป → ตรวจด้วย Slip2Go (ยอดตรง + เข้าพร้อมเพย์บริษัท + ไม่ซ้ำ) → อัปเกรดทันที
 * เจ้าของเท่านั้น (ลูกน้อง / dev ที่เข้าบัญชีแทน ซื้อไม่ได้) · ยืนยันตัวตน Basic แบบ /api/payment-slips
 */

const noStore = { "Cache-Control": "no-store" };
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: noStore });
const PLANS: PaidPlan[] = ["pro", "elite"];
const PERIODS: Period[] = ["monthly", "yearly"];

async function authenticate(req: NextRequest) {
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) return { error: "กรุณาเข้าสู่ระบบใหม่" };
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const split = decoded.indexOf(":");
  if (split < 1) return { error: "กรุณาเข้าสู่ระบบใหม่" };
  const userId = decoded.slice(0, split);
  const secret = decoded.slice(split + 1);
  const main = service(MAIN_DB_KEY);
  if (!main) return { error: "ระบบยังไม่พร้อม" };
  const { data: user } = await main.from("user_profiles").select("*").eq("id", userId).maybeSingle();
  if (!user || isReleasedDb(user.data_db)) return { error: "กรุณาเข้าสู่ระบบใหม่" };
  if (secret.startsWith(IMPERSONATION_PREFIX)) return { error: "ผู้ดูแลระบบที่เข้าบัญชีแทน ดู/ซื้อแพ็กเกจของลูกค้าไม่ได้" };
  if (user.is_active !== true || !accountSecretMatches(String(user.id), parseStaffTags(user.assigned_branch_ids).password, secret)) {
    return { error: "กรุณาเข้าสู่ระบบใหม่" };
  }
  if ((user.role || "owner") !== "owner") return { error: "ซื้อแพ็กเกจได้เฉพาะเจ้าของหอ" };
  return { user, main };
}

async function ownerBranches(owner: any) {
  const dbKey = normalizeDbKey(owner.data_db);
  const db = service(dbKey);
  if (!db) return [];
  const { data } = await db.from("properties").select("*").eq("owner_id", owner.id).order("id");
  return (data || []).map((p: any) => ({ id: String(p.id), name: String(p.name || ""), plan: String(p.plan || "pro").toLowerCase() }));
}

export async function POST(req: NextRequest) {
  const auth = await authenticate(req);
  if ("error" in auth) {
    await new Promise((r) => setTimeout(r, 400));
    return fail(auth.error as string, 401);
  }
  const { user, main } = auth as { user: any; main: NonNullable<ReturnType<typeof service>> };
  const dbKey = normalizeDbKey(user.data_db);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  try {
    await applyExpiredPlans().catch(() => 0);
    const config = await getBillingConfig();
    const branches = await ownerBranches(user);

    if (action === "status") {
      const { data: subs, error: subErr } = await main.from("plan_subscriptions").select("*").eq("db_key", dbKey);
      const { data: pays } = await main
        .from("plan_payments")
        .select("created_at, property_id, branch_name, plan, period, amount, status, error, expires_at")
        .eq("account_id", user.id)
        .order("created_at", { ascending: false })
        .limit(30);
      const { key } = await resolveSlip2goKey();
      return NextResponse.json(
        {
          ok: true,
          ready: Boolean(config.promptpayNumber && key && !subErr),
          needsSql: Boolean(subErr && /plan_subscriptions/.test(subErr.message)),
          promptpayNumber: config.promptpayNumber,
          promptpayName: config.promptpayName,
          prices: config.prices,
          branches: branches.map((b) => {
            const s = (subs || []).find((x: any) => String(x.property_id) === b.id);
            return { ...b, period: s?.period || null, expiresAt: s?.expires_at || null };
          }),
          payments: pays || [],
        },
        { headers: noStore }
      );
    }

    if (action === "pay") {
      const plan = String(body.plan) as PaidPlan;
      const period = String(body.period) as Period;
      if (!PLANS.includes(plan) || !PERIODS.includes(period)) return fail("เลือกแพ็กเกจ / รอบชำระไม่ถูกต้อง");
      const branch = branches.find((b) => b.id === String(body.propertyId || ""));
      if (!branch) return fail("ไม่พบสาขานี้ในบัญชีของคุณ", 404);
      const price = config.prices[plan][period];
      if (!(price > 0)) return fail("ยังไม่ได้ตั้งราคาแพ็กเกจนี้ — กรุณาติดต่อทีมงาน PAKDEE");
      const pp = config.promptpayNumber;
      const receiverAccountType = pp.length === 10 ? "02001" : pp.length === 13 ? "02003" : undefined;
      if (!receiverAccountType) return fail("ยังไม่ได้ตั้งบัญชีรับเงิน — กรุณาติดต่อทีมงาน PAKDEE");

      const m = String(body.image || "").match(/^data:image\/[a-z]+;base64,(.+)$/i);
      if (!m) return fail("กรุณาแนบรูปสลิป");
      const image = Buffer.from(m[1], "base64");
      if (image.length > 5 * 1024 * 1024) return fail("รูปสลิปใหญ่เกิน 5MB");
      const sig = validateImageSignature(image);
      if (!sig.isValid) return fail(sig.error || "ไฟล์ไม่ใช่รูปภาพ");
      const sha = createHash("sha256").update(image).digest("hex");

      const record = async (status: "passed" | "failed", extra: Record<string, unknown>) =>
        main.from("plan_payments").insert({
          account_id: user.id,
          paid_by: user.id,
          db_key: dbKey,
          property_id: branch.id,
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
        const reason = result.success ? `ยอดในสลิป (฿${Number(result.amount || 0).toLocaleString()}) ไม่ตรงกับราคา ฿${price.toLocaleString()}` : result.error || "สลิปไม่ผ่านการตรวจสอบ";
        await record("failed", { error: reason });
        return fail(reason);
      }

      // จองเลขธุรกรรมก่อน (UNIQUE) — กันสลิปเดียวใช้ซ้ำ
      const { data: sub } = await main.from("plan_subscriptions").select("*").eq("db_key", dbKey).eq("property_id", branch.id).maybeSingle();
      const expiresAt = nextExpiry(period, sub, plan);
      const { error: insErr } = await record("passed", {
        trans_ref: result.transRef,
        sender_bank: result.senderBank || null,
        expires_at: expiresAt.toISOString(),
      });
      if (insErr) {
        if (/duplicate|unique/i.test(insErr.message)) return fail("สลิปนี้ถูกใช้ชำระไปแล้ว ใช้ซ้ำไม่ได้");
        if (/plan_payments/.test(insErr.message)) return fail("ระบบชำระเงินยังไม่พร้อม — กรุณาติดต่อทีมงาน PAKDEE", 503);
        return fail(insErr.message, 500);
      }
      const err = await setBranchPlan({ dbKey, propertyId: branch.id, accountId: user.id, plan, period, expiresAt, by: "payment" });
      if (err) return fail(`ชำระเงินสำเร็จแล้ว แต่อัปเกรดไม่สำเร็จ (${err}) — กรุณาติดต่อทีมงาน PAKDEE พร้อมสลิป`, 500);
      return NextResponse.json({ ok: true, plan, period, expiresAt: expiresAt.toISOString(), branch: branch.name }, { headers: noStore });
    }

    return fail("action ไม่ถูกต้อง");
  } catch (e: any) {
    return fail(e?.message || "เกิดข้อผิดพลาด", 500);
  }
}
