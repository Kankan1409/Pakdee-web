/**
 * Blank starting values used before real data is loaded from Supabase, and as the
 * template for a new branch. No sample/mock data: names, phones, bank accounts,
 * tax IDs and LINE credentials must come from the user's own settings.
 * (LINE OA ต้องตั้งในแต่ละสาขา — ไม่ใช้ LINE_CHANNEL_* ใน .env เป็นค่าสำรองแล้ว ดู src/lib/line/branch-line-config.ts)
 */
import {
  Property,
  NotificationSettings,
  Room,
  RepairItem,
  ContractItem,
  ExpenseItem,
  BroadcastItem,
  ActivityLogItem,
  BranchSettingsDetail,
  defaultRoomTypes,
} from "@/types/dormitory";
import { DEFAULT_CONTRACT_TERMS } from "@/lib/contract-terms";

export const initialProperty: Property = {
  id: "prop-1",
  name: "",
  address: "",
  phone: "",
  promptpayNumber: "",
  promptpayName: "",
  plan: "starter",
  electricRate: 8, // บาท/หน่วย
  waterRate: 18, // บาท/หน่วย
};

export const initialRooms: Room[] = [];

export const initialRepairs: RepairItem[] = [];

export const initialContracts: ContractItem[] = [];

export const initialExpenses: ExpenseItem[] = [];

export const initialBroadcasts: BroadcastItem[] = [];

export const initialActivityLogs: ActivityLogItem[] = [];

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  sendNewBill: true,
  remindBeforeEnabled: true,
  remindBeforeDays: [3, 1],
  remindOverdueEnabled: true,
  remindOverdueEveryDays: 3,
  remindOverdueMaxTimes: 3,
  sendTime: "09:00",
  notifyRepairUpdates: true,
};

export const initialBranchSettings: BranchSettingsDetail = {
  branchName: "",
  address: "",
  phone: "",
  ownerName: "",
  ownerPhone: "",
  taxId: "",
  waterRate: 18,
  electricRate: 8,
  useMinWater: false,
  minWaterUnits: 3,
  minWaterFee: 100,
  useMinElectric: false,
  minElectricUnits: 3,
  minElectricFee: 100,
  commonFee: 0,
  internetFee: 0,
  parkingFee: 0,
  billCycleDay: 25,
  billDueDay: 5,
  lateFeePerDay: 50,
  bankName: "",
  bankAccountNumber: "",
  bankAccountName: "",
  promptpayNumber: "",
  promptpayName: "",
  lineChannelAccessToken: "",
  lineChannelSecret: "",
  lineWebhookUrl: "",
  // [วันกำหนดชำระ] / [ค่าปรับ] = ดึงจาก "รอบบิล & ค่าปรับ" ตอนแสดง (src/lib/contract-terms.ts — เดิมล็อก 5 / 50)
  contractTerms: DEFAULT_CONTRACT_TERMS,
  roomTypes: defaultRoomTypes,
};
