import { beamConfig, validBeamSignature } from "@/lib/beam";
import { handleBeamCharge } from "@/lib/plan-charge";

export const runtime = "nodejs";

/**
 * Beam แจ้งผลการจ่ายเงิน (charge.succeeded / charge.failed)
 * ตั้งใน Beam Lighthouse > Developers > Webhooks เป็น https://<โดเมน>/api/beam/webhook
 * ตอบ 2xx = รับแล้ว · อย่างอื่น = Beam แจ้งซ้ำให้ (สูงสุด 10 ครั้ง)
 */
export async function POST(request: Request) {
  const cfg = beamConfig();
  if (!cfg?.webhookKey) return Response.json({ ok: false }, { status: 503 });
  const raw = await request.text();
  if (!validBeamSignature(raw, request.headers.get("x-beam-signature"), cfg.webhookKey)) {
    return Response.json({ ok: false }, { status: 401 });
  }
  if (!String(request.headers.get("x-beam-event") || "").startsWith("charge.")) return Response.json({ ok: true });
  let charge;
  try {
    charge = JSON.parse(raw);
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const err = await handleBeamCharge(charge);
  return Response.json({ ok: !err }, { status: err ? 500 : 200 });
}
