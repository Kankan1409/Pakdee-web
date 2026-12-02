import { createHmac, timingSafeEqual } from "node:crypto";
import { buildReceiptFlexMessage } from "@/lib/line/flex-templates";
import { Invoice } from "@/types/dormitory";
import { currentDbKey, MAIN_DB_KEY } from "@/lib/db-registry";

/**
 * ใบเสร็จรับเงินแบบ "รูปภาพ" สำหรับส่งเข้า LINE
 * รูปวาดโดย /api/line/receipt-image (หน้าตาเดียวกับหน้า "ระบบออกใบเสร็จรับเงิน")
 * ลิงก์รูปมีลายเซ็น HMAC (คีย์ = LINE token ของสาขา) กันคนอื่นเดาเลขบิลมาเปิดดูใบเสร็จ
 */

const ALLOWED_METHODS = ["cash", "transfer", "promptpay", "credit_card"];

export interface ReceiptImageParams {
  /** ฐานข้อมูลของบิลนี้ (หลายฐานในเว็บเดียว) — LINE ดึงรูปโดยไม่มี header บอกฐาน */
  db?: string;
  propId: string;
  invoiceId: string;
  amount: number;
  method?: string;
}

function payload(p: ReceiptImageParams): string {
  const method = p.method && ALLOWED_METHODS.includes(p.method) ? p.method : "";
  return `${p.db || MAIN_DB_KEY}|${p.propId}|${p.invoiceId}|${Number(p.amount || 0).toFixed(2)}|${method}`;
}

export function signReceiptImage(p: ReceiptImageParams, secret: string): string {
  return createHmac("sha256", secret).update(payload(p)).digest("base64url").slice(0, 32);
}

export function verifyReceiptImageSig(p: ReceiptImageParams, secret: string, sig: string): boolean {
  const expected = Buffer.from(signReceiptImage(p, secret));
  const given = Buffer.from(String(sig || ""));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function receiptImageUrl(origin: string, p: ReceiptImageParams, secret: string): string {
  const q = new URLSearchParams({
    d: p.db || MAIN_DB_KEY,
    p: p.propId,
    i: p.invoiceId,
    a: Number(p.amount || 0).toFixed(2),
    m: p.method && ALLOWED_METHODS.includes(p.method) ? p.method : "",
    s: signReceiptImage(p, secret),
  });
  return `${origin.replace(/\/+$/, "")}/api/line/receipt-image?${q.toString()}`;
}

/**
 * ข้อความใบเสร็จสำหรับ LINE: ถ้ารู้ที่อยู่สาธารณะของเว็บ (tunnel / PUBLIC_APP_URL) → ส่งเป็นรูป
 * ไม่รู้ → ส่งการ์ด Flex แบบเดิมแทน (LINE ต้องดึงรูปจากลิงก์ https เท่านั้น)
 */
export function buildReceiptLineMessage(options: {
  invoice: Invoice;
  receiptNumber: string;
  paidAmount: number;
  branchName: string;
  branchInfo?: { address?: string; phone?: string };
  propId: string;
  channelAccessToken: string;
  publicOrigin?: string;
}): any {
  const { invoice, receiptNumber, paidAmount, branchName, branchInfo, propId, channelAccessToken, publicOrigin } = options;
  if (publicOrigin && /^https:\/\//.test(publicOrigin) && invoice.id) {
    const url = receiptImageUrl(
      publicOrigin,
      { db: currentDbKey(), propId, invoiceId: invoice.id, amount: paidAmount, method: invoice.paymentMethod },
      channelAccessToken
    );
    return { type: "image", originalContentUrl: url, previewImageUrl: `${url}&preview=1` };
  }
  return buildReceiptFlexMessage(
    { ...invoice, paidAmount, status: "paid" },
    receiptNumber,
    paidAmount,
    branchName,
    branchInfo
  );
}
