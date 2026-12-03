import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { thaiTextImage } from "@/lib/line/thai-text-image";
import { NextRequest, NextResponse } from "next/server";
import { DatabaseService } from "@/lib/database.service";
import { branchLineToken } from "@/lib/line/branch-line-config";
import { verifyReceiptImageSig } from "@/lib/line/receipt-image";
import { formatReceiptNumber } from "@/lib/line/receipt-delivery";
import { amountInThaiWords } from "@/lib/thai-baht-text";
import { toUuid } from "@/lib/supabase-relational";
import { Invoice } from "@/types/dormitory";
import { runWithDb } from "@/lib/db-context-server";
import { normalizeDbKey } from "@/lib/db-registry";
import { displayItemName } from "@/lib/invoice-labels";

export const runtime = "nodejs";

/**
 * GET /api/line/receipt-image?p=<propId>&i=<invoiceId>&a=<amount>&m=<method>&s=<sig>[&preview=1]
 * วาดใบเสร็จรับเงินเป็นรูป PNG ให้ LINE ดึงไปแสดง (หน้าตาเดียวกับหน้า "ระบบออกใบเสร็จรับเงิน")
 */

// next/og ต้องมีฟอนต์อย่างน้อย 1 ตัว (ข้อความจริงเป็นรูปจาก thaiTextImage)
let fontCache: { latin: Buffer } | null = null;
async function loadFonts() {
  if (!fontCache) {
    fontCache = { latin: await readFile(path.join(process.cwd(), "src", "assets", "fonts", "Sarabun-Regular.ttf")) };
  }
  return fontCache;
}

const INK = "#0F172A";
const MUTED = "#475569";
const BORDER = "#1E293B";

const money = (n: number) =>
  Number(n || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function receiptDate(inv: Invoice) {
  const candidates = [inv.slipVerifiedAt, inv.paidAt];
  let d = new Date();
  for (const c of candidates) {
    const parsed = c ? new Date(c) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) {
      d = parsed;
      break;
    }
  }
  const date = d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
  const time = d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
  return { date, full: `${date} (${time} น.)` };
}

export async function GET(req: NextRequest) {
  try {
    // ฐานของบิลมากับลิงก์ (d=) และอยู่ในลายเซ็น — เดาฐานอื่นไม่ได้
    const db = normalizeDbKey(req.nextUrl.searchParams.get("d"));
    return await runWithDb(db, () => renderReceipt(req, db));
  } catch (err: any) {
    console.error("[RECEIPT-IMAGE] render failed:", err);
    return new NextResponse(process.env.NODE_ENV === "development" ? String(err?.stack || err) : "Error", { status: 500 });
  }
}

