export type RoomStatus =
  | "vacant"      // ว่าง พร้อมเข้าพัก (เขียว)
  | "occupied"    // รายเดือน พักอาศัย (น้ำเงิน/ม่วง)
  | "daily"       // รายวัน เข้าพัก/จองแล้ว (ส้ม)
  | "cleaning"    // รอแม่บ้านทำความสะอาด (เหลือง)
  | "overdue"     // ค้างชำระ (แดง)
  | "maintenance"; // ซ่อมบำรุง (เทา/แดง)

export type RentalType = "monthly" | "daily" | "both";

export type PlanType = "starter" | "pro" | "elite";

export type UserRole = "super_admin" | "owner" | "reception" | "technician" | "housekeeper";

export interface Property {
  id: string;
  name: string;
  address: string;
  phone: string;
  ownerName?: string; // ชื่อเจ้าของ / ผู้จัดการ
  promptpayNumber: string;
  promptpayName: string;
  plan: PlanType;
  electricRate: number; // บาท/หน่วย
  waterRate: number;    // บาท/หน่วย
  imageUrl?: string;    // รูปภาพหอพัก / สาขา
}

export interface Building {
  id: string;
  propertyId: string;
  name: string;
  totalFloors: number;
  totalRooms: number;
}

export interface AdditionalFeeItem {
  id: string;
  name: string;
  amount: number;
  isEnabled: boolean;
}

/** ประเภทผู้เช่า: รายเดือน (ทำสัญญา) หรือ ผู้เข้าพักรายวัน — บันทึกใน tenants.tenant_type */
export type TenantType = "monthly" | "daily";

export interface Tenant {
  id: string;
  propertyId?: string;
  /** ประเภทผู้เช่า ตั้งตอนสร้างครั้งเดียว ไม่เดาจากเบอร์/ชื่อ/สถานะห้อง */
  tenantType?: TenantType;
  roomId?: string;
  roomNumber?: string;
  fullName: string;
  phone: string;
  idCard: string;
  Line_Acc?: string;
  lineAcc?: string;
  emergencyContact?: string;
  lineId?: string;
  lineUserId?: string;
  lineDisplayName?: string;
  lineLinkedAt?: string;
  vehiclePlate?: string;
  gender?: "MALE" | "FEMALE" | "OTHER";
  age?: number;
  taxId?: string;
  email?: string;
  address?: string;
  invoiceLang?: "TH" | "EN";
  notes?: string;
  /** วันที่ย้ายเข้า / ย้ายออก (YYYY-MM-DD) เก็บที่ตัวผู้เช่า — tenants.move_in_date / move_out_date */
  moveInDate?: string;
  moveOutDate?: string;
  idCardImageUrl?: string;
  depositAmount?: number;
  hasTv?: boolean;
  tvRentalFee?: number;
  hasFridge?: boolean;
  fridgeRentalFee?: number;
  hasCommonFee?: boolean;
  commonFee?: number;
  hasWifi?: boolean;
  wifiFee?: number;
  hasParking?: boolean;
  parkingFee?: number;
  additionalFees?: AdditionalFeeItem[];
}

export interface Room {
  id: string;
  propertyId?: string;
  buildingId: string;
  roomNumber: string;
  floor: number;
  type: string; // "แอร์", "พัดลม", "สตูดิโอ"
  rentalType?: RentalType;
  monthlyRate: number;
  dailyRate: number;
  status: RoomStatus;
  currentTenant?: Tenant;
  leaseEndDate?: string;
  currentElectricMeter: number;
  currentWaterMeter: number;
  lastBillPaid?: boolean;
  notes?: string;
  size?: string;
  depositAmount?: number;
  version?: number;
}

export interface AdditionalService {
  id: string;
  name: string;
  price: number;
  isRecurring: boolean; // คิดทุกเดือน หรือคิดครั้งเดียว
}

export interface InvoiceItem {
  id?: string;
  name: string;
  units?: number;
  rate?: number;
  amount: number;
  meterPrev?: number;
  meterCurr?: number;
}

export interface PaymentAllocation {
  invoiceItemId?: string;
  itemType: "rent" | "water" | "electric" | "service" | "parking" | "internet" | "penalty" | "other";
  allocatedAmount: number;
}

