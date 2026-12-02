// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — สร้างไฟล์ Excel สำรองข้อมูลหอ (หน้าผู้ดูแลระบบ → Export Excel)
import ExcelJS from "exceljs";

/**
 * เทมเพลตตาราง: หัวเรื่อง + หัวตารางสีเข้ม + แถวสลับสี + ตัวกรอง + ตรึงหัวตาราง
 * ชื่อแผ่นงาน/คอลัมน์เป็นภาษาไทย · วันที่/เงินจัดรูปแบบ · สถานะมีสี
 * กุญแจ LINE ในไฟล์ Excel แสดงแค่ 4 ตัวท้าย (ไฟล์ JSON ยังเก็บครบไว้กู้คืน)
 */

const SHEETS: [table: string, title: string][] = [
  ["properties", "สาขา"],
  ["branch_settings", "ตั้งค่าสาขา"],
  ["rooms", "ห้องพัก"],
  ["tenants", "ผู้เช่า"],
  ["contracts", "สัญญาเช่า"],
  ["contract_addenda", "บันทึกแนบท้ายสัญญา"],
  ["contract_sign_requests", "ลิงก์เซ็นสัญญา"],
  ["daily_bookings", "การจองรายวัน"],
  ["invoices", "ใบแจ้งหนี้"],
  ["invoice_items", "รายการในใบแจ้งหนี้"],
  ["payment_slips", "สลิปโอนเงิน"],
  ["meter_readings", "มิเตอร์น้ำไฟ"],
  ["repairs", "แจ้งซ่อม"],
  ["expenses", "รายจ่าย"],
  ["line_reminder_logs", "ประวัติแจ้งเตือน LINE"],
  ["activity_logs", "ประวัติการใช้งาน"],
];

const LABELS: Record<string, string> = {
  id: "รหัส",
  property_id: "สาขา",
  name: "ชื่อ",
  branch_name: "ชื่อสาขา",
  address: "ที่อยู่",
  phone: "เบอร์โทร",
  owner_id: "รหัสเจ้าของ",
  owner_name: "ชื่อเจ้าของ",
  owner_phone: "เบอร์เจ้าของ",
  tax_id: "เลขผู้เสียภาษี",
  plan: "แพ็กเกจ",
  room_number: "ห้อง",
  room_id: "รหัสห้อง",
  room_type: "ประเภทห้อง",
  floor: "ชั้น",
  status: "สถานะ",
  rent: "ค่าเช่า",
  monthly_rent: "ค่าเช่า/เดือน",
  price: "ราคา",
  deposit: "เงินมัดจำ",
  current_tenant_id: "ผู้เช่าปัจจุบัน",
  current_electric_meter: "มิเตอร์ไฟล่าสุด",
  current_water_meter: "มิเตอร์น้ำล่าสุด",
  tenant_id: "รหัสผู้เช่า",
  tenant_name: "ผู้เช่า",
  tenant_phone: "เบอร์ผู้เช่า",
  full_name: "ชื่อ-นามสกุล",
  id_card: "เลขบัตรประชาชน",
  id_card_number: "เลขบัตรประชาชน",
  email: "อีเมล",
  line_user_id: "LINE User ID",
  line_display_name: "ชื่อ LINE",
  tenant_type: "ประเภทผู้เช่า",
  move_in_date: "วันเข้าพัก",
  move_out_date: "วันย้ายออก",
  contract_number: "เลขที่สัญญา",
  start_date: "วันเริ่มสัญญา",
  end_date: "วันสิ้นสุดสัญญา",
  revision: "ฉบับที่",
  invoice_id: "รหัสใบแจ้งหนี้",
  invoice_number: "เลขที่ใบแจ้งหนี้",
  billing_month: "รอบบิล",
  reading_month: "รอบมิเตอร์",
  due_date: "ครบกำหนด",
  total_amount: "ยอดรวม",
  amount: "จำนวนเงิน",
  unit_price: "ราคาต่อหน่วย",
  quantity: "จำนวน",
  paid_at: "ชำระเมื่อ",
  payment_method: "วิธีชำระ",
  slip_url: "ลิงก์สลิป",
  slip_trans_ref: "เลขอ้างอิงสลิป",
  slip_bank: "ธนาคาร (สลิป)",
  electric_prev: "ไฟก่อนหน้า",
  electric_curr: "ไฟล่าสุด",
  electric_units: "หน่วยไฟ",
  water_prev: "น้ำก่อนหน้า",
  water_curr: "น้ำล่าสุด",
  water_units: "หน่วยน้ำ",
  electric_rate: "ค่าไฟ/หน่วย",
  water_rate: "ค่าน้ำ/หน่วย",
  recorded_at: "จดเมื่อ",
  voided_at: "ย้อนกลับเมื่อ",
  voided_by: "ย้อนกลับโดย",
  category: "หมวด",
  title: "หัวข้อ",
  description: "รายละเอียด",
  date: "วันที่",
  check_in_date: "เช็กอิน",
  check_out_date: "เช็กเอาต์",
  guest_name: "ชื่อผู้เข้าพัก",
  bank_name: "ธนาคาร",
  bank_account_number: "เลขบัญชี",
  bank_account_name: "ชื่อบัญชี",
  promptpay_number: "พร้อมเพย์",
  promptpay_name: "ชื่อพร้อมเพย์",
  line_channel_access_token: "LINE Token (4 ตัวท้าย)",
  line_channel_secret: "LINE Secret (4 ตัวท้าย)",
  action: "การกระทำ",
  entity: "ส่วนงาน",
  user_name: "ผู้ใช้",
  created_at: "สร้างเมื่อ",
  updated_at: "แก้ไขล่าสุด",
};

