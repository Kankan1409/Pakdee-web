"use client";

import React, { useState, useEffect, useRef } from "react";
import { BranchSettingsDetail, NotificationSettings, Property,Room, RoomTypeConfig, defaultRoomTypes } from "@/types/dormitory";
import { fillContractTerms } from "@/lib/contract-terms";
import { DEFAULT_NOTIFICATION_SETTINGS } from "@/lib/defaults";
import { LineRemindersPanel } from "@/components/settings/line-reminders-panel";
import { isValidPromptPayTarget } from "@/lib/promptpay";
import { isValidHttpsUrl, isValidBankAccount } from "@/lib/validators";
import { globalPopup } from "@/lib/popup-context";
import { SignaturePadModal } from "@/components/settings/signature-pad-modal";
import { StaffManager } from "@/components/settings/staff-manager";
import { useAuth } from "@/lib/auth-context";
import { isFinanceHidden } from "@/lib/dev-privacy";
import QRCodeLib from "qrcode";
import { copyText } from "@/lib/copy-text";
import { setupSteps, branchStepIssues } from "@/lib/branch-setup";
import { thaiAddressIssues } from "@/lib/thai-address";
import { ThaiAddressFields } from "@/components/ui/thai-address-fields";
import { accountAuthHeader } from "@/lib/account-auth";
import { RENTAL_MODES, normalizeRentalMode, hasDaily, hasMonthly } from "@/lib/rental-mode";
import {
  Settings,
  ChevronLeft,
  ChevronRight,
  Building,
  Zap,
  Droplets,
  Receipt,
  Calendar,
  CreditCard,
  FileSignature,
  FileText,
  MessageSquare,
  Bell,
  ShieldCheck,
  Save,
  CheckCircle2,
  Copy,
  Download,
  QrCode,
  Upload,
  BedDouble,
  Plus,
  Trash2,
  Edit2,
  Star,
  Check,
  AlertCircle,
  X,
  DoorOpen,
} from "lucide-react";

interface BranchSettingsViewProps {
  settings: BranchSettingsDetail;
  onSaveSettings: (updated: Partial<BranchSettingsDetail>) => void;
  rooms?: Room[];
  /** Branch id, used by the LINE reminders panel */
  propertyId?: string;
}

// รายชื่อธนาคารพาณิชย์หลักในประเทศไทย
const THAI_BANKS = [
  { code: "KBANK", name: "ธนาคารกสิกรไทย (KBANK)" },
  { code: "SCB", name: "ธนาคารไทยพาณิชย์ (SCB)" },
  { code: "BBL", name: "ธนาคารกรุงเทพ (BBL)" },
  { code: "KTB", name: "ธนาคารกรุงไทย (KTB)" },
  { code: "BAY", name: "ธนาคารกรุงศรีอยุธยา (BAY)" },
  { code: "TTB", name: "ธนาคารทหารไทยธนชาต (TTB)" },
  { code: "GSB", name: "ธนาคารออมสิน (GSB)" },
  { code: "BAAC", name: "ธนาคารเพื่อการเกษตรและสหกรณ์การเกษตร (ธ.ก.ส.)" },
  { code: "UOB", name: "ธนาคารยูโอบี (UOB)" },
  { code: "CIMBT", name: "ธนาคารซีไอเอ็มบี ไทย (CIMBT)" },
  { code: "LHBANK", name: "ธนาคารแลนด์ แอนด์ เฮ้าส์ (LH Bank)" },
  { code: "KKP", name: "ธนาคารเกียรตินาคินภัทร (KKP)" },
  { code: "TISCO", name: "ธนาคารทิสโก้ (TISCO)" },
  { code: "PROMPTPAY", name: "พร้อมเพย์ (PromptPay)" },
  { code: "OTHER", name: "ธนาคารอื่น ๆ" },
];

