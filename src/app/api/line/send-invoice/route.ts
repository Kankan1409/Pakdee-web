import { NextRequest, NextResponse } from "next/server";
import { withRequestDb } from "@/lib/db-context-server";
import { authorizeSlipRequest, BILL_TABS, SlipError } from "@/lib/payment-slips-server";
import { branchLineToken, LINE_OA_NOT_CONFIGURED } from "@/lib/line/branch-line-config";
import { DatabaseService } from "@/lib/database.service";
import { pushLineMessage } from "@/lib/line/line-client";
import { buildInvoiceMessages } from "@/lib/line/flex-templates";
import { generatePromptPayQRCodeUrl } from "@/lib/promptpay";
import { Invoice } from "@/types/dormitory";
import { findRoomTenantLineId } from "@/lib/line/tenant-lookup";

export const runtime = "nodejs";

/** LINE ของผู้รับบิล — เดิมใช้แค่ข้อมูลในหน่วยความจำด้วยเลขห้อง → ขึ้น "ยังไม่ได้ผูก LINE" ทั้งที่ผูกแล้ว (ผู้ใช้แจ้ง 2026-12-03) */
async function resolveRecipient(invoice: Invoice, tenants: any[], propertyId: string): Promise<string> {
  const byId = invoice.tenantId ? tenants.find((t) => t.id === invoice.tenantId) : null;
  const byRoom = tenants.find((t) => t.roomNumber === invoice.roomNumber && String(t.lineUserId || "").startsWith("U"));
  const cached = String(byId?.lineUserId || byRoom?.lineUserId || "");
  if (cached.startsWith("U")) return cached;
  return findRoomTenantLineId(invoice.propertyId || propertyId, invoice.roomNumber, invoice.tenantId);
}