const MONEY_COLS = /(_amount|amount|_fee|rent|price|deposit|_rate|unit_price|total)$/;
const SECRET_COLS = new Set(["line_channel_access_token", "line_channel_secret"]);

// สีสถานะ (พื้น, ตัวอักษร)
const STATUS_COLORS: [RegExp, string, string][] = [
  [/^(paid|completed|done|active|signed|occupied|checked_in|confirmed|ใช้งาน)$/i, "FFD1FAE5", "FF065F46"],
  [/^(pending|unpaid|waiting|in_progress|reserved|draft|sent)$/i, "FFFEF3C7", "FF92400E"],
  [/^(overdue|late|rejected|failed|lost)$/i, "FFFEE2E2", "FF991B1B"],
  [/^(cancelled|canceled|expired|terminated|vacant|available|checked_out|superseded)$/i, "FFF1F5F9", "FF475569"],
];

const HEADER_FILL = "FF1F2937";
const ZEBRA_FILL = "FFF8FAFC";
const BORDER = { style: "thin" as const, color: { argb: "FFE2E8F0" } };

const ISO_TS = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function toCell(col: string, v: any): any {
  if (v === null || v === undefined) return "";
  if (SECRET_COLS.has(col)) {
    const s = String(v).trim();
    return s ? `…${s.slice(-4)}` : "";
  }
  if (typeof v === "object") return JSON.stringify(v);
  if (typeof v === "boolean") return v ? "ใช่" : "ไม่";
  if (typeof v === "string") {
    if (ISO_TS.test(v)) {
      const d = new Date(v);
      // Excel ไม่มีเขตเวลา → เลื่อนเป็นเวลาไทยก่อนใส่
      if (!Number.isNaN(d.getTime())) return new Date(d.getTime() + 7 * 3600_000);
    }
    if (ISO_DATE.test(v)) {
      const d = new Date(`${v}T00:00:00Z`);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return v;
}

function styleHeader(row: ExcelJS.Row) {
  row.height = 22;
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
  });
}

function addTitle(ws: ExcelJS.Worksheet, title: string, subtitle: string, span: number) {
  ws.addRow([title]).font = { bold: true, size: 16, color: { argb: "FF0F172A" } };
  ws.addRow([subtitle]).font = { size: 10, color: { argb: "FF64748B" } };
  ws.addRow([]);
  if (span > 1) {
    ws.mergeCells(1, 1, 1, span);
    ws.mergeCells(2, 1, 2, span);
  }
}

