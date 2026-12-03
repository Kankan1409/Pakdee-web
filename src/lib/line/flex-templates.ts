import { amountInThaiWords } from "@/lib/thai-baht-text";
/**
 * PAKDEE SYSTEM - LINE FLEX MESSAGE TEMPLATES
 * เทมเพลตข้อความแบบตอบกลับอัตโนมัติและการ์ดใบแจ้งหนี้แบบ Bento สวยงามตามมาตรฐาน LINE Flex Message
 */

import { Invoice, Property, RepairItem, BranchSettingsDetail } from "@/types/dormitory";
import { formatCurrency, formatDateThai } from "@/lib/utils";
import { displayItemName } from "@/lib/invoice-labels";

/** LINE Flex text nodes forbid empty strings and control characters. */
function safeFlexText(value: unknown, fallback: string): string {
  const cleaned = String(value ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

/** LINE Flex altText must be 1..400 characters. */
function clampAltText(text: string): string {
  const normalized = safeFlexText(text, "แจ้งเตือนจากระบบหอพัก");
  return normalized.length > 390 ? `${normalized.slice(0, 387)}...` : normalized;
}

/**
 * 1. สร้าง Flex Message การ์ดใบแจ้งหนี้แบบ 1:1 ถอดแบบจาก Template ใบแจ้งหนี้หน้าเว็บ (Invoice Modal)
 */
/**
 * บิลแจ้งหนี้สำหรับ LINE = [การ์ดบิล, รูป QR พร้อมเพย์] ส่งพร้อมกันใน 1 ครั้ง
 * (QR แยกเป็นรูปต่างหาก ผู้เช่ากดค้างบันทึกรูปไปสแกนในแอปธนาคารได้)
 */
export function buildInvoiceMessages(
  invoice: Invoice,
  property?: Property | null,
  branchSettings?: BranchSettingsDetail | null,
  qrCodeUrl?: string
): any[] {
  const messages: any[] = [buildInvoiceFlexMessage(invoice, property, branchSettings, qrCodeUrl)];
  if (qrCodeUrl && qrCodeUrl.startsWith("https://")) {
    // เว้นขอบขาวรอบ QR (qzone) ให้ QR ดูเล็กลงในแชท และสแกนง่ายขึ้น
    const withSize = (px: number) =>
      `${qrCodeUrl.replace(/size=\d+x\d+/, `size=${px}x${px}`)}&qzone=8&bgcolor=ffffff`;
    messages.push({ type: "image", originalContentUrl: withSize(600), previewImageUrl: withSize(300) });
  }
  return messages;
}

export function buildInvoiceFlexMessage(
  invoice: Invoice,
  property?: Property | null,
  branchSettings?: BranchSettingsDetail | null,
  qrCodeUrl?: string
) {
  // safeFlexText (origin/main): LINE Flex rejects empty / control-char text. Fallbacks are neutral,
  // never sample branch names, PromptPay numbers or dates (pakdee: no mock data).
  const branchName = safeFlexText(branchSettings?.branchName || property?.name, "หอพัก");
  const branchAddress = safeFlexText(branchSettings?.address || property?.address, "");
  const branchPhone = safeFlexText(branchSettings?.phone || property?.phone, "");
  const promptpayNumber = safeFlexText(branchSettings?.promptpayNumber || property?.promptpayNumber, "");
  const promptpayName = safeFlexText(branchSettings?.promptpayName || property?.promptpayName, branchName);
  // บัญชีธนาคารรับเงิน (จากหน้า ตั้งค่าสาขา → บัญชีธนาคารรับเงิน & PromptPay QR)
  const bankName = safeFlexText(branchSettings?.bankName, "");
  const bankAccountNumber = safeFlexText(branchSettings?.bankAccountNumber, "").replace(/^[-\s]+$/, "");
  const accountName = safeFlexText(branchSettings?.promptpayName || branchSettings?.bankAccountName || property?.promptpayName, branchName);
  const paymentLines = [
    ...(bankName ? [{ label: "ธนาคาร", value: bankName }] : []),
    ...(bankAccountNumber ? [{ label: "เลขที่บัญชี", value: bankAccountNumber }] : []),
    { label: "ชื่อบัญชี", value: accountName },
    ...(promptpayNumber ? [{ label: "พร้อมเพย์", value: promptpayNumber }] : []),
  ];
  void promptpayName;
  const safeRoom = safeFlexText(invoice.roomNumber, "-");
  const dueDateStr = safeFlexText(invoice.dueDate, "-");
  const billingDateStr = safeFlexText(invoice.billingDate, "-");
  const tenantPhone = safeFlexText(invoice.tenantPhone, "-");
  const buildingName = safeFlexText((property as any)?.buildingName, "-");

  // Build items rows (4 คอลัมน์เหมือนหน้าเว็บ: รายการ | หน่วยที่ใช้ | ราคา/หน่วย | จำนวนเงิน)
  const itemRows = (invoice.items || []).map((item) => {
    const itemName = safeFlexText(displayItemName(item.name || (item as any).description), "รายการ");
    const unitsStr = item.units !== undefined && item.units !== null ? `${item.units}` : "-";
    const rateVal = item.rate ?? (item as any).ratePerUnit;
    const rateStr = rateVal !== undefined && rateVal > 0 ? Number(rateVal).toFixed(2) : "-";
    const amountStr = Number(item.amount || 0).toLocaleString("th-TH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

    return {
      type: "box",
      layout: "horizontal",
      margin: "sm",
      contents: [
        {
          type: "text",
          wrap: true,
          text: itemName,
          size: "xs",
          color: "#334155",
          flex: 5,

        },
        {
          type: "text",
          wrap: true,
          text: unitsStr,
          size: "xs",
          color: "#64748B",
          flex: 2,
          align: "center",
        },
        {
          type: "text",
          wrap: true,
          text: rateStr,
          size: "xs",
          color: "#64748B",
          flex: 2,
          align: "end",
        },
        {
          type: "text",
          wrap: true,
          text: amountStr,
          size: "xs",
          color: "#0F172A",
          weight: "bold",
          flex: 3,
          align: "end",
        },
      ],
    };
  });

  return {
    type: "flex",
    altText: clampAltText(`ใบแจ้งหนี้ห้อง ${safeRoom} (${formatCurrency(invoice.totalAmount)}) - ${branchName}`),
    contents: {
      type: "bubble",
      size: "giga",
      body: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#FFFFFF",
        paddingAll: "20px",
        contents: [
          // 1. Header (เหมือนหน้าเว็บ: ชื่อหอพัก ที่อยู่ เบอร์โทร ซ้าย / ป้าย INVOICE เลขที่ วันที่ ขวา)
          {
            type: "box",
            layout: "vertical",
            spacing: "md",
            contents: [
              {
                type: "box",
                layout: "vertical",
                flex: 6,
                contents: [
                  {
                    type: "text",
                    wrap: true,
                    text: branchName,
                    weight: "bold",
                    size: "md",
                    color: "#0F172A",

                  },
                  ...(branchAddress
                    ? [
                        {
                          type: "text",
                          wrap: true,
                          text: branchAddress,
                          size: "xs",
                          color: "#64748B",

                          margin: "xs",
                        },
                      ]
                    : []),
                  ...(branchPhone
                    ? [
                        {
                          type: "text",
                          wrap: true,
                          text: `โทร: ${branchPhone}`,
                          size: "xs",
                          color: "#64748B",
                          margin: "xs",
                        },
                      ]
                    : []),
                ],
              },
              {
                type: "box",
                layout: "vertical",
                flex: 5,
                alignItems: "flex-end",
                contents: [
                  {
                    type: "box",
                    layout: "horizontal",
                    backgroundColor: "#F8FAFC",
                    cornerRadius: "sm",
                    paddingStart: "8px",
                    paddingEnd: "8px",
                    paddingTop: "3px",
                    paddingBottom: "3px",
                    contents: [
                      {
                        type: "text",
                        wrap: true,
                        text: "ใบแจ้งหนี้ / INVOICE",
                        color: "#0F172A",
                        size: "md",
                        weight: "bold",
                      },
                    ],
                  },
                  {
                    type: "text",
                    wrap: true,
                    text: `เลขที่: ${invoice.invoiceNumber}`,
                    size: "xs",
                    color: "#64748B",
                    margin: "xs",
                    align: "end",
                  },
                  {
                    type: "text",
                    wrap: true,
                    text: `วันที่ออก: ${billingDateStr}`,
                    size: "xs",
                    color: "#64748B",
                    align: "end",
                  },
                  {
                    type: "text",
                    wrap: true,
                    text: `กำหนดชำระ: ${dueDateStr}`,
                    size: "xs",
                    weight: "bold",
                    color: "#475569",
                    align: "end",
                  },
                ],
              },
            ],
          },
          {
            type: "separator",
            margin: "md",
            color: "#E2E8F0",
          },

          // 2. Tenant Box (กรอบข้อมูลผู้เช่า - เหมือนในเว็บ)
          {
            type: "box",
            layout: "horizontal",
            backgroundColor: "#F8FAFC",
            cornerRadius: "sm",
            borderColor: "#E2E8F0",
            borderWidth: "light",
            paddingAll: "10px",
            margin: "md",
            contents: [
              {
                type: "box",
                layout: "vertical",
                flex: 6,
                contents: [
                  {
                    type: "box",
                    layout: "horizontal",
                    contents: [
                      {
                        type: "text",
                        wrap: true,
                        text: "ผู้เช่า",
                        size: "xs",
                        color: "#64748B",
                        flex: 0,
                      },
                      {
                        type: "text",
                        wrap: true,
                        text: invoice.tenantName || "ผู้พักอาศัย",
                        margin: "sm",
                        size: "xs",
                        weight: "bold",
                        color: "#0F172A",

                      },
                    ],
                  },
                  {
                    type: "text",
                    wrap: true,
                    text: `เบอร์โทร: ${tenantPhone}`,
                    size: "xs",
                    color: "#64748B",
                    margin: "xs",
                  },
                ],
              },
              {
                type: "box",
                layout: "vertical",
                flex: 4,
                contents: [
                  {
                    type: "text",
                    wrap: true,
                    text: `ห้องพัก ${invoice.roomNumber}`,
                    size: "xs",
                    weight: "bold",
                    color: "#0F172A",
                    align: "end",
                  },
                  {
                    type: "text",
                    wrap: true,
                    text: buildingName,
                    size: "xs",
                    color: "#64748B",
                    margin: "xs",
                    align: "end",
                  },
                ],
              },
            ],
          },

          // 3. Table Header (4 คอลัมน์)
          {
            type: "box",
            layout: "horizontal",
            margin: "md",
            contents: [
              {
                type: "text",
                wrap: true,
                text: "รายการ",
                size: "xs",
                weight: "bold",
                color: "#475569",
                flex: 5,
              },
              {
                type: "text",
                wrap: true,
                text: "หน่วยที่ใช้",
                size: "xs",
                weight: "bold",
                color: "#475569",
                flex: 2,
                align: "center",
              },
              {
                type: "text",
                wrap: true,
                text: "ราคา/หน่วย",
                size: "xs",
                weight: "bold",
                color: "#475569",
                flex: 2,
                align: "end",
              },
              {
                type: "text",
                wrap: true,
                text: "จำนวนเงิน (บาท)",
                size: "xs",
                weight: "bold",
                color: "#475569",
                flex: 3,
                align: "end",
              },
            ],
          },
          {
            type: "separator",
            margin: "xs",
            color: "#CBD5E1",
          },

          // 4. Table Rows
          ...itemRows,

          {
            type: "separator",
            margin: "md",
            color: "#CBD5E1",
          },

          // 5. Total Row (ยอดรวมทั้งสิ้น)
          {
            type: "box",
            layout: "horizontal",
            margin: "md",
            backgroundColor: "#F1F5F9",
            paddingAll: "12px",
            contents: [
              {
                type: "text",
                wrap: true,
                text: "ยอดรวมทั้งสิ้น (บาท)",
                size: "xs",
                weight: "bold",
                color: "#0F172A",
                flex: 6,
                gravity: "center",
              },
              {
                type: "text",
                wrap: true,
                text: `฿${invoice.totalAmount.toLocaleString("th-TH", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`,
                size: "md",
                weight: "bold",
                color: "#0F172A",
                flex: 6,
                align: "end",
              },
            ],
          },

          // 6. PromptPay QR Code Box (กล่องรับชำระเงินสีเขียวอ่อนเหมือนหน้าเว็บ)
          {
            type: "box",
            layout: "vertical",
            backgroundColor: "#FFFFFF",
            cornerRadius: "sm",
            borderColor: "#E2E8F0",
            borderWidth: "light",
            paddingAll: "12px",
            margin: "md",
            contents: [
              // QR พร้อมเพย์ส่งเป็น "รูปแยก" ต่อจากบิลนี้ (buildInvoiceMessages) — ในบิลมีแค่ข้อมูลบัญชี
              {
                type: "text",
                wrap: true,
                text: "ช่องทางการชำระเงิน",
                size: "xs",
                weight: "bold",
                color: "#334155",
                margin: "xs",
              },
              ...paymentLines.map((line) => ({
                type: "box",
                layout: "horizontal",
                margin: "xs",
                contents: [
                  { type: "text", text: line.label, size: "xs", color: "#64748B", flex: 3 },
                  { type: "text", text: line.value, size: "xs", color: "#0F172A", weight: "bold", flex: 5, wrap: true },
                ],
              })),
              ...(qrCodeUrl && qrCodeUrl.startsWith("https://")
                ? [
                    {
                      type: "text",
                      wrap: true,
                      text: "📷 สแกน QR พร้อมเพย์ได้จากรูปที่ส่งมาพร้อมบิลนี้",
                      size: "xs",
                      color: "#059669",
                      weight: "bold",
                      margin: "sm",
                    },
                  ]
                : []),
              {
                type: "text",
                wrap: true,
                text: `ยอดชำระ: ฿${invoice.totalAmount.toLocaleString("th-TH", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`,
                size: "xs",
                weight: "bold",
                color: "#334155",
                margin: "xs",
              },
              {
                type: "text",
                wrap: true,
                text: "กรุณาตรวจสอบชื่อบัญชีและยอดเงินก่อนชำระ",
                size: "xs",
                weight: "bold",
                color: "#475569",
                margin: "xs",

              },
            ],
          },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#F8FAFC",
        paddingAll: "10px",
        contents: [
          {
            type: "text",
            wrap: true,
            text: "เมื่อชำระเงินแล้ว กรุณาส่งหลักฐานการโอนในแชทนี้ เพื่อให้ระบบตรวจสอบและบันทึกการชำระเงิน",
            size: "xs",
            color: "#64748B",

            align: "center",
          },
        ],
      },
    },
  };
}

/**
 * 2. สร้าง Flex Message ใบเสร็จรับเงินอิเล็กทรอนิกส์ (e-Receipt) ตอบกลับเมื่อตรวจสลิปผ่าน
 */
export function buildReceiptFlexMessage(
  invoice: Invoice,
  receiptNumber: string,
  paidAmount: number,
  branchName = "หอพัก",
  branchInfo?: { address?: string; phone?: string }
) {
  // ใบเสร็จรับเงินแบบเดียวกับหน้า "ระบบออกใบเสร็จรับเงิน" (receipt-preview-modal.tsx)
  const BORDER = "#1E293B";
  const MUTED = "#475569";
  const money = (n: number) =>
    Number(n || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const safeRoom = safeFlexText(invoice.roomNumber, "-");
  const safeTenantName = safeFlexText(invoice.tenantName, "ผู้เช่า");
  const safeReceiptNumber = safeFlexText(receiptNumber, safeFlexText(invoice.invoiceNumber, "REC"));
  const safeBranchName = safeFlexText(branchName, "หอพัก");
  const safePaidAmount = Number.isFinite(Number(paidAmount)) ? Number(paidAmount) : Number(invoice.totalAmount || 0);

  const paidDate = (() => {
    const d = invoice.paidAt ? new Date(invoice.paidAt) : new Date();
    const valid = !Number.isNaN(d.getTime()) ? d : new Date();
    const date = valid.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
    const time = valid.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
    return { date, full: `${date} (${time} น.)` };
  })();

  // ติ๊กช่องวิธีชำระ เหมือนใบเสร็จบนเว็บ
  const method = invoice.paymentMethod;
  const kind =
    method === "cash"
      ? "cash"
      : method === "transfer" || method === "promptpay"
        ? "transfer"
        : method
          ? "other"
          : invoice.slipUrl || invoice.slipTransRef || invoice.slipVerifiedBy === "ai"
            ? "transfer"
            : "";
  const box = (checked: boolean, label: string) => ({
    type: "text",
    text: `${checked ? "☑" : "☐"} ${label}`,
    size: "xxs",
    color: checked ? "#0F172A" : MUTED,
    weight: checked ? "bold" : "regular",
    flex: 0,
  });

  const cell = (text: string, flex: number, align: "start" | "center" | "end" = "start", bold = false) => ({
    type: "text",
    text: safeFlexText(text, "-"),
    size: "xxs",
    flex,
    align,
    wrap: true,
    color: "#0F172A",
    ...(bold ? { weight: "bold" } : {}),
  });

  const items = (invoice.items || []).slice(0, 25);
  const itemRows = items.map((item, idx) => ({
    type: "box",
    layout: "horizontal",
    spacing: "xs",
    paddingTop: "4px",
    paddingBottom: "4px",
    contents: [
      cell(String(idx + 1), 1, "center"),
      cell(displayItemName(item.name), 6),
      cell(item.units !== undefined ? String(item.units) : "-", 2, "center"),
      cell(item.rate !== undefined && item.rate > 0 ? item.rate.toFixed(2) : "-", 2, "end"),
      cell(money(item.amount), 3, "end"),
    ],
  }));

  const infoRow = (label: string, value: string) => ({
    type: "box",
    layout: "horizontal",
    contents: [
      { type: "text", text: label, size: "xxs", color: MUTED, flex: 3 },
      { type: "text", text: safeFlexText(value, "-"), size: "xxs", color: "#0F172A", weight: "bold", flex: 5, wrap: true },
    ],
  });

  const branchLines: any[] = [];
  if (branchInfo?.address?.trim()) {
    branchLines.push({ type: "text", text: branchInfo.address.trim(), size: "xxs", color: MUTED, wrap: true });
  }
  if (branchInfo?.phone?.trim()) {
    branchLines.push({ type: "text", text: `โทรศัพท์ ${branchInfo.phone.trim()}`, size: "xxs", color: MUTED });
  }

  return {
    type: "flex",
    altText: clampAltText(`🧾 ใบเสร็จรับเงิน ${safeReceiptNumber} ห้อง ${safeRoom} ยอด ${money(safePaidAmount)} บาท`),
    contents: {
      type: "bubble",
      size: "giga",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "16px",
        spacing: "md",
        backgroundColor: "#FFFFFF",
        contents: [
          // หัวกระดาษ: ชื่อหอ ที่อยู่ เบอร์ + ต้นฉบับ
          {
            type: "box",
            layout: "horizontal",
            contents: [
              {
                type: "box",
                layout: "vertical",
                flex: 3,
                contents: [{ type: "text", text: safeBranchName, size: "md", weight: "bold", color: "#0F172A", wrap: true }, ...branchLines],
              },
              {
                type: "box",
                layout: "vertical",
                flex: 2,
                contents: [
                  {
                    type: "box",
                    layout: "vertical",
                    borderWidth: "1px",
                    borderColor: BORDER,
                    paddingAll: "3px",
                    contents: [{ type: "text", text: "ต้นฉบับ / ORIGINAL", size: "xxs", weight: "bold", align: "center", color: "#0F172A" }],
                  },
                ],
              },
            ],
          },
          { type: "separator", color: BORDER },
          {
            type: "box",
            layout: "vertical",
            contents: [
              { type: "text", text: "ใบเสร็จรับเงิน", size: "lg", weight: "bold", align: "center", color: "#0F172A" },
              { type: "text", text: "RECEIPT", size: "xxs", align: "center", color: MUTED, weight: "bold" },
            ],
          },
          { type: "separator", color: BORDER },
          // ผู้จ่าย + เลขที่ใบเสร็จ
          {
            type: "box",
            layout: "vertical",
            borderWidth: "1px",
            borderColor: BORDER,
            paddingAll: "8px",
            spacing: "xs",
            contents: [
              infoRow("ได้รับเงินจาก", safeTenantName),
              infoRow("ห้องพัก", safeRoom),
              infoRow("โทรศัพท์", safeFlexText(invoice.tenantPhone, "-")),
              { type: "separator", margin: "sm", color: "#CBD5E1" },
              infoRow("เลขที่", safeReceiptNumber),
              infoRow("วันที่", paidDate.full),
              infoRow("อ้างอิงใบแจ้งหนี้", safeFlexText(invoice.invoiceNumber, "-")),
            ],
          },
          // ตารางรายการ
          {
            type: "box",
            layout: "vertical",
            borderWidth: "1px",
            borderColor: BORDER,
            paddingAll: "6px",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                spacing: "xs",
                backgroundColor: "#F1F5F9",
                paddingAll: "4px",
                contents: [
                  cell("ลำดับ", 1, "center", true),
                  cell("รายการ", 6, "center", true),
                  cell("จำนวน", 2, "center", true),
                  cell("หน่วยละ", 2, "end", true),
                  cell("จำนวนเงิน", 3, "end", true),
                ],
              },
              ...itemRows,
              { type: "separator", margin: "sm", color: BORDER },
              {
                type: "box",
                layout: "horizontal",
                margin: "sm",
                contents: [
                  { type: "text", text: "รวมเงินทั้งสิ้น", size: "xs", weight: "bold", color: "#0F172A", flex: 5 },
                  { type: "text", text: money(safePaidAmount), size: "sm", weight: "bold", align: "end", color: "#0F172A", flex: 4 },
                ],
              },
              {
                type: "text",
                text: `(${amountInThaiWords(safePaidAmount)})`,
                size: "xxs",
                align: "center",
                color: "#0F172A",
                weight: "bold",
                wrap: true,
                margin: "xs",
              },
            ],
          },
          // ชำระโดย
          {
            type: "box",
            layout: "vertical",
            borderWidth: "1px",
            borderColor: BORDER,
            paddingAll: "8px",
            spacing: "xs",
            contents: [
              { type: "text", text: "ชำระโดย", size: "xs", weight: "bold", color: "#0F172A" },
              {
                type: "box",
                layout: "horizontal",
                spacing: "lg",
                contents: [
                  box(kind === "cash", "เงินสด"),
                  box(kind === "transfer", "โอนเงิน / พร้อมเพย์"),
                  box(kind === "other", "อื่น ๆ"),
                ],
              },
              {
                type: "text",
                text: `ธนาคาร ${invoice.slipBank || "-"}   เลขที่อ้างอิง ${invoice.slipTransRef || "-"}   วันที่ ${paidDate.date}`,
                size: "xxs",
                color: MUTED,
                wrap: true,
              },
            ],
          },
          {
            type: "text",
            text: "หมายเหตุ: ใบเสร็จรับเงินนี้ออกโดยระบบหลังยืนยันการรับชำระเงินแล้ว",
            size: "xxs",
            color: "#64748B",
            wrap: true,
          },
        ],
      },
    },
  };
}

/**
 * 3. สร้าง Flex Message ยืนยันการรับแจ้งซ่อม (Repair Ticket)
 */
export function buildRepairTicketFlexMessage(
  repair: RepairItem,
  branchName = "หอพัก"
) {
  const safeRoom = safeFlexText(repair.roomNumber, "-");
  const safeRepairId = safeFlexText(repair.id, "REQ");
  const safeTitle = safeFlexText(repair.title, "แจ้งซ่อมทั่วไป");
  const safeBranchName = safeFlexText(branchName, "หอพัก");
  return {
    type: "flex",
    altText: clampAltText(`🔧 รับเรื่องแจ้งซ่อมห้อง ${safeRoom} เรียบร้อยแล้ว (รหัส: ${safeRepairId})`),
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#2563EB",
        paddingAll: "16px",
        contents: [
          {
            type: "text",
            text: "🔧 บันทึกการแจ้งซ่อมเรียบร้อยแล้ว",
            color: "#FFFFFF",
            size: "xs",
            weight: "bold",
          },
          {
            type: "text",
            text: `รหัสคำขอ: ${safeRepairId}`,
            color: "#DBEAFE",
            size: "xs",
            margin: "xs",
            wrap: true,
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "16px",
        contents: [
          {
            type: "box",
            layout: "horizontal",
            contents: [
              { type: "text", text: "ห้องพัก:", size: "xs", color: "#64748B", flex: 3 },
              { type: "text", text: `ห้อง ${safeRoom}`, size: "xs", weight: "bold", color: "#0F172A", flex: 7, wrap: true },
            ],
          },
          {
            type: "box",
            layout: "horizontal",
            margin: "xs",
            contents: [
              { type: "text", text: "รายการซ่อม:", size: "xs", color: "#64748B", flex: 3 },
              { type: "text", text: safeTitle, size: "xs", weight: "bold", color: "#1E293B", flex: 7, wrap: true },
            ],
          },
          ...(repair.description
            ? [
                {
                  type: "box",
                  layout: "horizontal",
                  margin: "xs",
                  contents: [
                    { type: "text", text: "รายละเอียด:", size: "xs", color: "#64748B", flex: 3 },
                    { type: "text", text: safeFlexText(repair.description, "-"), size: "xs", color: "#475569", flex: 7, wrap: true },
                  ],
                },
              ]
            : []),
          {
            type: "box",
            layout: "horizontal",
            margin: "xs",
            contents: [
              { type: "text", text: "สถานะงาน:", size: "xs", color: "#64748B", flex: 3 },
              { type: "text", text: "⏳ รอช่างเข้าดำเนินการ", size: "xs", weight: "bold", color: "#D97706", flex: 7 },
            ],
          },
          {
            type: "separator",
            margin: "md",
          },
          {
            type: "text",
            text: `ฝ่ายอาคารได้รับเรื่องแล้ว และจะประสานงานช่างติดต่อกลับโดยเร็วครับ — ${safeBranchName}`,
            size: "xxs",
            color: "#64748B",
            margin: "md",
            align: "center",
            wrap: true,
          },
        ],
      },
    },
  };
}

/**
 * 4. สร้าง Flex Message การ์ดต้อนรับและคำแนะนำการใช้งาน
 */
export function buildWelcomeFlexMessage(branchName = "หอพัก") {
  return {
    type: "flex",
    altText: `ยินดีต้อนรับสู่ LINE Official Account ของ ${branchName}`,
    contents: {
      type: "bubble",
      size: "mega",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#059669",
        paddingAll: "16px",
        contents: [
          {
            type: "text",
            text: "🏢 ยินดีต้อนรับสู่ระบบผู้เช่า",
            color: "#FFFFFF",
            size: "sm",
            weight: "bold",
          },
          {
            type: "text",
            text: branchName,
            color: "#D1FAE5",
            size: "xs",
            margin: "xs",
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "16px",
        contents: [
          {
            type: "text",
            text: "กรุณาผูกบัญชีห้องพักของคุณ เพื่อรับบิลแจ้งหนี้อัตโนมัติทุกเดือน",
            size: "xs",
            color: "#1E293B",
            weight: "bold",
            wrap: true,
          },
          {
            type: "text",
            text: "👉 พิมพ์หมายเลขห้องของคุณ เช่น 'ห้อง 101' หรือ '101' แล้วกดส่งได้เลยครับ",
            size: "xs",
            color: "#059669",
            margin: "md",
            wrap: true,
          },
          {
            type: "separator",
            margin: "md",
          },
          {
            type: "text",
            text: "คำสั่งลัดที่สามารถพิมพ์ถามบอทได้ 24 ชม.:",
            size: "xxs",
            color: "#64748B",
            weight: "bold",
            margin: "md",
          },
          {
            type: "text",
            text: "• 'ขอบิล' หรือ 'เช็คยอด' — ขอดูบิลค่าเช่าและ QR Code\n• 'แจ้งซ่อม [รายละเอียด]' — ส่งเรื่องแจ้งซ่อมเข้าฝ่ายอาคาร\n• 'ส่งรูปสลิป' — แนบสลิปชำระเงินเพื่อออกใบเสร็จ",
            size: "xxs",
            color: "#475569",
            margin: "xs",
            wrap: true,
          },
        ],
      },
    },
  };
}

/** Postback ปุ่มเลือกอาคารในข้อความต้อนรับเพื่อนใหม่ */
export const CHOOSE_BUILDING_POSTBACK = "action=choose_building&propId=";

/**
 * 4b. ทักทายเพื่อนใหม่: การ์ดให้เลือกอาคารที่พัก (1 ปุ่มต่อ 1 สาขาที่ใช้ LINE OA นี้)
 */
export function buildChooseBuildingFlexMessage(buildings: { id: string; name: string }[]) {
  return {
    type: "flex",
    altText: "กรุณาเลือกอาคารที่คุณพักอยู่",
    contents: {
      type: "bubble",
      size: "mega",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#059669",
        paddingAll: "16px",
        contents: [
          { type: "text", text: "🏢 เลือกอาคารที่คุณพักอยู่", color: "#FFFFFF", size: "md", weight: "bold" },
          {
            type: "text",
            text: "แตะชื่ออาคาร แล้วพิมพ์เลขห้องของคุณ",
            color: "#D1FAE5",
            size: "xs",
            margin: "xs",
            wrap: true,
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        spacing: "sm",
        contents: buildings.map((b) => ({
          type: "button",
          style: "secondary",
          height: "sm",
          action: {
            type: "postback",
            label: b.name.slice(0, 40),
            data: `${CHOOSE_BUILDING_POSTBACK}${b.id}`,
            displayText: b.name.slice(0, 300),
          },
        })),
      },
    },
  };
}

/**
 * 5. สร้าง Flex Message สำหรับประกาศข่าวสาร Broadcast ประจำหอพัก
 */
export function buildBroadcastFlexMessage(
  title: string,
  message: string,
  template: "power" | "water" | "maintenance" | "general" = "general",
  branchName: string = "หอพัก",
  targetInfo: string = "ผู้พักอาศัยทุกท่าน",
  branchPhone?: string
) {
  const config = {
    power: {
      badgeText: "⚡ ประกาศตัดกระแสไฟฟ้าชั่วคราว",
      badgeColor: "#D97706",
      badgeBg: "#FEF3C7",
      headerBg: "#FFFBEB",
      themeColor: "#B45309",
    },
    water: {
      badgeText: "💧 ประกาศปิดวาล์วน้ำประปาชั่วคราว",
      badgeColor: "#0284C7",
      badgeBg: "#E0F2FE",
      headerBg: "#F0F9FF",
      themeColor: "#0369A1",
    },
    maintenance: {
      badgeText: "🔧 ประกาศงานซ่อมบำรุง / ฉีดพ่นยา",
      badgeColor: "#E11D48",
      badgeBg: "#FFE4E6",
      headerBg: "#FFF1F2",
      themeColor: "#BE123C",
    },
    general: {
      badgeText: "📢 ประกาศทั่วไปจากฝ่ายจัดการหอพัก",
      badgeColor: "#059669",
      badgeBg: "#D1FAE5",
      headerBg: "#ECFDF5",
      themeColor: "#047857",
    },
  }[template] || {
    badgeText: "📢 ประกาศจากฝ่ายจัดการหอพัก",
    badgeColor: "#059669",
    badgeBg: "#D1FAE5",
    headerBg: "#ECFDF5",
    themeColor: "#047857",
  };

  const nowFormatted = new Date().toLocaleDateString("th-TH", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return {
    type: "flex",
    altText: `📢 ${title} - ${branchName}`,
    contents: {
      type: "bubble",
      size: "giga",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: config.headerBg,
        paddingAll: "16px",
        contents: [
          {
            type: "box",
            layout: "horizontal",
            contents: [
              {
                type: "box",
                layout: "vertical",
                backgroundColor: config.badgeBg,
                cornerRadius: "8px",
                paddingStart: "8px",
                paddingEnd: "8px",
                paddingTop: "3px",
                paddingBottom: "3px",
                contents: [
                  {
                    type: "text",
                    text: config.badgeText,
                    size: "xxs",
                    color: config.badgeColor,
                    weight: "bold",
                  },
                ],
              },
              {
                type: "text",
                text: branchName,
                size: "xxs",
                color: "#64748B",
                align: "end",
                gravity: "center",
              },
            ],
          },
          {
            type: "text",
            text: title,
            size: "md",
            weight: "bold",
            color: "#0F172A",
            margin: "md",
            wrap: true,
          },
          {
            type: "text",
            text: `วันที่ประกาศ: ${nowFormatted} • ถึง: ${targetInfo}`,
            size: "xxs",
            color: "#64748B",
            margin: "xs",
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#FFFFFF",
        paddingAll: "16px",
        contents: [
          {
            type: "text",
            text: message,
            size: "xs",
            color: "#334155",
            wrap: true,
            lineSpacing: "5px",
          },
          {
            type: "separator",
            margin: "lg",
          },
          {
            type: "box",
            layout: "horizontal",
            margin: "md",
            contents: [
              {
                type: "text",
                text: "🏢 ฝ่ายนิติบุคคลและบริหารอาคาร",
                size: "xxs",
                color: "#64748B",
                flex: 1,
              },
              {
                type: "text",
                text: branchPhone ? `โทร: ${branchPhone}` : "ติดต่อสอบถามผ่าน LINE ได้ 24 ชม.",
                size: "xxs",
                color: config.themeColor,
                weight: "bold",
                align: "end",
                flex: 1,
              },
            ],
          },
        ],
      },
    },
  };
}

/**
 * 6. Quick Reply Buttons — ปิดแล้ว (2026-12-01): ใช้ Rich Menu ของ LINE OA แทน
 * คืน undefined → ข้อความไม่มีปุ่มลอยด้านล่างแชท (JSON ตัด quickReply ที่เป็น undefined ทิ้งเอง)
 */
export function getDefaultQuickReply(): any {
  return undefined;
}

/**
 * LINE Messaging API only renders quickReply attached to the LAST message object in `messages[]`.
 */
export function attachQuickReplyToLast<T extends Record<string, any>>(
  messages: T[],
  quickReply = getDefaultQuickReply()
): T[] {
  const valid = (Array.isArray(messages) ? messages : []).filter(Boolean);
  if (valid.length === 0) return [];
  return valid.map((msg, idx) => {
    if (idx === valid.length - 1) {
      const finalQuickReply = msg.quickReply ?? quickReply;
      if (!finalQuickReply) {
        const { quickReply: _none, ...rest } = msg;
        return rest as T;
      }
      return { ...msg, quickReply: finalQuickReply };
    }
    if ("quickReply" in msg) {
      const { quickReply: _ignored, ...rest } = msg;
      return rest as T;
    }
    return msg;
  });
}
