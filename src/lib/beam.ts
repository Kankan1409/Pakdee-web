// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — เชื่อมต่อ Beam (QR พร้อมเพย์ที่แจ้งเงินเข้าเอง) https://docs.beamcheckout.com
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * โหมด (BEAM_MODE ใน .env):
 *   mock       = จำลองในเครื่อง ไม่ติดต่อ Beam (ใช้ได้เฉพาะตอนรัน next dev)
 *   playground = โหมดทดสอบของ Beam ไม่ใช่เงินจริง
 *   live       = เงินจริง
 *   ไม่ใส่     = ปิด ใช้แนบสลิปอย่างเดียว
 */
export type BeamMode = "mock" | "playground" | "live";

export interface BeamConfig {
  mode: BeamMode;
  merchantId: string;
  apiKey: string;
  webhookKey: string;
  /** บัญชีที่ใช้โหมด mock / playground ได้ — บัญชีอื่นใช้แนบสลิปตามเดิม (กันได้แพ็กเกจฟรีจาก QR ทดสอบ) */
  testAccounts: string[];
}

export interface BeamCharge {
  chargeId: string;
  referenceId: string;
  status: string;
  currency: string;
  /** สตางค์ */
  amount: number;
  merchantId?: string;
  failureCode?: string;
}

const BASE = { playground: "https://playground.api.beamcheckout.com", live: "https://api.beamcheckout.com" } as const;

/** null = ยังไม่ได้ตั้งค่า / ตั้งไม่ครบ */
export function beamConfig(): BeamConfig | null {
  const mode = String(process.env.BEAM_MODE || "").trim().toLowerCase();
  if (mode !== "mock" && mode !== "playground" && mode !== "live") return null;
  const cfg: BeamConfig = {
    mode,
    merchantId: String(process.env.BEAM_MERCHANT_ID || "").trim(),
    apiKey: String(process.env.BEAM_API_KEY || "").trim(),
    webhookKey: String(process.env.BEAM_WEBHOOK_KEY || "").trim(),
    testAccounts: String(process.env.BEAM_TEST_ACCOUNTS || "").split(",").map((s) => s.trim()).filter(Boolean),
  };
  if (mode === "mock") return process.env.NODE_ENV === "production" ? null : cfg;
  if (!cfg.merchantId || !cfg.apiKey) return null;
  // เงินจริงต้องรับแจ้งเงินเข้าได้ ไม่งั้นลูกค้าที่ปิดหน้าเว็บหลังจ่ายจะไม่ได้แพ็กเกจ
  if (mode === "live" && !cfg.webhookKey) return null;
  return cfg;
}

/** Beam ที่บัญชีนี้ใช้ได้ (โหมดทดสอบ = เฉพาะบัญชีใน BEAM_TEST_ACCOUNTS) */
export function beamForAccount(accountId: string): BeamConfig | null {
  const cfg = beamConfig();
  if (!cfg) return null;
  return cfg.mode === "live" || cfg.testAccounts.includes(accountId) ? cfg : null;
}

async function call(cfg: BeamConfig, path: string, init: { method: string; body?: unknown; idempotencyKey?: string }) {
  if (cfg.mode === "mock") throw new Error("โหมดจำลองไม่ติดต่อ Beam");
  const headers: Record<string, string> = {
    Authorization: `Basic ${Buffer.from(`${cfg.merchantId}:${cfg.apiKey}`).toString("base64")}`,
    Accept: "application/json",
  };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["x-beam-idempotency-key"] = init.idempotencyKey;
  const res = await fetch(`${BASE[cfg.mode]}${path}`, {
    method: init.method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Beam HTTP ${res.status} ${data?.error?.errorCode || data?.errorCode || ""}`.trim());
  return data;
}

/** สร้าง QR พร้อมเพย์เฉพาะรายการ — referenceId ใช้เป็นกุญแจกันสร้างซ้ำด้วย */
export async function createQrCharge(
  cfg: BeamConfig,
  args: { referenceId: string; satang: number; expiresAt: string; returnUrl?: string }
): Promise<{ chargeId: string; qr: string; rawData: string; expiresAt: string }> {
  const data = await call(cfg, "/api/v1/charges", {
    method: "POST",
    idempotencyKey: args.referenceId,
    body: {
      amount: args.satang,
      currency: "THB",
      paymentMethod: { paymentMethodType: "QR_PROMPT_PAY", qrPromptPay: { expiryTime: args.expiresAt } },
      referenceId: args.referenceId,
      ...(args.returnUrl ? { returnUrl: args.returnUrl } : {}),
    },
  });
  const image = String(data?.encodedImage?.imageBase64Encoded || "");
  if (!data?.chargeId || !image) throw new Error("Beam ไม่ส่ง QR กลับมา");
  return {
    chargeId: String(data.chargeId),
    qr: image.startsWith("data:") ? image : `data:image/png;base64,${image}`,
    rawData: String(data.encodedImage.rawData || ""),
    expiresAt: String(data.encodedImage.expiry || args.expiresAt),
  };
}

export async function getCharge(cfg: BeamConfig, chargeId: string): Promise<BeamCharge> {
  return call(cfg, `/api/v1/charges/${encodeURIComponent(chargeId)}`, { method: "GET" });
}

/** ตรวจว่าข้อความมาจาก Beam จริง: HMAC-SHA256 ของ body ดิบ (กุญแจเป็น base64) เทียบ X-Beam-Signature */
export function validBeamSignature(rawBody: string, signature: string | null, webhookKey: string): boolean {
  if (!signature || !webhookKey) return false;
  const expected = createHmac("sha256", Buffer.from(webhookKey, "base64")).update(rawBody, "utf8").digest();
  const given = Buffer.from(signature, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
