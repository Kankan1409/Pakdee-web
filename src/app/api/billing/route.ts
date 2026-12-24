import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { isReleasedDb, MAIN_DB_KEY, normalizeDbKey } from "@/lib/db-registry";
import { IMPERSONATION_PREFIX } from "@/lib/impersonation";
import { accountSecretValid, readBasicAuth } from "@/lib/account-session";
import { parseStaffTags } from "@/lib/staff";
import { applyExpiredPlans, getBillingConfig, ownerAccountStatus, ownerBranches, PaidPlan, Period, planOrder, service } from "@/lib/billing";
import { payPlanWithSlip } from "@/lib/billing-pay";
import { createPlanCharge, planChargeState, qrGateway, recheckOpenCharges, simulatePaid } from "@/lib/plan-charge";
import { getPublicOrigin, resolvePublicOrigin } from "@/lib/public-origin";
import { createSlipLink, slipLinkState } from "@/lib/slip-link";
import { createLinkCode, getOwnerLink, getSystemLine, unlinkOwner } from "@/lib/system-line";
import { resolveSlip2goKey } from "@/lib/system-settings";

export const runtime = "nodejs";

/**
 * ซื้อแพ็กเกจต่อสาขา (หน้า "แพ็กเกจ & การชำระเงิน" ของเจ้าของหอ)
 *   status : ราคา + พร้อมเพย์บริษัท + แพ็กเกจ/วันหมดอายุของทุกสาขา + ประวัติชำระ
 *   pay    : ส่งรูปสลิป → ตรวจด้วย Slip2Go (ยอดตรง + เข้าพร้อมเพย์บริษัท + ไม่ซ้ำ) → อัปเกรดทันที
 *   slipLink / slipLinkStatus : QR ให้มือถือเปิดหน้าส่งสลิป + ถามผล (src/lib/slip-link.ts)
 *   charge / chargeStatus : จ่ายด้วย QR ที่ตรวจเงินเข้าเอง (Beam — src/lib/plan-charge.ts) · chargeSimulate = โหมดจำลองเท่านั้น
 * เจ้าของเท่านั้น (ผู้ดูแล / dev ที่เข้าบัญชีแทน ซื้อไม่ได้) · ยืนยันตัวตน Basic แบบ /api/payment-slips
 */

const noStore = { "Cache-Control": "no-store" };
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: noStore });
// ทุกแพ็กเกจต้องจ่าย (Starter มีทดลองฟรี 30 วันครั้งแรก — src/lib/billing.ts)
const PLANS: PaidPlan[] = ["starter", "pro", "elite"];
const PERIODS: Period[] = ["monthly", "yearly"];

