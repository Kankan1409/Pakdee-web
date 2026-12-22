// ข้อกำหนดสัญญา / กฎหอ (ตั้งค่า → สัญญาเช่า & ข้อตกลง) — ใส่วันครบกำหนดและค่าปรับจาก "รอบบิล & ค่าปรับ" อัตโนมัติ
// (ผลทดสอบ 2026-12-22: ข้อความเดิมล็อก "วันที่ 5 / วันละ 50 บาท" ไม่ตรงกับที่ตั้งค่าไว้)
// ใช้ตัวแทนเดียวกับแม่แบบสัญญา: [วันกำหนดชำระ] และ [ค่าปรับ]

export const DEFAULT_CONTRACT_TERMS =
  "ผู้เช่าต้องชำระค่าเช่าภายในวันที่ [วันกำหนดชำระ] ของทุกเดือน หากล่าช้ามีค่าปรับวันละ [ค่าปรับ] บาท ห้ามเลี้ยงสัตว์ และห้ามส่งเสียงดังหลังเวลา 22:00 น.";

/** ข้อความค่าเริ่มต้นชุดเก่า (ตัวเลขล็อกตายตัว) — สาขาที่ยังไม่เคยแก้ จะถูกเปลี่ยนเป็นแบบดึงค่าจากตั้งค่า */
const LEGACY_DEFAULT_TERMS =
  "ผู้เช่าต้องชำระค่าเช่าภายในวันที่ 5 ของทุกเดือน หากล่าช้ามีค่าปรับวันละ 50 บาท ห้ามเลี้ยงสัตว์ และห้ามส่งเสียงดังหลังเวลา 22:00 น.";

/** ข้อความที่แสดงจริง: แทน [วันกำหนดชำระ] / [ค่าปรับ] ด้วยค่าจากตั้งค่าสาขา */
export function fillContractTerms(
  terms: string | null | undefined,
  billDueDay: unknown,
  lateFeePerDay: unknown
): string {
  let text = String(terms || "");
  if (text.trim() === LEGACY_DEFAULT_TERMS) text = DEFAULT_CONTRACT_TERMS;
  const due = Math.min(31, Math.max(1, Number(billDueDay) || 5));
  const fee = Number(lateFeePerDay) || 0;
  return text
    .replace(/\[วันกำหนดชำระ\]/g, String(due))
    .replace(/\[ค่าปรับ\]/g, fee.toLocaleString("th-TH"));
}