async function handlePOST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { invoiceId, propertyId, mode } = body;
    await authorizeSlipRequest(req, String(propertyId || ""), BILL_TABS);

    await DatabaseService.init();
    const activePropId = propertyId || DatabaseService.getActivePropertyId() || "prop-1";
    const property = await DatabaseService.getProperty(activePropId);
    const settings = await DatabaseService.getBranchSettings(property, activePropId);

    const channelAccessToken = branchLineToken(settings);
    if (!channelAccessToken) {
      // เดิมไม่มี token ก็ "ส่งสำเร็จ (จำลอง)" — ผู้ใช้เข้าใจว่าส่งแล้ว ทั้งที่ไม่มีใครได้รับ
      return NextResponse.json({ success: false, error: LINE_OA_NOT_CONFIGURED }, { status: 400 });
    }
    const promptpayNumber = settings?.promptpayNumber || property?.promptpayNumber || "";

    const allInvoices = await DatabaseService.getInvoices(activePropId);
    const allTenants = await DatabaseService.getTenants(activePropId);

    // 1. ส่งบิลรายห้อง (Single Mode)
    if (mode !== "batch" && invoiceId) {
      const invoice = allInvoices.find((i) => i.id === invoiceId);
      if (!invoice) {
        return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
      }

      // หา LINE ผู้เช่า: ผู้เช่าของบิล → ผู้เช่าของห้อง (ข้อมูลในหน่วยความจำ) → ถามฐานข้อมูลตรง (กันข้อมูลค้าง)
      const recipientUserId = await resolveRecipient(invoice, allTenants, activePropId);

      // สร้าง Dynamic PromptPay QR Code (HTTPS URL ตามมาตรฐาน LINE Flex Message)
      let qrCodeUrl = "";
      try {
        qrCodeUrl = generatePromptPayQRCodeUrl(promptpayNumber, invoice.totalAmount);
      } catch (e) {
        console.warn("[SEND-INVOICE] Failed to generate QR URL:", e);
      }

      const invoiceMessages = buildInvoiceMessages(invoice, property, settings, qrCodeUrl);

      // ส่งข้อความผ่าน LINE Messaging API หากผู้เช่าผูก LINE แล้ว
      if (recipientUserId && recipientUserId.startsWith("U")) {
        const result = await pushLineMessage(channelAccessToken, recipientUserId, invoiceMessages);

        if (!result.success) {
          console.error(`[SEND-INVOICE] Push failed for room ${invoice.roomNumber}:`, result.error);
          // บันทึกว่าส่งไม่สำเร็จ (เดิมไม่บันทึก เจ้าของไม่รู้ว่าห้องไหนส่งไม่ถึง — 2026-12-23)
          await DatabaseService.updateInvoiceLineStatus(invoice.id, "failed", undefined, result.error || "LINE push failed");
          return NextResponse.json({
            success: false,
            deliveryStatus: "failed",
            roomNumber: invoice.roomNumber,
            error: result.error || "LINE push failed",
            message: `ส่ง LINE ไม่สำเร็จ: ${result.error}`,
          });
        }

        // อัปเดตสถานะบิลในระบบเมื่อส่งสำเร็จจริง
        await DatabaseService.updateInvoiceLineStatus(invoice.id, "sent");

        return NextResponse.json({
          success: true,
          deliveryStatus: "sent",
          invoiceId: invoice.id,
          roomNumber: invoice.roomNumber,
          tenantName: invoice.tenantName,
          isSimulated: false,
          hasLinkedLine: true,
          lineUserId: recipientUserId,
          message: `ส่งบิลเข้า LINE ของผู้เช่าห้อง ${invoice.roomNumber} เรียบร้อยแล้ว`,
        });
      } else {
        // ผู้เช่ายังไม่ได้ผูก LINE → ยังไม่ได้ส่ง (เดิมบันทึกว่า "sent" + ขึ้นว่าส่งสำเร็จ — 2026-12-23)
        // ตอนผู้เช่าผูก LINE สำเร็จ webhook ส่งบิลค้างล่าสุดให้อัตโนมัติ
        await DatabaseService.updateInvoiceLineStatus(invoice.id, "pending_link");
        return NextResponse.json({
          success: true,
          deliveryStatus: "pending_link",
          invoiceId: invoice.id,
          roomNumber: invoice.roomNumber,
          tenantName: invoice.tenantName,
          isSimulated: true,
          hasLinkedLine: false,
          lineUserId: null,
          message: `ยังไม่ได้ส่งบิลห้อง ${invoice.roomNumber} — ผู้เช่ายังไม่ผูก LINE (ระบบจะส่งบิลค้างล่าสุดให้อัตโนมัติเมื่อผู้เช่าผูกห้อง)`,
        });
      }
    }

    // 2. ส่งบิลทุกห้องพร้อมกัน (Batch Mode)
    const unpaidInvoices = allInvoices.filter((i) => i.status !== "paid" && i.status !== "carried_forward");
    let sentCount = 0;
    let simulatedCount = 0;
    const deliveredRooms: string[] = []; // ถึง LINE จริงเท่านั้น
    const pendingRooms: string[] = []; // ยังไม่ผูก LINE
    const failedRooms: string[] = []; // LINE ปฏิเสธ

    for (const inv of unpaidInvoices) {
      const recipientUserId = await resolveRecipient(inv, allTenants, activePropId);

      let qrCodeUrl = "";
      try {
        qrCodeUrl = generatePromptPayQRCodeUrl(promptpayNumber, inv.totalAmount);
      } catch (e) {}

      const invoiceMessages = buildInvoiceMessages(inv, property, settings, qrCodeUrl);

      if (recipientUserId && recipientUserId.startsWith("U")) {
        const res = await pushLineMessage(channelAccessToken, recipientUserId, invoiceMessages);
        if (res.success) {
          await DatabaseService.updateInvoiceLineStatus(inv.id, "sent");
          deliveredRooms.push(inv.roomNumber);
          sentCount++;
        } else {
          console.error(`[SEND-INVOICE] Batch push failed for room ${inv.roomNumber}:`, res.error);
          await DatabaseService.updateInvoiceLineStatus(inv.id, "failed", undefined, res.error || "LINE push failed");
          failedRooms.push(inv.roomNumber);
        }
      } else {
        // ยังไม่ได้ผูก LINE → ยังไม่ได้ส่ง (ไม่นับว่าส่งถึง)
        await DatabaseService.updateInvoiceLineStatus(inv.id, "pending_link");
        pendingRooms.push(inv.roomNumber);
        simulatedCount++;
      }
    }

    await DatabaseService.logActivity(
      "SEND",
      "INVOICE",
      `ส่งบิลเข้า LINE ทั้งหมด ${unpaidInvoices.length} ห้อง (ส่งถึง ${sentCount}, รอผูก LINE ${simulatedCount}, ไม่สำเร็จ ${failedRooms.length})`,
      activePropId
    );

    return NextResponse.json({
      success: true,
      totalUnpaid: unpaidInvoices.length,
      realSent: sentCount,
      simulatedSent: simulatedCount,
      deliveredRooms,
      pendingRooms,
      failedRooms,
      message: `ส่งถึง LINE ${sentCount} ห้อง · รอผูก LINE ${pendingRooms.length} ห้อง · ไม่สำเร็จ ${failedRooms.length} ห้อง`,
    });
  } catch (error: any) {
    if (error instanceof SlipError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error("[API-SEND-INVOICE-ERROR]", error);
    return NextResponse.json(
      { error: "Internal server error", details: error.message },
      { status: 500 }
    );
  }
}

// ทำงานกับฐานข้อมูลของบัญชีที่ส่งคำขอมา (header x-pakdee-db)
export const POST = withRequestDb(handlePOST);