export interface Payment {
  id: string;
  paymentNumber: string; // e.g. PMT-202611-001
  propertyId?: string;
  invoiceId: string;
  tenantId?: string;
  tenantName?: string;
  roomNumber?: string;
  amount: number;
  paymentMethod: "transfer" | "cash" | "promptpay" | "credit_card";
  paidAt: string;
  receivedBy?: string;
  status: "completed" | "voided" | "reversed";
  slipUrl?: string;
  notes?: string;
  idempotencyKey?: string;
  allocations?: PaymentAllocation[];
  version?: number;
  createdAt: string;
}

export interface Receipt {
  id: string;
  receiptNumber: string; // e.g. REC-202611-001
  propertyId?: string;
  paymentId: string;
  invoiceId: string;
  roomNumber: string;
  tenantName: string;
  amount: number;
  issuedAt: string;
  issuedBy?: string;
  pdfUrl?: string;
}

export interface Invoice {
  id: string;
  propertyId?: string;
  invoiceNumber: string;
  roomNumber: string;
  tenantId?: string;
  tenantName: string;
  tenantPhone: string;
  /** วันที่ออกบิลจริง (YYYY-MM-DD เวลาไทย) — ไม่ใช่รอบบิล ดู src/lib/invoice-dates.ts */
  billingDate: string;
  /** รอบบิล "YYYY-MM" — อ่านผ่าน invoiceMonth() */
  billingMonth?: string;
  dueDate: string;
  items: InvoiceItem[];
  totalAmount: number;
  paidAmount?: number;
  remainingAmount?: number;
  // deferred = ผู้เช่าขอค้างชำระ (รอยกไปบิลถัดไป), carried_forward = ยกยอดไปรวมกับบิลถัดไปแล้ว
  status: "unpaid" | "partial" | "pending_review" | "paid" | "overdue" | "cancelled" | "deferred" | "carried_forward";
  slipUrl?: string;
  paidAt?: string;
  qrCodeUrl?: string;
  invoiceType?: "monthly" | "move_in" | "custom";
  /** วิธีชำระที่ยืนยันแล้ว (บันทึกตอนยืนยันรับชำระ ใช้ในใบเสร็จรับเงิน) */
  paymentMethod?: "transfer" | "cash" | "promptpay" | "credit_card";
  slipStatus?: "passed" | "action_needed" | "retrying" | "none";
  slipVerifiedAt?: string;
  slipVerifiedBy?: "ai" | "manual";
  slipTransRef?: string;
  slipBank?: string;
  slipHash?: string;
  slipRejectReason?: string;
  lineSentAt?: string;
  /** sent = ถึง LINE ผู้เช่าจริง · pending_link = ห้องยังไม่ผูก LINE (ยังไม่ได้ส่ง) · failed = ส่งแล้ว LINE ปฏิเสธ (2026-12-23) */
  lineDeliveryStatus?: "sent" | "failed" | "pending_link" | "not_sent";
  lineDeliveryError?: string;
  payments?: Payment[];
  version?: number;
}

export interface DailyBooking {
  id: string;
  propertyId?: string;
  /** ผู้เข้าพักในทะเบียนผู้เช่า (tenants.id) — daily_bookings.tenant_id */
  tenantId?: string;
  roomNumber: string;
  guestName: string;
  guestPhone: string;
  idCard?: string;
  vehiclePlate?: string;
  checkInDate: string;
  checkInTime: string;
  checkOutDate: string;
  checkOutTime: string;
  nights: number;
  dailyRate: number;
  totalRoomPrice: number;
  keyDeposit: number;
  /** การจองแบบเก่าเท่านั้น: "มัดจำห้อง" คืนตอนเช็คเอาท์ (การจองใหม่ = 0 ใช้ bookingFee แทน) */
  roomDeposit?: number;
  /**
   * เก็บเงินรายวัน 3 ช่วง (ผู้ใช้ขอ 2026-12-04):
   * 1) จอง: ค่าจอง = ส่วนหนึ่งของค่าห้อง (เช่น ค่าห้อง 500 จอง 200) → ใบเสร็จ "ค่าจองห้อง"
   * 2) เช็คอิน: ค่าห้องที่เหลือ (300) + มัดจำคีย์การ์ด/กุญแจ → ใบเสร็จ
   * 3) เช็คเอาท์: คืนมัดจำ (หักค่าเสียหาย/บริการเสริมได้) → รายจ่าย "คืนมัดจำ"
   */
  bookingFee?: number;
  bookingFeePaidAt?: string;
  /** วันเวลาที่เก็บเงินตอนเช็คอินแล้ว — ไม่มี = การจองแบบเก่า (เก็บค่าห้องทั้งหมดตอนเช็คเอาท์ ไม่มีรายจ่ายคืนมัดจำ) */
  checkInPaidAt?: string;
  status: "confirmed" | "checked_in" | "checked_out" | "cancelled";
  electricCheckIn?: number;
  electricCheckOut?: number;
  waterCheckIn?: number;
  waterCheckOut?: number;
  electricUnitsUsed?: number;
  waterUnitsUsed?: number;
}

