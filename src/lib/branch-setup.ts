import { BranchSettingsDetail, defaultRoomTypes } from "@/types/dormitory";
import { isValidPromptPayTarget } from "@/lib/promptpay";
import { isValidBankAccount } from "@/lib/validators";

/**
 * ขั้นตอนตั้งค่าสาขาที่ต้องกรอกให้ครบ (ผู้ใช้ขอ 2026-12-04)
 * ใช้ร่วมกัน: ปุ่ม "ถัดไป" ในหน้าตั้งค่า + ล็อกเมนูอื่นจนกว่าจะตั้งค่าครบ (page.tsx)
 */
export type SetupStepId = "building" | "room-types" | "rates" | "billing" | "banking";
export type SetupIssue = { key: string; label: string };

export function setupSteps(requireBank: boolean): SetupStepId[] {
  return ["building", "room-types", "rates", "billing", ...(requireBank ? (["banking"] as const) : [])];
}

const isBlank = (v?: string) => !v || /^[\s\-–—.]*$/.test(v);
const isPromptPayBank = (name?: string) => /พร้อมเพย์|promptpay/i.test(name || "");

export function branchStepIssues(s: Partial<BranchSettingsDetail>, id: string): SetupIssue[] {
  const errs: SetupIssue[] = [];
  const add = (key: string, label: string) => errs.push({ key, label });
  if (id === "building") {
    if (isBlank(s.branchName)) add("branchName", "ชื่อหอพัก / สาขา");
    if (isBlank(s.address)) add("address", "ที่อยู่ของหอพัก");
    const phoneDigits = (s.phone || "").replace(/\D/g, "");
    if (phoneDigits.length < 9 || phoneDigits.length > 10) add("phone", "เบอร์โทรศัพท์สาขา (9–10 หลัก)");
    if (isBlank(s.ownerName)) add("ownerName", "ชื่อเจ้าของ / ผู้จัดการ");
  } else if (id === "room-types") {
    const list = s.roomTypes && s.roomTypes.length > 0 ? s.roomTypes : defaultRoomTypes;
    if (list.length === 0) add("roomTypes", "ประเภทห้องพักอย่างน้อย 1 ประเภท");
    const noPrice = list.filter((rt) => !(Number(rt.monthlyRate) > 0) && !(Number(rt.dailyRate) > 0));
    if (noPrice.length) add("roomTypes", `ราคาห้อง ${noPrice.map((rt) => rt.name).join(", ")}`);
  } else if (id === "rates") {
    if (!(Number(s.electricRate) > 0)) add("electricRate", "อัตราค่าไฟ (มากกว่า 0)");
    if (!(Number(s.waterRate) > 0)) add("waterRate", "อัตราค่าน้ำ (มากกว่า 0)");
  } else if (id === "billing") {
    const isDay = (v: unknown) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 31;
    if (!isDay(s.billCycleDay)) add("billCycleDay", "วันที่ตัดรอบบิล (1–31)");
    if (!isDay(s.billDueDay)) add("billDueDay", "วันครบกำหนดชำระ (1–31)");
    if (!Number.isFinite(Number(s.lateFeePerDay)) || Number(s.lateFeePerDay) < 0) add("lateFeePerDay", "ค่าปรับชำระล่าช้า");
    if (!Number.isFinite(Number(s.commonFee ?? 0)) || Number(s.commonFee ?? 0) < 0) add("commonFee", "ค่าส่วนกลาง");
  } else if (id === "banking") {
    if (isBlank(s.bankName)) add("bankName", "ธนาคาร");
    if (!isPromptPayBank(s.bankName) && !isValidBankAccount(s.bankAccountNumber || "")) {
      add("bankAccountNumber", "เลขที่บัญชี (ตัวเลข 10–15 หลัก)");
    }
    if (!isValidPromptPayTarget(s.promptpayNumber)) add("promptpayNumber", "หมายเลขพร้อมเพย์ (10 หรือ 13 หลัก)");
    if (isBlank(s.promptpayName)) add("promptpayName", "ชื่อบัญชีพร้อมเพย์");
  }
  return errs;
}

/** ขั้นแรกที่ยังกรอกไม่ครบ (null = ตั้งค่าครบแล้ว) */
export function firstIncompleteStep(s: Partial<BranchSettingsDetail>, requireBank: boolean): SetupStepId | null {
  return setupSteps(requireBank).find((id) => branchStepIssues(s, id).length > 0) || null;
}