export function BranchSettingsView({
  settings,
  onSaveSettings,
  rooms = [],
  propertyId,
}: BranchSettingsViewProps) {
  const [activeTab, setActiveTab] = useState<string>("building");
  // ผู้ดูแล (src/lib/staff.ts): แก้บัญชีธนาคาร/พร้อมเพย์ไม่ได้ · จัดการผู้ดูแลไม่ได้
  const { currentUser } = useAuth();
  const isOwner = (currentUser?.role || "owner") === "owner";
  const canEditBank = currentUser?.permissions?.canEditBankSettings ?? isOwner;
  // เปลี่ยนประเภทการเช่า: เจ้าของ / ผู้ดูแลที่ได้ perm:rental (src/lib/staff.ts)
  const canEditRentalMode = currentUser?.permissions?.canEditRentalMode ?? isOwner;
  const [formData, setFormData] = useState<BranchSettingsDetail>(settings);
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const prevBranchIdRef = useRef<string>(settings?.id || "");

  // Room Types State
  const [isRoomTypeModalOpen, setIsRoomTypeModalOpen] = useState<boolean>(false);
  const [editingRoomTypeId, setEditingRoomTypeId] = useState<string | null>(null);
  const [roomTypeForm, setRoomTypeForm] = useState<{
    name: string;
    monthlyRate: number;
    dailyRate: number;
    dailyBookingFee: number;
    dailyKeyDeposit: number;
    description: string;
    isDefault: boolean;
  }>({
    name: "",
    monthlyRate: 0,
    dailyRate: 0,
    dailyBookingFee: 0,
    dailyKeyDeposit: 0,
    description: "",
    isDefault: false,
  });

  // Current room types list
  const roomTypesList: RoomTypeConfig[] =
    formData.roomTypes && formData.roomTypes.length > 0 ? formData.roomTypes : defaultRoomTypes;
  // Only reset form data if the user switches to a DIFFERENT branch
  // Navigating between tabs (1 to 9) retains all unsaved edits across all tabs
  useEffect(() => {
    if (settings?.id && settings.id !== prevBranchIdRef.current) {
      prevBranchIdRef.current = settings.id;
      setFormData(settings);
    }
  }, [settings?.id, settings]);

  const tabs = [
    { id: "building", label: "อาคาร & ทั่วไป", icon: Building },
    { id: "room-types", label: "ประเภทห้องพัก & ราคา", icon: BedDouble },
    { id: "rates", label: "อัตราค่าน้ำ-ไฟ", icon: Zap },
    { id: "billing", label: "รอบบิล & ค่าปรับ", icon: Receipt },
    { id: "banking", label: "บัญชีธนาคาร & QR", icon: CreditCard },
    { id: "line", label: "LINE Official Account", icon: MessageSquare },
    { id: "contract", label: "สัญญาเช่า & ข้อตกลง", icon: FileText },
    { id: "signature", label: "ลายเซ็น & ตราประทับ", icon: FileSignature },
    { id: "notifications", label: "ระบบแจ้งเตือน", icon: Bell },
    { id: "permissions", label: "ผู้ดูแล & สิทธิ์", icon: ShieldCheck },
  ];

  // ---------------------------------------------------------------------------
  // ขั้นตอนตั้งค่า (ผู้ใช้ขอ 2026-12-04): อาคาร → ประเภทห้อง → ค่าน้ำไฟ → รอบบิล → บัญชีธนาคาร
  // กด "ถัดไป" ได้เมื่อกรอกขั้นนั้นครบ · กดแท็บข้ามไปข้างหน้าได้เมื่อขั้นก่อนหน้าครบแล้วเท่านั้น
  // (ผู้ดูแลที่แก้บัญชีธนาคารไม่ได้ / dev ที่ไม่เห็นข้อมูลเงิน → ไม่บังคับขั้นบัญชีธนาคาร)
  // ---------------------------------------------------------------------------
  const visibleTabs = tabs.filter((t) => !(isFinanceHidden(currentUser) && t.id === "banking"));
  const bankStepRequired = canEditBank && !isFinanceHidden(currentUser);
  const SETUP_STEPS: string[] = setupSteps(bankStepRequired);
  // เงื่อนไขอยู่ที่ src/lib/branch-setup.ts (ใช้ร่วมกับการล็อกเมนูอื่นใน page.tsx)
  // ที่อยู่แยกช่อง (2026-12-23): ตอนกด "ถัดไป" ต้องกรอกบ้านเลขที่/ตำบล/อำเภอ/จังหวัด/รหัสไปรษณีย์ให้ครบ
  // (เมนูอื่นใน page.tsx ยังเช็คแค่ว่าที่อยู่ไม่ว่าง — สาขาเก่าที่พิมพ์ที่อยู่สั้นๆ จะไม่ถูกล็อกเมนู)
  const stepIssues = (id: string) => {
    const base = branchStepIssues(formData, id);
    if (id !== "building") return base;
    return [...base.filter((e) => e.key !== "address"), ...thaiAddressIssues(formData.address)];
  };
  const stepErrors = (id: string): string[] => stepIssues(id).map((e) => e.label);
  const [stepErrorTab, setStepErrorTab] = useState<string | null>(null);
  /** ช่องที่ต้องกรอก (*) แต่ยังว่าง/ผิด → ขอบแดง (หลังกด "ถัดไป" แล้วไม่ผ่าน) */
  const bad = (key: string) =>
    stepErrorTab === activeTab && stepIssues(activeTab).some((e) => e.key === key)
      ? "border-rose-500! ring-1 ring-rose-500/40 bg-rose-500/5!"
      : "";
  const tabLabel = (id: string) => tabs.find((t) => t.id === id)?.label || id;
  const warnStep = (id: string) => {
    setStepErrorTab(id);
    setActiveTab(id);
    globalPopup.error(`กรอก "${tabLabel(id)}" ให้ครบก่อน`, `ยังขาด: ${stepErrors(id).join(", ")}`);
  };
  /** กดแท็บ: ไปข้างหน้าได้เมื่อทุกขั้นก่อนหน้าครบ · ย้อนกลับได้เสมอ */
  const goToTab = (id: string) => {
    const targetIdx = SETUP_STEPS.indexOf(id);
    const before = SETUP_STEPS.slice(0, targetIdx === -1 ? SETUP_STEPS.length : targetIdx);
    const blocked = before.find((stepId) => stepErrors(stepId).length > 0);
    if (blocked) {
      warnStep(blocked);
      return;
    }
    setActiveTab(id);
  };
  const stepIdx = SETUP_STEPS.indexOf(activeTab);
  const handleNextStep = () => {
    if (stepErrors(activeTab).length > 0) {
      warnStep(activeTab);
      return;
    }
    setStepErrorTab(null);
    const i = visibleTabs.findIndex((t) => t.id === activeTab);
    const next = visibleTabs[i + 1];
    if (next) setActiveTab(next.id);
  };
  const handlePrevStep = () => {
    const i = visibleTabs.findIndex((t) => t.id === activeTab);
    if (i > 0) setActiveTab(visibleTabs[i - 1].id);
  };

  // ---------------------------------------------------------------------------
  // LINE OA ของสาขา: LINE ID + QR เพิ่มเพื่อน (ข้อมูลจริงจาก LINE — /api/line/oa-info)
  // เดิมโชว์ลิงก์ปลอม line.me/R/ti/p/@pakdee_ชื่อหอ ที่ใช้ไม่ได้จริง (ผู้ใช้ขอ 2026-12-04)
  // ---------------------------------------------------------------------------
  const [oaInfo, setOaInfo] = useState<{
    loading: boolean;
    connected?: boolean;
    lineId?: string;
    displayName?: string;
    pictureUrl?: string;
    addFriendUrl?: string;
    error?: string;
    qr?: string;
  }>({ loading: false });
  // เชื่อมแล้ว = มีกุญแจในฟอร์ม หรือ LINE ตอบว่า OA ใช้งานได้ (กุญแจไม่ได้โหลดมาที่เบราว์เซอร์เสมอไป)
  const lineConnected = Boolean(oaInfo.connected || (formData.lineChannelAccessToken && formData.lineChannelSecret));
  const loadOaInfo = async (refresh = false) => {
    if (!propertyId) return;
    setOaInfo((p) => ({ ...p, loading: true }));
    try {
      const res = await fetch(`/api/line/oa-info?propertyId=${encodeURIComponent(propertyId)}${refresh ? "&refresh=1" : ""}`, { headers: accountAuthHeader() });
      const data = await res.json();
      let qr = "";
      if (data?.addFriendUrl) {
        qr = await QRCodeLib.toDataURL(data.addFriendUrl, { margin: 1, width: 320, color: { dark: "#0F172A", light: "#FFFFFF" } });
      }
      setOaInfo({ loading: false, ...data, qr });
    } catch {
      setOaInfo({ loading: false, connected: false, error: "ดึงข้อมูล LINE OA ไม่สำเร็จ" });
    }
  };
  useEffect(() => {
    if (activeTab === "line") loadOaInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, propertyId]);
  /** บันทึกรูป QR เป็นการ์ด PNG (QR + ชื่อหอ/OA + LINE ID) เอาไปพิมพ์ติดหอหรือส่งให้ผู้เช่าได้ */
  const downloadQrCard = async () => {
    if (!oaInfo.addFriendUrl) return;
    try {
      const W = 720, H = 960;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#06C755";
      ctx.fillRect(0, 0, W, 150);
      ctx.textAlign = "center";
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 44px sans-serif";
      ctx.fillText("เพิ่มเพื่อน LINE", W / 2, 70);
      ctx.font = "28px sans-serif";
      ctx.fillText(formData.branchName || oaInfo.displayName || "", W / 2, 118);
      const qrCanvas = document.createElement("canvas");
      await QRCodeLib.toCanvas(qrCanvas, oaInfo.addFriendUrl, { margin: 1, width: 520, color: { dark: "#0F172A", light: "#FFFFFF" } });
      ctx.drawImage(qrCanvas, (W - 520) / 2, 190, 520, 520);
      ctx.fillStyle = "#0F172A";
      ctx.font = "bold 56px monospace";
      ctx.fillText(oaInfo.lineId || "", W / 2, 790);
      ctx.fillStyle = "#64748B";
      ctx.font = "28px sans-serif";
      ctx.fillText("สแกน QR หรือค้นหา LINE ID ในแอป LINE", W / 2, 850);
      ctx.fillText("รับบิล · ส่งสลิป · แจ้งซ่อม", W / 2, 895);
      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `QR-LINE-${(formData.branchName || oaInfo.lineId || "OA").replace(/[\\/:*?"<>|\s]+/g, "_")}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      globalPopup.error("บันทึกรูปไม่สำเร็จ", "ลองคลิกขวาที่รูป QR แล้วเลือก \"บันทึกรูปภาพ\" แทน");
    }
  };
  const copyWithPopup = async (text: string, label: string) => {
    if (await copyText(text)) {
      globalPopup.info("คัดลอกแล้ว", `คัดลอก${label}เรียบร้อย`);
    } else {
      globalPopup.error("คัดลอกไม่สำเร็จ", `กดค้างที่ข้อความแล้วคัดลอกเอง: ${text}`);
    }
  };

  const signatureInputRef = useRef<HTMLInputElement>(null);
  // เซ็นลายเซ็นเจ้าของบนหน้าจอ เก็บไว้ใช้บนสัญญา/ใบเสร็จ
  const [signPadOpen, setSignPadOpen] = useState(false);
  const stampInputRef = useRef<HTMLInputElement>(null);

  const handleSignatureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      handleChange("signatureUrl", dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleStampUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      handleChange("stampUrl", dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleChange = (field: keyof BranchSettingsDetail, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  // เปลี่ยนประเภทการเช่า (เจ้าของ / ผู้ดูแลที่ได้รับอนุญาต — 2026-12-22)
  // ตัดแบบที่ยังมีคนพักอยู่ (เช่น เหลือรายเดือนอย่างเดียว แต่ยังมีแขกรายวัน) → ถามยืนยันก่อน
  const handleChangeRentalMode = (mode: string) => {
    if (!canEditRentalMode) return;
    const next = normalizeRentalMode(mode);
    if (next === normalizeRentalMode(formData.rentalMode)) return;
    const monthlyInUse = rooms.filter((r) => r.status === "occupied" || r.status === "overdue").length;
    const dailyInUse = rooms.filter((r) => r.status === "daily").length;
    const lost: string[] = [];
    if (!hasMonthly(next) && monthlyInUse > 0) lost.push(`ผู้เช่ารายเดือน ${monthlyInUse} ห้อง`);
    if (!hasDaily(next) && dailyInUse > 0) lost.push(`แขกรายวัน ${dailyInUse} ห้อง`);
    if (lost.length === 0) {
      handleChange("rentalMode", next);
      return;
    }
    globalPopup.warning(
      "ยังมีคนพักแบบที่จะปิดอยู่",
      `ตอนนี้มี${lost.join(" และ")} — เปลี่ยนแล้วเมนูของแบบนั้นจะถูกซ่อน (ข้อมูลไม่หาย เปลี่ยนกลับได้) ยืนยันเปลี่ยนไหม?`,
      () => handleChange("rentalMode", next)
    );
  };

  // --------------------------------------------------------------------------
  // ROOM TYPES HANDLERS
  // --------------------------------------------------------------------------
  const getRoomUsageCount = (typeName: string, isDefault?: boolean) => {
    if (!rooms || rooms.length === 0) return 0;
    return rooms.filter(
      (r) => r.type === typeName || (isDefault && (r.type === "Standard" || !r.type))
    ).length;
  };

  const handleOpenAddRoomType = () => {
    setEditingRoomTypeId(null);
    setRoomTypeForm({
      name: "",
      monthlyRate: 0,
      dailyRate: 0,
      dailyBookingFee: 0,
      dailyKeyDeposit: 0,
      description: "",
      isDefault: roomTypesList.length === 0,
    });
    setIsRoomTypeModalOpen(true);
  };

  const handleOpenEditRoomType = (rt: RoomTypeConfig) => {
    setEditingRoomTypeId(rt.id);
    setRoomTypeForm({
      name: rt.name,
      monthlyRate: rt.monthlyRate,
      dailyRate: rt.dailyRate,
      dailyBookingFee: Number(rt.dailyBookingFee) || 0,
      dailyKeyDeposit: Number(rt.dailyKeyDeposit) || 0,
      description: rt.description || "",
      isDefault: Boolean(rt.isDefault),
    });
    setIsRoomTypeModalOpen(true);
  };

  const handleSaveRoomType = (e: React.FormEvent) => {
    e.preventDefault();
    const nameTrimmed = roomTypeForm.name.trim();
    if (!nameTrimmed) {
      globalPopup.error("กรุณากรอกชื่อประเภทห้อง", "ชื่อประเภทห้องพักต้องไม่เป็นค่าว่าง");
      return;
    }

    const isDuplicate = roomTypesList.some(
      (rt) => rt.name.toLowerCase() === nameTrimmed.toLowerCase() && rt.id !== editingRoomTypeId
    );
    if (isDuplicate) {
      globalPopup.error("ชื่อประเภทห้องซ้ำ", `มีประเภทห้องชื่อ "${nameTrimmed}" อยู่ในระบบแล้ว`);
      return;
    }

    const mRate = Number(roomTypeForm.monthlyRate) || 0;
    const dRate = Number(roomTypeForm.dailyRate) || 0;
    const bFee = Number(roomTypeForm.dailyBookingFee) || 0;
    const kDep = Number(roomTypeForm.dailyKeyDeposit) || 0;
    if (mRate < 0 || dRate < 0 || bFee < 0 || kDep < 0) {
      globalPopup.error("ราคาไม่ถูกต้อง", "ราคา / ค่าจอง / มัดจำ ต้องไม่ติดลบ (อย่างน้อย 0 บาท)");
      return;
    }
    // บังคับกรอกราคา (> 0) ของแบบที่สาขาเปิดใช้ (ผู้ใช้ขอ 2026-12-23 — ค่าเริ่มต้นเป็น 0 แล้ว)
    const missingRates: string[] = [];
    if (hasMonthly(formData.rentalMode) && mRate <= 0) missingRates.push("ค่าเช่ารายเดือน");
    if (hasDaily(formData.rentalMode) && dRate <= 0) missingRates.push("ค่าเช่ารายวัน");
    if (missingRates.length > 0) {
      globalPopup.error("กรุณากรอกค่าเช่า", `ยังไม่ได้กรอก: ${missingRates.join(", ")} (ต้องมากกว่า 0 บาท)`);
      return;
    }
    if (dRate > 0 && bFee > dRate) {
      globalPopup.error("ค่าจองเกินค่าห้อง", "ค่าจองห้องรายวันเป็นส่วนหนึ่งของค่าห้อง ต้องไม่เกินค่าเช่ารายวัน");
      return;
    }

    let updatedList: RoomTypeConfig[] = [];
    if (editingRoomTypeId) {
      updatedList = roomTypesList.map((rt) => {
        if (rt.id === editingRoomTypeId) {
          return {
            ...rt,
            name: nameTrimmed,
            monthlyRate: mRate,
            dailyRate: dRate,
            dailyBookingFee: bFee,
            dailyKeyDeposit: kDep,
            description: roomTypeForm.description.trim(),
            isDefault: roomTypeForm.isDefault,
          };
        }
        return roomTypeForm.isDefault ? { ...rt, isDefault: false } : rt;
      });
    } else {
      const newRt: RoomTypeConfig = {
        id: `rt-${Date.now()}`,
        name: nameTrimmed,
        monthlyRate: mRate,
        dailyRate: dRate,
        dailyBookingFee: bFee,
        dailyKeyDeposit: kDep,
        description: roomTypeForm.description.trim(),
        isDefault: roomTypeForm.isDefault,
      };
      updatedList = roomTypeForm.isDefault
        ? [...roomTypesList.map((r) => ({ ...r, isDefault: false })), newRt]
        : [...roomTypesList, newRt];
    }

    if (!updatedList.some((r) => r.isDefault) && updatedList.length > 0) {
      updatedList[0].isDefault = true;
    }

    handleChange("roomTypes", updatedList);
    setIsRoomTypeModalOpen(false);
    globalPopup.info(
      editingRoomTypeId ? "แก้ไขประเภทห้องสำเร็จ" : "เพิ่มประเภทห้องสำเร็จ",
      `บันทึกข้อมูลประเภทห้อง "${nameTrimmed}" เรียบร้อยแล้ว (กด "บันทึกการตั้งค่า" เพื่อนำไปใช้ถาวร)`
    );
  };

  const handleDeleteRoomType = (rt: RoomTypeConfig) => {
    if (roomTypesList.length <= 1) {
      globalPopup.error("ไม่สามารถลบได้", "ระบบต้องมีประเภทห้องพักอย่างน้อย 1 ประเภทเสมอ");
      return;
    }

    const assignedCount = getRoomUsageCount(rt.name, rt.isDefault);
    if (assignedCount > 0) {
      globalPopup.error(
        "ไม่สามารถลบประเภทห้องนี้ได้!",
        `ขณะนี้มีห้องพักจำนวน ${assignedCount} ห้องที่กำลังใช้งานประเภท "${rt.name}" อยู่ กรุณาเปลี่ยนประเภทของห้องเหล่านั้นในหน้าผังห้องพักก่อนทำการลบครับ`
      );
      return;
    }

    const updatedList = roomTypesList.filter((r) => r.id !== rt.id);
    if (rt.isDefault && updatedList.length > 0) {
      updatedList[0].isDefault = true;
    }
    handleChange("roomTypes", updatedList);
    globalPopup.info("ลบประเภทห้องแล้ว", `ลบประเภทห้อง "${rt.name}" เรียบร้อยแล้ว`);
  };

  const handleSetDefaultRoomType = (id: string) => {
    const updatedList = roomTypesList.map((rt) => ({
      ...rt,
      isDefault: rt.id === id,
    }));
    handleChange("roomTypes", updatedList);
    globalPopup.info("เปลี่ยนประเภทห้องเริ่มต้น", "ตั้งค่าประเภทห้องเริ่มต้นสำหรับสร้างห้องพักใหม่เรียบร้อยแล้ว");
  };

  // (เอาปุ่ม "คืนค่าเริ่มต้น" 4 ประเภทตัวอย่างออก 2026-12-22 — ไม่มีตัวอย่างแล้ว ผู้ใช้เพิ่มประเภทห้องเอง)

  /**
   * LINE OA หนึ่งตัวใช้ได้กับบัญชีเดียว (สาขาหลายสาขาของบัญชีเดียวกันใช้ร่วมกันได้)
   * ถ้าสองบัญชีใส่ OA เดียวกัน ข้อความจากผู้เช่าจะถูกส่งเข้าหอของทั้งสองบัญชี
   */
  const lineChannelChanged =
    (formData.lineChannelSecret || "").trim() !== (settings.lineChannelSecret || "").trim() ||
    (formData.lineChannelAccessToken || "").trim() !== (settings.lineChannelAccessToken || "").trim();

  const isLineChannelUsedByOtherAccount = async (): Promise<boolean> => {
    const channelSecret = (formData.lineChannelSecret || "").trim();
    const channelAccessToken = (formData.lineChannelAccessToken || "").trim();
    if (!propertyId || (!channelSecret && !channelAccessToken)) return false;
    try {
      const res = await fetch("/api/line/check-channel", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...accountAuthHeader() },
        body: JSON.stringify({ propertyId, channelSecret, channelAccessToken }),
      });
      const data = await res.json();
      return Boolean(data?.conflict);
    } catch {
      return false; // ตรวจไม่ได้ (เช่น ออฟไลน์) → ไม่บล็อกการบันทึก
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lineChannelChanged && (await isLineChannelUsedByOtherAccount())) {
      globalPopup.error(
        "LINE OA นี้ถูกใช้กับบัญชีอื่นแล้ว",
        "Channel Secret / Access Token นี้ผูกกับหอพักของบัญชีอื่นอยู่ กรุณาใช้ LINE OA ของคุณเอง (หนึ่ง OA ใช้ได้กับบัญชีเดียว ไม่งั้นข้อความจากผู้เช่าจะเข้าหอผิดบัญชี)"
      );
      setActiveTab("line");
      return;
    }
    if (formData.electricRate !== undefined && formData.electricRate < 0) {
      globalPopup.error("อัตราค่าไฟฟ้าไม่ถูกต้อง", "อัตราค่าไฟฟ้าต้องไม่ติดลบ (อย่างน้อย 0 บาท/หน่วย)");
      setActiveTab("rates");
      return;
    }
    if (formData.waterRate !== undefined && formData.waterRate < 0) {
      globalPopup.error("อัตราค่าน้ำประปาไม่ถูกต้อง", "อัตราค่าน้ำประปาต้องไม่ติดลบ (อย่างน้อย 0 บาท/หน่วย)");
      setActiveTab("rates");
      return;
    }
    if (formData.promptpayNumber && formData.promptpayNumber.trim() !== "") {
      if (!isValidPromptPayTarget(formData.promptpayNumber)) {
        globalPopup.error(
          "หมายเลขพร้อมเพย์ไม่ถูกต้อง!",
          "กรุณากรอกเบอร์โทรศัพท์ 10 หลัก (ขึ้นต้นด้วย 0) หรือเลขบัตรประชาชน/เลขนิติบุคคล 13 หลัก ตามมาตรฐานสากล PromptPay EMVCo"
        );
        setActiveTab("banking");
        return;
      }
    }
    if (formData.bankAccountNumber && formData.bankAccountNumber.trim() !== "") {
      if (!isValidBankAccount(formData.bankAccountNumber)) {
        globalPopup.error("เลขที่บัญชีไม่ถูกต้อง", "เลขที่บัญชีธนาคารต้องเป็นตัวเลข 10 - 15 หลัก");
        setActiveTab("banking");
        return;
      }
    }
    if (formData.lineWebhookUrl && formData.lineWebhookUrl.trim() !== "") {
      if (!isValidHttpsUrl(formData.lineWebhookUrl)) {
        globalPopup.error("Webhook URL ไม่ถูกต้อง", "LINE Webhook URL ต้องขึ้นต้นด้วย https:// ตามมาตรฐานความปลอดภัย");
        setActiveTab("line");
        return;
      }
    }
    onSaveSettings(formData);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 3000);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--card)] p-5 rounded-2xl border border-[var(--border)] shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center font-bold">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--foreground)] tracking-tight">
              ตั้งค่าหอพักสาขานี้ (Branch Settings)
            </h1>
            <p className="text-xs text-[var(--muted)]">
              จัดการอัตราค่าน้ำไฟ บัญชีธนาคารรับเงิน รอบการออกบิล และการเชื่อมต่อ LINE OA
            </p>
          </div>
        </div>


      </div>

      {/* 10-Tab Navigation Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto bg-[var(--card)] p-2 rounded-2xl border border-[var(--border)] pb-2 text-xs">
        {/* dev เข้าบัญชีลูกค้าแทน = ไม่เห็นบัญชีธนาคาร/พร้อมเพย์ (src/lib/dev-privacy.ts) */}
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => goToTab(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl font-medium transition cursor-pointer whitespace-nowrap ${
                activeTab === tab.id
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-bold shadow-sm"
                  : "text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--subtle)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div className="bg-[var(--card)] p-6 rounded-2xl border border-[var(--border)] shadow-sm">
        {/* Tab 1: Building & General */}
        {activeTab === "building" && (
          <div className="space-y-4 max-w-2xl">
            <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">
              ข้อมูลทั่วไปของสาขา
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">ชื่อหอพัก / สาขา <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  maxLength={100}
                  value={formData.branchName}
                  onChange={(e) => handleChange("branchName", e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] ${bad("branchName")}`}
                />
              </div>

              <div>
                {/* ที่อยู่แยกช่อง (2026-12-23) */}
                <ThaiAddressFields
                  value={formData.address || ""}
                  onChange={(v) => handleChange("address", v)}
                  showRequired
                  title="ที่อยู่ของหอพัก"
                  errorClass={bad}
                  labelClassName="block text-xs font-medium text-[var(--muted)] mb-1"
                  inputClassName="w-full px-3 py-2 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">เบอร์โทรศัพท์สาขา <span className="text-rose-500">*</span></label>
                  <input
                    type="tel"
                    inputMode="tel"
                    maxLength={12}
                    value={formData.phone}
                    onChange={(e) => handleChange("phone", e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] font-mono ${bad("phone")}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">ชื่อเจ้าของ / ผู้จัดการ <span className="text-rose-500">*</span></label>
                  <input
                    type="text"
                    maxLength={100}
                    value={formData.ownerName}
                    onChange={(e) => handleChange("ownerName", e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] ${bad("ownerName")}`}
                  />
                </div>
              </div>

              {/* ประเภทการเช่า (ผู้ใช้ขอ 2026-12-22): เปลี่ยนได้เฉพาะเจ้าของ + ผู้ดูแลที่ได้รับอนุญาต (perm:rental)
                  คนอื่นเห็นอย่างเดียว · เดิมกำหนดได้แค่ตอนสร้างสาขา (2026-12-04) */}
              {canEditRentalMode ? (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--muted)]">ประเภทการเช่าของสาขา</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {RENTAL_MODES.map((m) => {
                      const active = normalizeRentalMode(formData.rentalMode) === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleChangeRentalMode(m.id)}
                          className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                            active
                              ? "bg-emerald-500/10 border-emerald-500 ring-2 ring-emerald-500/20"
                              : "bg-[var(--subtle)] border-[var(--border)] hover:border-emerald-500/50"
                          }`}
                        >
                          <div className={`text-xs font-bold ${active ? "text-emerald-700 dark:text-emerald-300" : "text-[var(--foreground)]"}`}>
                            {active ? "✓ " : ""}
                            {m.label}
                          </div>
                          <div className="text-[10px] text-[var(--muted)] mt-0.5 leading-snug">{m.hint}</div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[10px] text-[var(--muted)]">เปลี่ยนแล้วกด &quot;บันทึกการตั้งค่า&quot; · เมนูของแบบที่ไม่ได้ใช้จะถูกซ่อน (ข้อมูลเดิมไม่หาย)</div>
                </div>
              ) : (
                <div className="text-[11px] text-[var(--muted)]">
                  ประเภทการเช่า:{" "}
                  <span className="font-semibold text-[var(--foreground)]">
                    {RENTAL_MODES.find((m) => m.id === normalizeRentalMode(formData.rentalMode))?.label}
                  </span>{" "}
                  (เปลี่ยนได้เฉพาะเจ้าของ หรือผู้ดูแลที่ได้รับอนุญาต)
                </div>
              )}
            </div>
          </div>
        )}

       {/* Tab 2: Room Types & Pricing */}
        {activeTab === "room-types" && (
          <div className="space-y-6">
            {/* Header & Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border)]">
              <div>
                <h3 className="text-base font-bold text-[var(--foreground)] flex items-center gap-2">
                  <BedDouble className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  จัดการประเภทห้องพัก & อัตราค่าเช่ามาตรฐาน (Room Types)
                </h3>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  กำหนดประเภทห้องพักและค่าเช่ามาตรฐาน เพื่อให้ระบบดึงไปกรอกให้อัตโนมัติเมื่อสร้างห้องพักใหม่
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenAddRoomType}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-md shadow-emerald-500/20 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>เพิ่มประเภทห้องพักใหม่</span>
                </button>
              </div>
            </div>

            {/* Summary Metrics Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--muted)] font-medium">ประเภทห้องทั้งหมด</div>
                <div className="text-lg font-bold text-[var(--foreground)] mt-0.5">
                  {roomTypesList.length} <span className="text-xs font-normal text-[var(--muted)]">แบบ</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--muted)] font-medium">ประเภทเริ่มต้น (Default)</div>
                <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1 truncate">
                  {roomTypesList.find((r) => r.isDefault)?.name || "-"}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--muted)] font-medium">ช่วงราคาค่าเช่า</div>
                {/* ช่วงราคาตามประเภทการเช่าของสาขา (2026-12-23): รายวันอย่างเดียว → ราคา/คืน ไม่ใช่ราคารายเดือน */}
                {(() => {
                  const range = (vals: number[]) => {
                    const v = vals.filter((n) => n > 0);
                    if (v.length === 0) return "-";
                    const lo = Math.min(...v);
                    const hi = Math.max(...v);
                    return lo === hi ? `฿${lo.toLocaleString()}` : `฿${lo.toLocaleString()} - ฿${hi.toLocaleString()}`;
                  };
                  const rows: { label: string; text: string }[] = [];
                  if (hasMonthly(formData.rentalMode)) rows.push({ label: "/เดือน", text: range(roomTypesList.map((r) => Number(r.monthlyRate) || 0)) });
                  if (hasDaily(formData.rentalMode)) rows.push({ label: "/คืน", text: range(roomTypesList.map((r) => Number(r.dailyRate) || 0)) });
                  if (roomTypesList.length === 0) return <div className="text-sm font-bold text-[var(--foreground)] mt-1">-</div>;
                  return (
                    <div className="mt-1 space-y-0.5">
                      {rows.map((row) => (
                        <div key={row.label} className="text-sm font-bold text-[var(--foreground)]">
                          {row.text}
                          {row.text !== "-" && <span className="text-[11px] font-normal text-[var(--muted)]"> {row.label}</span>}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--muted)] font-medium">ห้องพักที่ใช้งานอยู่ในสาขานี้</div>
                <div className="text-lg font-bold text-teal-600 dark:text-teal-400 mt-0.5">
                  {rooms.length} <span className="text-xs font-normal text-[var(--muted)]">ห้อง</span>
                </div>
              </div>
            </div>

            {/* Room Types Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {roomTypesList.map((rt) => {
                const assignedCount = getRoomUsageCount(rt.name, rt.isDefault);
                return (
                  <div
                    key={rt.id}
                    className={`relative p-5 rounded-2xl border transition-all duration-200 flex flex-col justify-between ${
                      rt.isDefault
                        ? "bg-gradient-to-br from-emerald-500/5 via-[var(--card)] to-[var(--card)] border-emerald-500/40 shadow-sm shadow-emerald-500/10 ring-1 ring-emerald-500/20"
                        : "bg-[var(--card)] border-[var(--border)] hover:border-[var(--muted)]"
                    }`}
                  >
                    <div>
                      {/* Top Badges & Title */}
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold ${
                              rt.isDefault
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                                : "bg-[var(--subtle)] text-[var(--muted)] border border-[var(--border)]"
                            }`}
                          >
                            <BedDouble className="w-5 h-5" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-[var(--foreground)] flex items-center gap-1.5">
                              {rt.name}
                            </h4>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {rt.isDefault && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                                  <Star className="w-2.5 h-2.5 fill-current" />
                                  ค่าเริ่มต้น
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--subtle)] text-[var(--muted)] border border-[var(--border)]">
                                <DoorOpen className="w-2.5 h-2.5" />
                                มี {assignedCount} ห้อง
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Pricing Box */}
                      <div className={`grid ${hasMonthly(formData.rentalMode) && hasDaily(formData.rentalMode) ? "grid-cols-2" : "grid-cols-1"} gap-2 p-3 rounded-xl bg-[var(--subtle)]/70 border border-[var(--border)]/70 mb-3`}>
                        {hasMonthly(formData.rentalMode) && (
                        <div>
                          <div className="text-[10px] text-[var(--muted)] font-medium">ค่าเช่ารายเดือน</div>
                          <div className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                            ฿{Number(rt.monthlyRate || 0).toLocaleString()}
                            <span className="text-[10px] font-normal text-[var(--muted)]"> /เดือน</span>
                          </div>
                        </div>
                        )}
                        {hasDaily(formData.rentalMode) && (
                        <div>
                          <div className="text-[10px] text-[var(--muted)] font-medium">ค่าเช่ารายวัน</div>
                          <div className="text-sm font-extrabold text-teal-600 dark:text-teal-400">
                            ฿{Number(rt.dailyRate || 0).toLocaleString()}
                            <span className="text-[10px] font-normal text-[var(--muted)]"> /คืน</span>
                          </div>
                        </div>
                        )}
                      </div>

                      {/* Description / Features */}
                      {rt.description && (
                        <p className="text-xs text-[var(--muted)] line-clamp-2 mb-4 leading-relaxed bg-[var(--subtle)]/30 p-2.5 rounded-lg border border-[var(--border)]/50">
                          {rt.description}
                        </p>
                      )}
                    </div>

                    {/* Bottom Actions */}
                    <div className="flex items-center justify-between pt-3 border-t border-[var(--border)] mt-2">
                      <div>
                        {!rt.isDefault ? (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultRoomType(rt.id)}
                            className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)] hover:text-emerald-600 transition font-medium cursor-pointer"
                          >
                            <Star className="w-3 h-3" />
                            <span>ตั้งเป็นค่าเริ่มต้น</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            เป็นประเภทหลัก
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditRoomType(rt)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--subtle)] hover:bg-[var(--border)] text-[var(--foreground)] text-xs font-semibold transition cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-blue-500" />
                          <span>แก้ไข</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRoomType(rt)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--subtle)] hover:bg-rose-500/10 text-[var(--muted)] hover:text-rose-600 text-xs font-semibold transition cursor-pointer"
                          title={assignedCount > 0 ? `ไม่สามารถลบได้เนื่องจากมีห้องใช้งานอยู่ ${assignedCount} ห้อง` : "ลบประเภทห้องนี้"}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>ลบ</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* ยังไม่มีประเภทห้อง (สาขาใหม่ไม่มีตัวอย่างให้แล้ว — ผู้ใช้ขอ 2026-12-22) */}
            {roomTypesList.length === 0 && (
              <button
                type="button"
                onClick={handleOpenAddRoomType}
                className="w-full p-8 rounded-2xl border-2 border-dashed border-[var(--border)] hover:border-emerald-500/50 hover:bg-emerald-500/5 transition cursor-pointer flex flex-col items-center gap-2 text-center"
              >
                <div className="w-11 h-11 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                  <Plus className="w-5 h-5" />
                </div>
                <div className="text-sm font-bold text-[var(--foreground)]">ยังไม่มีประเภทห้องพัก</div>
                <div className="text-xs text-[var(--muted)]">
                  เพิ่มประเภทห้องและค่าเช่าของหอคุณ เช่น ห้องแอร์ / ห้องพัดลม — ใช้ตอนสร้างห้องพักใหม่
                </div>
              </button>
            )}

            {/* Note banner */}
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-400 flex items-start gap-2.5 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>หมายเหตุสำคัญ:</strong> หลังจากเพิ่มหรือแก้ไขประเภทห้องพักแล้ว กรุณากดปุ่ม <strong>"บันทึกการตั้งค่า"</strong> ด้านล่างขวา เพื่อบันทึกข้อมูลประเภทห้องพักลงฐานข้อมูลอย่างถาวรครับ
              </div>
            </div>
          </div>
        )}
        
        {activeTab === "rates" && (
          <div className="space-y-4 max-w-2xl">
            <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">
              อัตราค่าสาธารณูปโภคและบริการ
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-[var(--subtle)] border border-[var(--border)] space-y-3">
                <div className="flex items-center gap-2 text-amber-500 font-bold text-xs">
                  <Zap className="w-4 h-4" /> ค่าไฟฟ้า
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">อัตราค่าไฟ (บาท/หน่วย) <span className="text-rose-500">*</span></label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formData.electricRate}
                    onChange={(e) => handleChange("electricRate", Number(e.target.value))}
                    className={`w-full px-3 py-2 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs font-bold text-amber-600 dark:text-amber-400 ${bad("electricRate")}`}
                  />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="useMinElec"
                    checked={formData.useMinElectric}
                    onChange={(e) => handleChange("useMinElectric", e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <label htmlFor="useMinElec" className="text-xs text-[var(--foreground)]">
                    คิดค่าไฟขั้นต่ำ ({formData.minElectricFee} บาท)
                  </label>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--subtle)] border border-[var(--border)] space-y-3">
                <div className="flex items-center gap-2 text-blue-500 font-bold text-xs">
                  <Droplets className="w-4 h-4" /> ค่าน้ำประปา
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">อัตราค่าน้ำ (บาท/หน่วย) <span className="text-rose-500">*</span></label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formData.waterRate}
                    onChange={(e) => handleChange("waterRate", Number(e.target.value))}
                    className={`w-full px-3 py-2 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs font-bold text-blue-600 dark:text-blue-400 ${bad("waterRate")}`}
                  />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="useMinWater"
                    checked={formData.useMinWater}
                    onChange={(e) => handleChange("useMinWater", e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <label htmlFor="useMinWater" className="text-xs text-[var(--foreground)]">
                    คิดค่าน้ำขั้นต่ำ ({formData.minWaterFee} บาท)
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Rates */}
        {activeTab === "billing" && (
          <div className="space-y-4 max-w-2xl">
            <div>
              <label htmlFor="branch-common-fee" className="block text-xs font-medium text-[var(--muted)] mb-1">ค่าส่วนกลางและขยะเริ่มต้น (บาท/เดือน)</label>
              <input id="branch-common-fee" type="number" min="0" value={formData.commonFee ?? 0}
                onChange={(e) => handleChange("commonFee", Math.max(0, Number(e.target.value) || 0))}
                className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] ${bad("commonFee")}`} />
              <p className="mt-1 text-xs text-[var(--muted)]">ใส่ 0 เพื่อไม่เรียกเก็บเป็นค่าเริ่มต้น หากผู้เช่ามีการกำหนดรายการนี้ไว้ จะใช้ค่าของผู้เช่าแทน มีผลกับบิลที่ออกใหม่</p>
            </div>
            <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">
              รอบวันตัดบิลและกำหนดชำระ
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">วันที่ตัดรอบบิล (เช่น 25) <span className="text-rose-500">*</span></label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={formData.billCycleDay}
                  onChange={(e) => handleChange("billCycleDay", Number(e.target.value))}
                  className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] font-bold ${bad("billCycleDay")}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">วันครบกำหนดชำระ (เช่น 5) <span className="text-rose-500">*</span></label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={formData.billDueDay}
                  onChange={(e) => handleChange("billDueDay", Number(e.target.value))}
                  className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] font-bold text-rose-600 dark:text-rose-400 ${bad("billDueDay")}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">ค่าปรับชำระล่าช้า (บาท/วัน)</label>
                <input
                  type="number"
                  min="0"
                  value={formData.lateFeePerDay}
                  onChange={(e) => handleChange("lateFeePerDay", Number(e.target.value))}
                  className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] font-bold ${bad("lateFeePerDay")}`}
                />
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Banking & QR */}
        {activeTab === "banking" && !isFinanceHidden(currentUser) && (
          <fieldset disabled={!canEditBank} className="space-y-4 max-w-2xl disabled:opacity-70">
            <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">
              บัญชีธนาคารรับเงิน & PromptPay QR
            </h3>
            {!canEditBank && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-400">
                🔒 บัญชีธนาคาร / พร้อมเพย์ แก้ได้เฉพาะเจ้าของหอ — ดูได้อย่างเดียว
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">ธนาคาร <span className="text-rose-500">*</span></label>
                <select
                  value={formData.bankName}
                  onChange={(e) => handleChange("bankName", e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] font-semibold cursor-pointer focus:outline-emerald-500 ${bad("bankName")}`}
                >
                  <option value="">-- เลือกธนาคาร --</option>
                  {THAI_BANKS.map((b) => (
                    <option key={b.code} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                  {formData.bankName && !THAI_BANKS.some((b) => b.name === formData.bankName) && (
                    <option value={formData.bankName}>{formData.bankName}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">เลขที่บัญชี <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={15}
                  placeholder="เช่น 123-4-56789-0"
                  value={formData.bankAccountNumber}
                  onChange={(e) => handleChange("bankAccountNumber", e.target.value.replace(/[^\d-]/g, "").slice(0, 15))}
                  className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs font-mono text-[var(--foreground)] ${bad("bankAccountNumber")}`}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">หมายเลขพร้อมเพย์ (เบอร์โทร 10 หลัก / เลขบัตร 13 หลัก) <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  value={formData.promptpayNumber || ""}
                  onChange={(e) => handleChange("promptpayNumber", e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="เช่น 0812345678 หรือ 1234567890123"
                  maxLength={13}
                  className={`${bad("promptpayNumber")} w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border text-xs font-mono text-[var(--foreground)] transition ${
                    formData.promptpayNumber && !isValidPromptPayTarget(formData.promptpayNumber)
                      ? "border-rose-400 focus:border-rose-500 focus:ring-1 focus:ring-rose-500"
                      : "border-[var(--border)] focus:border-emerald-500"
                  }`}
                />
                {formData.promptpayNumber && !isValidPromptPayTarget(formData.promptpayNumber) && (
                  <p className="text-[10px] text-rose-500 mt-1 font-medium">
                    ⚠️ ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลขบัตร ปชช./นิติบุคคล 13 หลัก (ปัจจุบัน: {formData.promptpayNumber.length} หลัก)
                  </p>
                )}
                {formData.promptpayNumber && isValidPromptPayTarget(formData.promptpayNumber) && (
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-1 font-medium">
                    ✓ รูปแบบถูกต้อง ({formData.promptpayNumber.length === 10 ? "เบอร์มือถือ 10 หลัก" : "เลขบัตร/นิติบุคคล 13 หลัก"})
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">ชื่อบัญชีพร้อมเพย์ <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  value={formData.promptpayName || ""}
                  onChange={(e) => handleChange("promptpayName", e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] ${bad("promptpayName")}`}
                />
              </div>
            </div>
          </fieldset>
        )}

        {/* Tab 5: LINE OA */}
        {activeTab === "line" && (
          <div className="space-y-4 max-w-2xl">
            <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">
              การเชื่อมต่อ LINE Official Account
            </h3>
            {/* LINE OA / Slip2Go ตั้งโดยทีมผู้ดูแลระบบ (หน้า /dev) — ลูกค้าเห็นแค่สถานะ ไม่เห็นกุญแจ */}
            <div
              className={`p-4 rounded-2xl border space-y-1.5 ${
                lineConnected
                  ? "bg-emerald-500/10 border-emerald-500/30"
                  : "bg-amber-500/10 border-amber-500/30"
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="font-bold text-xs text-[var(--foreground)] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  <span>สถานะการเชื่อมต่อ LINE OA</span>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    lineConnected
                      ? "bg-emerald-500 text-white"
                      : "bg-amber-500/20 text-amber-700 dark:text-amber-400"
                  }`}
                >
                  {lineConnected ? "เชื่อมต่อแล้ว" : "ยังไม่ได้เชื่อมต่อ"}
                </span>
              </div>
              <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                {lineConnected
                  ? "ระบบส่งบิลแจ้งหนี้ ใบเสร็จ และรับแจ้งซ่อม / สลิปจากผู้เช่าผ่าน LINE OA ของหอได้แล้ว"
                  : "ยังไม่ได้เชื่อม LINE OA ของหอ — กรุณาติดต่อทีมผู้ดูแลระบบ PAKDEE เพื่อตั้งค่าการเชื่อมต่อให้"}
              </p>
              <p className="text-[10px] text-[var(--muted)]">การตั้งค่า LINE OA และระบบตรวจสลิป ดำเนินการโดยทีมผู้ดูแลระบบ PAKDEE</p>
            </div>

            {/* LINE OA ของหอ: QR + LINE ID ให้ผู้เช่าเพิ่มเพื่อน (ข้อมูลจริงจาก LINE) */}
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-3 mt-4">
              <div className="flex items-center justify-between">
                <div className="font-bold text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>ให้ผู้เช่าเพิ่มเพื่อน LINE OA</span>
                </div>
                {oaInfo.connected && (
                  <span className="text-[10px] bg-emerald-500 text-white font-bold px-2 py-0.5 rounded-full">พร้อมใช้งาน</span>
                )}
              </div>

              {oaInfo.loading ? (
                <p className="text-[11px] text-[var(--muted)]">กำลังดึงข้อมูล LINE OA…</p>
              ) : oaInfo.connected && oaInfo.lineId ? (
                <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
                  {oaInfo.qr && (
                    <img
                      src={oaInfo.qr}
                      alt={`QR เพิ่มเพื่อน ${oaInfo.lineId}`}
                      className="w-40 h-40 rounded-xl bg-white p-2 border border-[var(--border)] shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0 space-y-3 w-full">
                    <div className="flex items-center gap-2.5">
                      {oaInfo.pictureUrl && (
                        <img src={oaInfo.pictureUrl} alt="" className="w-9 h-9 rounded-full border border-[var(--border)]" />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[var(--foreground)] truncate">{oaInfo.displayName || "LINE OA"}</div>
                        <div className="text-[11px] text-[var(--muted)]">สแกน QR หรือค้นหา LINE ID ในแอป LINE</div>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--muted)] mb-1">LINE ID</label>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 px-3 py-2 rounded-xl bg-[var(--card)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--foreground)] select-all">
                          {oaInfo.lineId}
                        </div>
                        <button
                          type="button"
                          onClick={() => copyWithPopup(oaInfo.lineId || "", " LINE ID ")}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 transition cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" /> คัดลอก
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={downloadQrCard}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> บันทึกรูป QR
                      </button>
                      <button
                        type="button"
                        onClick={() => copyWithPopup(oaInfo.addFriendUrl || "", "ลิงก์เพิ่มเพื่อน")}
                        className="px-3 py-1.5 rounded-xl border border-[var(--border)] text-[var(--foreground)] text-xs font-semibold hover:bg-[var(--subtle)] transition cursor-pointer"
                      >
                        คัดลอกลิงก์เพิ่มเพื่อน
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] text-[var(--muted)]">
                    {oaInfo.error || "สาขานี้ยังไม่ได้เชื่อม LINE OA — QR และ LINE ID จะขึ้นที่นี่เมื่อทีมผู้ดูแลระบบตั้งค่าให้แล้ว"}
                  </p>
                  <button
                    type="button"
                    onClick={() => loadOaInfo(true)}
                    className="px-3 py-1.5 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--subtle)] transition cursor-pointer shrink-0"
                  >
                    ลองใหม่
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 6: Contract Terms */}
        {activeTab === "contract" && (
          <div className="space-y-4 max-w-2xl">
            <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">
              ข้อกำหนดและเงื่อนไขในสัญญาเช่ามาตรฐาน
            </h3>
            <textarea
              rows={8}
              value={formData.contractTerms || ""}
              onChange={(e) => handleChange("contractTerms", e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] leading-relaxed"
            />
            {/* ตัวแทนค่าจาก "รอบบิล & ค่าปรับ" (2026-12-22) — src/lib/contract-terms.ts */}
            <div className="p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-[11px] text-[var(--muted)] leading-relaxed space-y-1">
              <div>
                พิมพ์ <code className="px-1 rounded bg-[var(--card)] text-emerald-600">[วันกำหนดชำระ]</code> หรือ{" "}
                <code className="px-1 rounded bg-[var(--card)] text-emerald-600">[ค่าปรับ]</code> ระบบจะใส่ค่าจากแท็บ &quot;รอบบิล &amp; ค่าปรับ&quot; ให้อัตโนมัติ
              </div>
              <div>
                ตอนนี้แสดงเป็น:{" "}
                <span className="text-[var(--foreground)]">
                  {fillContractTerms(formData.contractTerms, formData.billDueDay, formData.lateFeePerDay)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Tab 7: Signature */}
        {activeTab === "signature" && (
          <div className="space-y-4 max-w-2xl">
            <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2 flex items-center justify-between">
              <span>ลายเซ็นและตราประทับอิเล็กทรอนิกส์</span>
              <span className="text-[11px] font-normal text-[var(--muted)]">ใช้ประทับบนสัญญาเช่าและใบเสร็จรับเงินอัตโนมัติ</span>
            </h3>

            {/* Hidden Native File Inputs */}
            <input
              ref={signatureInputRef}
              type="file"
              accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
              onChange={handleSignatureUpload}
              className="hidden"
            />
            <input
              ref={stampInputRef}
              type="file"
              accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
              onChange={handleStampUpload}
              className="hidden"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Signature Upload Card */}
              <div className="p-5 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--card)] text-center space-y-3 transition hover:border-emerald-500/50">
                <div className="text-xs font-bold text-[var(--foreground)]">ลายเซ็นผู้มีอำนาจ / เจ้าของหอพัก</div>
                <div className="text-[10px] text-[var(--muted)]">แนะนำไฟล์ PNG พื้นหลังโปร่งใส (ขนาดไม่เกิน 2MB)</div>

                {formData.signatureUrl ? (
                  <div className="space-y-2">
                    <div className="h-28 flex items-center justify-center p-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-[var(--border)]">
                      <img
                        src={formData.signatureUrl}
                        alt="ลายเซ็นผู้มีอำนาจ"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => signatureInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-[var(--subtle)] hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold text-[var(--foreground)] transition cursor-pointer"
                      >
                        เปลี่ยนรูป
                      </button>
                      <button
                        type="button"
                        onClick={() => setSignPadOpen(true)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-semibold transition cursor-pointer"
                      >
                        ✍️ เซ็นใหม่
                      </button>
                      <button
                        type="button"
                        onClick={() => handleChange("signatureUrl", "")}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 text-xs font-semibold transition cursor-pointer"
                      >
                        ลบออก
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={() => signatureInputRef.current?.click()}
                    className="p-4 rounded-xl border border-[var(--border)] bg-[var(--subtle)] hover:bg-emerald-500/5 hover:border-emerald-500/40 transition cursor-pointer space-y-2"
                  >
                    <Upload className="w-6 h-6 mx-auto text-emerald-600 dark:text-emerald-400" />
                    <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      คลิกเพื่อเลือกไฟล์ลายเซ็น
                    </div>
                    <div className="text-[10px] text-[var(--muted)]">รองรับ PNG, JPG, WebP</div>
                  </div>
                )}
                {!formData.signatureUrl && (
                  <button
                    type="button"
                    onClick={() => setSignPadOpen(true)}
                    className="w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                  >
                    ✍️ หรือเซ็นบนหน้าจอเลย
                  </button>
                )}
              </div>
              <SignaturePadModal
                open={signPadOpen}
                title="ลายเซ็นผู้มีอำนาจ / เจ้าของหอพัก"
                onClose={() => setSignPadOpen(false)}
                onSave={(dataUrl) => {
                  handleChange("signatureUrl", dataUrl);
                  setSignPadOpen(false);
                  globalPopup.info("ได้ลายเซ็นแล้ว", 'กด "บันทึกการตั้งค่า" ด้านล่างเพื่อเก็บลายเซ็นนี้ไว้ใช้บนสัญญาและใบเสร็จ');
                }}
              />

              {/* Stamp Upload Card */}
              <div className="p-5 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--card)] text-center space-y-3 transition hover:border-emerald-500/50">
                <div className="text-xs font-bold text-[var(--foreground)]">ตราประทับหอพัก (Stamp / Seal)</div>
                <div className="text-[10px] text-[var(--muted)]">แนะนำไฟล์ PNG พื้นหลังโปร่งใส สำหรับประทับคู่กับสัญญา</div>

                {formData.stampUrl ? (
                  <div className="space-y-2">
                    <div className="h-28 flex items-center justify-center p-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-[var(--border)]">
                      <img
                        src={formData.stampUrl}
                        alt="ตราประทับหอพัก"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => stampInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-[var(--subtle)] hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold text-[var(--foreground)] transition cursor-pointer"
                      >
                        เปลี่ยนรูป
                      </button>
                      <button
                        type="button"
                        onClick={() => handleChange("stampUrl", "")}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 text-xs font-semibold transition cursor-pointer"
                      >
                        ลบออก
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={() => stampInputRef.current?.click()}
                    className="p-4 rounded-xl border border-[var(--border)] bg-[var(--subtle)] hover:bg-emerald-500/5 hover:border-emerald-500/40 transition cursor-pointer space-y-2"
                  >
                    <Upload className="w-6 h-6 mx-auto text-emerald-600 dark:text-emerald-400" />
                    <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      คลิกเพื่อเลือกไฟล์ตราประทับ
                    </div>
                    <div className="text-[10px] text-[var(--muted)]">รองรับ PNG, JPG, WebP</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Tab 8: Notifications */}
        {activeTab === "notifications" && (
          (() => {
            const ns: NotificationSettings = { ...DEFAULT_NOTIFICATION_SETTINGS, ...(formData.notificationSettings || {}) };
            const setNs = (patch: Partial<NotificationSettings>) =>
              handleChange("notificationSettings", { ...ns, ...patch });
            const dueDay = Number(formData.billDueDay) || 5;
            const beforeOptions = [7, 5, 3, 2, 1, 0];
            const sortedBefore = [...ns.remindBeforeDays].sort((a, b) => b - a);
            const toggleBeforeDay = (d: number) =>
              setNs({
                remindBeforeDays: ns.remindBeforeDays.includes(d)
                  ? ns.remindBeforeDays.filter((x) => x !== d)
                  : [...ns.remindBeforeDays, d],
              });
            const dayLabel = (offset: number) => {
              // ตัวอย่างวันที่จริง: นับจากวันครบกำหนด (วันที่ dueDay ของเดือนถัดไปหลังออกบิล)
              const d = new Date(2026, 0, dueDay + offset);
              return `${d.getDate()} ${d.toLocaleDateString("th-TH", { month: "short" })}`;
            };
            const rowCls = "p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs space-y-2";
            const numCls = "w-16 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] text-xs text-center";
            const lateFee = Number(formData.lateFeePerDay) || 0;
            return (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">
                    ระบบแจ้งเตือนอัตโนมัติ (Automated LINE Alerts)
                  </h3>
                  <p className="text-[11px] text-[var(--muted)]">
                    นับวันจาก <b>วันครบกำหนดชำระ</b> ของแต่ละบิล (ตอนนี้ตั้งไว้วันที่ {dueDay} ของเดือนถัดไป — แก้ได้ที่แท็บ &quot;รอบบิล &amp; ค่าปรับ&quot;)
                    บิลที่จ่ายแล้ว / ขอค้างชำระ / ยกยอดไปแล้ว จะหยุดเตือนเอง
                  </p>

                  <label className={`${rowCls} flex items-center gap-3 cursor-pointer`}>
                    <input type="checkbox" checked={ns.sendNewBill} onChange={(e) => setNs({ sendNewBill: e.target.checked })} className="rounded text-emerald-600" />
                    <span className="text-[var(--foreground)] font-medium">ส่งบิลเข้า LINE ทันทีที่ออกบิล</span>
                  </label>

                  <div className={rowCls}>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input type="checkbox" checked={ns.remindBeforeEnabled} onChange={(e) => setNs({ remindBeforeEnabled: e.target.checked })} className="rounded text-emerald-600" />
                      <span className="text-[var(--foreground)] font-medium">เตือนก่อนครบกำหนดชำระ</span>
                    </label>
                    {ns.remindBeforeEnabled && (
                      <div className="flex flex-wrap gap-1.5 pl-7">
                        {beforeOptions.map((d) => {
                          const on = ns.remindBeforeDays.includes(d);
                          return (
                            <button
                              key={d}
                              type="button"
                              onClick={() => toggleBeforeDay(d)}
                              className={`px-2.5 py-1 rounded-lg border font-semibold transition cursor-pointer ${
                                on
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-[var(--card)] text-[var(--muted)] border-[var(--border)] hover:border-emerald-500"
                              }`}
                            >
                              {d === 0 ? "วันครบกำหนด" : `ก่อน ${d} วัน`}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className={rowCls}>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input type="checkbox" checked={ns.remindOverdueEnabled} onChange={(e) => setNs({ remindOverdueEnabled: e.target.checked })} className="rounded text-emerald-600" />
                      <span className="text-[var(--foreground)] font-medium">เตือนหลังเลยกำหนดชำระ (แจ้งค่าปรับสะสม)</span>
                    </label>
                    {ns.remindOverdueEnabled && (
                      <div className="flex flex-wrap items-center gap-2 pl-7 text-[var(--foreground)]">
                        <span>เตือนซ้ำทุก</span>
                        <input type="number" min={1} max={30} value={ns.remindOverdueEveryDays}
                          onChange={(e) => setNs({ remindOverdueEveryDays: Math.max(1, Number(e.target.value) || 1) })} className={numCls} />
                        <span>วัน ไม่เกิน</span>
                        <input type="number" min={1} max={10} value={ns.remindOverdueMaxTimes}
                          onChange={(e) => setNs({ remindOverdueMaxTimes: Math.max(1, Number(e.target.value) || 1) })} className={numCls} />
                        <span>ครั้ง</span>
                      </div>
                    )}
                  </div>

                  <div className={`${rowCls} flex items-center gap-3`}>
                    <span className="text-[var(--foreground)] font-medium">เวลาส่งแจ้งเตือน</span>
                    <input type="time" value={ns.sendTime} onChange={(e) => setNs({ sendTime: e.target.value || "09:00" })}
                      className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] text-xs" />
                  </div>

                  {/* (เอาช่อง "แจ้งความคืบหน้างานซ่อม" ออก 2026-12-22 — ผู้ใช้ขอ · ค่านี้ไม่มีโค้ดส่วนไหนอ่านไปใช้) */}

                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300">
                    กด &quot;บันทึกการตั้งค่า&quot; ก่อน ระบบจะเริ่มส่งเตือนตามค่าที่บันทึก (สาขาที่ยังไม่เคยบันทึกหน้านี้จะไม่ถูกส่งเตือน)
                  </div>
                </div>

                {/* ตัวอย่างกำหนดการแจ้งเตือน + ข้อความ */}
                <div className="space-y-3">
                  {/* เตือนบันทึกบิลค่าน้ำ-ไฟของหอ (ในเว็บเท่านั้น ไม่ส่ง LINE — 2026-12-23) */}
                  <label className={`${rowCls} flex items-start gap-2.5 cursor-pointer`}>
                    <input
                      type="checkbox"
                      checked={ns.utilityBillReminder !== false}
                      onChange={(e) => setNs({ utilityBillReminder: e.target.checked })}
                      className="mt-0.5 w-4 h-4 accent-emerald-600 cursor-pointer"
                    />
                    <span className="space-y-0.5">
                      <span className="block font-semibold text-[var(--foreground)]">เตือนให้บันทึกบิลค่าไฟ / ค่าน้ำที่หอจ่าย ทุกเดือน</span>
                      <span className="block text-[11px] text-[var(--muted)] leading-snug">
                        แจ้งในกระดิ่ง + เมนูบัญชีรายรับ-รายจ่าย ถ้าเดือนนี้ยังไม่ได้กรอก · เริ่มเตือนตามวันที่เคยจ่าย (ยังไม่มีประวัติ = วันที่ 20) · แจ้งในเว็บเท่านั้น ไม่ส่ง LINE · ปิดได้ถ้าหอไม่ได้จ่ายค่าน้ำ-ไฟเอง
                      </span>
                    </span>
                  </label>
                  <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">
                    ตัวอย่าง: บิลครบกำหนดวันที่ {dueDay}
                  </h3>
                  <ul className="text-xs space-y-1.5 text-[var(--foreground)]">
                    {ns.sendNewBill && <li>📄 วันออกบิล — ส่งบิล + QR พร้อมเพย์</li>}
                    {ns.remindBeforeEnabled &&
                      sortedBefore.map((d) => (
                        <li key={`b${d}`}>
                          🔔 {dayLabel(-d)} เวลา {ns.sendTime} — {d === 0 ? "วันนี้ครบกำหนดชำระ" : `อีก ${d} วันครบกำหนดชำระ`}
                        </li>
                      ))}
                    {ns.remindOverdueEnabled &&
                      Array.from({ length: ns.remindOverdueMaxTimes }, (_, i) => (i + 1) * ns.remindOverdueEveryDays).map((late) => (
                        <li key={`o${late}`} className="text-rose-600 dark:text-rose-400">
                          ⚠️ {dayLabel(late)} เวลา {ns.sendTime} — เลยกำหนด {late} วัน{lateFee > 0 ? ` (ค่าปรับสะสม ฿${(late * lateFee).toLocaleString()})` : ""}
                        </li>
                      ))}
                    {!ns.sendNewBill && !ns.remindBeforeEnabled && !ns.remindOverdueEnabled && (
                      <li className="text-[var(--muted)]">ปิดการแจ้งเตือนเรื่องบิลทั้งหมด</li>
                    )}
                  </ul>
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--subtle)] p-3 max-w-xs">
                    <div className="text-[10px] text-[var(--muted)] mb-1">ตัวอย่างข้อความใน LINE</div>
                    <div className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-3 text-xs space-y-1">
                      <div className="font-bold text-[var(--foreground)]">🔔 แจ้งเตือนค่าเช่า {formData.branchName || "หอพัก"}</div>
                      <div className="text-[var(--foreground)]">ห้อง A1 ยอดชำระ ฿3,500</div>
                      <div className="text-[var(--foreground)]">
                        ครบกำหนด {dayLabel(0)}
                        {ns.remindBeforeEnabled && sortedBefore.length > 0 && sortedBefore[0] > 0 ? ` (อีก ${sortedBefore[0]} วัน)` : ""}
                      </div>
                      <div className="mt-2 text-center bg-emerald-600 text-white rounded-lg py-1 font-semibold">ชำระด้วย QR พร้อมเพย์</div>
                    </div>
                  </div>
                  <LineRemindersPanel propertyId={propertyId} rooms={rooms} />
                </div>
              </div>
            );
          })()
        )}

        {/* Tab 9: Permissions */}
        {activeTab === "permissions" && <StaffManager isOwner={isOwner} />}


        {stepErrorTab === activeTab && stepErrors(activeTab).length > 0 && (
          <div className="mt-6 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400">
            ยังกรอกไม่ครบ: {stepErrors(activeTab).join(" · ")}
          </div>
        )}
        <div className="mt-8 border-t border-[var(--border)] pt-5 flex flex-wrap items-center justify-between gap-3">
          {stepIdx !== -1 ? (
            <div className="flex items-center gap-2">
              {stepIdx > 0 && (
                <button
                  type="button"
                  onClick={handlePrevStep}
                  className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--subtle)] transition cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  ย้อนกลับ
                </button>
              )}
              <button
                type="button"
                onClick={handleNextStep}
                className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-semibold hover:bg-emerald-500/20 transition cursor-pointer"
              >
                ถัดไป
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="text-[11px] text-[var(--muted)]">
                ขั้นตอน {stepIdx + 1}/{SETUP_STEPS.length}
              </span>
            </div>
          ) : (
            <span />
          )}
        <button type="button"
          onClick={handleSave}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-semibold shadow-md shadow-emerald-500/20 transition cursor-pointer text-xs"
        >
          {isSaved ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>บันทึกสำเร็จแล้ว</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>บันทึกการตั้งค่า</span>
            </>
          )}
        </button>
        </div>
      </div>
      {/* Modal: เพิ่ม / แก้ไขประเภทห้องพัก */}
      {isRoomTypeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-[var(--card)] w-full max-w-md rounded-2xl border border-[var(--border)] shadow-2xl p-6 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
                  <BedDouble className="w-4 h-4" />
                </div>
                <h4 className="text-sm font-bold text-[var(--foreground)]">
                  {editingRoomTypeId ? "แก้ไขประเภทห้องพัก" : "เพิ่มประเภทห้องพักใหม่"}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsRoomTypeModalOpen(false)}
                className="p-1 rounded-lg text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--subtle)] transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRoomType} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                  ชื่อประเภทห้องพัก *
                </label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ห้องแอร์ (มาตรฐาน), ห้องพัดลมริมสวน"
                  value={roomTypeForm.name}
                  onChange={(e) => setRoomTypeForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* ซ่อนราคาของแบบที่สาขาไม่ได้ใช้ (ประเภทการเช่า — ผู้ใช้แจ้ง 2026-12-04) */}
              <div className={hasMonthly(formData.rentalMode) && hasDaily(formData.rentalMode) ? "grid grid-cols-2 gap-3" : "grid grid-cols-1 gap-3"}>
                {hasMonthly(formData.rentalMode) && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                    ค่าเช่ารายเดือน (บาท) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={roomTypeForm.monthlyRate}
                    onChange={(e) =>
                      setRoomTypeForm((prev) => ({ ...prev, monthlyRate: Number(e.target.value) }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs font-extrabold text-emerald-600 dark:text-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                )}

                {hasDaily(formData.rentalMode) && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                    ค่าเช่ารายวัน (บาท) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={roomTypeForm.dailyRate}
                    onChange={(e) =>
                      setRoomTypeForm((prev) => ({ ...prev, dailyRate: Number(e.target.value) }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs font-extrabold text-teal-600 dark:text-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                )}
              </div>

              {/* รายวัน: ค่าจอง + มัดจำคีย์การ์ด (ผู้ใช้ขอ 2026-12-04) → ค่าเริ่มต้นตอนจอง / เช็คอิน */}
              {hasDaily(formData.rentalMode) && (
              <div className="rounded-xl border border-teal-500/30 bg-teal-500/5 p-3 space-y-2">
                <div className="text-[11px] font-bold text-teal-700 dark:text-teal-400">ห้องรายวัน</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">ค่าจองห้อง (บาท)</label>
                    <input
                      type="number"
                      min="0"
                      value={roomTypeForm.dailyBookingFee}
                      onChange={(e) => setRoomTypeForm((prev) => ({ ...prev, dailyBookingFee: Number(e.target.value) }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs font-extrabold focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <p className="text-[10px] text-[var(--muted)] mt-1">เก็บตอนจอง · หักจากค่าห้อง</p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">มัดจำคีย์การ์ด / กุญแจ (บาท)</label>
                    <input
                      type="number"
                      min="0"
                      value={roomTypeForm.dailyKeyDeposit}
                      onChange={(e) => setRoomTypeForm((prev) => ({ ...prev, dailyKeyDeposit: Number(e.target.value) }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs font-extrabold focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <p className="text-[10px] text-[var(--muted)] mt-1">เก็บตอนเช็คอิน · คืนตอนเช็คเอาท์</p>
                  </div>
                </div>
              </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                  สิ่งอำนวยความสะดวก & รายละเอียดห้อง
                </label>
                <textarea
                  rows={2}
                  placeholder="เช่น แอร์, เตียง 5 ฟุต, ตู้เสื้อผ้า, เครื่องทำน้ำอุ่น, ระเบียง"
                  value={roomTypeForm.description}
                  onChange={(e) =>
                    setRoomTypeForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <label className="flex items-center gap-2 p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={roomTypeForm.isDefault}
                  onChange={(e) =>
                    setRoomTypeForm((prev) => ({ ...prev, isDefault: e.target.checked }))
                  }
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <span className="text-xs font-medium text-[var(--foreground)]">
                  ตั้งเป็นประเภทห้องเริ่มต้น (Default เมื่อสร้างห้องใหม่)
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setIsRoomTypeModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--subtle)] hover:bg-[var(--border)] text-xs font-medium text-[var(--muted)] hover:text-[var(--foreground)] transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-md shadow-emerald-500/20 transition cursor-pointer"
                >
                  บันทึกประเภทห้อง
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