// 1. Repair / Maintenance Request
export interface RepairItem {
  id: string;
  propertyId?: string;
  roomNumber: string;
  category: "air" | "plumbing" | "electric" | "furniture" | "other";
  title: string;
  description: string;
  priority: "normal" | "urgent" | "emergency";
  status: "pending" | "in_progress" | "completed";
  cost: number;
  technicianName?: string;
  reportedAt: string;
  completedAt?: string;
  photos?: string[];
  /** ผู้แจ้ง (ผู้เช่าห้องนั้น) */
  tenantName?: string;
  tenantPhone?: string;
  /** ใบงานช่าง: เบอร์ช่าง / วันนัดเข้าซ่อม / รายละเอียดสำหรับช่าง (docs/supabase_repair_work_order.sql) */
  technicianPhone?: string;
  appointmentAt?: string;
  workNotes?: string;
}

// Contract Clause (ข้อสัญญา)
export interface ContractClause {
  id: number;
  title: string;
  content: string;
  /** false = เก็บไว้แต่ไม่ใส่ในสัญญา (ติ๊กออก — 2026-12-23) · ไม่มีค่า = ใส่ */
  enabled?: boolean;
}

// 2. Lease Contract
export interface ContractItem {
  id: string;
  propertyId?: string;
  /** ผู้เช่าในทะเบียนผู้เช่า (tenants.id) — contracts.tenant_id */
  tenantId?: string;
  contractNumber: string;
  roomNumber: string;
  tenantName: string;
  tenantPhone: string;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  depositAmount: number;
  advanceRent: number;
  hasTv?: boolean;
  tvRentalFee?: number;
  hasFridge?: boolean;
  fridgeRentalFee?: number;
  hasCommonFee?: boolean;
  commonFee?: number;
  hasWifi?: boolean;
  wifiFee?: number;
  hasParking?: boolean;
  parkingFee?: number;
  additionalFees?: AdditionalFeeItem[];
  paymentDueDay?: number;
  lateFeePerDay?: number;
  electricalEquipmentFee?: number;
  furnitureFee?: number;
  isContinuous?: boolean;
  noticeDays?: number;
  depositRefundDays?: number;
  overdueGraceDays?: number;
  allowPets?: boolean;
  noSmoking?: boolean;
  additionalRules?: string[];
  clauses?: ContractClause[];
  // superseded = ถูกแทนที่โดยสัญญาฉบับแก้ไข (ดูย้อนหลังได้ แก้ไม่ได้)
  status: "draft" | "pending_signature" | "active" | "expired" | "terminated" | "superseded";
  terms?: string;
  createdAt: string;
  /** ลายเซ็นผู้เช่า (PNG data URL) */
  signatureUrl?: string;
  signedAt?: string;
  /** สำเนาลายเซ็นผู้ให้เช่า ณ วันที่ผู้เช่าเซ็น (ถ้าไม่มี ใช้ลายเซ็นปัจจุบันในตั้งค่าสาขา) */
  landlordSignatureUrl?: string;
  // สัญญาฉบับแก้ไข: ฉบับที่ (0 = ฉบับแรก), เลขสัญญาฉบับแรก, ฉบับก่อนหน้า, ฉบับที่มาแทน
  revision?: number;
  rootContractNumber?: string;
  previousContractNumber?: string;
  supersededBy?: string;
  /** วันที่ย้ายออกจริง (YYYY-MM-DD) บันทึกตอนสัญญาถูกยกเลิก/หมดอายุ */
  movedOutAt?: string;
}

// 3. Operating Expense
export interface ExpenseItem {
  id: string;
  propertyId?: string;
  category: "water" | "electric" | "repairs" | "internet" | "salary" | "supplies" | "deposit_refund" | "other";
  title: string;
  amount: number;
  date: string;
  paidTo: string;
  receiptUrl?: string;
  notes?: string;
}