export async function buildBackupWorkbook(opts: {
  dbKey: string;
  owners: any[];
  tables: Record<string, any[]>;
}): Promise<Buffer> {
  const { dbKey, owners, tables } = opts;
  const exportedAt = new Date().toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
  const wb = new ExcelJS.Workbook();
  wb.creator = "PAKDEE";
  wb.created = new Date();

  // ---------- แผ่นสรุป ----------
  const sum = wb.addWorksheet("สรุป", { properties: { tabColor: { argb: "FF059669" } } });
  sum.columns = [{ width: 26 }, { width: 26 }, { width: 18 }, { width: 30 }, { width: 14 }];
  addTitle(sum, `สำรองข้อมูลหอพัก — ฐาน ${dbKey}`, `Export เมื่อ ${exportedAt} · PAKDEE`, 5);

  sum.addRow(["บัญชีที่ใช้ฐานนี้"]).font = { bold: true, size: 12 };
  styleHeader(sum.addRow(["รหัส", "ชื่อ", "เบอร์", "อีเมล", "สถานะ"]));
  if (owners.length === 0) sum.addRow(["(ไม่มีบัญชี)"]);
  owners.forEach((a, i) => {
    const r = sum.addRow([a.id, a.full_name, String(a.phone || ""), a.email || "", a.is_active ? "เปิดใช้งาน" : "ปิดบัญชี"]);
    r.getCell(3).numFmt = "@";
    const st = r.getCell(5);
    st.fill = { type: "pattern", pattern: "solid", fgColor: { argb: a.is_active ? "FFD1FAE5" : "FFFEE2E2" } };
    st.font = { bold: true, color: { argb: a.is_active ? "FF065F46" : "FF991B1B" } };
    r.eachCell((c) => (c.border = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER }));
    if (i % 2 === 1) r.eachCell((c) => !c.fill && (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA_FILL } }));
  });

  sum.addRow([]);
  sum.addRow(["ข้อมูลในไฟล์นี้"]).font = { bold: true, size: 12 };
  styleHeader(sum.addRow(["แผ่นงาน", "ตารางในฐาน", "จำนวนแถว"]));
  SHEETS.filter(([t]) => t in tables).forEach(([t, title], i) => {
    const n = tables[t].length;
    const r = sum.addRow([title, t, n]);
    if (n > 0) {
      r.getCell(1).value = { text: title, hyperlink: `#'${title}'!A1` };
      r.getCell(1).font = { color: { argb: "FF2563EB" }, underline: true };
    } else {
      r.getCell(1).font = { color: { argb: "FF94A3B8" } };
      r.getCell(3).font = { color: { argb: "FF94A3B8" } };
    }
    r.getCell(2).font = { color: { argb: "FF94A3B8" }, size: 9 };
    r.eachCell((c) => {
      c.border = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
      if (i % 2 === 1) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA_FILL } };
    });
  });
  sum.addRow([]);
  sum.addRow(["หมายเหตุ: แผ่นงานที่ไม่มีข้อมูลไม่ได้ใส่ในไฟล์ · กุญแจ LINE แสดงแค่ 4 ตัวท้าย · กู้คืนข้อมูลให้ใช้ไฟล์ JSON"]).font = {
    size: 9,
    italic: true,
    color: { argb: "FF64748B" },
  };

  // ---------- 1 ตาราง = 1 แผ่นงาน (เฉพาะที่มีข้อมูล) ----------
  for (const [table, title] of SHEETS) {
    const rows = tables[table];
    if (!rows || rows.length === 0) continue;
    const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r || {}))));
    const ws = wb.addWorksheet(title.slice(0, 31));
    addTitle(ws, title, `ฐาน ${dbKey} · ${rows.length.toLocaleString()} รายการ · Export เมื่อ ${exportedAt}`, Math.min(cols.length, 8));

    const headerRow = ws.addRow(cols.map((c) => LABELS[c] || c));
    styleHeader(headerRow);
    const headerIdx = headerRow.number;

    rows.forEach((r, i) => {
      const row = ws.addRow(cols.map((c) => toCell(c, r?.[c])));
      row.eachCell({ includeEmpty: true }, (cell, colNo) => {
        const col = cols[colNo - 1];
        cell.border = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
        cell.alignment = { vertical: "middle", wrapText: false };
        if (i % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA_FILL } };
        const v = cell.value;
        if (v instanceof Date) {
          cell.numFmt = ISO_DATE.test(String(r?.[col] || "")) ? "dd/mm/yyyy" : "dd/mm/yyyy hh:mm";
          cell.alignment = { vertical: "middle", horizontal: "center" };
        } else if (typeof v === "number" && MONEY_COLS.test(col)) {
          cell.numFmt = "#,##0.00";
        } else if (/phone|id_card|account_number|promptpay_number|tax_id/.test(col)) {
          cell.numFmt = "@";
        }
        if (col === "status" || col === "tenant_type" || col === "payment_method") {
          const hit = STATUS_COLORS.find(([re]) => re.test(String(v || "")));
          if (hit) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: hit[1] } };
            cell.font = { bold: true, color: { argb: hit[2] } };
          }
          cell.alignment = { vertical: "middle", horizontal: "center" };
        }
        if (col === "voided_at" && v) {
          cell.font = { bold: true, color: { argb: "FF991B1B" } };
        }
      });
    });

    // ความกว้างคอลัมน์ตามเนื้อหา
    cols.forEach((c, idx) => {
      const values = rows.slice(0, 200).map((r) => {
        const v = toCell(c, r?.[c]);
        return v instanceof Date ? "00/00/0000 00:00" : String(v ?? "");
      });
      const longest = Math.max(String(LABELS[c] || c).length + 2, ...values.map((s) => s.length));
      ws.getColumn(idx + 1).width = Math.min(45, Math.max(10, longest + 2));
    });

    ws.autoFilter = { from: { row: headerIdx, column: 1 }, to: { row: headerIdx, column: cols.length } };
    ws.views = [{ state: "frozen", ySplit: headerIdx, xSplit: 1 }];
  }

  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}
