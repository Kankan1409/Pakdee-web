import { NextRequest, NextResponse } from "next/server";
import { getLineMessageContent, getLineUserProfile, replyLineMessage, verifyLineSignature } from "@/lib/line/line-client";
import { payPlanWithSlip } from "@/lib/billing-pay";
import {
  getSystemLine,
  linkByCode,
  ownerByLineUser,
  ownerPlanBranches,
  pickRenewalBranch,
  renewalMessages,
} from "@/lib/system-line";

export const runtime = "nodejs";

/**
 * Webhook ของ LINE OA ของ PAKDEE (ตั้งใน LINE Developers ของ OA นี้: <เว็บ>/api/line/system-webhook)
 * - เพิ่มเพื่อน → บอกวิธีผูกบัญชี
 * - ส่งรหัส 6 หลัก (จากหน้า แพ็กเกจ & อัปเกรด) → ผูก LINE กับบัญชีเจ้าของหอ
 * - พิมพ์อะไรก็ได้ → ดูแพ็กเกจ/วันหมดอายุทุกสาขา + QR ต่ออายุสาขาที่ใกล้หมดที่สุด
 * - ส่งรูปสลิป → ตรวจ (Slip2Go) → ต่ออายุสาขาที่ใกล้หมดที่สุด ตามรอบเดิม (รายเดือน/รายปี) (src/lib/billing-pay.ts)
 */

const thaiDate = (iso: string) =>
  new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
const PLAN_NAME: Record<string, string> = { starter: "Starter", pro: "Pro", elite: "Elite" };
const HOW_TO_LINK =
  "สวัสดีครับ 🙏 นี่คือ LINE ของ PAKDEE\n\nผูกบัญชีเพื่อรับแจ้งเตือนต่ออายุแพ็กเกจ:\n1) เข้าเว็บ PAKDEE → เมนู \"แพ็กเกจ & อัปเกรด\"\n2) กด \"รับรหัสผูก LINE\"\n3) ส่งรหัส 6 หลักกลับมาในแชตนี้";

export async function POST(req: NextRequest) {
  const raw = await req.text();
  const line = await getSystemLine();
  if (!line.secret || !line.token) return NextResponse.json({ error: "not configured" }, { status: 503 });
  if (!verifyLineSignature(raw, req.headers.get("x-line-signature") || "", line.secret)) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }
  const events: any[] = JSON.parse(raw || "{}").events || [];

  for (const ev of events) {
    const userId = ev?.source?.userId;
    const replyToken = ev?.replyToken;
    if (!userId || !replyToken) continue;
    const reply = (messages: any[]) => replyLineMessage(line.token, replyToken, messages.slice(0, 5));

    try {
      if (ev.type === "follow") {
        await reply([{ type: "text", text: HOW_TO_LINK }]);
        continue;
      }
      if (ev.type !== "message") continue;

      // ผูกบัญชีด้วยรหัส 6 หลัก
      const text = ev.message?.type === "text" ? String(ev.message.text || "").trim() : "";
      if (/^\d{6}$/.test(text)) {
        const profile = await getLineUserProfile(line.token, userId);
        const r = await linkByCode(text, userId, profile?.displayName || "");
        await reply([
          {
            type: "text",
            text: r.account
              ? `✅ ผูก LINE กับบัญชี ${r.account.full_name} (${r.account.id}) แล้ว\nระบบจะแจ้งเตือนก่อนแพ็กเกจหมดอายุ 7 / 3 / 1 วัน และส่งสลิปในแชตนี้เพื่อต่ออายุได้เลย`
              : `❌ ${r.error}`,
          },
        ]);
        continue;
      }

      const owner = await ownerByLineUser(userId);
      if (!owner) {
        await reply([{ type: "text", text: HOW_TO_LINK }]);
        continue;
      }
      const branches = await ownerPlanBranches(owner);
      const target = pickRenewalBranch(branches);

      // ส่งสลิป → ต่ออายุ
      if (ev.message?.type === "image") {
        if (!target) {
          await reply([{ type: "text", text: "ยังไม่มีสาขาที่ต้องต่ออายุ\nซื้อ/อัปเกรดได้ที่เมนู \"แพ็กเกจ & อัปเกรด\" ในเว็บ PAKDEE" }]);
          continue;
        }
        const image = await getLineMessageContent(line.token, ev.message.id);
        if (!image) {
          await reply([{ type: "text", text: "โหลดรูปสลิปไม่สำเร็จ กรุณาส่งใหม่อีกครั้ง" }]);
          continue;
        }
        const r = await payPlanWithSlip({
          owner,
          branch: { id: target.id, name: target.name },
          plan: target.plan as "starter" | "pro" | "elite",
          period: target.period === "yearly" ? "yearly" : "monthly",
          image,
          via: "line",
        });
        await reply([
          {
            type: "text",
            text: r.ok
              ? `✅ ต่ออายุสำเร็จ\nสาขา: ${r.branch}\nแพ็กเกจ: ${PLAN_NAME[r.plan]}\nยอด: ฿${r.amount.toLocaleString("th-TH")}\nใช้ได้ถึง: ${thaiDate(r.expiresAt)}`
              : `❌ ต่ออายุไม่สำเร็จ: ${r.error}\n\n(สาขาที่จะต่ออายุ: ${target.name} · ${PLAN_NAME[target.plan]})`,
          },
        ]);
        continue;
      }

      // ข้อความอื่น ๆ → สรุปแพ็กเกจทุกสาขา + QR ต่ออายุสาขาที่ใกล้หมดที่สุด
      const summary =
        `แพ็กเกจของ ${owner.full_name}\n` +
        (branches.length
          ? branches
              .map((b) => `• ${b.name}: ${PLAN_NAME[b.plan] || b.plan}${b.plan !== "starter" ? (b.expiresAt ? ` (ถึง ${thaiDate(b.expiresAt)})` : " (ไม่หมดอายุ)") : ""}`)
              .join("\n")
          : "ยังไม่มีสาขา");
      const msgs: any[] = [{ type: "text", text: summary }];
      if (target) {
        const days = target.expiresAt ? Math.ceil((new Date(target.expiresAt).getTime() - Date.now()) / 86400_000) : null;
        msgs.push(...(await renewalMessages(target, days)));
      }
      await reply(msgs);
    } catch (e: any) {
      console.error("[SYSTEM-LINE] event failed:", e?.message || e);
    }
  }
  return NextResponse.json({ ok: true });
}