// 4. Broadcast Message
export interface BroadcastItem {
  id: string;
  propertyId?: string;
  template: "power" | "water" | "maintenance" | "general";
  title: string;
  message: string;
  targetType: "all" | "floor" | "room";
  targetValue?: string;
  sentAt: string;
  recipientCount: number;
  status: "sent" | "failed";
}

// 5. Activity / Audit Log
export interface ActivityLogItem {
  id: string;
  propertyId?: string;
  userName: string;
  action: "CREATE" | "UPDATE" | "DELETE" | "SEND" | "PAYMENT" | "VERIFY";
  entity: "ROOM" | "TENANT" | "INVOICE" | "METER" | "REPAIR" | "CONTRACT" | "SETTINGS" | "PROPERTY";
  description: string;
  createdAt: string;
}

// 6. Branch Settings 10 Tabs
export interface BranchSettingsDetail {
  id?: string;
  /** ข้อสัญญาที่ล็อกไว้เป็นค่าเริ่มต้นของสาขา (หน้าลงทะเบียนผู้เช่า — 2026-12-23) */
  contractClauses?: ContractClause[];
  /** เงื่อนไขสัญญาเช่า (ข้อ 5 หน้าลงทะเบียนผู้เช่า) ที่ล็อกไว้เป็นค่าเริ่มต้นของสาขา (2026-12-23) */
  leaseConditions?: LeaseConditionDefaults;
  /** ประเภทการเช่า: both (ค่าเริ่มต้น) / monthly / daily — src/lib/rental-mode.ts */
  rentalMode?: "both" | "monthly" | "daily";
  branchName: string;
  address: string;
  phone: string;
  ownerName: string;
  ownerPhone: string;
  taxId?: string;
  // Rates
  waterRate: number;
  electricRate: number;
  useMinWater: boolean;
  minWaterUnits: number;
  minWaterFee: number;
  useMinElectric: boolean;
  minElectricUnits: number;
  minElectricFee: number;
  commonFee: number;
  internetFee: number;
  parkingFee: number;
  // Billing
  billCycleDay: number;
  billDueDay: number;
  lateFeePerDay: number;
  // Banking
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  promptpayNumber: string;
  promptpayName: string;
  // LINE OA
  lineChannelAccessToken?: string;
  lineChannelSecret?: string;
  lineWebhookUrl?: string;
  // Slip Verification Provider (Slip2Go / SlipOK / Manual)
  slipVerificationProvider?: "slip2go" | "slipok" | "manual";
  slip2goSecretKey?: string;
  slipokApiKey?: string;
  slipokBranchId?: string;
  // Digital
  signatureUrl?: string;
  stampUrl?: string;
  contractTerms?: string;
  imageUrl?: string;
// Room Types
  roomTypes?: RoomTypeConfig[];
  // LINE automatic notifications (stored as JSON in branch_settings.notification_settings)
  notificationSettings?: NotificationSettings;
}

/** ตั้งค่าการแจ้งเตือน LINE อัตโนมัติของสาขา — นับวันจากวันครบกำหนดชำระของแต่ละบิล */
export interface NotificationSettings {
  /** ส่งบิลเข้า LINE ทันทีที่ออกบิล */
  sendNewBill: boolean;
  /** เตือนก่อนครบกำหนด */
  remindBeforeEnabled: boolean;
  /** เตือนก่อนครบกำหนดกี่วัน (เลือกได้หลายค่า, 0 = วันครบกำหนด) */
  remindBeforeDays: number[];
  /** เตือนหลังเลยกำหนด */
  remindOverdueEnabled: boolean;
  /** เตือนซ้ำทุกกี่วันหลังเลยกำหนด */
  remindOverdueEveryDays: number;
  /** เตือนหลังเลยกำหนดไม่เกินกี่ครั้ง */
  remindOverdueMaxTimes: number;
  /** เวลาส่ง "HH:MM" */
  sendTime: string;
  /** เตือนบันทึกบิลค่าไฟ/ค่าน้ำที่หอจ่ายทุกเดือน (ในเว็บ — src/lib/utility-bill-reminder.ts) · ไม่มีค่า = เปิด */
  utilityBillReminder?: boolean;
  /** แจ้งความคืบหน้างานซ่อม */
  notifyRepairUpdates: boolean;
}