async function authenticate(req: NextRequest) {
  const basic = readBasicAuth(req);
  if (!basic) return { error: "กรุณาเข้าสู่ระบบใหม่" };
  const { userId, secret } = basic;
  const main = service(MAIN_DB_KEY);
  if (!main) return { error: "ระบบยังไม่พร้อม" };
  const { data: user } = await main.from("user_profiles").select("*").eq("id", userId).maybeSingle();
  if (!user || isReleasedDb(user.data_db)) return { error: "กรุณาเข้าสู่ระบบใหม่" };
  if (secret.startsWith(IMPERSONATION_PREFIX)) return { error: "ผู้ดูแลระบบที่เข้าบัญชีแทน ดู/ซื้อแพ็กเกจของลูกค้าไม่ได้" };
  if (user.is_active !== true || !(await accountSecretValid(main, String(user.id), parseStaffTags(user.assigned_branch_ids).password, secret))) {
    return { error: "กรุณาเข้าสู่ระบบใหม่" };
  }
  if ((user.role || "owner") !== "owner") return { error: "ซื้อแพ็กเกจได้เฉพาะเจ้าของหอ" };
  return { user, main };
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
    if (action === "slipLinkStatus") {
      const st = await slipLinkState(main, String(user.id), String(body.id || ""));
      if (!st) return fail("ไม่พบรายการ", 404);
      return NextResponse.json({ ok: true, ...st }, { headers: noStore });
    }

    await applyExpiredPlans().catch(() => 0);
    const config = await getBillingConfig();
    const branches = await ownerBranches(user);

    if (action === "status") {
      await recheckOpenCharges(String(user.id));
      const { error: subErr } = await main.from("plan_subscriptions").select("db_key").eq("db_key", dbKey).limit(1);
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
          // จ่ายด้วย QR ไม่ต้องแนบสลิป — ไม่พร้อม = ใช้แนบสลิปอย่างเดียว
          gateway: subErr ? { ready: false, test: null } : await qrGateway(main, String(user.id)),
          needsSql: Boolean(subErr && /plan_subscriptions/.test(subErr.message)),
          promptpayNumber: config.promptpayNumber,
          promptpayName: config.promptpayName,
          prices: config.prices,
          // แพ็กเกจของบัญชี (ใช้ทุกสาขา — 2026-12-04): แพ็กเกจ · รอบ · วันหมดอายุ · ล็อก · ทดลองฟรี · จำนวนสาขา / สาขาที่สร้างได้
          ...(subErr
            ? {
                account: { plan: "starter", period: null, expiresAt: null, locked: false, trial: false, branchCount: branches.length, branchLimit: 1 },
                branches: branches.map((b) => ({ ...b, period: null, expiresAt: null, locked: false, trial: false })),
              }
            : await ownerAccountStatus(user)),
          payments: pays || [],
          // เตือนต่ออายุทาง LINE OA ของ PAKDEE (src/lib/system-line.ts)
          line: await (async () => {
            const sys = await getSystemLine();
            const link = await getOwnerLink(String(user.id)).catch(() => null);
            return {
              ready: Boolean(sys.token && sys.secret),
              addFriendUrl: sys.addFriendUrl,
              linked: Boolean(link),
              displayName: link?.display_name || "",
              linkedAt: link?.linked_at || null,
            };
          })(),
        },
        { headers: noStore }
      );
    }

    if (action === "lineCode") {
      const r = await createLinkCode(String(user.id));
      if ("error" in r) return fail(r.error);
      return NextResponse.json({ ok: true, ...r }, { headers: noStore });
    }
    if (action === "lineUnlink") {
      const err = await unlinkOwner(String(user.id));
      if (err) return fail(err);
      return NextResponse.json({ ok: true }, { headers: noStore });
    }

    if (action === "charge") {
      const plan = String(body.plan) as PaidPlan;
      const period = String(body.period) as Period;
      if (!PLANS.includes(plan) || !PERIODS.includes(period)) return fail("เลือกแพ็กเกจ / รอบชำระไม่ถูกต้อง");
      const origin = getPublicOrigin(req);
      const r = await createPlanCharge({ owner: user, branchCount: branches.length, plan, period, returnUrl: origin ? `${origin}/billing` : undefined });
      if (!r.ok) return fail(r.error, r.status || 400);
      return NextResponse.json(r, { headers: noStore });
    }
    if (action === "chargeStatus") {
      const st = await planChargeState(String(user.id), String(body.id || ""), body.force === true);
      if (!st) return fail("ไม่พบรายการชำระ", 404);
      return NextResponse.json({ ok: true, ...st }, { headers: noStore });
    }
    if (action === "chargeSimulate") {
      const err = await simulatePaid(String(user.id), String(body.id || ""));
      if (err) return fail(err);
      return NextResponse.json({ ok: true }, { headers: noStore });
    }

    if (action === "slipLink") {
      const plan = String(body.plan) as PaidPlan;
      const period = String(body.period) as Period;
      if (!PLANS.includes(plan) || !PERIODS.includes(period)) return fail("เลือกแพ็กเกจ / รอบชำระไม่ถูกต้อง");
      const order = planOrder(config, plan, period, branches.length);
      if ("error" in order) return fail(order.error);
      // มือถือต้องเปิดเว็บจากอินเทอร์เน็ตได้ — เปิดในเครื่องอย่างเดียว (localhost) ใช้ไม่ได้
      const origin = await resolvePublicOrigin(req);
      const link = origin ? createSlipLink(String(user.id), plan, period) : null;
      if (!link) return fail("ตอนนี้ส่งจากมือถือยังไม่ได้ กรุณาแนบรูปจากเครื่องนี้แทน", 503);
      const qr = await QRCode.toDataURL(`${origin}/pay-slip/${link.token}`, { margin: 2, width: 400 });
      return NextResponse.json({ ok: true, id: link.id, expiresAt: link.expiresAt, qr }, { headers: noStore });
    }

    if (action === "pay") {
      const plan = String(body.plan) as PaidPlan;
      const period = String(body.period) as Period;
      if (!PLANS.includes(plan) || !PERIODS.includes(period)) return fail("เลือกแพ็กเกจ / รอบชำระไม่ถูกต้อง");
      const m = String(body.image || "").match(/^data:image\/[a-z]+;base64,(.+)$/i);
      if (!m) return fail("กรุณาแนบรูปสลิป");
      // ตรวจสลิป + อัปเกรด (ใช้ร่วมกับการส่งสลิปทาง LINE — src/lib/billing-pay.ts)
      // แพ็กเกจต่อบัญชี: จ่ายครั้งเดียวใช้ทุกสาขา (2026-12-04)
      const r = await payPlanWithSlip({
        owner: user,
        branch: { id: "*", name: `ทั้งบัญชี (${branches.length} สาขา)` },
        branchCount: branches.length,
        plan,
        period,
        image: Buffer.from(m[1], "base64"),
        via: "web",
      });
      if (!r.ok) return fail(r.error, r.status || 400);
      return NextResponse.json({ ok: true, plan: r.plan, period: r.period, expiresAt: r.expiresAt, branch: r.branch }, { headers: noStore });
    }

    return fail("action ไม่ถูกต้อง");
  } catch (e: any) {
    return fail(e?.message || "เกิดข้อผิดพลาด", 500);
  }
}