async function renderReceipt(req: NextRequest, db: string) {
  const q = req.nextUrl.searchParams;
  const propId = q.get("p") || "";
  const invoiceId = q.get("i") || "";
  const amountText = q.get("a") || "0";
  const method = q.get("m") || "";
  const sig = q.get("s") || "";
  const preview = q.get("preview") === "1";
  // ตัวอย่างข้อมูลปลอม สำหรับดูหน้าตารูปตอนพัฒนาเท่านั้น (npm run dev) — ใช้ไม่ได้บนเซิร์ฟเวอร์จริง
  const isSample = q.get("sample") === "1" && process.env.NODE_ENV === "development";
  let inv: Invoice | undefined;
  let amount = Number(amountText);
  let branchName = "หอพักตัวอย่าง";
  let address = "123 ถนนตัวอย่าง อ.เมือง จ.ขอนแก่น";
  let phone = "0800000000";

  if (isSample) {
    amount = 273;
    inv = {
      id: "sample", invoiceNumber: "INV-202612-A3-0001", roomNumber: "A3", tenantName: "ผู้เช่าตัวอย่าง",
      tenantPhone: "080-000-0000", paymentMethod: (method as any) || "cash", status: "paid",
      items: [
        { name: "ค่าเช่าห้องพัก (ห้อง A3)", amount: 1 },
        { name: "ค่าไฟ 25 หน่วย (150 - 175)", units: 25, rate: 8, amount: 200 },
        { name: "ค่าน้ำประปา 4 หน่วย (24 - 28)", units: 4, rate: 18, amount: 72 },
      ],
    } as unknown as Invoice;
  } else {
    if (!propId || !invoiceId || !sig) return new NextResponse("Not found", { status: 404 });

    await DatabaseService.init();
    const property = await DatabaseService.getProperty(propId);
    const settings = await DatabaseService.getBranchSettings(property, propId);
    const token = branchLineToken(settings);
    if (!token || !verifyReceiptImageSig({ db, propId, invoiceId, amount, method }, token, sig)) {
      return new NextResponse("Not found", { status: 404 });
    }

    const invoices = await DatabaseService.getInvoices(propId);
    inv = invoices.find((i) => i.id === invoiceId || toUuid(i.id) === toUuid(invoiceId));
    branchName = settings?.branchName || property?.name || "หอพัก";
    address = (settings?.address || property?.address || "").trim();
    phone = (settings?.phone || property?.phone || "").trim();
  }
  if (!inv) return new NextResponse("Not found", { status: 404 });
  const paid = receiptDate(inv);
  const m = method || inv.paymentMethod || "";
  const kind =
    m === "cash" ? "cash"
      : m === "transfer" || m === "promptpay" ? "transfer"
        : m ? "other"
          : inv.slipUrl || inv.slipTransRef || inv.slipVerifiedBy === "ai" ? "transfer" : "";
  const items = (inv.items || []).slice(0, 30);

  const W = 1000;
  const H = 1400 + items.length * 90 + (address ? 80 : 0);
  const fonts = await loadFonts();

  // ข้อความทุกชิ้นเป็นรูปจาก sharp (วางวรรณยุกต์ไทยถูกต้อง)
  const text = async (
    s: string,
    o: { size: number; bold?: boolean; color?: string; maxWidth?: number; align?: "left" | "centre" | "right" },
    style: Record<string, any> = {}
  ) => {
    const img = await thaiTextImage(s, o);
    return (
      <div style={{ display: "flex", ...style }}>
        <img src={img.src} width={img.width} height={img.height} />
      </div>
    );
  };
  const infoRow = async (label: string, value: string) => (
    <div style={{ display: "flex", alignItems: "center", padding: "3px 0" }}>
      <div style={{ display: "flex", width: 260 }}>{await text(label, { size: 26, color: MUTED })}</div>
      <div style={{ display: "flex", flex: 1 }}>{await text(value || "-", { size: 26, bold: true, maxWidth: 600 })}</div>
    </div>
  );
  const col = { no: 80, qty: 110, rate: 140, amt: 180 };
  const nameWidth = W - 80 - 24 - 16 - col.no - col.qty - col.rate - col.amt - 8;
  const row = async (cells: string[], bold = false, bg?: string, key?: number) => (
    <div key={key} style={{ display: "flex", alignItems: "flex-start", padding: "10px 8px", ...(bg ? { backgroundColor: bg } : {}) }}>
      <div style={{ display: "flex", width: col.no, justifyContent: "center" }}>{await text(cells[0], { size: 25, bold })}</div>
      <div style={{ display: "flex", width: nameWidth, justifyContent: bold ? "center" : "flex-start", paddingLeft: 8 }}>
        {await text(cells[1], { size: 25, bold, maxWidth: nameWidth - 8 })}
      </div>
      <div style={{ display: "flex", width: col.qty, justifyContent: "center" }}>{await text(cells[2], { size: 25, bold })}</div>
      <div style={{ display: "flex", width: col.rate, justifyContent: "flex-end" }}>{await text(cells[3], { size: 25, bold })}</div>
      <div style={{ display: "flex", width: col.amt, justifyContent: "flex-end" }}>{await text(cells[4], { size: 25, bold })}</div>
    </div>
  );
  const box = async (checked: boolean, label: string) => (
    <div style={{ display: "flex", alignItems: "center", marginRight: 36 }}>
      <div style={{ display: "flex", width: 28, height: 28, border: `2px solid ${checked ? INK : MUTED}`, marginRight: 10, alignItems: "center", justifyContent: "center", backgroundColor: checked ? INK : "#FFFFFF" }}>
        {checked ? await text("✓", { size: 24, bold: true, color: "#FFFFFF" }) : null}
      </div>
      {await text(label, { size: 26, bold: checked, color: checked ? INK : MUTED })}
    </div>
  );
  const itemRows = [];
  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    itemRows.push(
      await row(
        [
          String(idx + 1),
          displayItemName(it.name) || "-",
          it.units !== undefined ? String(it.units) : "-",
          it.rate !== undefined && it.rate > 0 ? it.rate.toFixed(2) : "-",
          money(it.amount),
        ],
        false,
        undefined,
        idx
      )
    );
  }

  const image = new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: W, height: H, backgroundColor: "#FFFFFF", padding: 40, fontFamily: "Sarabun", color: INK }}>
        {/* หัวกระดาษ */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", width: 600 }}>
            {await text(branchName, { size: 38, bold: true, maxWidth: 600 })}
            {address ? await text(address, { size: 24, color: MUTED, maxWidth: 600 }) : null}
            {phone ? await text(`โทรศัพท์ ${phone}`, { size: 24, color: MUTED }) : null}
          </div>
          {await text("ต้นฉบับ / ORIGINAL", { size: 24, bold: true }, { border: `2px solid ${BORDER}`, padding: "6px 28px" })}
        </div>
        <div style={{ display: "flex", height: 2, backgroundColor: BORDER, marginTop: 20 }} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "14px 0" }}>
          {await text("ใบเสร็จรับเงิน", { size: 44, bold: true })}
          {await text("RECEIPT", { size: 22, bold: true, color: MUTED })}
        </div>
        <div style={{ display: "flex", height: 2, backgroundColor: BORDER, marginBottom: 20 }} />

        {/* ผู้จ่าย + เลขที่ */}
        <div style={{ display: "flex", flexDirection: "column", border: `2px solid ${BORDER}`, padding: "16px 20px" }}>
          {await infoRow("ได้รับเงินจาก", inv.tenantName || "ผู้เช่า")}
          {await infoRow("ห้องพัก", inv.roomNumber || "-")}
          {await infoRow("โทรศัพท์", inv.tenantPhone || "-")}
          <div style={{ display: "flex", height: 1, backgroundColor: "#CBD5E1", margin: "8px 0" }} />
          {await infoRow("เลขที่", formatReceiptNumber(inv.invoiceNumber))}
          {await infoRow("วันที่", paid.full)}
          {await infoRow("อ้างอิงใบแจ้งหนี้", inv.invoiceNumber || "-")}
        </div>

        {/* ตารางรายการ */}
        <div style={{ display: "flex", flexDirection: "column", border: `2px solid ${BORDER}`, padding: "10px 12px", marginTop: 20 }}>
          {await row(["ลำดับ", "รายการ", "จำนวน", "หน่วยละ", "จำนวนเงิน"], true, "#F1F5F9")}
          {itemRows}
          <div style={{ display: "flex", height: 2, backgroundColor: BORDER, margin: "8px 0" }} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 8px" }}>
            {await text("รวมเงินทั้งสิ้น", { size: 28, bold: true })}
            {await text(money(amount), { size: 36, bold: true })}
          </div>
          {await text(`(${amountInThaiWords(amount)})`, { size: 25, bold: true }, { justifyContent: "center", marginTop: 4 })}
        </div>

        {/* ชำระโดย */}
        <div style={{ display: "flex", flexDirection: "column", border: `2px solid ${BORDER}`, padding: "14px 20px", marginTop: 20 }}>
          {await text("ชำระโดย", { size: 28, bold: true }, { marginBottom: 8 })}
          <div style={{ display: "flex" }}>
            {await box(kind === "cash", "เงินสด")}
            {await box(kind === "transfer", "โอนเงิน / พร้อมเพย์")}
            {await box(kind === "other", "อื่น ๆ")}
          </div>
          {await text(`ธนาคาร ${inv.slipBank || "-"}    เลขที่อ้างอิง ${inv.slipTransRef || "-"}    วันที่ ${paid.date}`, { size: 23, color: MUTED, maxWidth: 860 }, { marginTop: 8 })}
        </div>

        {await text("หมายเหตุ: ใบเสร็จรับเงินนี้ออกโดยระบบหลังยืนยันการรับชำระเงินแล้ว", { size: 22, color: "#64748B", maxWidth: 920 }, { marginTop: 18 })}
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        { name: "Sarabun", data: fonts.latin, weight: 400, style: "normal" },
      ],
    }
  );

  // LINE preview ต้อง ≤ 1MB — รูปนี้เล็กกว่ามากอยู่แล้ว ใช้ไฟล์เดียวกันได้
  void preview;
  // ตัดพื้นที่ว่างด้านล่างออก (ความสูงจริงขึ้นกับจำนวนรายการ) แล้วเว้นขอบ 40px
  const raw = Buffer.from(await image.arrayBuffer());
  const buf = await sharp(raw)
    .trim({ background: "#FFFFFF", threshold: 1 })
    .extend({ top: 40, bottom: 40, left: 40, right: 40, background: "#FFFFFF" })
    .png()
    .toBuffer();
  return new NextResponse(buf, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