// 7. Room Type Configuration
export interface RoomTypeConfig {
  id: string;
  name: string;
  monthlyRate: number;
  dailyRate: number;
  /** รายวัน: ค่าจองห้องที่เก็บตอนจอง (หักจากค่าห้อง) — ค่าเริ่มต้นในฟอร์มจอง */
  dailyBookingFee?: number;
  /** รายวัน: มัดจำคีย์การ์ด/กุญแจที่เก็บตอนเช็คอิน (คืนตอนเช็คเอาท์) — ค่าเริ่มต้นตอนเช็คอิน */
  dailyKeyDeposit?: number;
  description?: string;
  isDefault?: boolean;
}

/**
 * ประเภทห้องเริ่มต้นของสาขาใหม่ = ไม่มี — ให้เจ้าของหอเพิ่มเอง (ผู้ใช้ขอ 2026-12-22)
 * เดิมแจกตัวอย่าง 4 ประเภท (ดู LEGACY_SAMPLE_ROOM_TYPES) ซึ่งราคา/รายละเอียดไม่ตรงกับหอจริง
 */
export const defaultRoomTypes: RoomTypeConfig[] = [];

/**
 * ประเภทห้องตัวอย่างชุดเดิม — ใช้แค่จำว่าอันไหนเป็นตัวอย่างที่ยังไม่ได้แก้ เพื่อล้างออกจากสาขาเดิม
 * (src/lib/database.service.ts stripLegacySampleSettings) · ประเภทที่ผู้ใช้แก้ชื่อ/ราคา/รายละเอียดแล้วจะไม่ถูกล้าง
 */
export const LEGACY_SAMPLE_ROOM_TYPES: RoomTypeConfig[] = [
  {
    id: "rt-1",
    name: "ห้องแอร์ (มาตรฐาน)",
    monthlyRate: 4000,
    dailyRate: 650,
    description: "แอร์, เตียง 5 ฟุต, ตู้เสื้อผ้า, โต๊ะเครื่องแป้ง, เครื่องทำน้ำอุ่น",
    isDefault: true,
  },
  {
    id: "rt-2",
    name: "ห้องพัดลม",
    monthlyRate: 2800,
    dailyRate: 450,
    description: "พัดลมเพดาน, เตียง 5 ฟุต, ตู้เสื้อผ้า, ระเบียงส่วนตัว",
    isDefault: false,
  },
  {
    id: "rt-3",
    name: "ห้องแอร์ (สตูดิโอ)",
    monthlyRate: 4800,
    dailyRate: 750,
    description: "ห้องกว้างพิเศษ, แอร์, เคาน์เตอร์ครัว, ระเบียงกว้าง",
    isDefault: false,
  },
  {
    id: "rt-4",
    name: "ห้องสูทพิเศษ (VIP)",
    monthlyRate: 6000,
    dailyRate: 950,
    description: "ห้องชุด 1 ห้องนอน, สมาร์ททีวี, ตู้เย็น, โซฟา, ไมโครเวฟ ครบชุด",
    isDefault: false,
  },
];


/** เครื่องหมายใน notes ของผู้เข้าพักรายวันที่สร้างก่อนมีคอลัมน์ tenant_type */
export const DAILY_GUEST_NOTE_MARK = "[ผู้เข้าพักรายวัน]";

/**
 * ประเภทของผู้เช่า: ใช้ tenantType ที่บันทึกไว้ (tenants.tenant_type) เป็นหลัก
 * ข้อมูลเก่าที่ยังไม่มีค่า ดูจากเครื่องหมาย [ผู้เข้าพักรายวัน] ใน notes เท่านั้น
 * (ไม่เดาจากเบอร์โทร ชื่อ หรือสถานะห้อง)
 */
export function tenantTypeOf(t: Pick<Tenant, "tenantType" | "notes"> | undefined | null): TenantType {
  if (t?.tenantType === "daily" || t?.tenantType === "monthly") return t.tenantType;
  return t?.notes?.includes(DAILY_GUEST_NOTE_MARK) ? "daily" : "monthly";
}

/** เงื่อนไขสัญญาเช่าที่ล็อกไว้ของสาขา — หน้าลงทะเบียนผู้เช่า ข้อ 5 (2026-12-23) */
export interface LeaseConditionDefaults {
  noticeDays: number;
  depositRefundDays: number;
  overdueGraceDays: number;
  allowPets: boolean;
  noSmoking: boolean;
  additionalRules: string[];
}
