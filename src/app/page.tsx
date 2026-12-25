"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { FloatingAlert } from "@/components/ui/floating-alert";
import { requestContractAddenda } from "@/lib/payment-slips-client";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { OverviewMetrics } from "@/components/dashboard/overview-metrics";
import { TodoToday } from "@/components/dashboard/todo-today";
import { RoomMatrix } from "@/components/dashboard/room-matrix";
import { ExecutiveDashboard } from "@/components/dashboard/executive-dashboard";
import { BranchSelectorView, BranchItem } from "@/components/branch/branch-selector-view";
import { RoomDetailModal } from "@/components/dashboard/room-detail-modal";
import { QuickMeterModal } from "@/components/meter/quick-meter-modal";
import { MeterSpreadsheetView } from "@/components/meters/meter-spreadsheet-view";
import { InvoicePreviewModal } from "@/components/invoice/invoice-preview-modal";
import { ReceiptPreviewModal } from "@/components/invoice/receipt-preview-modal";
import { InvoicesBillingView } from "@/components/invoices/invoices-billing-view";
import { SlipVerificationView } from "@/components/invoices/slip-verification-view";
import { ReceiptsListView } from "@/components/invoices/receipts-list-view";
import { SuperAdminModal } from "@/components/admin/super-admin-modal";
import { ContractManagementView } from "@/components/contracts/contract-management-view";
import { RepairsManagementView } from "@/components/repairs/repairs-management-view";
import { AccountingExportView } from "@/components/accounting/accounting-export-view";
import { BranchSettingsView } from "@/components/settings/branch-settings-view";
import { BroadcastLineView } from "@/components/broadcast/broadcast-line-view";
import { CheckoutManagementView, CheckoutExecutionData } from "@/components/checkout/checkout-management-view";
import { CleaningBoardView } from "@/components/cleaning/cleaning-board-view";
import { DailyCalendarView } from "@/components/daily/daily-calendar-view";
import { AddTenantModal } from "@/components/tenants/add-tenant-modal";
import { TenantRegistrationView } from "@/components/tenants/tenant-registration-view";
import { TenantsListView } from "@/components/tenants/tenants-list-view";
import { AddRoomModal } from "@/components/rooms/add-room-modal";
import { DailyCheckoutModal, dailyCheckoutAmounts } from "@/components/dashboard/daily-checkout-modal";
import { DailyCheckInModal, DailyPayMethod, PayMethodPicker, dailyRoomAmounts } from "@/components/dashboard/daily-checkin-modal";
import { DatabaseInspectorModal } from "@/components/admin/database-inspector-modal";
import { ConfirmModal, ConfirmVariant, ConfirmIconType } from "@/components/ui/confirm-modal";
import { meterDecreaseMessage } from "@/lib/meter-check";
import { prepaidCharges, recurringItem } from "@/lib/first-month-rent";
import { invoiceDateKey, invoiceMonth, thaiDate } from "@/lib/invoice-dates";
import { INVOICE_SAVE_PROBLEM_EVENT } from "@/lib/supabase-relational";
import { DatabaseService } from "@/lib/database.service";
import {
  addDays,
  checkInProblem,
  currentBooking,
  overlappingBooking,
  roomBookingProblem,
  roomsWithBookings,
  upcomingBookings,
} from "@/lib/daily-availability";
import { globalPopup } from "@/lib/popup-context";
import {
  isValidThaiIdCard,
  formatThaiIdCard,
  isValidThaiPhone,
  formatThaiPhone,
} from "@/lib/validators";
import { useAuth } from "@/lib/auth-context";
import { FINANCE_TABS, isFinanceHidden } from "@/lib/dev-privacy";
import { firstIncompleteStep } from "@/lib/branch-setup";
import { staffCanOpenTab } from "@/lib/staff";
import { setAuditPage } from "@/lib/audit-pages";
import { accountAuthHeader } from "@/lib/account-auth";
import { rentalHiddenTabs, hasDaily, hasMonthly, roomAllowsDaily, roomAllowsMonthly } from "@/lib/rental-mode";
import { activeContractForRoom, orphanedOccupant, type OrphanedOccupant } from "@/lib/room-occupancy";
import { bestPlan, branchLimitOf, trialInfo } from "@/lib/plan-rules";
import { BillingView } from "@/components/billing/billing-view";
import { isInvoiceSeries } from "@/lib/invoice-number";
import { LoginView } from "@/components/auth/login-view";
import { PakdeeLogo } from "@/components/ui/pakdee-logo";
import {
  initialProperty,
  initialRooms,
  initialRepairs,
  initialContracts,
  initialExpenses,
  initialBranchSettings,
} from "@/lib/defaults";
import {
  Room,
  RoomStatus,
  PlanType,
  Invoice,
  InvoiceItem,
  Tenant,
  Property,
  DailyBooking,
  RepairItem,
  ContractItem,
  ExpenseItem,
  BranchSettingsDetail,
  BroadcastItem,
  defaultRoomTypes,
  tenantTypeOf,
} from "@/types/dormitory";
import { branchIdFromPath, stripBranchFromPath, withBranchPath } from "@/lib/branch-url";
import {
  UtilityBillCategory,
  skipUtilityReminderThisMonth,
  snoozeUtilityReminder,
  utilityBillReminders,
} from "@/lib/utility-bill-reminder";
import { formatCurrency, formatDateThai, formatMonthThai, cn } from "@/lib/utils";
import {
  RotateCcw,
  Calendar,
  Users,
  FileSignature,
  Receipt,
  Sparkles,
  Zap,
  CheckCircle2,
  AlertCircle,
  Plus,
  Save,
  Send,
  Printer,
  CreditCard,
  Building,
  Phone,
  QrCode,
  Search,
  Check,
  FileText,
  Wrench,
  DoorOpen,
  ArrowRight,
  TrendingUp,
  ShieldCheck,
  Clock,
  Eye,
  ChevronRight,
} from "lucide-react";

export default function HomePage() {
  const { currentUser, isAuthenticated, isLoading: isAuthLoading, logout } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>("room-grid");
  const [currentBuilding, setCurrentBuilding] = useState<string>("bldg-a");
  const [property, setProperty] = useState<Property>(initialProperty);
  /** สาขาที่ใช้สร้าง URL (/P0001/rooms) — ตั้งเมื่อโหลดข้อมูลสาขาเสร็จ / สลับสาขา (2026-12-23) */
  const activeBranchIdRef = useRef<string | null>(null);
  const [savedRooms, setRooms] = useState<Room[]>(initialRooms);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [contracts, setContracts] = useState<ContractItem[]>(initialContracts);
  const [repairs, setRepairs] = useState<RepairItem[]>(initialRepairs);
  const [expenses, setExpenses] = useState<ExpenseItem[]>(initialExpenses);
  const [branchSettings, setBranchSettings] = useState<BranchSettingsDetail>(initialBranchSettings);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [branchAccessUserId, setBranchAccessUserId] = useState<string | null>(null);
  const [isDbConnected, setIsDbConnected] = useState<boolean>(false);

  // Modals state
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [quickMeterRoomId, setQuickMeterRoomId] = useState<string | undefined>(undefined);
  const [isQuickMeterOpen, setIsQuickMeterOpen] = useState(false);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [isSuperAdminOpen, setIsSuperAdminOpen] = useState(false);
  const [isAddTenantOpen, setIsAddTenantOpen] = useState(false);
  const [isAddRoomOpen, setIsAddRoomOpen] = useState(false);
  const [isDbInspectorOpen, setIsDbInspectorOpen] = useState(false);
  const [isNewBookingOpen, setIsNewBookingOpen] = useState(false);
  const [isLeaseModalOpen, setIsLeaseModalOpen] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<Invoice | null>(null);
  // ใบเสร็จรับเงิน (บิลที่ชำระแล้ว) แยกจากใบแจ้งหนี้
  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);
  // บิลที่กำลังรอเลือกวิธีชำระก่อนยืนยันรับชำระ
  const [payMethodInvoiceId, setPayMethodInvoiceId] = useState<string | null>(null);
  // สัญญาที่จะเปิดดูทันทีเมื่อไปหน้าสัญญาเช่า (จากปุ่ม "ดูสัญญา" ในรายละเอียดผู้เช่า)
  const [contractToOpen, setContractToOpen] = useState<string | null>(null);
  const [selectedLeaseRoom, setSelectedLeaseRoom] = useState<Room | null>(null);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  // First screen on entry/login: Always open Branch Selector Screen
  const [isBranchSelectorOpen, setIsBranchSelectorOpen] = useState<boolean>(true);

  // Daily Bookings interactive state
  const [dailyBookings, setDailyBookings] = useState<DailyBooking[]>([]);
  // สถานะห้องที่ทุกหน้าใช้ = สถานะที่บันทึกไว้ + การจองที่ถึงวันแล้ว (จองล่วงหน้าไม่ล็อกห้อง — 2026-12-24)
  const today = thaiDate();
  const rooms = React.useMemo(() => roomsWithBookings(savedRooms, dailyBookings, today), [savedRooms, dailyBookings, today]);
  /** การจองที่ใช้ห้องอยู่ตอนนี้ ห้องละไม่เกิน 1 รายการ (ผังห้อง / มิเตอร์ / รายละเอียดห้อง) */
  const currentBookings = React.useMemo(
    () => rooms.map((r) => currentBooking(r, dailyBookings, today)).filter((b): b is DailyBooking => Boolean(b)),
    [rooms, dailyBookings, today]
  );
  const savingBookingRef = React.useRef(false);
  const [dailyCheckoutBooking, setDailyCheckoutBooking] = useState<DailyBooking | null>(null);
  // เช็คอินรายวัน = รับค่าห้องที่เหลือ + มัดจำคีย์การ์ด (2026-12-04)
  const [dailyCheckInBooking, setDailyCheckInBooking] = useState<DailyBooking | null>(null);
  const [bookingFeeMethod, setBookingFeeMethod] = useState<DailyPayMethod>("cash");

  // LINE OA Broadcast state
  const [broadcasts, setBroadcasts] = useState<BroadcastItem[]>([]);

  // Toast feedback state
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "info" | "warning" } | null>(null);

  // Invoices Filtering state
  const [invoiceMonthFilter, setInvoiceMonthFilter] = useState<string>("all");
  const [invoiceSearchQuery, setInvoiceSearchQuery] = useState<string>("");

  // Tenant Directory Filter State (User Requirement 3)
  const [tenantFilterTab, setTenantFilterTab] = useState<"all" | "monthly" | "daily">("all");
  const [tenantSearchQuery, setTenantSearchQuery] = useState<string>("");

  // Global Header & Room Matrix Search Query (ค้นหาเลขห้อง และชื่อผู้เข้าพัก)
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>("");

  const showToast = (message: string, type: "success" | "error" | "info" | "warning" = "success") => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);

    // ป๊อปอัปแจ้งเตือนลอยข้างหน้า (Center Floating Modal) เมื่อมี Error หรือ Warning ตาม Requirement 2
    if (type === "warning") {
      globalPopup.show({
        level: "warning",
        title: "ข้อความแจ้งเตือน (กรุณาตรวจสอบข้อมูล)",
        message,
        confirmText: "เข้าใจแล้ว",
        hideCancel: true,
      });
    } else if (type === "error") {
      globalPopup.show({
        level: "error",
        title: "เกิดข้อผิดพลาดในการทำรายการ",
        message,
        confirmText: "ตกลง",
        hideCancel: true,
      });
    }
  };

  // บันทึกบิลลงฐานข้อมูลไม่สำเร็จ / ยอดบิลไม่ตรงกับรายการ → เด้งเตือน (ส่งมาจาก src/lib/supabase-relational.ts)
  useEffect(() => {
    const onInvoiceProblem = (e: Event) => {
      const message = (e as CustomEvent<{ message?: string }>).detail?.message;
      if (message) showToast(message, "warning");
    };
    window.addEventListener(INVOICE_SAVE_PROBLEM_EVENT, onInvoiceProblem);
    return () => window.removeEventListener(INVOICE_SAVE_PROBLEM_EVENT, onInvoiceProblem);
  }, []);

  // Form states
  const [newTenantForm, setNewTenantForm] = useState({
    fullName: "",
    phone: "",
    idCard: "",
    emergencyContact: "",
    lineId: "",
    vehiclePlate: "",
    roomId: "",
  });

  const [newBookingForm, setNewBookingForm] = useState<{
    bookingType: "daily" | "monthly";
    roomNumber: string;
    guestName: string;
    guestPhone: string;
    idCard: string;
    vehiclePlate: string;
    checkInDate: string;
    checkOutDate: string;
    nightlyRate: number | "";
    monthlyRate?: number | "";
    depositAmount: number | "";
    roomDeposit: number | "";
  }>({
    bookingType: "daily",
    roomNumber: "102",
    guestName: "",
    guestPhone: "",
    idCard: "",
    vehiclePlate: "",
    checkInDate: thaiDate(),
    checkOutDate: addDays(thaiDate(), 1),
    nightlyRate: 650,
    monthlyRate: 4000,
    depositAmount: 500,
    roomDeposit: 0,
  });

  const [settingsForm, setSettingsForm] = useState({
    name: "",
    address: "",
    phone: "",
    promptpayNumber: "",
    promptpayName: "",
    electricRate: 8,
    waterRate: 18,
  });

  // Checkout settlement state (รองรับค่าว่าง "" เพื่อให้ลบเลข 0 ได้หมดจดตาม Requirement 3 & 5)
  const [checkoutRoomId, setCheckoutRoomId] = useState<string>("");
  const [checkoutElecPrev, setCheckoutElecPrev] = useState<number | "">(0);
  const [checkoutElecCurr, setCheckoutElecCurr] = useState<number | "">(0);
  const [checkoutWaterPrev, setCheckoutWaterPrev] = useState<number | "">(0);
  const [checkoutWaterCurr, setCheckoutWaterCurr] = useState<number | "">(0);
  const [checkoutCleaningFee, setCheckoutCleaningFee] = useState<number | "">(500);
  const [checkoutDamageFee, setCheckoutDamageFee] = useState<number | "">(0);
  const [checkoutDepositAmount, setCheckoutDepositAmount] = useState<number | "">(8000);
  const [initialAddTenantRoomId, setInitialAddTenantRoomId] = useState<string | undefined>(undefined);
  // ออกจากหน้า "สรุปย้ายออก" แล้ว → กลับมาใหม่ต้องเลือกห้องใหม่ (ผู้ใช้ขอ 2026-12-04)
  const prevTabRef = useRef<string>("");
  // เปิดใบแจ้งหนี้/ใบเสร็จจากหน้าต่างห้อง → ปิดแล้วกลับมาหน้าต่างห้องเดิม (ผู้ใช้ขอ 2026-12-04)
  const returnToRoomRef = useRef<Room | null>(null);
  // ดูสัญญาจากหน้าต่างห้อง: เปิดเป็นหน้าต่างทับ ไม่ย้ายไปหน้าสัญญา (ผู้ใช้ขอ 2026-12-04)
  const [roomContractPreviewId, setRoomContractPreviewId] = useState<string | null>(null);
  const reopenRoomAfterDoc = () => {
    const r = returnToRoomRef.current;
    returnToRoomRef.current = null;
    if (r) setSelectedRoom(rooms.find((x) => x.id === r.id) || r);
  };
  useEffect(() => {
    if (prevTabRef.current === "checkout" && currentTab !== "checkout") {
      setCheckoutRoomId("");
      setCheckoutElecPrev(0);
      setCheckoutElecCurr(0);
      setCheckoutWaterPrev(0);
      setCheckoutWaterCurr(0);
      setCheckoutCleaningFee(500);
      setCheckoutDamageFee(0);
      setCheckoutDepositAmount(8000);
    }
    prevTabRef.current = currentTab;
  }, [currentTab]);

  // Global Styled Confirmation Modal State (No native popups)
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmText?: string;
    cancelText?: string;
    hideCancel?: boolean;
    variant?: ConfirmVariant;
    iconType?: ConfirmIconType;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    description: "",
    onConfirm: () => {},
  });

  // Collapsible Sidebar State with localStorage persistence
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("pakdee_sidebar_collapsed") === "true";
    }
    return false;
  });

  const handleToggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("pakdee_sidebar_collapsed", String(next));
      }
      return next;
    });
  };

  // Auto-collapse sidebar on mobile screens on initial mount
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1280) {
      setIsSidebarCollapsed(true);
    }
  }, []);

  const handleLogoutPrompt = () => {
    setConfirmDialog({
      isOpen: true,
      title: "ยืนยันการออกจากระบบ",
      description: "คุณต้องการออกจากระบบ PAKDEE หรือไม่? เซสชันการทำงานปัจจุบันของคุณจะถูกปิดลงอย่างปลอดภัย",
      confirmText: "ออกจากระบบ",
      cancelText: "ยกเลิก",
      variant: "danger",
      iconType: "logout",
      onConfirm: () => {
        logout();
        if (typeof window !== "undefined") {
          window.location.href = "/login";
        }
        showToast("ออกจากระบบเรียบร้อยแล้ว", "info");
      },
    });
  };

  // 1. Fetch all data from database with multi-branch isolation
  const loadData = useCallback(async (targetPropertyId?: string) => {
    setIsLoading(true);
    function withTimeout<T>(p: Promise<T>, ms = 6000): Promise<T | null> {
      return Promise.race([
        p,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
      ]);
    }

    try {
      // Synchronize with Host Machine Database (/api/db) on user's computer
      await DatabaseService.init();

      const accessibleBranches = await DatabaseService.getAllProperties();
      setBranches(accessibleBranches);
      // สาขาใน URL (/P0001/rooms) มาก่อนสาขาที่จำไว้ในเบราว์เซอร์ → รีเฟรช/เปิดหลายแท็บคนละสาขาได้ (2026-12-23)
      const urlBranchId = typeof window !== "undefined" ? branchIdFromPath(window.location.pathname) : null;
      const activeId =
        typeof targetPropertyId === "string" && targetPropertyId
          ? targetPropertyId
          : urlBranchId || DatabaseService.getActivePropertyId();
      if (urlBranchId && !targetPropertyId && accessibleBranches.some((branch) => branch.id === urlBranchId)) {
        // แท็บอื่นอาจสลับสาขาที่จำไว้ไปแล้ว — ให้การบันทึกของแท็บนี้ลงสาขาตาม URL
        DatabaseService.setActivePropertyId(urlBranchId);
      }
      if (urlBranchId && !targetPropertyId && !accessibleBranches.some((branch) => branch.id === urlBranchId)) {
        showToast(`ไม่พบสาขา ${urlBranchId} ในบัญชีนี้ หรือไม่มีสิทธิ์เข้าถึง — กรุณาเลือกสาขา`, "error");
      }
      if (!accessibleBranches.some((branch) => branch.id === activeId)) {
        setRooms([]);
        setTenants([]);
        setInvoices([]);
        setBroadcasts([]);
        setBranchAccessUserId(currentUser?.id || null);
        setCurrentTab("branches");
        setIsBranchSelectorOpen(true);
        return;
      }
      setBranchAccessUserId(currentUser?.id || null);
      const [
        propData,
        roomsData,
        invsData,
        tenantsData,
        allProps,
        contractsData,
        repairsData,
        expensesData,
        branchSettingsData,
        dailyBookingsData,
        broadcastsData,
      ] = await Promise.all([
        withTimeout(DatabaseService.getProperty(activeId)),
        withTimeout(DatabaseService.getRooms(activeId)),
        withTimeout(DatabaseService.getInvoices(activeId)),
        withTimeout(DatabaseService.getTenants(activeId)),
        withTimeout(DatabaseService.getAllProperties()),
        withTimeout(DatabaseService.getContracts(activeId)),
        withTimeout(DatabaseService.getRepairs(activeId)),
        withTimeout(DatabaseService.getExpenses(activeId)),
        withTimeout(DatabaseService.getBranchSettings(null, activeId)),
        withTimeout(DatabaseService.getDailyBookings(activeId)),
        withTimeout(DatabaseService.getBroadcasts(activeId)),
      ]);

      if (allProps) {
        setBranches(allProps);
      }
      if (dailyBookingsData) {
        // Coherence: รับประกันว่าห้องที่มีสถานะ "daily" ในผังห้องจะต้องมีรายการจองในปฏิทินเสมอ
        const dailyRooms = (roomsData || []).filter((r) => r.status === "daily");
        let synchronizedBookings = [...dailyBookingsData];
        dailyRooms.forEach((dr) => {
          const found = synchronizedBookings.some((b) => b.roomNumber === dr.roomNumber);
          if (!found) {
            const todayStr = thaiDate();
            const tomorrowStr = addDays(todayStr, 1);
            const autoBooking: DailyBooking = {
              id: `b-auto-${dr.roomNumber}-${Date.now()}`,
              propertyId: activeId,
              roomNumber: dr.roomNumber,
              guestName: dr.currentTenant?.fullName || "ผู้เข้าพักรายวัน",
              guestPhone: dr.currentTenant?.phone || "-",
              checkInDate: todayStr,
              checkInTime: "14:00",
              checkOutDate: tomorrowStr,
              checkOutTime: "12:00",
              nights: 1,
              dailyRate: dr.dailyRate || 0,
              totalRoomPrice: dr.dailyRate || 0,
              keyDeposit: 500,
              status: "checked_in",
            };
            synchronizedBookings = [autoBooking, ...synchronizedBookings];
            DatabaseService.addDailyBooking(autoBooking, activeId);
          }
        });
        setDailyBookings(synchronizedBookings);
      }
      if (broadcastsData) {
        setBroadcasts(broadcastsData);
      }

      if (propData) {
        const targetName = branchSettingsData?.branchName || propData.name;
        setProperty({
          ...propData,
          name: targetName,
        });
        setSettingsForm({
          name: targetName,
          address: branchSettingsData?.address || propData.address,
          phone: branchSettingsData?.phone || propData.phone,
          promptpayNumber: branchSettingsData?.promptpayNumber || propData.promptpayNumber,
          promptpayName: branchSettingsData?.promptpayName || propData.promptpayName,
          electricRate: branchSettingsData?.electricRate !== undefined ? Number(branchSettingsData.electricRate) : propData.electricRate,
          waterRate: branchSettingsData?.waterRate !== undefined ? Number(branchSettingsData.waterRate) : propData.waterRate,
        });
        setIsDbConnected(true);

        if (branchSettingsData) {
          const freshElectric = branchSettingsData.electricRate !== undefined ? Number(branchSettingsData.electricRate) : propData.electricRate;
          const freshWater = branchSettingsData.waterRate !== undefined ? Number(branchSettingsData.waterRate) : propData.waterRate;

          setBranchSettings({
            ...branchSettingsData,
            branchName: targetName,
            address: branchSettingsData.address || propData.address,
            phone: branchSettingsData.phone || propData.phone,
            promptpayNumber: branchSettingsData.promptpayNumber || propData.promptpayNumber,
            promptpayName: branchSettingsData.promptpayName || propData.promptpayName,
            electricRate: freshElectric,
            waterRate: freshWater,
          });

          setProperty((prev) => ({
            ...prev,
            id: propData.id,
            name: targetName,
            electricRate: freshElectric,
            waterRate: freshWater,
            promptpayNumber: branchSettingsData.promptpayNumber || prev.promptpayNumber,
            promptpayName: branchSettingsData.promptpayName || prev.promptpayName,
          }));
        }
      } else if (branchSettingsData) {
        setBranchSettings(branchSettingsData);
      }

      if (roomsData) {
        // Coherence: Reconcile room overdue status with real invoice payment status
        let finalRooms = roomsData;
        if (invsData) {
          const unpaidRoomNumbers = new Set(
            invsData.filter((i) => i.status !== "paid" && i.status !== "carried_forward").map((i) => i.roomNumber)
          );

          finalRooms = roomsData.map((room) => {
            const hasUnpaid = unpaidRoomNumbers.has(room.roomNumber);
            // If room was marked overdue, but has NO unpaid invoices in the system (e.g. invoice was paid), restore status to occupied
            if (room.status === "overdue" && !hasUnpaid) {
              const restoredStatus: RoomStatus = room.currentTenant ? "occupied" : "vacant";
              DatabaseService.updateRoomStatus(room.id, restoredStatus);
              return {
                ...room,
                status: restoredStatus,
                lastBillPaid: true,
              };
            }
            return room;
          });
        }

        setRooms(finalRooms);
        // ให้หน้า Checkout เริ่มต้นที่ "-- กรุณาเลือกห้องพักที่ต้องการย้ายออก --" เพื่อให้ผู้ใช้เลือกเองเสมอ
      }

      if (invsData) {
        // Defensive fix: ตรวจสอบและแก้ไขบิลที่มียูนิตไฟ/น้ำเป็น 0 แต่คิดเงิน 100 บาท ให้กลายเป็น 0 บาท
        const sanitizedInvs = invsData.map((inv) => {
          let modified = false;
          const newItems = (inv.items || []).map((item) => {
            const isZeroUnits = item.units === 0 || (item.meterPrev !== undefined && item.meterCurr !== undefined && item.meterPrev === item.meterCurr);
            const isUtility = item.name.includes("ค่าไฟ") || item.name.includes("ค่าน้ำ");
            if (isZeroUnits && isUtility && item.amount > 0) {
              modified = true;
              return { ...item, amount: 0 };
            }
            return item;
          });
          if (modified) {
            const newTotal = newItems.reduce((acc, it) => acc + (it.amount || 0), 0);
            return {
              ...inv,
              items: newItems,
              totalAmount: newTotal,
              remainingAmount: inv.status === "paid" ? 0 : newTotal - (inv.paidAmount || 0),
            };
          }
          return inv;
        });

        setInvoices(sanitizedInvs);
        if (sanitizedInvs.length > 0) {
          setActiveInvoice(sanitizedInvs[0]);
        } else {
          setActiveInvoice(null);
        }
      }

      if (tenantsData) {
        setTenants(tenantsData);
      }

      if (contractsData) {
        setContracts(contractsData);
      }

      if (repairsData) {
        setRepairs(repairsData);
      }

      if (expensesData) {
        setExpenses(expensesData);
      }
    } catch (err) {
      console.error("Error loading Supabase data:", err);
      showToast("เชื่อมต่อ Supabase ไม่สำเร็จ ใช้ข้อมูลแคชชั่วคราว", "error");
    } finally {
      setIsLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (isAuthLoading || !isAuthenticated) return;
    loadData();

    // Reload from Supabase, debounced: one save touches many rows/tables and each
    // fires its own realtime event, so collapse a burst into a single reload.
    let reloadTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleReload = () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = null;
        loadData();
      }, 800);
    };

    // Supabase Live Cloud Realtime listener (changes made on other devices)
    const handleRealtimeUpdate = (e: any) => {
      console.log("[App] Live Realtime DB update received from Supabase:", e?.detail?.table);
      scheduleReload();
    };

    // Fallback when realtime is unavailable: refresh when the user comes back to this tab/window
    const handleVisible = () => {
      if (document.visibilityState === "visible") scheduleReload();
    };

    if (typeof window !== "undefined") {
      window.addEventListener("pakdee_db_updated", handleRealtimeUpdate);
      window.addEventListener("focus", scheduleReload);
      document.addEventListener("visibilitychange", handleVisible);
    }

    return () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      if (typeof window !== "undefined") {
        window.removeEventListener("pakdee_db_updated", handleRealtimeUpdate);
        window.removeEventListener("focus", scheduleReload);
        document.removeEventListener("visibilitychange", handleVisible);
      }
    };
  }, [loadData, currentUser?.id, isAuthLoading, isAuthenticated]);

  // Clean URL Routing & Dynamic Page Title Map (No ?tab= or ?view=)
  // title ใช้ทั้งชื่อบนหัวเว็บและชื่อแท็บเบราว์เซอร์ — เพิ่มหน้าใหม่ต้องเพิ่มที่นี่
  const ROUTE_CONFIG: Record<string, { path: string; title: string }> = {
    login: { path: "/login", title: "เข้าสู่ระบบ" },
    branches: { path: "/branches", title: "เลือกสาขาหอพัก" },
    dashboard: { path: "/dashboard", title: "แดชบอร์ดภาพรวม" },
    "room-grid": { path: "/rooms", title: "ผังสถานะห้องพักเรียลไทม์" },
    daily: { path: "/daily", title: "ปฏิทินจองห้องพักรายวัน" },
    meter: { path: "/meter", title: "ระบบจดมิเตอร์น้ำ-ไฟ" },
    invoices: { path: "/invoices", title: "ระบบใบแจ้งหนี้ & การชำระเงิน" },
    slips: { path: "/slips", title: "ระบบตรวจสลิปโอนเงิน" },
    receipts: { path: "/receipts", title: "ระบบออกใบเสร็จรับเงิน" },
    tenants: { path: "/tenants", title: "ทะเบียนผู้เช่าและเอกสาร" },
    "tenant-new": { path: "/tenants/new", title: "ลงทะเบียนผู้เช่าใหม่และทำสัญญาเช่า" },
    leases: { path: "/contracts", title: "สัญญาเช่าดิจิทัล (เซ็นออนไลน์)" },
    checkout: { path: "/checkout", title: "ระบบสรุปย้ายออก & คืนเงินประกัน" },
    cleaning: { path: "/cleaning", title: "งานแม่บ้านทำความสะอาด" },
    repairs: { path: "/repairs", title: "ระบบแจ้งซ่อมบำรุงห้องพัก" },
    reports: { path: "/reports", title: "บัญชีรายรับ-รายจ่าย & กำไรขาดทุน" },
    broadcast: { path: "/broadcast", title: "บรอดแคสต์ LINE OA & แชร์ QR Code" },
    settings: { path: "/settings", title: "ตั้งค่าหอพัก & LINE OA" },
    billing: { path: "/billing", title: "แพ็กเกจ & การชำระเงิน" },
    // ไม่มี URL ของตัวเอง: /rooms เปิดผังห้อง แล้วถูกพามาหน้านี้เองถ้าสาขาถูกล็อก
    "plan-locked": { path: "/rooms", title: "แพ็กเกจหมดอายุ" },
  };

  const parseRouteFromUrl = useCallback((pathname: string, search: string): { tab: string; isBranches: boolean } => {
    // /P0001/rooms → ตัดรหัสสาขาออกก่อน (รหัสสาขาใช้ใน loadData) · /P0001 เฉยๆ = ผังห้อง
    const hasBranch = Boolean(branchIdFromPath(pathname));
    const clean = stripBranchFromPath(pathname).toLowerCase().replace(/\/$/, "");
    if (hasBranch && !clean) {
      return { tab: "room-grid", isBranches: false };
    }
    if (clean === "/login") {
      return { tab: "login", isBranches: false };
    }
    // /branches หรือ /branches/<รหัสบัญชี>
    if (!clean || clean === "" || clean === "/branches" || clean.startsWith("/branches/")) {
      return { tab: "branches", isBranches: true };
    }
    if (clean === "/rooms" || clean === "/room-grid") {
      return { tab: "room-grid", isBranches: false };
    }
    if (clean === "/contracts" || clean === "/leases") {
      return { tab: "leases", isBranches: false };
    }
    if (clean === "/accounting" || clean === "/reports") {
      return { tab: "reports", isBranches: false };
    }

    for (const [key, conf] of Object.entries(ROUTE_CONFIG)) {
      if (conf.path === clean) {
        return { tab: key, isBranches: key === "branches" };
      }
    }

    // Fallback: support previous query params if accessed via old links
    const params = new URLSearchParams(search);
    const viewParam = params.get("view");
    const tabParam = params.get("tab");
    if (viewParam === "branches" || tabParam === "branches") {
      return { tab: "branches", isBranches: true };
    }
    if (tabParam && ROUTE_CONFIG[tabParam]) {
      return { tab: tabParam, isBranches: false };
    }

    return { tab: "branches", isBranches: true };
  }, []);

  // หน้าเลือกสาขาแสดงรหัสบัญชีใน URL: /branches/<รหัสบัญชี> (เช่น /branches/U0002)
  // เป็นแค่ป้ายบอกว่ากำลังใช้บัญชีไหน — ข้อมูลที่เห็นยังกรองตามบัญชีที่ล็อกอินเสมอ
  // ถ้าพิมพ์รหัสบัญชีอื่นใน URL จะถูกเปลี่ยนกลับเป็นของตัวเอง
  const branchesPath = currentUser?.id ? `/branches/${encodeURIComponent(currentUser.id)}` : "/branches";

  // Navigation & Browser History Synchronization (Clean URLs & Dynamic Page Titles)
  const syncNavigation = useCallback(
    (tab: string, branchesOpen: boolean, push: boolean = true) => {
      setCurrentTab(tab);
      setIsBranchSelectorOpen(branchesOpen);

      if (typeof window !== "undefined") {
        const config = branchesOpen
          ? ROUTE_CONFIG["branches"]
          : ROUTE_CONFIG[tab] || ROUTE_CONFIG["room-grid"];
        const targetPath = branchesOpen
          ? branchesPath
          : withBranchPath(activeBranchIdRef.current, config ? config.path : "/rooms");
        const pageTitle = config
          ? branchesOpen
            ? `${config.title} | พักดี (PAKDEE)`
            : `${config.title} · ${property.name || "พักดี"} | PAKDEE`
          : "พักดี (PAKDEE) - ระบบจัดการหอพัก";

        // Update document title dynamically in browser tab
        document.title = pageTitle;

        // Clean Path without query parameters
        const stateObj = { tab: branchesOpen ? "branches" : tab, isBranchSelectorOpen: branchesOpen };
        if (window.location.pathname !== targetPath || window.location.search) {
          if (push) {
            window.history.pushState(stateObj, "", targetPath);
          } else {
            window.history.replaceState(stateObj, "", targetPath);
          }
        }
      }
    },
    [property.name, branchesPath]
  );

  // dev เข้าบัญชีลูกค้าแทน = ไม่เห็นข้อมูลการเงิน (src/lib/dev-privacy.ts) → ย้ายไปหน้าผังห้อง
  const financeHidden = isFinanceHidden(currentUser);
  /** หน้าแรกที่บัญชีนี้เข้าได้ (ผู้ดูแลที่จำกัดหน้า · dev ไม่เห็นหน้าการเงิน) */
  const staffHomeTab = () => {
    const allowed = currentUser?.allowedTabs;
    const ok = (t: string) => staffCanOpenTab(allowed, t) && !(financeHidden && FINANCE_TABS.includes(t));
    if (ok("room-grid")) return "room-grid";
    return (allowed || []).find(ok) || "room-grid";
  };
  useEffect(() => {
    if (financeHidden && FINANCE_TABS.includes(currentTab)) syncNavigation(staffHomeTab(), false, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [financeHidden, currentTab, syncNavigation]);

  // ---------- แพ็กเกจหมดอายุ / หมดทดลอง = ล็อกทั้งหมด (ผู้ใช้กำหนด 2026-12-03) ----------
  // เจ้าของ → เข้าได้แค่หน้า "แพ็กเกจ & อัปเกรด" · ผู้ดูแล / dev → หน้าแจ้งว่าล็อก · ข้อมูลไม่หาย
  const [planStatus, setPlanStatus] = useState<{
    isOwner: boolean;
    branches: { id: string; name: string; plan: string; expiresAt: string | null; locked: boolean; trial: boolean; graceUntil?: string | null }[];
    /** แพ็กเกจต่อบัญชี (2026-12-04): จำนวนสาขาที่มี / สร้างได้ (null = ไม่จำกัด) */
    account?: { plan: string; branchCount: number; branchLimit: number | null; period?: string | null; expiresAt?: string | null; trialReady?: boolean };
  } | null>(null);
  // โหลดสถานะแพ็กเกจครั้งแรกเสร็จแล้วหรือยัง (สำเร็จหรือไม่ก็ได้) — ยังไม่เสร็จ = ยังไม่บล็อกปุ่มสร้างสาขา (กันปุ่มอัปเกรดแวบ)
  const [planStatusTried, setPlanStatusTried] = useState(false);
  type PlanStatusData = NonNullable<typeof planStatus>;
  // เรียก /api/plan-status · คืนค่าที่ได้ (null = ตรวจไม่ได้) — ใช้ซ้ำตอนกดสร้างสาขา + หลังซื้อแพ็กเกจในหน้าเลือกสาขา
  const loadPlanStatus = useCallback(async (): Promise<PlanStatusData | null> => {
    if (!currentUser?.id) return null;
    try {
      const auth = accountAuthHeader();
      if (!auth.Authorization) return null;
      const res = await fetch("/api/plan-status", { method: "POST", headers: auth, cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!data?.ok) return null;
      return { isOwner: Boolean(data.isOwner), branches: data.branches || [], account: data.account };
    } catch {
      // ตรวจไม่ได้ = ไม่ล็อก
      return null;
    }
  }, [currentUser?.id]);
  const refreshPlanStatus = useCallback(async () => {
    const st = await loadPlanStatus();
    if (st) setPlanStatus(st);
    setPlanStatusTried(true);
    return st;
  }, [loadPlanStatus]);
  useEffect(() => {
    if (!currentUser?.id) return;
    let cancelled = false;
    (async () => {
      const st = await loadPlanStatus();
      if (cancelled) return;
      if (st) setPlanStatus(st);
      setPlanStatusTried(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, property.id, currentTab === "billing", loadPlanStatus]);
  const branchPlan = planStatus?.branches.find((b) => b.id === property.id) || null;
  const planLocked = Boolean(branchPlan?.locked);
  const canBuyPlan = Boolean(planStatus?.isOwner) && !financeHidden;

  // เตือนบันทึกบิลค่าไฟ/ค่าน้ำที่หอจ่าย (ผู้ใช้ขอ 2026-12-23) — ในเว็บเท่านั้น ไม่ส่ง LINE
  // แสดงเฉพาะคนที่เปิดหน้าบัญชีรายรับ-รายจ่ายได้ · ปิดได้ที่ ตั้งค่า → ระบบแจ้งเตือน
  const [utilityPrefsTick, setUtilityPrefsTick] = useState(0);
  const [openExpenseCategory, setOpenExpenseCategory] = useState<ExpenseItem["category"] | null>(null);
  useEffect(() => {
    const bump = () => setUtilityPrefsTick((n) => n + 1);
    window.addEventListener("pakdee_utility_reminder_changed", bump);
    const timer = setInterval(bump, 60 * 60 * 1000); // ข้ามวัน/ข้ามเดือนโดยไม่รีเฟรช
    return () => {
      window.removeEventListener("pakdee_utility_reminder_changed", bump);
      clearInterval(timer);
    };
  }, []);
  const canSeeUtilityReminders =
    isAuthenticated && !financeHidden && staffCanOpenTab(currentUser?.allowedTabs, "reports");
  // ระหว่างโหลดซ้ำ (สลับหน้าต่าง/realtime) ใช้ผลเดิมไว้ ไม่งั้นแถบเตือนหาย-โผล่ = กระพริบ
  const lastUtilityRemindersRef = useRef<{ pid: string; list: ReturnType<typeof utilityBillReminders> }>({ pid: "", list: [] });
  const utilityReminders = React.useMemo(
    () => {
      if (!canSeeUtilityReminders) return [];
      const last = lastUtilityRemindersRef.current;
      if (isLoading) return last.pid === property.id ? last.list : [];
      // สาขาใหม่ที่ยังไม่เปิดใช้จริง (ไม่มีห้อง / ไม่มีผู้เช่า / ไม่เคยออกบิล) ยังไม่ต้องเตือน (ผู้ใช้ขอ 2026-12-23)
      const branchInUse =
        rooms.length > 0 &&
        (rooms.some((r) => r.currentTenant) ||
          invoices.length > 0 ||
          expenses.some((e) => e.category === "electric" || e.category === "water"));
      const list = !branchInUse ? [] : utilityBillReminders(expenses, property.id, {
        enabled: branchSettings.notificationSettings?.utilityBillReminder !== false,
      });
      lastUtilityRemindersRef.current = { pid: property.id, list };
      return list;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canSeeUtilityReminders, isLoading, expenses, rooms, invoices, property.id, branchSettings.notificationSettings?.utilityBillReminder, utilityPrefsTick]
  );
  // แถบเตือนบนทุกหน้า: "ซ่อนวันนี้" แยกต่อสาขา (เก็บในเครื่อง)
  const todayStr = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  const utilityBannerKey = `pakdee_utility_banner_hidden_${property.id}`;
  const [utilityBannerHiddenOn, setUtilityBannerHiddenOn] = useState<string>("");
  useEffect(() => {
    try {
      setUtilityBannerHiddenOn(localStorage.getItem(utilityBannerKey) || "");
    } catch {
      setUtilityBannerHiddenOn("");
    }
  }, [utilityBannerKey]);
  const hideUtilityBannerToday = () => {
    setUtilityBannerHiddenOn(todayStr);
    try {
      localStorage.setItem(utilityBannerKey, todayStr);
    } catch {}
  };
  const handleUtilityAlert = (category: UtilityBillCategory, action: "add" | "snooze" | "skip") => {
    if (action === "snooze") {
      snoozeUtilityReminder(property.id, category);
      showToast("จะเตือนอีกครั้งพรุ่งนี้", "info");
      return;
    }
    if (action === "skip") {
      skipUtilityReminderThisMonth(property.id, category);
      showToast(`ไม่เตือน${category === "electric" ? "ค่าไฟ" : "ค่าน้ำ"}หอพักในเดือนนี้แล้ว`, "info");
      return;
    }
    setOpenExpenseCategory(category);
    handleTabChange("reports");
  };
  // ---------- แพ็กเกจ / ทดลองฟรี ใกล้หมด (ผู้ใช้ขอ 2026-12-22) ----------
  // เหลือ ≤ 7 วัน → แถบเตือนบนทุกหน้า + กระดิ่ง (รอบ 7 / 3 / 1 วัน เหมือนเตือนทาง LINE ใน src/lib/system-line.ts)
  // แพ็กเกจเป็นของบัญชี (ทุกสาขาหมดพร้อมกัน) · ไม่มีวันหมดอายุ = ไม่เตือน
  const PLAN_WARN_DAYS = 7;
  const planExpiry = (() => {
    if (!branchPlan?.expiresAt || planLocked) return null;
    const exp = new Date(branchPlan.expiresAt).getTime();
    if (!Number.isFinite(exp)) return null;
    // รายเดือน / รายปีหมดแล้ว ใช้ต่อได้อีก 7 วันก่อนล็อก (ผู้ใช้กำหนด 2026-12-24)
    if (branchPlan.graceUntil) {
      const lockAt = new Date(branchPlan.graceUntil).getTime();
      const left = Math.max(0, Math.ceil((lockAt - Date.now()) / 86_400_000));
      const thai = (ms: number) => new Date(ms).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
      return {
        trial: false,
        daysLeft: 0,
        // id เปลี่ยนทุกวัน → ปิดแล้ววันถัดไปเตือนใหม่
        id: `plan-expiry-grace-${branchPlan.expiresAt}-${left}`,
        title: `แพ็กเกจ ${String(branchPlan.plan || "").toUpperCase()} หมดอายุแล้ว — ใช้ต่อได้อีก ${left} วัน`,
        description: `หมดอายุ ${thai(exp)} · ชำระภายใน ${thai(lockAt)} ไม่งั้นทุกสาขาจะถูกล็อก (ข้อมูลยังอยู่ครบ)`,
      };
    }
    const daysLeft = Math.max(0, Math.ceil((exp - Date.now()) / 86_400_000));
    if (daysLeft > PLAN_WARN_DAYS) return null;
    const bucket = [7, 3, 1].filter((d) => daysLeft <= d).pop() ?? 7;
    const dateText = new Date(exp).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
    const what = branchPlan.trial ? "ทดลองใช้ฟรี" : `แพ็กเกจ ${String(branchPlan.plan || "").toUpperCase()}`;
    const left = daysLeft <= 0 ? "หมดวันนี้" : `เหลืออีก ${daysLeft} วัน`;
    return {
      trial: branchPlan.trial,
      daysLeft,
      // id เปลี่ยนตามรอบ 7/3/1 → กระดิ่งเด้งใหม่ทุกรอบ แม้เคยกดอ่านแล้ว
      id: `plan-expiry-${branchPlan.trial ? "trial" : "paid"}-${branchPlan.expiresAt}-${bucket}`,
      title: `${what}ใกล้หมด — ${left}`,
      description: branchPlan.trial
        ? `ทดลองใช้ฟรีหมดวันที่ ${dateText} · ซื้อแพ็กเกจก่อนหมด วันทดลองที่เหลือไม่หาย — หมดแล้วทุกสาขาจะถูกล็อก (ข้อมูลยังอยู่ครบ)`
        : `ใช้ได้ถึง ${dateText} · ต่ออายุก่อนหมด ไม่งั้นทุกสาขาจะถูกล็อก (ข้อมูลยังอยู่ครบ)`,
    };
  })();
  // ปิดแถบเตือนได้ทีละรอบ (รอบ 7/3/1 ถัดไปขึ้นใหม่)
  const [dismissedPlanAlert, setDismissedPlanAlert] = useState<string>(() => {
    try {
      return typeof window !== "undefined" ? localStorage.getItem("pakdee_plan_alert_dismissed") || "" : "";
    } catch {
      return "";
    }
  });
  const dismissPlanAlert = (id: string) => {
    setDismissedPlanAlert(id);
    try {
      localStorage.setItem("pakdee_plan_alert_dismissed", id);
    } catch {}
  };
  useEffect(() => {
    if (!planLocked) return;
    const allowed = canBuyPlan ? "billing" : "plan-locked";
    if (currentTab !== allowed) syncNavigation(allowed, false, false);
  }, [planLocked, canBuyPlan, currentTab, syncNavigation]);

  // ---------- ตั้งค่าสาขายังไม่ครบ = ไปหน้าอื่นไม่ได้ (ผู้ใช้ขอ 2026-12-04) ----------
  // ใช้ค่าที่บันทึกแล้ว (branchSettings) · เงื่อนไขเดียวกับปุ่ม "ถัดไป" ใน src/lib/branch-setup.ts
  const setupRequireBank =
    (currentUser?.permissions?.canEditBankSettings ?? (currentUser?.role || "owner") === "owner") && !financeHidden;
  const allowedTabs = currentUser?.allowedTabs;
  // ประเภทการเช่าของสาขา: เมนูของแบบที่ไม่ได้ใช้ถูกซ่อน (ผู้ใช้ขอ 2026-12-04)
  const rentalHidden = rentalHiddenTabs(branchSettings.rentalMode);
  const canOpenTab = (tab: string) => staffCanOpenTab(allowedTabs, tab) && !rentalHidden.includes(tab);
  // ผู้ดูแลที่ไม่มีสิทธิ์หน้าตั้งค่า → ไม่บังคับตั้งค่าให้ครบ (เจ้าของต้องทำเอง)
  const setupIncompleteStep =
    isLoading || planLocked || !canOpenTab("settings") ? null : firstIncompleteStep(branchSettings, setupRequireBank);
  // ผู้ดูแล: อยู่หน้าที่ไม่ได้รับสิทธิ์ → ย้ายไปหน้าแรกที่เข้าได้ (ผู้ใช้ขอ 2026-12-04)
  useEffect(() => {
    if (planLocked || isBranchSelectorOpen || isLoading) return;
    if (!staffCanOpenTab(allowedTabs, currentTab)) syncNavigation(staffHomeTab(), false, false);
    else if (rentalHidden.includes(currentTab)) syncNavigation("room-grid", false, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedTabs, planLocked, isBranchSelectorOpen, isLoading, currentTab, syncNavigation, rentalHidden.join(",")]);
  useEffect(() => {
    // หน้าเลือกสาขายังเปิดได้ (สลับไปสาขาอื่น)
    if (setupIncompleteStep && !isBranchSelectorOpen && currentTab !== "settings") syncNavigation("settings", false, false);
  }, [setupIncompleteStep, isBranchSelectorOpen, currentTab, syncNavigation]);

  // ค่าจอง + มัดจำคีย์การ์ดของห้องรายวัน ตามประเภทห้อง (ตั้งค่า → ประเภทห้องพัก — ผู้ใช้ขอ 2026-12-04)
  // ยังไม่ได้ตั้ง = ค่าจอง 0 · มัดจำ 500 (ค่าเดิม)
  const dailyDefaultsOf = (roomNumber?: string): { roomDeposit: number; depositAmount: number } => {
    const room = rooms.find((r) => r.roomNumber === roomNumber);
    const types = branchSettings.roomTypes && branchSettings.roomTypes.length > 0 ? branchSettings.roomTypes : defaultRoomTypes;
    const rt = types.find((t) => t.name === room?.type) || (room && (room.type === "Standard" || !room.type) ? types.find((t) => t.isDefault) : undefined);
    return {
      roomDeposit: rt?.dailyBookingFee !== undefined ? Number(rt.dailyBookingFee) || 0 : 0,
      depositAmount: rt?.dailyKeyDeposit !== undefined ? Number(rt.dailyKeyDeposit) || 0 : 500,
    };
  };

  const handleTabChange = useCallback(
    (tab: string) => {
      if (rentalHidden.includes(tab)) {
        showToast("สาขานี้ไม่ได้เปิดการเช่าแบบนี้ (กำหนดตอนสร้างสาขา)", "warning");
        return;
      }
      if (!staffCanOpenTab(allowedTabs, tab)) {
        showToast("บัญชีของคุณไม่มีสิทธิ์เข้าหน้านี้ — ติดต่อเจ้าของหอเพื่อขอสิทธิ์", "warning");
        return;
      }
      if (setupIncompleteStep && tab !== "settings") {
        showToast("ตั้งค่าหอพักให้ครบทุกขั้นตอนแล้วกด \"บันทึกการตั้งค่า\" ก่อน จึงจะไปหน้าอื่นได้", "warning");
        return;
      }
      syncNavigation(tab, false, true);
    },
    [syncNavigation, setupIncompleteStep, allowedTabs, rentalHidden.join(",")]
  );

  const handleOpenBranchSelector = useCallback(async () => {
    const fresh = await DatabaseService.getAllProperties();
    setBranches(fresh);
    syncNavigation("branches", true, true);
  }, [syncNavigation]);

  const handleCloseBranchSelector = useCallback(() => {
    syncNavigation("room-grid", false, true);
  }, [syncNavigation]);

  // Listen to Browser Back / Forward buttons (PopState event) & Initial URL sync
  useEffect(() => {
    if (typeof window === "undefined") return;

    const initial = parseRouteFromUrl(window.location.pathname, window.location.search);
    setCurrentTab(initial.tab);
    setIsBranchSelectorOpen(initial.isBranches);

    const config = initial.isBranches
      ? ROUTE_CONFIG["branches"]
      : ROUTE_CONFIG[initial.tab] || ROUTE_CONFIG["room-grid"];
    // เก็บรหัสสาขาใน URL ไว้ (ถ้ามี) — สาขาจริงตรวจสิทธิ์ใน loadData แล้วค่อยแก้ URL ใน effect ด้านล่าง
    const targetPath = initial.isBranches
      ? branchesPath
      : config
        ? withBranchPath(branchIdFromPath(window.location.pathname), config.path)
        : branchesPath;

    document.title = initial.isBranches
      ? "เลือกสาขาหอพัก | พักดี (PAKDEE)"
      : `${config.title} · ${property.name || "พักดี"} | PAKDEE`;

    window.history.replaceState(
      { tab: initial.tab, isBranchSelectorOpen: initial.isBranches },
      "",
      targetPath
    );

    const handlePopState = (e: PopStateEvent) => {
      if (e.state && typeof e.state.isBranchSelectorOpen === "boolean") {
        setIsBranchSelectorOpen(e.state.isBranchSelectorOpen);
        if (e.state.tab) {
          setCurrentTab(e.state.tab);
          const currentConfig = e.state.isBranchSelectorOpen
            ? ROUTE_CONFIG["branches"]
            : ROUTE_CONFIG[e.state.tab] || ROUTE_CONFIG["room-grid"];
          if (currentConfig) {
            document.title = e.state.isBranchSelectorOpen
              ? "เลือกสาขาหอพัก | พักดี (PAKDEE)"
              : `${currentConfig.title} · ${property.name || "พักดี"} | PAKDEE`;
          }
        }
      } else {
        const route = parseRouteFromUrl(window.location.pathname, window.location.search);
        setIsBranchSelectorOpen(route.isBranches);
        setCurrentTab(route.tab);
        const popConfig = route.isBranches
          ? ROUTE_CONFIG["branches"]
          : ROUTE_CONFIG[route.tab] || ROUTE_CONFIG["room-grid"];
        if (popConfig) {
          document.title = route.isBranches
            ? "เลือกสาขาหอพัก | พักดี (PAKDEE)"
            : `${popConfig.title} · ${property.name || "พักดี"} | PAKDEE`;
        }
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [parseRouteFromUrl, property.name]);

  // ชื่อแท็บเบราว์เซอร์ให้ตรงกับสาขาที่ใช้อยู่เสมอ (2026-12-22 — เดิมตั้งตอนกดเปลี่ยนหน้า ใช้ชื่อสาขาเก่าที่ค้างอยู่
  // สลับสาขาแล้วแท็บยังเป็น "สาขา 2" ทั้งที่ใช้ "สาขา 1") → ตั้งใหม่ทุกครั้งที่หน้า / สาขา / ชื่อสาขาเปลี่ยน
  useEffect(() => {
    if (typeof window === "undefined" || !isAuthenticated) return;
    setAuditPage(isBranchSelectorOpen ? "branches" : currentTab); // log ลูกค้ารู้ว่าทำที่หน้าไหน
    const config = isBranchSelectorOpen ? ROUTE_CONFIG["branches"] : ROUTE_CONFIG[currentTab] || ROUTE_CONFIG["room-grid"];
    if (!config) return;
    document.title = isBranchSelectorOpen
      ? `${config.title} | พักดี (PAKDEE)`
      : `${config.title} · ${property.name || "พักดี"} | PAKDEE`;
  }, [isAuthenticated, isBranchSelectorOpen, currentTab, property.name]);

  // ล็อกอินเสร็จ/สลับบัญชี → แก้ URL หน้าเลือกสาขาให้เป็นรหัสบัญชีที่ใช้อยู่
  useEffect(() => {
    if (typeof window === "undefined" || !isBranchSelectorOpen) return;
    const clean = window.location.pathname.replace(/\/$/, "");
    if (clean !== branchesPath && (clean === "" || clean === "/branches" || clean.startsWith("/branches/"))) {
      window.history.replaceState({ tab: "branches", isBranchSelectorOpen: true }, "", branchesPath);
    }
  }, [branchesPath, isBranchSelectorOpen]);

  // Handler: Add room (supports both single room & batch loop from AddRoomModal)
  const handleAddRoom = async (roomData: {
    roomNumber: string;
    floor: number;
    type: string;
    monthlyRate: number;
    dailyRate?: number;
    rentalType?: "monthly" | "daily" | "both";
    status: RoomStatus;
  }) => {
    // Enforce Starter limits: 1 building / max 30 rooms
    if (property.plan === "starter" && rooms.length >= 30) {
      setConfirmDialog({
        isOpen: true,
        title: "ครบขีดจำกัด 30 ห้องของแพ็กเกจ Starter",
        description: `แพ็กเกจ Starter ออกแบบมาสำหรับหอพักขนาดเริ่มต้นสูงสุด 30 ห้อง (ปัจจุบันมี ${rooms.length} ห้องแล้ว) หากต้องการเพิ่มห้องพักไม่จำกัด พร้อมฟีเจอร์ส่งบิลทาง LINE อัตโนมัติ กรุณาอัปเกรดเป็นแพ็กเกจ Pro`,
        confirmText: "ไปหน้าอัปเกรดแพ็กเกจ",
        cancelText: "เข้าใจแล้ว",
        variant: "warning",
        iconType: "question",
        onConfirm: () => {
          // ไปหน้าซื้อแพ็กเกจ (เดิมอัปเกรดเป็น Pro ให้ฟรี — แพ็กเกจเสียเงินแล้ว 2026-12-03)
          handleTabChange("billing");
        },
      });
      return;
    }

    // เลขห้องซ้ำ → ไม่บันทึก + บอกเหตุผล (เดิมเขียนทับห้องเดิม ผู้เช่าหายจากผัง — 2026-12-23)
    const roomExistsPopup = (no: string) =>
      globalPopup.error(
        "เลขห้องซ้ำ",
        `มีห้อง ${no} อยู่แล้วในสาขานี้ — ระบบไม่ได้บันทึก\nถ้าจะแก้ราคา/ประเภทของห้องเดิม ให้เปิดห้องนั้นจากผังห้องแล้วกดแก้ไข`
      );
    const dupRoom = rooms.find((r) => DatabaseService.isRoomNumberMatch(r.roomNumber, roomData.roomNumber));
    if (dupRoom) {
      roomExistsPopup(dupRoom.roomNumber);
      return;
    }

    try {
      const created = await DatabaseService.addRoom({
        ...roomData,
        propertyId: property.id,
      });
      if (created) {
        setRooms((prev) => {
          const exists = prev.some((r) => r.id === created.id || r.roomNumber === created.roomNumber);
          if (exists) {
            return prev.map((r) => (r.roomNumber === created.roomNumber ? created : r));
          }
          return [...prev, created];
        });
        const freshProps = await DatabaseService.getAllProperties();
        setBranches(freshProps);
        showToast(`เพิ่มห้อง ${created.roomNumber} เรียบร้อยแล้ว`, "success");
      } else {
        const localRoom: Room = {
          id: `room-${Date.now()}-${roomData.roomNumber}`,
          buildingId: "e576ac84-d60f-4d4b-a301-eb2ba7dcca5d",
          roomNumber: roomData.roomNumber,
          floor: roomData.floor,
          type: roomData.type,
          rentalType: roomData.rentalType,
          monthlyRate: roomData.monthlyRate,
          dailyRate: roomData.dailyRate || 0,
          status: roomData.status || "vacant",
          currentElectricMeter: 0,
          currentWaterMeter: 0,
          lastBillPaid: true,
          notes: "",
        };
        setRooms((prev) => [...prev, localRoom]);
        const freshProps = await DatabaseService.getAllProperties();
        setBranches(freshProps);
        showToast(`เพิ่มห้อง ${localRoom.roomNumber} เรียบร้อยแล้ว`, "success");
      }
    } catch (err: any) {
      const m = String(err?.message || "").match(/^ROOM_EXISTS:(.*)$/);
      if (m) {
        roomExistsPopup(m[1]);
        return;
      }
      console.error("Error adding room:", err);
      showToast("เกิดข้อผิดพลาดในการเพิ่มห้อง", "error");
    }
  };

  // Handler: Add Rooms in Batch (Atomic Persistence - Guaranteed 0 lost rooms)
  const handleAddBatchRooms = async (roomsDataList: {
    roomNumber: string;
    floor: number;
    type: string;
    monthlyRate: number;
    dailyRate?: number;
    rentalType?: "monthly" | "daily" | "both";
    status: RoomStatus;
  }[]) => {
    // ห้องเลขที่มีอยู่แล้วถูกข้าม (DatabaseService.addRoomsBatch) — นับเฉพาะห้องใหม่
    const existingRoomNos = new Set(rooms.map((r) => r.roomNumber));
    roomsDataList = roomsDataList.filter((r) => !existingRoomNos.has(r.roomNumber));
    if (roomsDataList.length === 0) {
      showToast("ห้องทั้งหมดที่เลือกมีอยู่ในระบบแล้ว — ไม่ได้เพิ่มห้องใหม่", "info");
      return;
    }
    // Enforce Starter limits if applicable
    if (property.plan === "starter" && rooms.length + roomsDataList.length > 30) {
      setConfirmDialog({
        isOpen: true,
        title: "ครบขีดจำกัด 30 ห้องของแพ็กเกจ Starter",
        description: `แพ็กเกจ Starter รองรับสูงสุด 30 ห้อง (ปัจจุบันมี ${rooms.length} ห้อง และกำลังเพิ่มอีก ${roomsDataList.length} ห้อง รวมเป็น ${rooms.length + roomsDataList.length} ห้อง) หากต้องการเพิ่มห้องพักไม่จำกัด กรุณาอัปเกรดเป็นแพ็กเกจ Pro`,
        confirmText: "ไปหน้าอัปเกรดแพ็กเกจ",
        cancelText: "เข้าใจแล้ว",
        variant: "warning",
        iconType: "question",
        onConfirm: () => {
          // ไปหน้าซื้อแพ็กเกจ (เดิมอัปเกรดเป็น Pro ให้ฟรี — แพ็กเกจเสียเงินแล้ว 2026-12-03)
          handleTabChange("billing");
        },
      });
      return;
    }

    try {
      const createdRooms = await DatabaseService.addRoomsBatch(
        roomsDataList.map((r) => ({ ...r, propertyId: property.id })),
        property.id
      );

      setRooms((prev) => {
        const existingNumbers = new Set(prev.map((r) => r.roomNumber));
        const updated = [...prev];
        createdRooms.forEach((cr) => {
          if (existingNumbers.has(cr.roomNumber)) {
            const idx = updated.findIndex((r) => r.roomNumber === cr.roomNumber);
            if (idx >= 0) updated[idx] = cr;
          } else {
            updated.push(cr);
          }
        });
        return updated.sort((a, b) =>
          a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })
        );
      });

      const freshProps = await DatabaseService.getAllProperties();
      setBranches(freshProps);
      showToast(`เพิ่มห้องพักเป็นชุด ${createdRooms.length} ห้อง เรียบร้อยแล้ว (บันทึกลงฐานข้อมูลถาวร) ✓`, "success");
    } catch (err) {
      console.error("Error adding batch rooms:", err);
      showToast("เกิดข้อผิดพลาดในการเพิ่มห้องพักเป็นชุด", "error");
    }
  };

  // Helper: ตรวจสอบว่าห้องพักมีผู้เช่าหรือลูกค้าพักอาศัยอยู่หรือไม่
  const isRoomOccupied = (room?: Room | null): boolean => {
    if (!room) return false;
    if (room.status === "occupied" || room.status === "daily" || room.status === "overdue") {
      return true;
    }
    if (room.currentTenant && (room.currentTenant.fullName || (room.currentTenant as any).name)) {
      return true;
    }
    return false;
  };

  /** ห้องที่มีการจองค้างอยู่ (รวมจองล่วงหน้า) ลบไม่ได้ จนกว่าจะเช็คเอาท์หรือยกเลิกการจอง */
  const blockDeleteWithBookings = (targets: Room[]): boolean => {
    const booked = targets.filter((r) =>
      dailyBookings.some((b) => b.roomNumber === r.roomNumber && (b.status === "confirmed" || b.status === "checked_in"))
    );
    if (booked.length === 0) return false;
    globalPopup.error(
      "ลบห้องที่มีการจองอยู่ไม่ได้",
      `ห้อง ${booked.map((r) => r.roomNumber).join(", ")} มีการจองรายวันอยู่ กรุณายกเลิกการจองที่หน้า "รายวัน" ก่อน`
    );
    return true;
  };

  // Handler: Delete room (ป้องกันการลบห้องที่มีผู้เช่าอยู่ พร้อม Popup แจ้งเตือน)
  const handleDeleteRoom = (roomId: string) => {
    const target = rooms.find((r) => r.id === roomId);
    if (!target) return;

    // Guard: หากมีผู้เช่าอยู่ ห้ามลบเด็ดขาด และแสดง Modal แจ้งเตือน
    if (isRoomOccupied(target)) {
      const occupantDesc =
        target.currentTenant?.fullName ||
        (target.status === "daily" ? "ลูกค้าจองห้องพักรายวัน" : "มีสัญญาเช่าที่ยังเปิดใช้งานอยู่");

      setConfirmDialog({
        isOpen: true,
        title: `ไม่สามารถลบห้องพัก ${target.roomNumber} ได้`,
        description: `ห้องพัก ${target.roomNumber} มีผู้เช่าหรือลูกค้าเข้าพักอยู่ (${occupantDesc}) สถานะห้อง: "${
          target.status === "daily" ? "รายวัน" : target.status === "overdue" ? "ค้างชำระ" : "มีผู้เช่า"
        }"\n\nระบบไม่อนุญาตให้ลบห้องพักที่มีผู้เช่าอยู่ กรุณาทำรายการย้ายออก (Checkout) หรือยกเลิกสัญญาเช่าให้เรียบร้อยก่อนทำการลบห้องพักนี้`,
        confirmText: "รับทราบ",
        cancelText: "",
        hideCancel: true,
        variant: "warning",
        iconType: "warning",
        onConfirm: () => {},
      });
      return;
    }

    if (blockDeleteWithBookings([target])) return;

    setConfirmDialog({
      isOpen: true,
      title: `ยืนยันการลบห้องพัก ${target.roomNumber}`,
      description: `คุณแน่ใจหรือไม่ว่าต้องการลบห้อง "${target.roomNumber}" ออกจากระบบ? ข้อมูลประวัติมิเตอร์และบิลของห้องนี้จะถูกลบทั้งหมด`,
      confirmText: "ลบห้องพัก",
      cancelText: "ยกเลิก",
      variant: "danger",
      iconType: "delete",
      onConfirm: async () => {
        try {
          const result = await DatabaseService.deleteRoom(roomId);
          if (!result.success) {
            showToast(result.error || "เกิดข้อผิดพลาดในการลบห้องจากฐานข้อมูล", "error");
            return;
          }
          setRooms((prev) => prev.filter((r) => r.id !== roomId));
          if (selectedRoom?.id === roomId) {
            setSelectedRoom(null);
          }
          const freshProps = await DatabaseService.getAllProperties();
          setBranches(freshProps);
          showToast(`ลบห้อง ${target.roomNumber} เรียบร้อยแล้ว`, "success");
        } catch (err) {
          console.error("Error deleting room:", err);
          showToast("เกิดข้อผิดพลาดในการลบห้อง", "error");
        }
      },
    });
  };

  // Handler: Batch delete rooms (ลบหลายห้องพร้อมกัน พร้อมบล็อกห้องที่มีผู้เช่า)
  const handleDeleteRooms = (roomIds: string[]) => {
    const targetRooms = rooms.filter((r) => roomIds.includes(r.id));
    const occupiedRooms = targetRooms.filter(isRoomOccupied);

    // Guard: หากมีห้องที่เลือกมีผู้เช่าอยู่ ให้แสดง Popup แจ้งเตือนและไม่อนุญาตให้ลบ
    if (occupiedRooms.length > 0) {
      const occupiedNumbers = occupiedRooms.map((r) => r.roomNumber).join(", ");
      setConfirmDialog({
        isOpen: true,
        title: `ไม่สามารถลบห้องพักที่มีผู้เช่าอยู่ได้`,
        description: `พบห้องพักจำนวน ${occupiedRooms.length} ห้องที่มีผู้เช่าหรือลูกค้าพักอาศัยอยู่ (ห้อง: ${occupiedNumbers})\n\nระบบไม่อนุญาตให้ลบห้องที่มีผู้เช่า กรุณาทำรายการย้ายออก (Checkout) หรือยกเลิกการเลือกห้องดังกล่าวออกก่อน`,
        confirmText: "รับทราบ",
        cancelText: "",
        hideCancel: true,
        variant: "warning",
        iconType: "warning",
        onConfirm: () => {},
      });
      return;
    }

    if (blockDeleteWithBookings(targetRooms)) return;

    setConfirmDialog({
      isOpen: true,
      title: `ยืนยันการลบ ${roomIds.length} ห้องที่เลือก`,
      description: `คุณต้องการลบห้องพักจำนวน ${roomIds.length} ห้องที่เลือกออกจากระบบใช่หรือไม่? ข้อมูลของทุกห้องที่เลือกจะถูกลบถาวร`,
      confirmText: `ลบทั้ง ${roomIds.length} ห้อง`,
      cancelText: "ยกเลิก",
      variant: "danger",
      iconType: "delete",
      onConfirm: async () => {
        try {
          const result = await DatabaseService.deleteRooms(roomIds);
          if (!result.success) {
            showToast(result.error || "เกิดข้อผิดพลาดในการลบห้องพักจากฐานข้อมูล", "error");
            return;
          }
          setRooms((prev) => prev.filter((r) => !roomIds.includes(r.id)));
          if (selectedRoom && roomIds.includes(selectedRoom.id)) {
            setSelectedRoom(null);
          }
          const freshProps = await DatabaseService.getAllProperties();
          setBranches(freshProps);
          showToast(`ลบห้องพักจำนวน ${roomIds.length} ห้องเรียบร้อยแล้ว`, "success");
        } catch (err) {
          console.error("Error batch deleting rooms:", err);
          showToast("เกิดข้อผิดพลาดในการลบห้องพัก", "error");
        }
      },
    });
  };

  // Handler: Delete branch (ลบสาขา - ได้รับการยืนยันรหัสผ่านและสถิติจาก BranchSelectorView เรียบร้อยแล้ว)
  const handleDeleteBranch = async (branchId: string): Promise<boolean> => {
    const target = branches.find((b) => b.id === branchId);
    const branchName = target ? target.name : "สาขานี้";
    try {
      showToast(`กำลังลบสาขา "${branchName}"...`, "info");
      const success = await DatabaseService.deleteBranch(branchId);
      if (success) {
        const refreshed = await DatabaseService.getAllProperties();
        setBranches(refreshed);
        // โหลดจำนวนสาขาของบัญชีใหม่ — ไม่งั้นยังนับสาขาที่ลบไปแล้ว ("ครบ 3/3" ทั้งที่เหลือ 2) จนกว่าจะรีเฟรชหน้า
        void refreshPlanStatus();
        showToast(`ลบสาขา "${branchName}" เรียบร้อยแล้ว`, "success");
        if (property.id === branchId) {
          if (refreshed.length > 0) {
            await handleSelectBranch(refreshed[0]);
          } else {
            setProperty({
              id: "",
              name: "ยังไม่มีสาขา",
              address: "",
              phone: "",
              promptpayNumber: "",
              promptpayName: "",
              electricRate: 8,
              waterRate: 18,
              plan: "starter",
            });
            setCurrentTab("branches");
            setIsBranchSelectorOpen(true);
          }
        }
        return true;
      } else {
        showToast("เกิดข้อผิดพลาดในการลบสาขา", "error");
        return false;
      }
    } catch (err) {
      console.error("Error deleting branch:", err);
      showToast("เกิดข้อผิดพลาดในการลบสาขา", "error");
      return false;
    }
  };

  // Handler: Quick generate standard 24 rooms (Clean 1-click test setup)
  const handleQuickGenerateStandardRooms = async () => {
    try {
      showToast("กำลังสร้างผังห้อง 24 ห้องมาตรฐาน...", "info");
      const created = await DatabaseService.createStandardRooms();
      if (created.length > 0) {
        setRooms(created);
        showToast("สร้างผังห้อง 24 ห้องมาตรฐานเรียบร้อยแล้ว!", "success");
      } else {
        await loadData();
        showToast("รีเฟรชผังห้องเรียบร้อยแล้ว", "success");
      }
    } catch (err) {
      console.error("Error generating standard rooms:", err);
      showToast("เกิดข้อผิดพลาดในการสร้างผังห้อง", "error");
    }
  };

  // Handler: Clear all data (Reset completely for fresh testing)
  const handleClearAllData = async () => {
    if (currentUser?.permissions?.canResetSystem === false) {
      showToast("รีเซ็ตระบบได้เฉพาะเจ้าของหอ", "warning");
      return;
    }
    setConfirmDialog({
      isOpen: true,
      title: "ยืนยันการรีเซ็ตระบบ (Clean Slate)",
      description: "คำเตือน: คุณต้องการล้างข้อมูลห้องพัก ผู้เช่า และใบแจ้งหนี้ทั้งหมดเพื่อเริ่มทดสอบใหม่ใช่หรือไม่? การกระทำนี้จะล้างข้อมูลในฐานข้อมูล Dev",
      confirmText: "ล้างข้อมูลทั้งหมด",
      cancelText: "ยกเลิก",
      variant: "danger",
      iconType: "reset",
      onConfirm: async () => {
        try {
          showToast("กำลังล้างข้อมูลทั้งหมด...", "info");
          const success = await DatabaseService.clearAllData();
          if (success) {
            setRooms([]);
            setTenants([]);
            setInvoices([]);
            setContracts([]);
            setRepairs([]);
            setExpenses([]);
            setDailyBookings([]);
            setSelectedRoom(null);
            setActiveInvoice(null);
            showToast("เคลียร์ข้อมูลทั้งหมดสู่ Clean Slate เรียบร้อยแล้ว", "success");
          } else {
            // ล้างในเครื่องแล้ว แต่ฐานข้อมูลลบไม่ครบ — แจ้งตารางที่มีปัญหา
            setRooms([]);
            setTenants([]);
            setInvoices([]);
            setContracts([]);
            setRepairs([]);
            setExpenses([]);
            setDailyBookings([]);
            setSelectedRoom(null);
            setActiveInvoice(null);
            showToast(
              `ล้างข้อมูลในฐานข้อมูลไม่ครบ: ${DatabaseService.lastClearErrors.join(" | ")}`,
              "error"
            );
          }
        } catch (err) {
          console.error("Error clearing data:", err);
          showToast("เกิดข้อผิดพลาดในการเคลียร์ข้อมูล", "error");
        }
      },
    });
  };

  // Handler: Export local database to JSON file
  const handleExportBackup = () => {
    try {
      const json = DatabaseService.exportDatabaseToJson();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pakdee_local_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("ดาวน์โหลดไฟล์สำรองข้อมูล JSON เรียบร้อยแล้ว", "success");
    } catch (err) {
      console.error("Error exporting backup:", err);
      showToast("เกิดข้อผิดพลาดในการสำรองข้อมูล", "error");
    }
  };

  // Handler: Update room status
  // ตั้งประเภทการเช่าของห้องที่เลือก (รายเดือน / รายวัน / ได้ทั้งคู่) — ผู้ใช้ขอ 2026-12-23 แยกชั้นรายเดือน/รายวัน
  const handleSetRoomsRentalType = async (roomIds: string[], rentalType: "monthly" | "daily" | "both") => {
    if (roomIds.length === 0) return;
    const label = { monthly: "รายเดือน", daily: "รายวัน", both: "ได้ทั้งรายเดือนและรายวัน" }[rentalType];
    // ห้องที่มีผู้เข้าพักอีกแบบอยู่ — เตือนแต่ไม่บล็อก (มีผลกับการเลือกห้องครั้งถัดไปเท่านั้น)
    const conflicts = rooms.filter((r) => {
      if (!roomIds.includes(r.id)) return false;
      const isDailyGuest = r.status === "daily" || tenantTypeOf(r.currentTenant) === "daily";
      const isMonthlyTenant = !isDailyGuest && (r.status === "occupied" || r.status === "overdue" || Boolean(r.currentTenant));
      return (rentalType === "daily" && isMonthlyTenant) || (rentalType === "monthly" && isDailyGuest);
    });
    const apply = async () => {
      setRooms((prev) => prev.map((r) => (roomIds.includes(r.id) ? { ...r, rentalType } : r)));
      await DatabaseService.updateRoomsRentalType(roomIds, rentalType);
      showToast(`ตั้ง ${roomIds.length} ห้องเป็น${label}แล้ว`, "success");
    };
    if (conflicts.length > 0) {
      globalPopup.warning(
        "มีห้องที่มีผู้เข้าพักอีกแบบอยู่",
        `ห้อง ${conflicts.map((r) => r.roomNumber).join(", ")} ยังมีผู้เข้าพัก${rentalType === "daily" ? "รายเดือน" : "รายวัน"}อยู่ — ผู้เข้าพักเดิมไม่ได้รับผลกระทบ แต่ครั้งต่อไปห้องนี้จะเปิดให้เฉพาะ${label}\n\nยืนยันเปลี่ยนหรือไม่?`,
        () => void apply(),
        "ยกเลิก"
      );
      return;
    }
    await apply();
  };

  /** ห้องนี้ใช้งานแบบรายวันอยู่ตอนนี้ (ไม่นับการจองล่วงหน้า) */
  const isDailyStay = (room: Room) =>
    room.status === "daily" ||
    Boolean(currentBooking(room, dailyBookings, today)) ||
    Boolean(room.currentTenant && tenantTypeOf(room.currentTenant) === "daily");

  /** เปิดหน้าเช็คเอาท์รายวันของคนที่พักอยู่ · ยังไม่เช็คอิน = ต้องเช็คอินหรือยกเลิกการจองก่อน */
  const openDailyCheckout = (room: Room) => {
    const booking = currentBooking(room, dailyBookings, today);
    if (booking?.status === "confirmed") {
      showToast(`ห้อง ${room.roomNumber} มีการจองของ${booking.guestName} ที่ยังไม่เช็คอิน กรุณาเช็คอินหรือยกเลิกการจองก่อน`, "warning");
      return;
    }
    setSelectedRoom(null);
    handleDailyCheckOut(booking?.id || `b-${room.roomNumber}`, room.roomNumber, booking?.keyDeposit || 0);
  };

  const handleUpdateStatus = async (roomId: string, newStatus: RoomStatus) => {
    const targetRoom = rooms.find((r) => r.id === roomId || r.roomNumber === roomId);

    // Safeguard: ป้องกันการกดเปลี่ยนสถานะห้องที่มีผู้เช่าอยู่ (occupied, overdue, daily) โดยยังไม่ได้แจ้งย้ายออก
    // หมายเหตุ: หากห้องอยู่ในสถานะ "cleaning" หรือ "maintenance" อยู่แล้ว จะสามารถกดยืนยันเป็น "vacant" (ห้องว่าง) ได้ทันที
    if (
      targetRoom &&
      targetRoom.status !== "cleaning" &&
      targetRoom.status !== "maintenance" &&
      (targetRoom.status === "occupied" || targetRoom.status === "overdue" || targetRoom.status === "daily" || !!targetRoom.currentTenant) &&
      (newStatus === "cleaning" || newStatus === "vacant")
    ) {
      const isDailyRoom = isDailyStay(targetRoom);

      if (isDailyRoom) {
        // รายวัน: ให้เปิดหน้าต่างเช็คเอาท์รายวัน (รูปที่ 2) โดยตรง ไม่ไปหน้าย้ายออกรายเดือน!
        openDailyCheckout(targetRoom);
        return;
      }

      globalPopup.warning(
        "ไม่สามารถส่งห้องทำความสะอาดได้",
        `ห้อง ${targetRoom.roomNumber} กำลังมีผู้เช่ารายเดือนอยู่ (${targetRoom.currentTenant?.fullName || "ผู้เช่า"})\n\nไม่สามารถปรับเป็นสถานะทำความสะอาดได้ทันที เพราะจะทำให้ข้อมูลผู้เช่าและยอดค้างชำระถูกล้างออก\n\nกรุณาใช้ฟังก์ชัน "แจ้งย้ายออก / คืนห้อง" เพื่อคิดเงินค่าน้ำไฟงวดสุดท้ายและตัดเงินประกันให้เสร็จสิ้นก่อน`,
        () => {
          setCheckoutRoomId(targetRoom.id);
          setCheckoutElecPrev(targetRoom.currentElectricMeter);
          setCheckoutElecCurr(targetRoom.currentElectricMeter);
          setCheckoutWaterPrev(targetRoom.currentWaterMeter);
          setCheckoutWaterCurr(targetRoom.currentWaterMeter);
          const act = contracts.find((c) => c.roomNumber === targetRoom.roomNumber && c.status === "active");
          const dep = act?.depositAmount || (targetRoom as any).depositAmount || targetRoom.currentTenant?.depositAmount || (targetRoom.monthlyRate * 2);
          setCheckoutDepositAmount(dep);
          setSelectedRoom(null);
          handleTabChange("checkout");
        },
        "ปิด"
      );
      return;
    }

    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === roomId) {
          if (newStatus === "vacant" || newStatus === "cleaning") {
            return { ...r, status: newStatus, currentTenant: undefined, leaseEndDate: undefined };
          }
          return { ...r, status: newStatus };
        }
        return r;
      })
    );
    if (selectedRoom && selectedRoom.id === roomId) {
      setSelectedRoom((prev) =>
        prev
          ? {
              ...prev,
              status: newStatus,
              currentTenant: newStatus === "vacant" || newStatus === "cleaning" ? undefined : prev.currentTenant,
              leaseEndDate: newStatus === "vacant" || newStatus === "cleaning" ? undefined : prev.leaseEndDate,
            }
          : null
      );
    }

    const success = await DatabaseService.updateRoomStatus(roomId, newStatus);
    if (newStatus === "vacant" || newStatus === "cleaning") {
      if (targetRoom) {
        setContracts((prev) =>
          prev.map((c) =>
            c.roomNumber === targetRoom.roomNumber && c.status === "active"
              ? { ...c, status: "terminated" }
              : c
          )
        );
        await DatabaseService.terminateRoomContracts(targetRoom.roomNumber, targetRoom.propertyId);
        // ล้างเฉพาะคนที่ค้างสถานะ "เข้าพัก" — การจองล่วงหน้าของห้องนี้ต้องอยู่ครบ
        const stale = dailyBookings.filter((b) => b.roomNumber === targetRoom.roomNumber && b.status === "checked_in");
        setDailyBookings((prev) => prev.filter((b) => !stale.some((s) => s.id === b.id)));
        for (const b of stale) await DatabaseService.removeDailyBooking(b.id);
      }
    }
    const freshProps = await DatabaseService.getAllProperties();
    setBranches(freshProps);
    if (success) {
      showToast(`อัปเดตสถานะห้องเป็น "${newStatus}" เรียบร้อยแล้ว`, "success");
    } else {
      showToast("เกิดข้อผิดพลาดในการบันทึกสถานะห้องพัก", "error");
    }
  };

  // Handler: Save meter reading
  const handleSaveReading = async (
    roomId: string,
    electricCurr: number,
    waterCurr: number
  ) => {
    const targetRoom = rooms.find((r) => r.id === roomId);
    const electricPrev = targetRoom?.currentElectricMeter || 0;
    const waterPrev = targetRoom?.currentWaterMeter || 0;
    const meterProblem = meterDecreaseMessage({ prev: electricPrev, curr: electricCurr }, { prev: waterPrev, curr: waterCurr });
    if (meterProblem) {
      showToast(meterProblem, "warning");
      return;
    }

    setRooms((prev) =>
      prev.map((r) =>
        r.id === roomId
          ? {
              ...r,
              currentElectricMeter: electricCurr,
              currentWaterMeter: waterCurr,
            }
          : r
      )
    );

    const success = await DatabaseService.saveMeterReading(
      roomId,
      electricCurr,
      waterCurr,
      electricPrev,
      waterPrev
    );

    if (success) {
      showToast(`บันทึกมิเตอร์ห้อง ${targetRoom?.roomNumber || ""} เรียบร้อยแล้ว`, "success");
    } else {
      showToast("เกิดข้อผิดพลาดในการบันทึกมิเตอร์", "error");
    }
  };

  // Handler: Batch Save Meters (จาก Spreadsheet Fast Entry)
  const handleSaveMetersBatch = async (
    readings: {
      roomId: string;
      roomNumber: string;
      electricCurr: number;
      waterCurr: number;
      electricPrev: number;
      waterPrev: number;
    }[]
  ) => {
    try {
      showToast("กำลังบันทึกเลขมิเตอร์ทั้งหมด...", "info");
      await DatabaseService.saveMeterReadingsBatch(readings, property.id);
      setRooms((prev) =>
        prev.map((room) => {
          const match = readings.find((rd) => rd.roomId === room.id);
          if (match) {
            return {
              ...room,
              currentElectricMeter: match.electricCurr,
              currentWaterMeter: match.waterCurr,
            };
          }
          return room;
        })
      );
      showToast(`บันทึกเลขมิเตอร์สำเร็จทั้ง ${readings.length} ห้องเรียบร้อยแล้ว ✓`, "success");
    } catch (err) {
      console.error("Error saving meter readings:", err);
      showToast("เกิดข้อผิดพลาดในการบันทึกมิเตอร์", "error");
    }
  };

  // ความพร้อมในการออกบิลรอบเดือน: ปุ่ม "คำนวณและออกบิลรอบเดือน" กดได้ก็ต่อเมื่อ
  // กดบันทึกมิเตอร์ (หน้า บันทึกมิเตอร์น้ำ-ไฟ) ของรอบเดือนนี้แล้ว และยังมีห้องที่ยังไม่ได้ออกบิลรอบนี้
  const [billingMeterReadings, setBillingMeterReadings] = useState<any[]>([]);
  useEffect(() => {
    if (currentTab !== "invoices") return;
    let cancelled = false;
    DatabaseService.getMeterReadings(property.id).then((list) => {
      if (!cancelled) setBillingMeterReadings(Array.isArray(list) ? list : []);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTab, property.id, invoices, rooms]);

  // แยกห้องที่ "บันทึกมิเตอร์ใหม่" แล้วยังไม่ได้คำนวณบิล:
  // ห้องจะถูกคำนวณก็ต่อเมื่อมีเลขมิเตอร์ของรอบเดือนนี้ และเลขล่าสุดนั้นยังไม่เคยถูกใช้ในบิลรอบนี้
  // (เทียบเลขมิเตอร์ปัจจุบันน้ำ/ไฟ กับ meterCurr ในรายการของบิลเดิม) — ห้องที่ไม่ได้บันทึกมิเตอร์ใหม่จะไม่ถูกคำนวณซ้ำ
  const splitRoomsByNewMeter = (month: string, roomList: Room[], readings: any[], invList: Invoice[]) => {
    const prefix = `INV-${month.replace("-", "")}-`;
    const ready: { room: Room; reading: any }[] = [];
    const missingMeter: string[] = [];
    const unchanged: string[] = [];
    for (const room of roomList) {
      const roomReadings = readings
        .filter((m) => m.room_id === room.id && m.billing_month === month)
        .sort((a, b) => String(b.id).localeCompare(String(a.id), undefined, { numeric: true }));
      const reading = roomReadings[0];
      if (!reading) {
        missingMeter.push(room.roomNumber);
        continue;
      }
      const roomBills = invList.filter(
        (inv) =>
          inv.status !== "cancelled" &&
          isInvoiceSeries(inv.invoiceNumber, `${prefix}${room.roomNumber}`)
      );
      const alreadyUsed = roomBills.some((inv) => {
        const elec = (inv.items || []).find((it) => it.name.startsWith("ค่าไฟ"));
        const water = (inv.items || []).find((it) => it.name.startsWith("ค่าน้ำ"));
        return (
          Number(elec?.meterCurr) === Number(reading.electric_curr) &&
          Number(water?.meterCurr) === Number(reading.water_curr)
        );
      });
      if (alreadyUsed) {
        unchanged.push(room.roomNumber);
        continue;
      }
      ready.push({ room, reading });
    }
    return { ready, missingMeter, unchanged };
  };

  const billingBlockedReason = (() => {
    const month = invoiceMonthFilter !== "all" ? invoiceMonthFilter : thaiDate().slice(0, 7);
    const activeRoomList = rooms.filter((r) => r.status === "occupied" || r.status === "overdue");
    const { ready, unchanged } = splitRoomsByNewMeter(month, activeRoomList, billingMeterReadings, invoices);
    if (ready.length > 0) return "";
    if (unchanged.length > 0) {
      return `คำนวณบิลรอบเดือน ${month} ไปแล้ว — กดบันทึกมิเตอร์ใหม่ก่อนถึงจะคำนวณได้อีก`;
    }
    return `กรุณากดบันทึกมิเตอร์น้ำ-ไฟของรอบเดือน ${month} ก่อน`;
  })();

  // Handler: Generate Monthly Invoices (Auto-Billing)
  const handleGenerateMonthlyInvoices = async () => {
    if (billingBlockedReason) {
      showToast(billingBlockedReason, "warning");
      return;
    }
    const activeRooms = rooms.filter(
      (r) => r.status === "occupied" || r.status === "overdue"
    );

    if (activeRooms.length === 0) {
      showToast("ไม่พบห้องที่มีผู้เช่าพักอาศัยสำหรับออกบิล", "warning");
      return;
    }

    // ถ้าระบุตัวกรองเดือนอยู่ ให้ออกบิลของรอบเดือนนั้น หากไม่ได้เลือกให้ใช้เดือนปัจจุบัน
    const currentMonth = invoiceMonthFilter !== "all" ? invoiceMonthFilter : thaiDate().slice(0, 7);
    let successCount = 0;

    let carriedCount = 0;
    const billedRoomNumbers: string[] = [];
    // บันทึกแนบท้ายสัญญาที่มีผลแล้ว (เซ็นแล้ว) — โหลดไม่ได้ (ยังไม่รัน SQL / ออฟไลน์) ก็ออกบิลต่อได้ตามปกติ
    let signedAddenda: { contract_number: string; addendum_no: number; effective_date: string; items: { title: string; amount: number; type: string }[] }[] = [];
    try {
      const addData = await requestContractAddenda(property.id, "list");
      signedAddenda = (addData.addenda || []).filter((a: any) => a.status === "signed");
    } catch {
      signedAddenda = [];
    }

    // คำนวณเฉพาะห้องที่บันทึกมิเตอร์ใหม่ (ดู splitRoomsByNewMeter) — ห้องอื่นไม่แตะ
    const [monthReadings, existingInvoices] = await Promise.all([
      DatabaseService.getMeterReadings(property.id),
      DatabaseService.getInvoices(property.id),
    ]);
    const {
      ready: roomsToBill,
      missingMeter: roomsMissingMeter,
      unchanged: roomsAlreadyBilled,
    } = splitRoomsByNewMeter(currentMonth, activeRooms, monthReadings, existingInvoices);

    for (const { room, reading: latestReading } of roomsToBill) {
      const electricUnits = latestReading?.electric_units !== undefined ? latestReading.electric_units : 0;
      const waterUnits = latestReading?.water_units !== undefined ? latestReading.water_units : 0;
      const elecPrev = latestReading?.electric_prev !== undefined ? latestReading.electric_prev : room.currentElectricMeter;
      const elecCurr = latestReading?.electric_curr !== undefined ? latestReading.electric_curr : room.currentElectricMeter + electricUnits;
      const waterPrev = latestReading?.water_prev !== undefined ? latestReading.water_prev : room.currentWaterMeter;
      const waterCurr = latestReading?.water_curr !== undefined ? latestReading.water_curr : room.currentWaterMeter + waterUnits;

      // กฎการเงิน: หากไม่มีการใช้งาน หรือมิเตอร์ไม่ขยับ (units <= 0) จะคิดค่าไฟและค่าน้ำเป็น 0 บาทเสมอ (ไม่คิดขั้นต่ำ)
      const electricAmount = electricUnits <= 0
        ? 0
        : (branchSettings.useMinElectric
            ? Math.max(branchSettings.minElectricFee, electricUnits * property.electricRate)
            : electricUnits * property.electricRate);
      const waterAmount = waterUnits <= 0
        ? 0
        : (branchSettings.useMinWater
            ? Math.max(branchSettings.minWaterFee, waterUnits * property.waterRate)
            : waterUnits * property.waterRate);
      const tenantContract = contracts.find(
        (c) => c.roomNumber === room.roomNumber && c.status === "active"
      );
      const hasCommonFee = room.currentTenant?.hasCommonFee ?? tenantContract?.hasCommonFee;
      const commonFee = hasCommonFee === false ? 0 : Math.max(0,
        Number(room.currentTenant?.commonFee ?? tenantContract?.commonFee ?? branchSettings.commonFee ?? 0) || 0
      );
      // เดือนแรกที่จ่ายล่วงหน้าแล้วในบิลแรกเข้า ไม่เก็บซ้ำ (src/lib/first-month-rent.ts)
      const prepaid = prepaidCharges(
        currentMonth,
        { roomNumber: room.roomNumber, tenantName: room.currentTenant?.fullName || "ผู้เช่า" },
        existingInvoices,
        contracts
      );
      const rentItem = recurringItem(
        `ค่าเช่าห้องพัก ${formatMonthThai(currentMonth)} (ห้อง ${room.roomNumber})`,
        room.monthlyRate,
        prepaid.has("rent")
      );
      const commonItem = recurringItem("ค่าส่วนกลางและขยะ", commonFee, prepaid.has("common"));
      let totalAmount = rentItem.amount + electricAmount + waterAmount + commonItem.amount;

      const items: InvoiceItem[] = [
        rentItem,
        {
          name: `ค่าไฟ ${electricUnits} หน่วย (${elecPrev} - ${elecCurr})`,
          units: electricUnits,
          rate: property.electricRate,
          amount: electricAmount,
          meterPrev: elecPrev,
          meterCurr: elecCurr,
        },
        {
          name: `ค่าน้ำประปา ${waterUnits} หน่วย (${waterPrev} - ${waterCurr})`,
          units: waterUnits,
          rate: property.waterRate,
          amount: waterAmount,
          meterPrev: waterPrev,
          meterCurr: waterCurr,
        },
        ...(commonFee > 0 ? [commonItem] : []),
      ];

      // Feature Toggles: เช็คออปชันเช่าทีวีและตู้เย็นจากสัญญาเช่า / ผู้เช่า
      const hasTv = room.currentTenant?.hasTv ?? tenantContract?.hasTv;
      const tvFee = (room.currentTenant?.tvRentalFee || tenantContract?.tvRentalFee) ?? 300;
      if (hasTv) {
        const tvItem = recurringItem("ค่าบริการเช่าทีวี (Smart TV)", tvFee, prepaid.has("tv"));
        items.push(tvItem);
        totalAmount += tvItem.amount;
      }

      const hasFridge = room.currentTenant?.hasFridge ?? tenantContract?.hasFridge;
      const fridgeFee = (room.currentTenant?.fridgeRentalFee || tenantContract?.fridgeRentalFee) ?? 300;
      if (hasFridge) {
        const fridgeItem = recurringItem("ค่าบริการเช่าตู้เย็น (Refrigerator)", fridgeFee, prepaid.has("fridge"));
        items.push(fridgeItem);
        totalAmount += fridgeItem.amount;
      }

      // บันทึกแนบท้ายสัญญาที่ผู้เช่าเซ็นแล้ว: รายการรายเดือนคิดตั้งแต่เดือนที่มีผล, รายการครั้งเดียวคิดเฉพาะเดือนที่มีผล
      if (tenantContract) {
        for (const ad of signedAddenda) {
          if (ad.contract_number !== tenantContract.contractNumber) continue;
          const effMonth = String(ad.effective_date || "").slice(0, 7);
          if (!effMonth || effMonth > currentMonth) continue;
          for (const it of ad.items || []) {
            const amt = Math.max(0, Number(it.amount) || 0);
            if (!it.title || amt <= 0) continue;
            if (it.type === "one_time" && effMonth !== currentMonth) continue;
            items.push({ name: `${it.title} (แนบท้ายสัญญาฉบับที่ ${ad.addendum_no})`, amount: amt });
            totalAmount += amt;
          }
        }
      }

      // ยกยอดค้างชำระ: บิลรายเดือนของเดือนก่อนๆ (ผู้เช่าคนเดียวกัน) ที่ยังไม่จ่าย / ขอค้างชำระ
      // จะถูกรวมเข้าบิลนี้เป็นรายการ "ยอดค้างชำระยกมา" + "ค่าปรับชำระล่าช้า" (วันละ lateFeePerDay นับจากวันครบกำหนด)
      // แล้วบิลเก่าจะเปลี่ยนสถานะเป็น carried_forward
      const tenantNameForBill = room.currentTenant?.fullName || "ผู้เช่า";
      const isMonthlyBillNo = (no: string) => /^INV-\d{6}-/.test(no || "");
      const billsToCarry = existingInvoices.filter(
        (inv) =>
          inv.roomNumber === room.roomNumber &&
          inv.tenantName === tenantNameForBill &&
          isMonthlyBillNo(inv.invoiceNumber) &&
          // ขอค้างชำระ (deferred) = ผู้เช่าขอให้ยกไปบิลถัดไป → ยกเสมอ แม้อยู่เดือนเดียวกัน
          // ค้างชำระธรรมดา → ยกเฉพาะบิลของเดือนก่อน ๆ
          (inv.status === "deferred" || invoiceMonth(inv) < currentMonth) &&
          ["unpaid", "overdue", "deferred", "partial"].includes(inv.status)
      );
      // ถ้าคำนวณบิลเดือนนี้ซ้ำ (บันทึกมิเตอร์ใหม่) ให้คงรายการยกยอดเดิมไว้ ไม่ให้หายตอนเขียนทับ
      const sameMonthBill = existingInvoices.find(
        (inv) =>
          isInvoiceSeries(inv.invoiceNumber, `INV-${currentMonth.replace("-", "")}-${room.roomNumber}`) &&
          inv.tenantName === tenantNameForBill &&
          inv.status !== "paid" &&
          inv.status !== "partial" &&
          // บิลที่ขอค้างชำระ/ยกยอดแล้วไม่ถูกเขียนทับ (createInvoice) จึงไม่ต้องคงรายการยกยอดของมัน
          inv.status !== "deferred" &&
          inv.status !== "carried_forward"
      );
      const keptCarryItems = (sameMonthBill?.items || []).filter(
        (it) => it.name.startsWith("ยอดค้างชำระยกมา") || it.name.startsWith("ค่าปรับชำระล่าช้า")
      );
      for (const it of keptCarryItems) {
        items.push(it);
        totalAmount += Number(it.amount) || 0;
      }
      const lateFeeRate = Number(tenantContract?.lateFeePerDay ?? branchSettings.lateFeePerDay ?? 0) || 0;
      for (const oldBill of billsToCarry) {
        const owed =
          oldBill.status === "partial"
            ? Number(oldBill.remainingAmount ?? oldBill.totalAmount - (oldBill.paidAmount || 0))
            : Number(oldBill.totalAmount) || 0;
        if (owed > 0) {
          items.push({ name: `ยอดค้างชำระยกมา (${oldBill.invoiceNumber})`, amount: owed });
          totalAmount += owed;
        }
        const dueTime = new Date(oldBill.dueDate).getTime();
        const daysLate = Number.isFinite(dueTime)
          ? Math.max(0, Math.floor((Date.now() - dueTime) / 86400000))
          : 0;
        const lateFee = daysLate * lateFeeRate;
        if (lateFee > 0) {
          items.push({
            name: `ค่าปรับชำระล่าช้า ${daysLate} วัน (${oldBill.invoiceNumber})`,
            units: daysLate,
            rate: lateFeeRate,
            amount: lateFee,
          });
          totalAmount += lateFee;
        }
      }

      const ok = await DatabaseService.createInvoice({
        roomNumber: room.roomNumber,
        roomId: room.id,
        propertyId: property.id,
        tenantId: room.currentTenant?.id,
        tenantName: room.currentTenant?.fullName || "ผู้เช่า",
        tenantPhone: room.currentTenant?.phone || "",
        billingMonth: currentMonth,
        // ครบกำหนดชำระ = วันที่ billDueDay (ตั้งค่าในสาขา, ค่าเริ่มต้น 5) ของ "เดือนถัดไป" หลังออกบิล
        // (เดิมใช้วันที่ 5 ของเดือนเดียวกับบิล ซึ่งอยู่ก่อนวันออกบิลวันที่ 25 → บิลเลยกำหนดตั้งแต่ออก)
        dueDate: (() => {
          const [y, m] = currentMonth.split("-").map(Number);
          const next = new Date(Date.UTC(y, m, 1)); // m เป็นเลขเดือนแบบ 1-based → UTC(y, m) = เดือนถัดไป
          const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
          const day = Math.min(Math.max(1, Number(branchSettings.billDueDay) || 5), lastDay);
          return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        })(),
        totalAmount,
        items,
        // ยอด 0 (จ่ายล่วงหน้าแล้ว + มิเตอร์ไม่ขยับ) = ไม่มีอะไรต้องเก็บ ไม่ขึ้นเป็นบิลค้าง
        status: totalAmount > 0 ? "unpaid" : "paid",
      });

      if (ok) {
        successCount++;
        billedRoomNumbers.push(room.roomNumber);
        for (const oldBill of billsToCarry) {
          // คงยอดที่จ่ายไปแล้ว (กรณีจ่ายบางส่วน) ไว้ตามเดิม แค่เปลี่ยนสถานะ
          await DatabaseService.updateInvoiceStatus(oldBill.id, "carried_forward", undefined, {
            status: "carried_forward",
            paidAmount: oldBill.paidAmount,
            remainingAmount: oldBill.remainingAmount,
          });
        }
        carriedCount += billsToCarry.length;
      }
    }

    const skippedNotes: string[] = [];
    if (roomsAlreadyBilled.length > 0) {
      skippedNotes.push(`ไม่มีมิเตอร์ใหม่ (คำนวณไปแล้ว) ${roomsAlreadyBilled.length} ห้อง (${roomsAlreadyBilled.join(", ")})`);
    }
    if (roomsMissingMeter.length > 0) {
      skippedNotes.push(`ยังไม่บันทึกมิเตอร์ ${roomsMissingMeter.length} ห้อง (${roomsMissingMeter.join(", ")})`);
    }
    const skippedText = skippedNotes.length > 0 ? ` — ข้าม: ${skippedNotes.join(" / ")}` : "";

    if (successCount === 0) {
      showToast(
        roomsMissingMeter.length > 0 && roomsAlreadyBilled.length === 0
          ? `ยังออกบิลรอบเดือน ${currentMonth} ไม่ได้ กรุณาบันทึกมิเตอร์น้ำ-ไฟของรอบนี้ก่อน${skippedText}`
          : `ไม่มีบิลใหม่ที่ต้องออกสำหรับรอบเดือน ${currentMonth}${skippedText}`,
        "warning"
      );
      return;
    }

    const carriedText = carriedCount > 0 ? ` (ยกยอดค้างชำระมารวม ${carriedCount} บิล)` : "";
    showToast(`ออกบิลรอบเดือน ${currentMonth} สำเร็จ ${successCount} ใบ${carriedText}${skippedText}`, "success");
    const updatedInvs = await DatabaseService.getInvoices(property.id);
    setInvoices(updatedInvs);

    // ตั้งค่า "ส่งบิลเข้า LINE ทันทีที่ออกบิล" (ตั้งค่าหอพัก > ระบบแจ้งเตือน) — ส่งเฉพาะบิลที่เพิ่งออกรอบนี้
    if (branchSettings.notificationSettings?.sendNewBill && billedRoomNumbers.length > 0) {
      const monthPrefix = `INV-${currentMonth.replace("-", "")}-`;
      const newBills = billedRoomNumbers
        .map((roomNo) =>
          updatedInvs
            .filter(
              (inv) =>
                inv.roomNumber === roomNo &&
                isInvoiceSeries(inv.invoiceNumber, `${monthPrefix}${roomNo}`) &&
                inv.status === "unpaid"
            )
            .sort((a, b) => String(b.id).localeCompare(String(a.id), undefined, { numeric: true }))[0]
        )
        .filter((inv): inv is Invoice => Boolean(inv));
      if (newBills.length > 0) {
        try {
          // ให้บิลใหม่ขึ้นฐานข้อมูลก่อน เพราะเซิร์ฟเวอร์อ่านบิลจาก Supabase
          await DatabaseService.refreshFromServer();
          // โหลดใหม่แล้วรหัสการจองเปลี่ยนเป็นรหัสจากฐานข้อมูล หน้าจอต้องใช้รหัสเดียวกัน
          setDailyBookings(await DatabaseService.getDailyBookings(property.id));
          let lineSent = 0;
          let lineError = "";
          for (const inv of newBills) {
            const res = await fetch("/api/line/send-invoice", {
              method: "POST",
              headers: { "Content-Type": "application/json", ...accountAuthHeader() },
              body: JSON.stringify({ invoiceId: inv.id, propertyId: property.id }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.success && data.hasLinkedLine) lineSent++;
            if (!res.ok && data.error) {
              lineError = data.error; // เช่น สาขายังไม่ได้ตั้ง LINE OA — ไม่ต้องลองห้องที่เหลือ
              break;
            }
          }
          if (lineError) {
            showToast("ยังไม่ได้ส่งบิลเข้า LINE: " + lineError, "error");
          } else {
            showToast(`📱 ส่งบิลใหม่เข้า LINE ${lineSent}/${newBills.length} ห้อง (ห้องที่เหลือยังไม่ผูก LINE หรือส่งไม่สำเร็จ)`, "info");
          }
          setInvoices(await DatabaseService.getInvoices(property.id));
        } catch (e: any) {
          showToast("ส่งบิลใหม่เข้า LINE ไม่สำเร็จ: " + (e?.message || e), "error");
        }
      }
    }
  };

  // ผู้เช่าเซ็นสัญญาผ่านลิงก์ LINE แล้ว (พบจากเซิร์ฟเวอร์) → บันทึกลายเซ็นลงสัญญาในเครื่อง
  const handleRemoteContractSigned = useCallback(
    (contractId: string, tenantSig: string, landlordSig: string | undefined, signedAt: string) => {
      setContracts((prev) =>
        prev.map((c) =>
          c.id === contractId
            ? { ...c, signatureUrl: tenantSig, status: "active", signedAt, ...(landlordSig ? { landlordSignatureUrl: landlordSig } : {}) }
            : c
        )
      );
      DatabaseService.updateContractSignature(contractId, tenantSig, landlordSig, signedAt)
        .then(() => applyContractRevision(contractId))
        .catch(() => {});
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // สัญญาฉบับแก้ไขถูกเซ็นแล้ว → ฉบับเดิม "ถูกแทนที่" + ค่าบริการของห้องเปลี่ยนตามฉบับใหม่ (บิลรอบถัดไปคิดตาม)
  const applyContractRevision = async (contractId: string) => {
    const updated = await DatabaseService.activateContractRevision(contractId);
    if (!updated) return;
    setContracts(await DatabaseService.getContracts(property.id));
    setRooms(await DatabaseService.getRooms(property.id));
  };

  // สร้างสัญญาฉบับแก้ไขจากฉบับที่เซ็นแล้ว (เช่น เพิ่มตู้เย็น) — ได้ฉบับใหม่ "รอลงนาม"
  const handleCreateContractRevision = async (base: ContractItem, changes: Partial<ContractItem>) => {
    try {
      const created = await DatabaseService.createContractRevision(base, changes);
      setContracts((prev) => [created, ...prev]);
      showToast(`สร้างสัญญาฉบับแก้ไข ${created.contractNumber} แล้ว — ตรวจแล้วกด "ส่งให้ผู้เช่าเซ็นทาง LINE"`, "success");
      return created;
    } catch (e: any) {
      showToast("สร้างสัญญาฉบับแก้ไขไม่สำเร็จ: " + (e?.message || e), "error");
      return null;
    }
  };

  // Handler: ผู้เช่าขอค้างชำระ — เปลี่ยนสถานะบิลเป็น "deferred" (ยังจ่ายได้ตามปกติ)
  // ยอดจะถูกยกไปรวมกับบิลเดือนถัดไปตอนกด "คำนวณและออกบิลรอบเดือน" (พร้อมค่าปรับชำระล่าช้า)
  const handleDeferInvoice = async (invoiceId: string) => {
    const target = invoices.find((i) => i.id === invoiceId);
    if (!target) return;
    await DatabaseService.updateInvoiceStatus(invoiceId, "deferred", undefined, {
      status: "deferred",
      paidAmount: target.paidAmount,
      remainingAmount: target.remainingAmount,
    });
    setInvoices((prev) => prev.map((inv) => (inv.id === invoiceId ? { ...inv, status: "deferred" } : inv)));

    // ถ้ามีบิลใหม่กว่าที่ยังไม่จ่ายอยู่แล้ว (ห้อง+ผู้เช่าเดียวกัน) → รวมยอดเข้าบิลนั้นทันที
    // ถ้ายังไม่มี → รอยกตอนกดคำนวณบิลครั้งถัดไป (handleGenerateMonthlyInvoices)
    const isMonthlyBillNo = (no: string) => /^INV-\d{6}-/.test(no || "");
    const isNewer = (inv: Invoice) =>
      invoiceDateKey(inv) > invoiceDateKey(target) ||
      (invoiceDateKey(inv) === invoiceDateKey(target) && inv.id > target.id);
    const nextBill = invoices
      .filter(
        (inv) =>
          inv.id !== target.id &&
          inv.roomNumber === target.roomNumber &&
          inv.tenantName === target.tenantName &&
          isMonthlyBillNo(inv.invoiceNumber) &&
          (inv.status === "unpaid" || inv.status === "overdue") &&
          isNewer(inv) &&
          !(inv.items || []).some((it) => it.name.includes(`(${target.invoiceNumber})`))
      )
      .sort((a, b) => (invoiceDateKey(a) + a.id < invoiceDateKey(b) + b.id ? 1 : -1))[0];

    const owed =
      target.status === "partial"
        ? Number(target.remainingAmount ?? target.totalAmount - (target.paidAmount || 0))
        : Number(target.totalAmount) || 0;
    const roomContract = contracts.find((c) => c.roomNumber === target.roomNumber && c.status === "active");
    const lateFeeRate = Number(roomContract?.lateFeePerDay ?? branchSettings.lateFeePerDay ?? 0) || 0;
    const dueTime = new Date(target.dueDate).getTime();
    const daysLate = Number.isFinite(dueTime) ? Math.max(0, Math.floor((Date.now() - dueTime) / 86400000)) : 0;
    const lateFee = daysLate * lateFeeRate;

    const addedItems: InvoiceItem[] = [];
    if (owed > 0) addedItems.push({ name: `ยอดค้างชำระยกมา (${target.invoiceNumber})`, amount: owed });
    if (lateFee > 0) {
      addedItems.push({
        name: `ค่าปรับชำระล่าช้า ${daysLate} วัน (${target.invoiceNumber})`,
        units: daysLate,
        rate: lateFeeRate,
        amount: lateFee,
      });
    }

    if (!nextBill) {
      // ยังไม่มีบิลถัดไป → ไม่ออกบิลใหม่เอง (ผู้ใช้ 2026-11-12: ต้องกดคำนวณก่อน)
      // ยอดจะถูกยกเข้าบิลตอนกด "คำนวณและออกบิลรอบเดือน" ครั้งถัดไป (handleGenerateMonthlyInvoices)
      showToast(`บันทึกแล้ว: ห้อง ${target.roomNumber} ขอค้างชำระ — ยอดจะรวมเข้าบิลถัดไปตอนกดคำนวณบิล`, "info");
      return;
    }

    const newItems = [...(nextBill.items || []), ...addedItems];
    const newTotal = (Number(nextBill.totalAmount) || 0) + owed + lateFee;
    const newRemaining = Math.max(0, newTotal - (Number(nextBill.paidAmount) || 0));

    await DatabaseService.updateInvoiceStatus(nextBill.id, nextBill.status as "unpaid" | "overdue", undefined, {
      status: nextBill.status,
      items: newItems,
      totalAmount: newTotal,
      paidAmount: nextBill.paidAmount,
      remainingAmount: newRemaining,
    });
    await DatabaseService.updateInvoiceStatus(target.id, "carried_forward", undefined, {
      status: "carried_forward",
      paidAmount: target.paidAmount,
      remainingAmount: target.remainingAmount,
    });
    setInvoices((prev) =>
      prev.map((inv) =>
        inv.id === nextBill.id
          ? { ...inv, items: newItems, totalAmount: newTotal, remainingAmount: newRemaining }
          : inv.id === target.id
            ? { ...inv, status: "carried_forward" }
            : inv
      )
    );
    showToast(
      `ห้อง ${target.roomNumber}: ยกยอดค้าง ฿${(owed + lateFee).toLocaleString()} ไปรวมกับบิล ${nextBill.invoiceNumber} แล้ว (ยอดใหม่ ฿${newTotal.toLocaleString()})${nextBill.lineDeliveryStatus === "sent" ? " — บิลนี้เคยส่ง LINE ไปแล้ว ควรส่งใหม่" : ""}`,
      "success"
    );
  };

  // Handler: Batch Send LINE Invoices
  const [isSendingLineBatch, setIsSendingLineBatch] = useState<boolean>(false);
  const handleSendLineAllInvoices = async () => {
    const unpaid = invoices.filter((i) => i.status !== "paid" && i.status !== "carried_forward");
    if (unpaid.length === 0) {
      showToast("ไม่มีบิลค้างชำระที่ต้องส่งเข้า LINE ในขณะนี้", "info");
      return;
    }

    setIsSendingLineBatch(true);
    try {
      const res = await fetch("/api/line/send-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...accountAuthHeader() },
        body: JSON.stringify({ mode: "batch", propertyId: property.id }),
      });
      const data = await res.json();
      if (data.success) {
        // แยกให้เห็นว่าห้องไหนถึงจริง / รอผูก LINE / ไม่สำเร็จ (เดิมรวมห้องที่ยังไม่ผูกว่าส่งแล้ว — 2026-12-23)
        const list = (rs?: string[]) => (rs && rs.length ? ` (${rs.slice(0, 8).join(", ")}${rs.length > 8 ? " …" : ""})` : "");
        const pending: string[] = data.pendingRooms || [];
        const failed: string[] = data.failedRooms || [];
        const summary =
          `ส่งถึง LINE ${data.realSent ?? 0} ห้อง${list(data.deliveredRooms)}` +
          (pending.length ? `\nยังไม่ได้ส่ง — รอผูก LINE ${pending.length} ห้อง${list(pending)}` : "") +
          (failed.length ? `\nส่งไม่สำเร็จ ${failed.length} ห้อง${list(failed)}` : "");
        if (pending.length || failed.length) globalPopup.show({ level: "warning", title: "ผลการส่งบิลเข้า LINE", message: summary, hideCancel: true });
        else showToast(`📱 ${summary}`, "success");
        const freshInvs = await DatabaseService.getInvoices(property.id);
        setInvoices(freshInvs);
      } else {
        showToast("เกิดข้อผิดพลาดในการส่ง LINE: " + (data.error || "ไม่ทราบสาเหตุ"), "error");
      }
    } catch (e: any) {
      showToast("ไม่สามารถส่ง LINE ได้: " + e.message, "error");
    } finally {
      setIsSendingLineBatch(false);
    }
  };

  // Handler: Verify slip (AI & Manual Verification with Anti-Fake & Deduplication)
  const handleVerifySlip = async (
    invoiceId: string,
    slipData?: {
      transRef?: string;
      bankName?: string;
      senderName?: string;
      transferTime?: string;
      amount?: number;
      slipUrl?: string;
      isFake?: boolean;
    }
  ) => {
    showToast("การตรวจสลิปทำอัตโนมัติเมื่อผู้เช่าส่งรูปสลิปผ่าน LINE", "warning");
  };

  const handleRejectSlip = async (invoiceId: string, reason?: string) => {
    const targetInv = invoices.find((i) => i.id === invoiceId);
    const rejectReason = reason || "ยอดเงินไม่ตรง หรือภาพสลิปไม่สมบูรณ์";

    await DatabaseService.updateInvoiceStatus(invoiceId, "unpaid", undefined, {
      slipStatus: "action_needed",
      slipRejectReason: rejectReason,
    });

    setInvoices((prev) =>
      prev.map((inv) =>
        inv.id === invoiceId
          ? { ...inv, slipStatus: "action_needed", slipRejectReason: rejectReason }
          : inv
      )
    );

    // ส่งข้อความ LINE แจ้งเตือนผู้เช่าว่าสลิปไม่ผ่าน
    fetch("/api/line/notify-slip", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...accountAuthHeader() },
      body: JSON.stringify({
        invoiceId,
        action: "reject",
        reason: rejectReason,
        propertyId: property.id,
      }),
    }).catch((err) => console.warn("[NOTIFY-SLIP] Notify reject failed:", err));

    showToast(`ปฏิเสธสลิปบิลห้อง ${targetInv?.roomNumber || invoiceId} เรียบร้อย (${rejectReason})`, "warning");
  };

  // Handler: Mark invoice as paid (เชื่อมต่อระบบ AI Slip Verification)
  const handleMarkAsPaid = async (
    invoiceId: string,
    paymentMethod: "cash" | "promptpay" | "transfer" = "cash"
  ) => {
    try {
      const targetInv = invoices.find((i) => i.id === invoiceId);
      if (!targetInv) return;
      const totalAmount = Number(targetInv.totalAmount) || 0;
      const nowFormatted = new Date().toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) + " น.";
      const nowIso = new Date().toISOString();

      // 1. บันทึกสถานะชำระแล้วลงในฐานข้อมูล
      await DatabaseService.updateInvoiceStatus(invoiceId, "paid", totalAmount, {
        slipStatus: "passed",
        slipVerifiedBy: "manual",
        slipVerifiedAt: nowIso,
        paymentMethod,
      });

      // 2. อัปเดต Local State ของ Invoices ทันที
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === invoiceId
            ? {
                ...inv,
                status: "paid",
                paidAmount: totalAmount,
                remainingAmount: 0,
                paidAt: nowFormatted,
                slipStatus: "passed",
                slipVerifiedBy: "manual",
                slipVerifiedAt: nowIso,
                paymentMethod,
              }
            : inv
        )
      );

      // 3. ปลดสถานะค้างชำระ (overdue) ของห้องพัก หากไม่มีบิลค้างชำระอื่น
      const room = rooms.find((r) => r.roomNumber === targetInv.roomNumber);
      if (room && room.status === "overdue") {
        const remainingUnpaid = invoices.some(
          (i) => i.roomNumber === targetInv.roomNumber && i.id !== invoiceId && i.status !== "paid" && i.status !== "carried_forward"
        );
        if (!remainingUnpaid) {
          await DatabaseService.updateRoomStatus(room.id, "occupied");
          setRooms((prev) =>
            prev.map((r) => (r.id === room.id ? { ...r, status: "occupied" } : r))
          );
        }
      }

      // 4. อัปเดต Active Modal ถ้ากำลังเปิดดูบิลนี้อยู่
      if (activeInvoice && activeInvoice.id === invoiceId) {
        setActiveInvoice({
          ...activeInvoice,
          status: "paid",
          paidAmount: totalAmount,
          remainingAmount: 0,
          paidAt: nowFormatted,
          paymentMethod,
        });
      }

      // 5. ส่ง Digital Receipt เข้า LINE ผู้เช่าอัตโนมัติ (ถ้าผู้เช่าผูกบัญชี LINE ไว้แล้ว)
      //    (รวมเงินสด) เป็นใบเสร็จแบบเดียวกับหน้า "ระบบออกใบเสร็จรับเงิน" — ส่งซ้ำได้จากหน้านั้น
      fetch("/api/line/notify-slip", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...accountAuthHeader() },
        body: JSON.stringify({
          invoiceId,
          action: "approve",
          propertyId: property.id,
          paymentMethod,
        }),
      }).catch((err) => console.warn("[NOTIFY-SLIP] Notify approve failed:", err));

      showToast(
        `✓ รับชำระเงิน${paymentMethod === "cash" ? "สด" : ""} ห้อง ${targetInv.roomNumber} (฿${totalAmount.toLocaleString()}) เรียบร้อยแล้ว — ส่งใบเสร็จเข้า LINE ผู้เช่าให้อัตโนมัติ`,
        "success"
      );
    } catch (err: any) {
      console.error("handleMarkAsPaid error:", err);
      showToast("เกิดข้อผิดพลาดในการบันทึกรับชำระเงิน: " + (err?.message || "ไม่ทราบสาเหตุ"), "error");
    }
  };

  // ยืนยันรับชำระด้วยมือ: ถามวิธีชำระก่อน (เงินสด / โอน-พร้อมเพย์) เพื่อบันทึกลงบิลและใบเสร็จ
  const requestMarkAsPaid = (invoiceId: string) => setPayMethodInvoiceId(invoiceId);

  // Handler: Add Tenant (with optional Room Assignment)
  const handleAddTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTenantForm.fullName || !newTenantForm.phone) {
      showToast("กรุณากรอกชื่อ-นามสกุล และเบอร์โทรศัพท์", "warning");
      return;
    }

    const created = await DatabaseService.createTenant({
      tenantType: "monthly",
      fullName: newTenantForm.fullName,
      phone: newTenantForm.phone,
      idCard: newTenantForm.idCard,
      emergencyContact: newTenantForm.emergencyContact,
      lineId: newTenantForm.lineId,
      vehiclePlate: newTenantForm.vehiclePlate,
    });

    if (created) {
      // If a room was selected, assign tenant to that room
      if (newTenantForm.roomId) {
        await DatabaseService.assignTenantToRoom(created.id, newTenantForm.roomId);
        setRooms((prev) =>
          prev.map((r) =>
            r.id === newTenantForm.roomId
              ? { ...r, status: "occupied", currentTenant: created }
              : r
          )
        );
      }

      setTenants((prev) => [created, ...prev]);
      setIsAddTenantOpen(false);
      setNewTenantForm({
        fullName: "",
        phone: "",
        idCard: "",
        emergencyContact: "",
        lineId: "",
        vehiclePlate: "",
        roomId: "",
      });
      showToast("เพิ่มข้อมูลผู้เช่าและบันทึกเข้าห้องพักเรียบร้อยแล้ว", "success");
    } else {
      showToast("เกิดข้อผิดพลาดในการเพิ่มผู้เช่า", "error");
    }
  };

  // Handler: Add Daily Booking (Synchronized with Rooms Database)
  const handleAddBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBookingForm.guestName.trim()) {
      showToast("กรุณากรอกชื่อและนามสกุลผู้เข้าพัก", "warning");
      return;
    }
    const cleanPhone = (newBookingForm.guestPhone || "").replace(/\D/g, "");
    if (!isValidThaiPhone(cleanPhone)) {
      showToast("เบอร์โทรศัพท์ไม่ถูกต้อง (ต้องเป็น 10 หลัก ขึ้นต้นด้วย 0)", "warning");
      return;
    }
    const cleanId = (newBookingForm.idCard || "").replace(/\D/g, "");
    if (!cleanId) {
      showToast("กรุณากรอกเลขประจำตัวประชาชน 13 หลัก", "warning");
      return;
    }
    if (!isValidThaiIdCard(cleanId)) {
      showToast("เลขประจำตัวประชาชนไม่ถูกต้องตามมาตรฐาน 13 หลัก (กรุณาตรวจสอบความถูกต้องและ Checksum)", "warning");
      return;
    }
    if (!newBookingForm.roomNumber) {
      showToast("กรุณาเลือกห้องพักว่างที่ต้องการจอง", "warning");
      return;
    }

    const targetRoom = rooms.find((r) => r.roomNumber === newBookingForm.roomNumber);
    if (!targetRoom) {
      showToast(`ไม่พบห้อง ${newBookingForm.roomNumber}`, "error");
      return;
    }

    // บันทึกการจองห้องพักรายวัน (Daily Booking) ตาม Requirement 1
    const checkIn = new Date(newBookingForm.checkInDate);
    const checkOut = new Date(newBookingForm.checkOutDate);
    if (checkOut.getTime() <= checkIn.getTime()) {
      showToast("วันที่เช็คเอาท์ต้องอยู่หลังวันที่เช็คอินอย่างน้อย 1 วัน", "error");
      return;
    }
    // ห้องต้องว่างในช่วงวันที่จอง (ไม่ใช่แค่ว่างตอนนี้)
    const problem = roomBookingProblem(targetRoom, dailyBookings, newBookingForm.checkInDate, newBookingForm.checkOutDate, today);
    if (problem) {
      showToast(`จองห้อง ${targetRoom.roomNumber} ช่วงนี้ไม่ได้: ${problem}`, "error");
      return;
    }
    const diffTime = checkOut.getTime() - checkIn.getTime();
    const totalNights = Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)));
    const nightlyRateVal = Number(newBookingForm.nightlyRate) || 0;
    const keyDepositVal = Number(newBookingForm.depositAmount) || 0;
    // ช่อง roomDeposit ของฟอร์ม = "ค่าจองห้อง" (ส่วนหนึ่งของค่าห้อง เก็บตอนจอง — ผู้ใช้ขอ 2026-12-04)
    const bookingFeeVal = Number(newBookingForm.roomDeposit) || 0;
    const totalAmount = totalNights * nightlyRateVal;
    if (bookingFeeVal > totalAmount) {
      showToast(`ค่าจอง (฿${bookingFeeVal.toLocaleString()}) ต้องไม่เกินค่าห้องรวม (฿${totalAmount.toLocaleString()})`, "error");
      return;
    }

    // ตรวจซ้ำกับฐานข้อมูลก่อนบันทึก (เครื่องอื่นอาจเพิ่งจองห้องนี้ไป) + กันกดบันทึกซ้ำ
    if (savingBookingRef.current) return;
    savingBookingRef.current = true;
    try {
      const latest = await DatabaseService.fetchRoomBookings(targetRoom.roomNumber, property.id);
      const clash = overlappingBooking(latest, targetRoom.roomNumber, newBookingForm.checkInDate, newBookingForm.checkOutDate, today);
      if (clash) {
        showToast(`ห้อง ${targetRoom.roomNumber} เพิ่งถูกจองจากเครื่องอื่น (${clash.checkInDate} ถึง ${clash.checkOutDate}) กรุณารีเฟรชแล้วเลือกห้องหรือวันอื่น`, "error");
        return;
      }

      // บันทึกผู้เข้าพักรายวันเข้าทะเบียนผู้เช่าก่อน (tenant_type = daily) แล้วผูกการจองด้วย tenant_id
      // ผู้เข้าพักแต่ละครั้งเป็นแถวของตัวเอง ไม่จับคู่กับคนอื่นด้วยเบอร์หรือชื่อ
      const dailyTenant = await DatabaseService.createTenant({
        tenantType: "daily",
        propertyId: property.id,
        fullName: newBookingForm.guestName.trim(),
        phone: newBookingForm.guestPhone.trim(),
        idCard: newBookingForm.idCard || "",
        vehiclePlate: newBookingForm.vehiclePlate || "",
        // ผูกกับห้องตอนเช็คอิน (ตอนจองล่วงหน้าคนอื่นอาจยังพักอยู่)
        notes: `[ผู้เข้าพักรายวัน] ห้อง ${newBookingForm.roomNumber} (${newBookingForm.checkInDate} ถึง ${newBookingForm.checkOutDate})`,
        depositAmount: keyDepositVal,
      });

      const newBooking: DailyBooking = {
        id: `b-${Date.now()}`,
        propertyId: property.id,
        tenantId: dailyTenant?.id,
        roomNumber: newBookingForm.roomNumber,
        guestName: newBookingForm.guestName.trim(),
        guestPhone: newBookingForm.guestPhone.trim(),
        idCard: newBookingForm.idCard.trim(),
        vehiclePlate: newBookingForm.vehiclePlate?.trim() || "",
        checkInDate: newBookingForm.checkInDate,
        checkInTime: "14:00",
        checkOutDate: newBookingForm.checkOutDate,
        checkOutTime: "12:00",
        nights: totalNights,
        dailyRate: nightlyRateVal,
        totalRoomPrice: totalAmount,
        keyDeposit: keyDepositVal,
        roomDeposit: 0,
        bookingFee: bookingFeeVal,
        bookingFeePaidAt: bookingFeeVal > 0 ? new Date().toISOString() : undefined,
        electricCheckIn: targetRoom.currentElectricMeter,
        waterCheckIn: targetRoom.currentWaterMeter,
        status: "confirmed",
      };

      const saved = await DatabaseService.addDailyBooking(newBooking, property.id);
      setDailyBookings((prev) => [saved, ...prev]);

      // ใบเสร็จค่าจอง (รายรับวันจอง) — หักออกจากค่าห้องตอนเช็คอิน
      if (bookingFeeVal > 0) {
        await recordDailyReceipt(newBooking, "BK", [
          {
            name: `ค่าจองห้องพักรายวัน ห้อง ${newBooking.roomNumber} (หักจากค่าห้อง ${totalNights} คืน ${newBooking.checkInDate} ถึง ${newBooking.checkOutDate})`,
            amount: bookingFeeVal,
          },
        ], bookingFeeMethod);
      }

      if (dailyTenant) {
        setTenants((prev) => [dailyTenant, ...prev]);
      }

      // สถานะห้องไม่ถูกแก้ตอนจอง: ผังห้องคิดจากวันที่จองเอง (src/lib/daily-availability.ts)
      // Refresh branch rooms count
      const freshProps = await DatabaseService.getAllProperties();
      setBranches(freshProps);

      // Reset daily booking form state
      setNewBookingForm({
        bookingType: "daily",
        roomNumber: "",
        guestName: "",
        guestPhone: "",
        idCard: "",
        vehiclePlate: "",
        checkInDate: thaiDate(),
        checkOutDate: addDays(thaiDate(), 1),
        nightlyRate: 650,
        depositAmount: 500,
        roomDeposit: 0,
      });

      setIsNewBookingOpen(false);
      showToast(
        `จองห้อง ${newBooking.roomNumber} วันที่ ${newBooking.checkInDate} ถึง ${newBooking.checkOutDate} เรียบร้อยแล้ว${newBooking.checkInDate > today ? " (ห้องยังว่างจนถึงวันเช็คอิน)" : ""}`,
        "success"
      );
    } finally {
      savingBookingRef.current = false;
    }
  };

  /** ยกเลิกการจองที่ยังไม่เช็คอิน — ไม่คืนค่าจอง ใบเสร็จค่าจองเดิมยังอยู่ (ผู้ใช้เลือก 2026-12-24) */
  const handleCancelBooking = (bookingId: string) => {
    const booking = dailyBookings.find((b) => b.id === bookingId);
    if (!booking || booking.status !== "confirmed") {
      showToast("การจองนี้เช็คอินหรือยกเลิกไปแล้ว", "warning");
      return;
    }
    const fee = booking.bookingFeePaidAt ? Number(booking.bookingFee) || 0 : 0;
    globalPopup.warning(
      `ยกเลิกการจองห้อง ${booking.roomNumber}?`,
      `${booking.guestName} วันที่ ${booking.checkInDate} ถึง ${booking.checkOutDate}\n\n${
        fee > 0 ? `ค่าจอง ฿${fee.toLocaleString()} ไม่คืนให้ลูกค้า ใบเสร็จค่าจองยังอยู่ในระบบ` : "การจองนี้ไม่ได้เก็บค่าจอง"
      }\nยกเลิกแล้วย้อนกลับไม่ได้ ถ้าลูกค้าจะพักต้องจองใหม่`,
      async () => {
        try {
          const cancelled = await DatabaseService.cancelDailyBooking(booking.id);
          if (!cancelled) throw new Error("ไม่พบการจองที่ยกเลิกได้");
          setDailyBookings((prev) => prev.map((b) => (b.id === booking.id ? { ...b, status: "cancelled" } : b)));
          setRooms(await DatabaseService.getRooms(property.id));
          setBranches(await DatabaseService.getAllProperties());
          showToast(`ยกเลิกการจองห้อง ${booking.roomNumber} ของ${booking.guestName} แล้ว`, "success");
        } catch (e: any) {
          showToast("ยกเลิกการจองไม่สำเร็จ: " + (e?.message || e), "error");
        }
      },
      "ไม่ยกเลิก"
    );
  };

  /** ใบเสร็จรายวัน (ชำระแล้ว) → หน้าใบแจ้งหนี้ + รายรับ Dashboard · stage: BK = จอง, CI = เช็คอิน, CO = เช็คเอาท์ */
  const recordDailyReceipt = async (
    booking: DailyBooking,
    stage: "BK" | "CI" | "CO",
    items: InvoiceItem[],
    method: DailyPayMethod
  ): Promise<Invoice> => {
    const now = new Date();
    const dateStr = now.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
    const inv: Invoice = {
      id: `inv-daily-${stage.toLowerCase()}-${Date.now()}-${booking.roomNumber}`,
      propertyId: property.id,
      invoiceNumber: DatabaseService.nextInvoiceNumber(`INV-D${stage}-${dateStr.replace(/-/g, "")}-${booking.roomNumber}`, property.id),
      roomNumber: booking.roomNumber,
      tenantId: booking.tenantId,
      tenantName: `${booking.guestName} (รายวัน)`,
      tenantPhone: booking.guestPhone || "-",
      billingDate: dateStr,
      dueDate: dateStr,
      status: "paid",
      paidAt: now.toISOString(),
      paymentMethod: method,
      invoiceType: "custom",
      items,
      totalAmount: items.reduce((sum, it) => sum + (Number(it.amount) || 0), 0),
    };
    await DatabaseService.createDirectInvoice(inv);
    setInvoices((prev) => [inv, ...prev]);
    return inv;
  };

  /** กดเช็คอิน → เปิดหน้ารับเงิน (ค่าห้องที่เหลือ + มัดจำคีย์การ์ด) */
  const handleDailyCheckIn = async (bookingId: string, roomNumber: string) => {
    const room = rooms.find((r) => r.roomNumber === roomNumber);
    const booking = dailyBookings.find((b) => b.id === bookingId) || (room && currentBooking(room, dailyBookings, today));
    if (!booking) {
      showToast(`ไม่พบการจองของห้อง ${roomNumber}`, "error");
      return;
    }
    const problem = checkInProblem(room, booking, dailyBookings, today);
    if (problem) {
      showToast(`เช็คอินห้อง ${roomNumber} ยังไม่ได้: ${problem}`, "warning");
      return;
    }
    setSelectedRoom(null);
    setDailyCheckInBooking(booking);
  };

  const handleConfirmDailyCheckIn = async ({
    booking,
    keyDeposit,
    paymentMethod,
  }: {
    booking: DailyBooking;
    keyDeposit: number;
    paymentMethod: DailyPayMethod;
  }) => {
    const bookingId = booking.id;
    const roomNumber = booking.roomNumber;
    try {
      const targetRoom = rooms.find((r) => r.roomNumber === roomNumber);
      const problem = checkInProblem(targetRoom, booking, dailyBookings, today);
      if (problem) {
        showToast(`เช็คอินห้อง ${roomNumber} ยังไม่ได้: ${problem}`, "warning");
        return;
      }
      const { roomTotal, feePaid, roomRemaining } = dailyRoomAmounts(booking);
      const items: InvoiceItem[] = [];
      if (roomRemaining > 0) {
        items.push({
          name: `ค่าห้องพักรายวัน (${booking.nights || 1} คืน: ${booking.checkInDate} ถึง ${booking.checkOutDate})${feePaid > 0 ? ` ${roomTotal.toLocaleString()} หักค่าจอง ${feePaid.toLocaleString()}` : ""}`,
          amount: roomRemaining,
        });
      }
      if (keyDeposit > 0) {
        items.push({ name: "มัดจำคีย์การ์ด / กุญแจ (คืนตอนเช็คเอาท์)", amount: keyDeposit });
      }
      if (items.length > 0) await recordDailyReceipt(booking, "CI", items, paymentMethod);
      const paidAt = new Date().toISOString();
      await DatabaseService.updateDailyBooking(bookingId, {
        status: "checked_in",
        keyDeposit,
        checkInPaidAt: paidAt,
        electricCheckIn: targetRoom?.currentElectricMeter,
        waterCheckIn: targetRoom?.currentWaterMeter,
      });
      setDailyCheckInBooking(null);
      const registered = booking.tenantId ? tenants.find((t) => t.id === booking.tenantId) : undefined;
      const guest = registered && targetRoom ? { ...registered, roomNumber, roomId: targetRoom.id } : undefined;
      if (targetRoom) {
        await DatabaseService.updateRoomStatus(targetRoom.id, "daily");
      }
      setDailyBookings((prev) =>
        prev.map((item) =>
          item.id === bookingId
            ? {
                ...item,
                status: "checked_in",
                keyDeposit,
                checkInPaidAt: paidAt,
                electricCheckIn: targetRoom?.currentElectricMeter,
                waterCheckIn: targetRoom?.currentWaterMeter,
              }
            : item
        )
      );
      setRooms((prev) =>
        prev.map((r) => (r.roomNumber === roomNumber ? { ...r, status: "daily", currentTenant: guest || r.currentTenant } : r))
      );
      if (guest) setTenants((prev) => prev.map((t) => (t.id === guest.id ? guest : t)));
      const freshProps = await DatabaseService.getAllProperties();
      setBranches(freshProps);
      showToast(`เช็คอินห้อง ${roomNumber} เรียบร้อย — รับเงิน ฿${(roomRemaining + keyDeposit).toLocaleString()} (ค่าห้อง ${roomRemaining.toLocaleString()} + มัดจำ ${keyDeposit.toLocaleString()}) ✓`, "success");
    } catch (err) {
      console.error(err);
      showToast("เกิดข้อผิดพลาดในการเช็คอิน", "error");
    }
  };

  const handleDailyCheckOut = (bookingId: string, roomNumber: string, keyDeposit: number) => {
    const targetRoom = rooms.find((r) => r.roomNumber === roomNumber);
    // หาด้วยรหัสก่อน แล้วค่อยหาคนที่เช็คอินอยู่ในห้อง (ห้องเดียวมีการจองล่วงหน้าของคนอื่นได้)
    const existing =
      dailyBookings.find((b) => b.id === bookingId) ||
      dailyBookings.find((b) => b.roomNumber === roomNumber && b.status === "checked_in");
    const booking: DailyBooking = existing || {
      id: bookingId || `b-${roomNumber}-${Date.now()}`,
      roomNumber,
      guestName: targetRoom?.currentTenant?.fullName || "ลูกค้าห้อง " + roomNumber,
      guestPhone: targetRoom?.currentTenant?.phone || "-",
      checkInDate: thaiDate(),
      checkInTime: "14:00",
      checkOutDate: thaiDate(),
      checkOutTime: "12:00",
      nights: 1,
      dailyRate: targetRoom?.dailyRate || 0,
      totalRoomPrice: targetRoom?.dailyRate || 0,
      keyDeposit: keyDeposit || 0,
      roomDeposit: 0,
      electricCheckIn: targetRoom?.currentElectricMeter ?? 0,
      waterCheckIn: targetRoom?.currentWaterMeter ?? 0,
      status: "checked_in" as const,
    };
    setSelectedRoom(null);
    setDailyCheckoutBooking(booking);
  };

  const handleConfirmDailyCheckout = async ({
    booking,
    extraCharges,
    extraNote,
    paymentMethod: dailyPaymentMethod,
    electricPrev,
    electricCurr,
    waterPrev,
    waterCurr,
    chargeUtilities,
    electricCost,
    waterCost,
    elecUnits: passedElecUnits,
    waterUnits: passedWaterUnits,
  }: {
    booking: DailyBooking;
    extraCharges: number;
    extraNote: string;
    paymentMethod: DailyPayMethod;
    electricPrev?: number;
    electricCurr?: number;
    waterPrev?: number;
    waterCurr?: number;
    chargeUtilities?: boolean;
    electricCost?: number;
    waterCost?: number;
    elecUnits?: number;
    waterUnits?: number;
  }) => {
    const now = new Date();
    const dateStr = thaiDate(now);
    // ยอดตามขั้นตอนใหม่ (จอง/เช็คอิน/เช็คเอาท์) — src/components/dashboard/daily-checkout-modal.tsx
    const amounts = dailyCheckoutAmounts(booking, extraCharges || 0);
    const totalAmount = amounts.collect;

    const targetRoom = rooms.find((r) => r.roomNumber === booking.roomNumber);
    // ตรวจซ้ำกับเลขล่าสุดของห้อง ก่อนบันทึกอะไรทั้งนั้น
    const meterProblem = meterDecreaseMessage(
      { prev: targetRoom?.currentElectricMeter ?? electricPrev ?? 0, curr: electricCurr },
      { prev: targetRoom?.currentWaterMeter ?? waterPrev ?? 0, curr: waterCurr }
    );
    if (meterProblem) {
      showToast(meterProblem, "warning");
      return;
    }
    const elecUnits = passedElecUnits !== undefined ? passedElecUnits : Math.max(0, (electricCurr ?? 0) - (electricPrev ?? 0));
    const waterUnits = passedWaterUnits !== undefined ? passedWaterUnits : Math.max(0, (waterCurr ?? 0) - (waterPrev ?? 0));

    const items: InvoiceItem[] = [];
    if (amounts.roomDue > 0) {
      items.push({
        name: `ค่าห้องพักรายวัน (${booking.nights || 1} คืน: ${booking.checkInDate} ถึง ${booking.checkOutDate})${amounts.feePaid > 0 ? ` หักค่าจอง ${amounts.feePaid.toLocaleString()}` : ""}`,
        amount: amounts.roomDue,
      });
    }
    // ค่าบริการเสริม: ส่วนที่หักจากมัดจำแล้วไม่นับซ้ำ (มัดจำนับเป็นรายรับตอนเช็คอินแล้ว) — เก็บเพิ่มเฉพาะส่วนที่เกินมัดจำ
    const extrasToCollect = amounts.extras - amounts.covered;
    if (extrasToCollect > 0) {
      items.push({
        name: (extraNote.trim() || "ค่าบริการเพิ่มเติม / เครื่องดื่ม / ค่าปรับ") + (amounts.covered > 0 ? ` (ส่วนที่เกินมัดจำ)` : ""),
        amount: extrasToCollect,
      });
    }

    // เมื่อมิเตอร์เปลี่ยน นำข้อมูลมาคิดคำนวณ: หากเลือกคิดในบิลจะเพิ่มยอดเงิน หากไม่เลือกจะแสดงเป็นข้อมูลต้นทุนรวมในค่าห้อง
    if (electricCurr !== undefined) {
      const isCharged = false;
      items.push({
        name: `ค่าไฟฟ้า (${electricPrev ?? targetRoom?.currentElectricMeter ?? 0} -> ${electricCurr} ขยับไป ${elecUnits} หน่วย @ ฿${property.electricRate}${isCharged ? "" : " - รวมในค่าห้องแล้ว"})`,
        units: elecUnits,
        rate: property.electricRate,
        amount: isCharged ? (electricCost || 0) : 0,
        meterPrev: electricPrev ?? targetRoom?.currentElectricMeter ?? 0,
        meterCurr: electricCurr,
      });
    }
    if (waterCurr !== undefined) {
      const isCharged = false;
      items.push({
        name: `ค่าน้ำประปา (${waterPrev ?? targetRoom?.currentWaterMeter ?? 0} -> ${waterCurr} ขยับไป ${waterUnits} หน่วย @ ฿${property.waterRate}${isCharged ? "" : " - รวมในค่าห้องแล้ว"})`,
        units: waterUnits,
        rate: property.waterRate,
        amount: isCharged ? (waterCost || 0) : 0,
        meterPrev: waterPrev ?? targetRoom?.currentWaterMeter ?? 0,
        meterCurr: waterCurr,
      });
    }

    const newInvoice: Invoice = {
      id: `inv-daily-${Date.now()}-${booking.roomNumber}`,
      propertyId: property.id,
      invoiceNumber: DatabaseService.nextInvoiceNumber(`INV-DCO-${dateStr.replace(/-/g, "")}-${booking.roomNumber}`, property.id),
      tenantId: booking.tenantId,
      roomNumber: booking.roomNumber,
      tenantName: `${booking.guestName} (รายวัน)`,
      tenantPhone: booking.guestPhone || "-",
      billingDate: dateStr,
      dueDate: dateStr,
      status: "paid",
      paidAt: now.toISOString(),
      paymentMethod: dailyPaymentMethod,
      invoiceType: "custom",
      items,
      totalAmount,
    };

    try {
      // 1. ใบเสร็จเช็คเอาท์ (เฉพาะยอดที่เก็บเพิ่ม) → หน้าใบแจ้งหนี้ + รายรับ Dashboard
      //    การจองแบบเก่า (ยังไม่เก็บตอนเช็คอิน) = ค่าห้องคงเหลือ + ค่าบริการเสริม เหมือนเดิม
      const hasCharge = newInvoice.totalAmount > 0 || !amounts.paidAtCheckIn;
      if (hasCharge) await DatabaseService.createDirectInvoice(newInvoice);

      // 1.1 คืนมัดจำคีย์การ์ด (เก็บเป็นรายรับตอนเช็คอิน) → รายจ่ายหมวด "คืนมัดจำ" ยอดที่คืนจริง
      if (amounts.paidAtCheckIn && amounts.refund > 0) {
        try {
          const refund = await DatabaseService.addExpense({
            propertyId: property.id,
            category: "deposit_refund",
            title: `คืนมัดจำคีย์การ์ด/กุญแจ ห้อง ${booking.roomNumber} (รายวัน)`,
            amount: amounts.refund,
            date: now.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }),
            paidTo: booking.guestName || "ผู้เข้าพักรายวัน",
            notes: `มัดจำ ${amounts.keyDeposit}${amounts.covered > 0 ? ` - หักค่าบริการเสริม/ค่าเสียหาย ${amounts.covered}` : ""}`,
          });
          setExpenses((prev) => [refund, ...prev]);
        } catch (e) {
          console.warn("[DAILY CHECKOUT] record deposit refund failed:", e);
        }
      }

      // 2. ปลดสถานะการจองรายวัน
      await DatabaseService.removeDailyBooking(booking.id, booking.roomNumber);
      // 2.1 เก็บวันที่ออกจริงไว้ในทะเบียนผู้เช่า (การจองถูกลบแล้ว)
      const checkoutDay = now.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
      const tenantsAfterCheckout = await DatabaseService.markDailyGuestCheckedOut(booking, checkoutDay);
      setTenants((prev) =>
        prev.map((t) => tenantsAfterCheckout.find((u) => u.id === t.id) || t)
      );

      // 3. ปรับสถานะห้องเป็น "รอทำความสะอาด" (cleaning) พร้อมบันทึกมิเตอร์จริงที่ขยับลงในฐานข้อมูล
      if (targetRoom) {
        await DatabaseService.updateRoomStatus(targetRoom.id, "cleaning");
        if (electricCurr !== undefined && waterCurr !== undefined) {
          await DatabaseService.saveMeterReading(
            targetRoom.id,
            electricCurr,
            waterCurr,
            electricPrev ?? targetRoom.currentElectricMeter,
            waterPrev ?? targetRoom.currentWaterMeter,
            dateStr.slice(0, 7),
            property.id
          );
        }
      }

      // 4. อัปเดต Local State ทั้งหมดแบบทันที (Fast UX)
      if (hasCharge) setInvoices((prev) => [newInvoice, ...prev]);
      setDailyBookings((prev) => prev.filter((item) => item.id !== booking.id));
      setRooms((prev) =>
        prev.map((r) =>
          r.roomNumber === booking.roomNumber
            ? {
                ...r,
                status: "cleaning",
                currentElectricMeter: electricCurr !== undefined ? electricCurr : r.currentElectricMeter,
                currentWaterMeter: waterCurr !== undefined ? waterCurr : r.currentWaterMeter,
              }
            : r
        )
      );

      // Refresh branch room counts
      const freshProps = await DatabaseService.getAllProperties();
      setBranches(freshProps);

      // ปิด Modal
      setDailyCheckoutBooking(null);

      showToast(
        `เช็คเอาท์ห้อง ${booking.roomNumber} เรียบร้อย — ${totalAmount > 0 ? `เก็บเพิ่ม ฿${totalAmount.toLocaleString()} · `: ""}คืนมัดจำ ฿${amounts.refund.toLocaleString()} · มิเตอร์ ไฟ +${elecUnits} น้ำ +${waterUnits} หน่วย`,
        "success"
      );
    } catch (err) {
      console.error("Error during daily checkout:", err);
      showToast("เกิดข้อผิดพลาดในการเช็คเอาท์", "error");
    }
  };

  // Handler: Add Contract (Branch-Isolated & Room Synchronized)
  // ห้องที่ผังขึ้นว่างแต่ยังมีสัญญาใช้งานอยู่ (2026-12-23) — แสดงแถบเตือน + ปุ่มผูกผู้เช่ากลับเข้าห้อง
  const roomOrphans = React.useMemo(
    () =>
      isLoading
        ? []
        : (rooms
            .map((r) => orphanedOccupant(r, tenants, contracts))
            .filter(Boolean) as OrphanedOccupant[]),
    [isLoading, rooms, tenants, contracts]
  );
  const handleRelinkOrphan = (o: OrphanedOccupant) => {
    if (!o.tenant) return;
    const tenant = o.tenant;
    globalPopup.warning(
      `ผูก${tenant.fullName} กลับเข้าห้อง ${o.room.roomNumber}?`,
      `ห้องจะกลับเป็น "มีผู้เช่า" ตามสัญญา ${o.contract.contractNumber} (ไม่สร้างผู้เช่า/สัญญาใหม่ ประวัติเดิมอยู่ครบ)`,
      async () => {
        try {
          const ok = await DatabaseService.assignTenantToRoom(
            tenant.id,
            o.room.id,
            o.contract.endDate || undefined,
            o.contract.startDate || undefined
          );
          if (!ok) throw new Error("ไม่พบผู้เช่าในทะเบียน");
          await DatabaseService.logActivity(
            "UPDATE",
            "ROOM",
            `ผูกผู้เช่ากลับเข้าห้อง ${o.room.roomNumber}: ${tenant.fullName} (สัญญา ${o.contract.contractNumber}) — ผังห้องไม่ตรงกับสัญญา`,
            property.id
          );
          setRooms(await DatabaseService.getRooms(property.id));
          showToast(`ผูก${tenant.fullName} กลับเข้าห้อง ${o.room.roomNumber} แล้ว`, "success");
        } catch (e: any) {
          showToast("ผูกผู้เช่ากลับเข้าห้องไม่สำเร็จ: " + (e?.message || e), "error");
        }
      },
      "ยกเลิก"
    );
  };

  /** ทำสัญญารายเดือนทับช่วงที่มีคนจองรายวันล่วงหน้า → เตือนพร้อมวันที่ก่อน (true = หยุดรอผู้ใช้ยืนยัน) */
  const warnAdvanceBookings = (roomNumber: string | undefined, endDate: string | undefined, proceed: () => void): boolean => {
    if (!roomNumber) return false;
    const end = /^\d{4}-\d{2}-\d{2}/.test(endDate || "") ? endDate!.slice(0, 10) : "";
    const booked = upcomingBookings(dailyBookings, roomNumber, today).filter((b) => !end || b.checkInDate < end);
    if (booked.length === 0) return false;
    globalPopup.warning(
      `ห้อง ${roomNumber} มีคนจองรายวันไว้แล้ว`,
      `${booked.map((b) => `• ${b.guestName} ${b.checkInDate} ถึง ${b.checkOutDate}`).join("\n")}\n\nถ้าทำสัญญารายเดือนต่อ ผู้ที่จองไว้จะเช็คอินห้องนี้ไม่ได้`,
      proceed,
      "ยกเลิก"
    );
    return true;
  };

  const handleAddContract = async (
    newContract: Omit<ContractItem, "id" | "createdAt" | "contractNumber">,
    bookingsAccepted = false
  ) => {
    const dupActive = activeContractForRoom({ roomNumber: newContract.roomNumber, propertyId: property.id }, contracts);
    if (dupActive) {
      globalPopup.error(
        "ห้องนี้ยังมีสัญญาใช้งานอยู่",
        `ห้อง ${newContract.roomNumber} มีสัญญา ${dupActive.contractNumber} ของ${dupActive.tenantName} ใช้งานอยู่ — ระบบไม่ได้บันทึกสัญญาใหม่`
      );
      return;
    }
    if (
      !bookingsAccepted &&
      warnAdvanceBookings(newContract.roomNumber, newContract.endDate, () => void handleAddContract(newContract, true))
    ) {
      return;
    }
    const item = await DatabaseService.addContract({
      ...newContract,
      propertyId: property.id,
    });
    setContracts((prev) => [item, ...prev]);

    // Synchronize Room state to occupied with leaseEndDate and currentTenant
    setRooms((prev) =>
      prev.map((r) =>
        r.roomNumber === item.roomNumber
          ? {
              ...r,
              status: "occupied",
              leaseEndDate: item.endDate,
              currentTenant: {
                ...(tenants.find((t) => t.id === item.tenantId) || {}),
                id: item.tenantId || `t-${Date.now()}`,
                tenantType: "monthly",
                propertyId: property.id,
                fullName: item.tenantName,
                phone: item.tenantPhone,
                idCard: tenants.find((t) => t.id === item.tenantId)?.idCard || "-",
              },
            }
          : r
      )
    );

    // Refresh branch room counts
    const freshProps = await DatabaseService.getAllProperties();
    setBranches(freshProps);

    showToast(`สร้างสัญญาเช่า ${item.contractNumber} และอัปเดตสถานะห้อง ${item.roomNumber} เป็น "มีผู้เช่าแล้ว" เรียบร้อยแล้ว`, "success");
  };

  // Handler: Repairs (Branch-Isolated)
  const handleAddRepair = async (newRepair: Omit<RepairItem, "id" | "reportedAt">) => {
    const item = await DatabaseService.addRepair({
      ...newRepair,
      propertyId: property.id,
    });
    setRepairs((prev) => [item, ...prev]);
    showToast(`บันทึกการแจ้งซ่อมห้อง ${item.roomNumber} เรียบร้อยแล้ว`, "success");
  };

  /** ค่าซ่อมลงรายจ่ายให้ตอนปิดงาน (DatabaseService.syncRepairExpense) → ดึงมาแสดง และบอกผลต่อท้ายข้อความ */
  const refreshRepairExpenses = async (): Promise<string> => {
    const fresh = await DatabaseService.getExpenses(property.id);
    const total = (list: ExpenseItem[]) => list.filter((e) => e.category === "repairs").reduce((sum, e) => sum + e.amount, 0);
    const diff = total(fresh) - total(expenses);
    setExpenses(fresh);
    if (diff === 0) return "";
    return diff > 0 ? ` · ลงรายจ่ายค่าซ่อม ฿${diff.toLocaleString()} ให้แล้ว` : ` · ลดรายจ่ายค่าซ่อม ฿${(-diff).toLocaleString()} ให้แล้ว`;
  };

  // ใบรับแจ้งซ่อม / ใบงานช่าง: บันทึกช่าง นัดซ่อม รายละเอียด
  const handleUpdateRepair = async (id: string, patch: Partial<Omit<RepairItem, "id">>) => {
    try {
      const updated = await DatabaseService.updateRepair(id, patch);
      if (updated) setRepairs((prev) => prev.map((r) => (r.id === id ? updated : r)));
      const expenseNote = await refreshRepairExpenses();
      showToast(`บันทึกใบงานซ่อมเรียบร้อยแล้ว${expenseNote}`, "success");
    } catch (err: any) {
      showToast("บันทึกใบงานซ่อมลงฐานข้อมูลไม่สำเร็จ: " + (err?.message || err), "error");
    }
  };

  const handleUpdateRepairStatus = async (id: string, status: RepairItem["status"]) => {
    try {
      await DatabaseService.updateRepairStatus(id, status);
      setRepairs((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      const expenseNote = await refreshRepairExpenses();
      showToast(`อัปเดตสถานะการซ่อมเรียบร้อยแล้ว${expenseNote}`, "success");
    } catch (err: any) {
      showToast("อัปเดตสถานะไม่สำเร็จ (ยังไม่ถึงฐานข้อมูล): " + (err?.message || err), "error");
    }
  };

  // Handler: Branch Settings
  // ล็อกข้อสัญญา (รวมข้อที่ติ๊กออก) เป็นค่าเริ่มต้นของสาขา — หน้าลงทะเบียนผู้เช่า (2026-12-23)
  const handleSaveDefaultClauses = async (clauses: import("@/types/dormitory").ContractClause[]) => {
    const contractClauses = clauses.map((c) => ({ ...c }));
    setBranchSettings((prev) => ({ ...prev, contractClauses }));
    try {
      await DatabaseService.updateBranchSettings({ contractClauses }, property.id);
      showToast("ล็อกข้อสัญญาชุดนี้เป็นค่าเริ่มต้นของสาขาแล้ว — สัญญาถัดไปจะเริ่มจากชุดนี้", "success");
    } catch (err) {
      console.error("Error saving contract clauses:", err);
      showToast("ล็อกข้อสัญญาไม่สำเร็จ", "error");
    }
  };

  // ล็อกเงื่อนไขสัญญาเช่า (ข้อ 5 หน้าลงทะเบียนผู้เช่า) เป็นค่าเริ่มต้นของสาขา (2026-12-23)
  const handleSaveDefaultLeaseConditions = async (conditions: import("@/types/dormitory").LeaseConditionDefaults) => {
    const leaseConditions = { ...conditions, additionalRules: [...(conditions.additionalRules || [])] };
    setBranchSettings((prev) => ({ ...prev, leaseConditions }));
    try {
      await DatabaseService.updateBranchSettings({ leaseConditions }, property.id);
      showToast("ล็อกเงื่อนไขสัญญาเช่าชุดนี้เป็นค่าเริ่มต้นของสาขาแล้ว", "success");
    } catch (err) {
      console.error("Error saving lease conditions:", err);
      showToast("ล็อกเงื่อนไขสัญญาเช่าไม่สำเร็จ", "error");
    }
  };

  const handleSaveBranchSettings = async (updated: Partial<BranchSettingsDetail>) => {
    // ข้อสัญญาที่ล็อกไว้แก้จากหน้าลงทะเบียนผู้เช่าเท่านั้น — ฟอร์มตั้งค่าอาจถือค่าเก่าอยู่ ห้ามเขียนทับ
    const merged = {
      ...branchSettings,
      ...updated,
      contractClauses: branchSettings.contractClauses,
      leaseConditions: branchSettings.leaseConditions,
    };
    setBranchSettings(merged);

    // Synchronize Property state and database so rates & details update everywhere!
    const propUpdates: Partial<Property> = {};
    if (merged.branchName) propUpdates.name = merged.branchName;
    if (merged.address) propUpdates.address = merged.address;
    if (merged.phone) propUpdates.phone = merged.phone;
    if (merged.ownerName !== undefined) propUpdates.ownerName = merged.ownerName;
    if (merged.electricRate !== undefined) propUpdates.electricRate = Number(merged.electricRate);
    if (merged.waterRate !== undefined) propUpdates.waterRate = Number(merged.waterRate);
    if (merged.promptpayNumber) propUpdates.promptpayNumber = merged.promptpayNumber;
    if (merged.promptpayName) propUpdates.promptpayName = merged.promptpayName;

    if (Object.keys(propUpdates).length > 0) {
      setProperty((prev) => ({ ...prev, ...propUpdates }));
      setSettingsForm((prev) => ({ ...prev, ...propUpdates }));
      setBranches((prev) =>
        prev.map((b) => (b.id === property.id || prev.length === 1 ? { ...b, ...propUpdates } : b))
      );
    }

    // This also updates the property; avoid a second write with stale room types.
    await DatabaseService.updateBranchSettings(merged, property.id);

    showToast("บันทึกการตั้งค่าหอพักและอัปเดตอัตราค่าน้ำ-ไฟเรียบร้อยแล้ว ✓", "success");
  };

  // Handler: Add Tenant Complete (14 fields + lease dates, deposit, custom service toggles, conditions & 14 clauses)
  const handleAddTenantComplete = async (tenantData: {
    roomId: string;
    fullName: string;
    phone: string;
    idCard: string;
    gender?: "MALE" | "FEMALE" | "OTHER";
    age?: number;
    lineId?: string;
    taxId?: string;
    email?: string;
    address?: string;
    emergencyContact?: string;
    vehiclePlate?: string;
    idCardImageUrl?: string;
    invoiceLang?: "TH" | "EN";
    notes?: string;
    startDate?: string;
    endDate?: string;
    hasDeposit?: boolean;
    depositAmount?: number;
    moveInPaymentMethod?: "promptpay" | "cash" | "transfer";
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
    additionalFees?: import("@/types/dormitory").AdditionalFeeItem[];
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
    clauses?: import("@/types/dormitory").ContractClause[];
  }, bookingsAccepted = false) => {
    // ห้องนี้ยังมีสัญญาใช้งานอยู่ (ผังอาจขึ้นว่างเพราะข้อมูลห้องถูกทับ) → ห้ามลงทะเบียนซ้ำ (2026-12-23)
    const regRoom = rooms.find((r) => r.id === tenantData.roomId);
    const regActive = regRoom && !regRoom.currentTenant ? activeContractForRoom(regRoom, contracts) : undefined;
    if (regActive) {
      globalPopup.error(
        "ห้องนี้ยังมีสัญญาใช้งานอยู่",
        `ห้อง ${regRoom!.roomNumber} มีสัญญา ${regActive.contractNumber} ของ${regActive.tenantName} ใช้งานอยู่ — ระบบไม่ได้บันทึก\nถ้าผู้เช่าเดิมยังพักอยู่ ให้กด "ผูกผู้เช่ากลับเข้าห้อง" ที่ผังห้อง · ถ้าย้ายออกแล้ว ให้ทำย้ายออกก่อน`
      );
      return;
    }
    if (
      !bookingsAccepted &&
      warnAdvanceBookings(regRoom?.roomNumber, tenantData.isContinuous ? undefined : tenantData.endDate, () =>
        void handleAddTenantComplete(tenantData, true)
      )
    ) {
      return;
    }
    // 1. Create Tenant in Database
    const createdTenant = await DatabaseService.createTenant({
      tenantType: "monthly",
      fullName: tenantData.fullName,
      phone: tenantData.phone,
      idCard: tenantData.idCard,
      gender: tenantData.gender,
      age: tenantData.age,
      lineId: tenantData.lineId,
      taxId: tenantData.taxId,
      email: tenantData.email,
      address: tenantData.address,
      emergencyContact: tenantData.emergencyContact,
      vehiclePlate: tenantData.vehiclePlate,
      idCardImageUrl: tenantData.idCardImageUrl,
      invoiceLang: tenantData.invoiceLang,
      notes: tenantData.notes,
      depositAmount: tenantData.hasDeposit !== false ? tenantData.depositAmount : 0,
      hasTv: tenantData.hasTv,
      tvRentalFee: tenantData.hasTv ? tenantData.tvRentalFee : 0,
      hasFridge: tenantData.hasFridge,
      fridgeRentalFee: tenantData.hasFridge ? tenantData.fridgeRentalFee : 0,
      hasCommonFee: tenantData.hasCommonFee,
      commonFee: tenantData.hasCommonFee ? tenantData.commonFee : 0,
      hasWifi: tenantData.hasWifi,
      wifiFee: tenantData.hasWifi ? tenantData.wifiFee : 0,
      hasParking: tenantData.hasParking,
      parkingFee: tenantData.hasParking ? tenantData.parkingFee : 0,
      additionalFees: tenantData.additionalFees || [],
    });

    const finalTenant: Tenant = createdTenant || {
      id: crypto.randomUUID(),
      tenantType: "monthly",
      ...tenantData,
      depositAmount: tenantData.hasDeposit !== false ? tenantData.depositAmount : 0,
      hasTv: tenantData.hasTv,
      tvRentalFee: tenantData.hasTv ? tenantData.tvRentalFee : 0,
      hasFridge: tenantData.hasFridge,
      fridgeRentalFee: tenantData.hasFridge ? tenantData.fridgeRentalFee : 0,
      hasCommonFee: tenantData.hasCommonFee,
      commonFee: tenantData.hasCommonFee ? tenantData.commonFee : 0,
      hasWifi: tenantData.hasWifi,
      wifiFee: tenantData.hasWifi ? tenantData.wifiFee : 0,
      hasParking: tenantData.hasParking,
      parkingFee: tenantData.hasParking ? tenantData.parkingFee : 0,
      additionalFees: tenantData.additionalFees || [],
    };

    // 2. Assign Tenant to Room in Database & Local State with Lease End Date
    if (tenantData.roomId) {
      const targetRoom = rooms.find((r) => r.id === tenantData.roomId);

      // Defensive check: ป้องกันการลงทะเบียนทับห้องที่มีผู้เช่า หรือห้องที่จองรายวันอยู่ (ต้องเป็น vacant เท่านั้น)
      if (!targetRoom || targetRoom.status !== "vacant" || targetRoom.currentTenant) {
        showToast(
          `ห้อง ${targetRoom?.roomNumber || ""} ไม่ว่าง (สถานะ: ${targetRoom?.status || "ไม่พบห้อง"}) ไม่สามารถลงทะเบียนเข้าพักได้`,
          "error"
        );
        return;
      }

      const leaseEndDate = tenantData.isContinuous ? "สัญญาต่อเนื่อง" : tenantData.endDate || "";
      setRooms((prev) =>
        prev.map((r) =>
          r.id === tenantData.roomId
            ? { ...r, status: "occupied", currentTenant: finalTenant, leaseEndDate }
            : r
        )
      );
      await DatabaseService.assignTenantToRoom(finalTenant.id, tenantData.roomId, leaseEndDate, tenantData.startDate || undefined);

      // Create contract record
      const actualDeposit = tenantData.hasDeposit !== false
        ? (tenantData.depositAmount !== undefined ? tenantData.depositAmount : (targetRoom?.monthlyRate || 0) * 2)
        : 0;

      const newContract: ContractItem = {
        id: `ct-${Date.now()}`,
        propertyId: property.id,
        tenantId: finalTenant.id,
        // เดิม: ปี 2026 ตายตัว + ลำดับจากจำนวนสัญญาทั้งหมด → ลำดับต่อห้องต่อปี (src/lib/contract-number.ts)
        contractNumber: DatabaseService.nextContractNumber(targetRoom?.roomNumber || "00"),
        roomNumber: targetRoom?.roomNumber || "",
        tenantName: finalTenant.fullName,
        tenantPhone: finalTenant.phone,
        startDate: tenantData.startDate || new Date().toISOString().split("T")[0],
        endDate: leaseEndDate,
        monthlyRent: targetRoom?.monthlyRate || 0,
        depositAmount: actualDeposit,
        advanceRent: targetRoom?.monthlyRate || 0,
        hasTv: tenantData.hasTv,
        tvRentalFee: tenantData.hasTv ? tenantData.tvRentalFee : 0,
        hasFridge: tenantData.hasFridge,
        fridgeRentalFee: tenantData.hasFridge ? tenantData.fridgeRentalFee : 0,
        hasCommonFee: tenantData.hasCommonFee,
        commonFee: tenantData.hasCommonFee ? tenantData.commonFee : 0,
        hasWifi: tenantData.hasWifi,
        wifiFee: tenantData.hasWifi ? tenantData.wifiFee : 0,
        hasParking: tenantData.hasParking,
        parkingFee: tenantData.hasParking ? tenantData.parkingFee : 0,
        additionalFees: tenantData.additionalFees || [],
        // ไม่ได้ส่งมา = ใช้ค่าจาก ตั้งค่า → รอบบิล & ค่าปรับ (เดิมล็อก 5 / 100 — 2026-12-22)
        paymentDueDay: tenantData.paymentDueDay || Number(branchSettings.billDueDay) || 5,
        lateFeePerDay: tenantData.lateFeePerDay ?? (Number(branchSettings.lateFeePerDay ?? 0) || 0),
        electricalEquipmentFee: tenantData.electricalEquipmentFee || 0,
        furnitureFee: tenantData.furnitureFee || 0,
        isContinuous: tenantData.isContinuous,
        noticeDays: tenantData.noticeDays || 30,
        depositRefundDays: tenantData.depositRefundDays || 7,
        overdueGraceDays: tenantData.overdueGraceDays || 7,
        allowPets: tenantData.allowPets || false,
        noSmoking: tenantData.noSmoking !== false,
        additionalRules: tenantData.additionalRules || [],
        clauses: tenantData.clauses || [],
        status: "active",
        createdAt: new Date().toISOString().split("T")[0],
      };
      setContracts((prev) => [newContract, ...prev]);
      await DatabaseService.addContract(newContract);

      // 3. เงินก้อนแรก ณ วันทำสัญญา → ออกบิลแรกเข้าสถานะ "ชำระแล้ว" ให้นับเป็นรายรับบนแดชบอร์ดทันที
      const moveInItems: InvoiceItem[] = [
        { name: "ค่าเช่าห้องพักล่วงหน้า (เดือนแรก)", amount: targetRoom?.monthlyRate || 0 },
        { name: "เงินประกันมัดจำความเสียหาย", amount: actualDeposit },
        { name: "ค่าบริการเช่าทีวีเดือนแรก", amount: tenantData.hasTv ? tenantData.tvRentalFee || 0 : 0 },
        { name: "ค่าบริการเช่าตู้เย็นเดือนแรก", amount: tenantData.hasFridge ? tenantData.fridgeRentalFee || 0 : 0 },
        ...(tenantData.additionalFees || []).map((f) => ({
          name: `${f.name || "ค่าบริการเพิ่มเติม"} เดือนแรก`,
          amount: Number(f.amount) || 0,
        })),
        {
          name: "ค่าอุปกรณ์ & ครุภัณฑ์แรกเข้า",
          amount: (tenantData.electricalEquipmentFee || 0) + (tenantData.furnitureFee || 0),
        },
      ].filter((it) => it.amount > 0);
      const moveInTotal = moveInItems.reduce((sum, it) => sum + it.amount, 0);

      if (moveInTotal > 0) {
        const now = new Date();
        const today = now.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
        const moveInInvoice: Invoice = {
          id: `inv-movein-${Date.now()}-${targetRoom?.roomNumber || ""}`,
          propertyId: property.id,
          // บิลแรกเข้า: INV-M-<วันที่>-<ห้อง>-001 (ลำดับแบบเดียวกับบิลรายเดือน)
          invoiceNumber: DatabaseService.nextInvoiceNumber(`INV-M-${today.replace(/-/g, "")}-${targetRoom?.roomNumber || ""}`, property.id),
          roomNumber: targetRoom?.roomNumber || "",
          tenantId: finalTenant.id,
          tenantName: finalTenant.fullName,
          tenantPhone: finalTenant.phone,
          billingDate: today,
          dueDate: today,
          status: "paid",
          paidAmount: moveInTotal,
          remainingAmount: 0,
          paidAt: now.toISOString(),
          invoiceType: "move_in",
          // วิธีรับเงินก้อนแรก (เลือกในหน้าลงทะเบียน) → ติ๊กในใบเสร็จ
          paymentMethod: tenantData.moveInPaymentMethod || "cash",
          items: moveInItems,
          totalAmount: moveInTotal,
        };
        await DatabaseService.createDirectInvoice(moveInInvoice);
        setInvoices((prev) => [moveInInvoice, ...prev]);
      }
    }

    setTenants((prev) => [finalTenant, ...prev]);
    setIsAddTenantOpen(false);
    // User Requirement: เมื่อสร้างสัญญาเสร็จแล้ว ให้เด้งไปที่หน้าสัญญาเช่า /contracts (leases)
    handleTabChange("leases");
    showToast(`ลงทะเบียนผู้เช่า ${finalTenant.fullName} และสร้างสัญญาเช่าดิจิทัลสำเร็จ นำท่านสู่หน้าตรวจสอบสัญญาเช่า ✓`, "success");
  };

  // Handler: Checkout Settlement with Auto Closing Invoice/Receipt Generation (Requirement 5)
  const handleExecuteCheckout = async (data?: CheckoutExecutionData) => {
    const targetRoom = data?.targetRoom || rooms.find((r) => r.id === checkoutRoomId);
    if (!targetRoom) {
      showToast("กรุณาเลือกห้องที่ต้องการทำเรื่องย้ายออก", "warning");
      return;
    }

    const elecPrev = data ? data.elecPrev : (checkoutElecPrev === "" ? targetRoom.currentElectricMeter : Number(checkoutElecPrev));
    const elecCurr = data ? data.elecCurr : (checkoutElecCurr === "" ? targetRoom.currentElectricMeter : Number(checkoutElecCurr));
    const waterPrev = data ? data.waterPrev : (checkoutWaterPrev === "" ? targetRoom.currentWaterMeter : Number(checkoutWaterPrev));
    const waterCurr = data ? data.waterCurr : (checkoutWaterCurr === "" ? targetRoom.currentWaterMeter : Number(checkoutWaterCurr));
    // ตรวจซ้ำกับเลขล่าสุดของห้อง (เครื่องอื่นอาจเพิ่งจดมิเตอร์)
    const latestRoom = rooms.find((r) => r.id === targetRoom.id) || targetRoom;
    const meterProblem = meterDecreaseMessage(
      { prev: latestRoom.currentElectricMeter, curr: elecCurr },
      { prev: latestRoom.currentWaterMeter, curr: waterCurr }
    );
    if (meterProblem) {
      showToast(meterProblem, "warning");
      return;
    }
    const cleaningFee = data ? data.cleaningFee : (checkoutCleaningFee === "" ? 0 : Number(checkoutCleaningFee));
    const damageFee = data ? data.damageFee : (checkoutDamageFee === "" ? 0 : Number(checkoutDamageFee));

    const elecUnits = Math.max(0, elecCurr - elecPrev);
    const waterUnits = Math.max(0, waterCurr - waterPrev);
    const elecCost = elecUnits * property.electricRate;
    const waterCost = waterUnits * property.waterRate;

    // บิลค้างชำระจริงของห้องนี้
    const roomUnpaidInvs = invoices.filter(
      (i) => i.roomNumber === targetRoom.roomNumber && i.status !== "paid" && i.status !== "carried_forward"
    );
    const unpaidBillsAmount = roomUnpaidInvs.reduce(
      (acc, i) => acc + (i.remainingAmount ?? i.totalAmount),
      0
    );

    const totalDeductions = elecCost + waterCost + cleaningFee + damageFee + unpaidBillsAmount;
    const deposit = data ? data.depositAmount : (checkoutDepositAmount !== "" ? Number(checkoutDepositAmount) : (targetRoom.monthlyRate * 2));
    const netRefund = deposit - totalDeductions;

    setConfirmDialog({
      isOpen: true,
      title: `ยืนยันการย้ายออก ห้อง ${targetRoom.roomNumber}`,
      description: `ยอดหักค่าน้ำ-ไฟ บิลค้าง และค่าบริการรวม ${formatCurrency(totalDeductions)} • ${
        netRefund >= 0
          ? `เงินประกันสุทธิคืนผู้เช่า ${formatCurrency(netRefund)}`
          : `ผู้เช่ามียอดค้างชำระเพิ่ม ${formatCurrency(Math.abs(netRefund))}`
      } โดยระบบจะปรับสถานะห้องเป็น "รอทำความสะอาด (cleaning)" และออกใบเสร็จสรุปยอดหักเงินประกันเข้าสู่ระบบบัญชี`,
      confirmText: "ยืนยันทำเรื่องย้ายออก",
      cancelText: "ยกเลิก",
      variant: "warning",
      iconType: "question",
      onConfirm: async () => {
        const ok = await DatabaseService.checkoutRoom(targetRoom.id);
        if (ok) {
          // Construct closing settlement invoice/receipt
          const invoiceItems: InvoiceItem[] = [];

          // ยกยอดบิลค้างมารวมในบิลย้ายออก (ผู้ใช้ขอ 2026-12-04) — บิลเก่าจะเปลี่ยนเป็น carried_forward
          if (unpaidBillsAmount > 0) {
            for (const inv of roomUnpaidInvs) {
              invoiceItems.push({
                name: `ยอดยกมาจากบิลค้าง (${inv.invoiceNumber})`,
                amount: inv.remainingAmount ?? inv.totalAmount,
              });
            }
          }

          if (elecCost > 0) {
            invoiceItems.push({
              name: `ค่าไฟฟ้า (${elecPrev} -> ${elecCurr} หน่วย)`,
              units: elecUnits,
              rate: property.electricRate,
              amount: elecCost,
              meterPrev: elecPrev,
              meterCurr: elecCurr,
            });
          }
          if (waterCost > 0) {
            invoiceItems.push({
              name: `ค่าน้ำประปา (${waterPrev} -> ${waterCurr} หน่วย)`,
              units: waterUnits,
              rate: property.waterRate,
              amount: waterCost,
              meterPrev: waterPrev,
              meterCurr: waterCurr,
            });
          }
          if (cleaningFee > 0) {
            invoiceItems.push({
              name: "ค่าบริการทำความสะอาดห้องพัก (ย้ายออก)",
              amount: cleaningFee,
            });
          }
          if (damageFee > 0) {
            invoiceItems.push({
              name: "ค่าชดเชยความเสียหาย/ซ่อมแซมห้องพัก",
              amount: damageFee,
            });
          }
          if (invoiceItems.length === 0) {
            invoiceItems.push({
              name: "ค่าบริการสรุปย้ายออกห้องพัก",
              amount: 0,
            });
          }

          // หักเงินประกันในบิลเลย → ยอดบิล = ส่วนที่ผู้เช่าต้องจ่ายเพิ่มจริง (ไม่นับรายได้ซ้ำกับเงินประกัน)
          const depositUsed = Math.min(Math.max(0, deposit), totalDeductions);
          if (depositUsed > 0) {
            invoiceItems.push({
              name: "หักจากเงินประกัน/มัดจำ",
              amount: -depositUsed,
            });
          }
          const amountDue = Math.max(0, totalDeductions - depositUsed);
          const isCoveredByDeposit = amountDue <= 0;
          const closingInvoice: Invoice = {
            id: `inv-checkout-${Date.now()}-${targetRoom.roomNumber}`,
            propertyId: targetRoom.propertyId || property.id,
            // บิลย้ายออก: INV-OUT-ห้อง / -2 / -3 … (เดิมเลขเวลา 4 หลัก)
            invoiceNumber: DatabaseService.nextInvoiceNumber(`INV-OUT-${targetRoom.roomNumber}`, targetRoom.propertyId || property.id),
            roomNumber: targetRoom.roomNumber,
            tenantName: targetRoom.currentTenant?.fullName || "ผู้เช่าย้ายออก",
            tenantPhone: targetRoom.currentTenant?.phone || "-",
            billingDate: thaiDate(),
            dueDate: thaiDate(),
            items: invoiceItems,
            totalAmount: amountDue,
            status: isCoveredByDeposit ? "paid" : "unpaid",
            paidAt: isCoveredByDeposit ? `${new Date().toLocaleDateString("th-TH")} (หักชำระจากเงินประกันมัดจำ)` : undefined,
            invoiceType: "custom",
          };

          await DatabaseService.createDirectInvoice(closingInvoice);

          // บิลค้างเดิมถูกยกยอดมาไว้ในบิลย้ายออกแล้ว → ปิดเป็น "ยกไปบิลใหม่" (ไม่ค้างซ้ำ 2 ใบ)
          for (const inv of roomUnpaidInvs) {
            await DatabaseService.updateInvoiceStatus(inv.id, "carried_forward", undefined, {
              status: "carried_forward",
              paidAmount: inv.paidAmount,
              remainingAmount: inv.remainingAmount,
            });
          }

          // บันทึกเลขมิเตอร์ล่าสุด ณ วันย้ายออก
          await DatabaseService.saveMeterReading(targetRoom.id, elecCurr, waterCurr, elecPrev, waterPrev);

          // คืนเงินมัดจำ/เงินประกันให้ผู้เช่า → บันทึกเป็นรายจ่ายหมวด "คืนเงินมัดจำ" ในบัญชีอัตโนมัติ
          if (netRefund > 0) {
            try {
              const refund = await DatabaseService.addExpense({
                propertyId: property.id,
                category: "deposit_refund",
                title: `คืนเงินมัดจำ/เงินประกัน ห้อง ${targetRoom.roomNumber}`,
                amount: netRefund,
                date: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }),
                paidTo: targetRoom.currentTenant?.fullName || "ผู้เช่าย้ายออก",
                notes: `เงินประกัน ${deposit} - หักค่าใช้จ่าย ${totalDeductions}`,
              });
              setExpenses((prev) => [refund, ...prev]);
            } catch (e) {
              console.warn("[CHECKOUT] record deposit refund failed:", e);
            }
          }

          const freshInvs = await DatabaseService.getInvoices(property.id);
          setInvoices(freshInvs);

          setRooms((prev) =>
            prev.map((r) =>
              r.id === targetRoom.id
                ? {
                    ...r,
                    status: "cleaning",
                    currentElectricMeter: elecCurr,
                    currentWaterMeter: waterCurr,
                    currentTenant: undefined,
                    leaseEndDate: undefined,
                  }
                : r
            )
          );
          await DatabaseService.terminateRoomContracts(targetRoom.roomNumber);
          setContracts((prev) =>
            prev.map((c) =>
              c.roomNumber === targetRoom.roomNumber && c.status === "active"
                ? { ...c, status: "terminated" }
                : c
            )
          );
          setCheckoutRoomId("");
          showToast(`สรุปย้ายออกห้อง ${targetRoom.roomNumber} และบันทึกใบเสร็จหักเงินประกันเข้าสู่ระบบบัญชีเรียบร้อยแล้ว ✓`, "success");
        } else {
          showToast("เกิดข้อผิดพลาดในการทำเรื่องย้ายออก", "error");
        }
      },
    });
  };

  // Handler: Export CSV Report
  const handleExportCSV = () => {
    const header = "เลขห้อง,ประเภท,สถานะ,ผู้เช่า,เบอร์โทร,มิเตอร์ไฟ,มิเตอร์น้ำ,ค่าเช่า\n";
    const rows = rooms
      .map(
        (r) =>
          `"${r.roomNumber}","${r.type}","${r.status}","${r.currentTenant?.fullName || "ว่าง"}","${r.currentTenant?.phone || "-"}","${r.currentElectricMeter}","${r.currentWaterMeter}","${r.monthlyRate}"`
      )
      .join("\n");

    const blob = new Blob(["\uFEFF" + header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `pakdee-report-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast("ดาวน์โหลดรายงาน Excel (CSV) เรียบร้อยแล้ว", "success");
  };

  // Handler: Add Expense
  const handleAddExpense = async (expData: Omit<ExpenseItem, "id">) => {
    try {
      const created = await DatabaseService.addExpense({ ...expData, propertyId: property.id });
      setExpenses((prev) => [created, ...prev]);
      showToast(`บันทึกรายจ่าย "${created.title}" เรียบร้อยแล้ว ✓`, "success");
    } catch (err) {
      console.error(err);
      showToast("เกิดข้อผิดพลาดในการบันทึกรายจ่าย", "error");
    }
  };

  // Handler: Delete Expense
  const handleDeleteExpense = async (id: string) => {
    try {
      await DatabaseService.deleteExpense(id, property.id);
      setExpenses((prev) => prev.filter((e) => e.id !== id));
      showToast("ลบรายการรายจ่ายเรียบร้อยแล้ว", "success");
    } catch (err) {
      console.error(err);
      showToast("เกิดข้อผิดพลาดในการลบรายจ่าย", "error");
    }
  };

  // Handler: Save Settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await DatabaseService.updateProperty(property.id, {
      name: settingsForm.name,
      address: settingsForm.address,
      phone: settingsForm.phone,
      promptpayNumber: settingsForm.promptpayNumber,
      promptpayName: settingsForm.promptpayName,
      electricRate: Number(settingsForm.electricRate),
      waterRate: Number(settingsForm.waterRate),
    });

    if (ok) {
      setProperty((prev) => ({
        ...prev,
        ...settingsForm,
        electricRate: Number(settingsForm.electricRate),
        waterRate: Number(settingsForm.waterRate),
      }));
      setBranchSettings((prev) => ({
        ...prev,
        branchName: settingsForm.name,
        address: settingsForm.address,
        phone: settingsForm.phone,
        promptpayNumber: settingsForm.promptpayNumber,
        promptpayName: settingsForm.promptpayName,
        electricRate: Number(settingsForm.electricRate),
        waterRate: Number(settingsForm.waterRate),
      }));
      showToast("บันทึกการตั้งค่าหอพักลง Supabase เรียบร้อยแล้ว", "success");
    } else {
      showToast("ไม่สามารถบันทึกการตั้งค่าได้", "error");
    }
  };

  // Handler: Change subscription plan
  const handleChangePlan = async (newPlan: PlanType) => {
    setProperty((prev) => ({ ...prev, plan: newPlan }));
    await DatabaseService.updateProperty(property.id, { plan: newPlan });
    showToast(`อัปเกรดเป็นแพ็กเกจ ${newPlan.toUpperCase()} เรียบร้อยแล้ว`, "success");
  };

  // Handler: Select Active Branch (Multi-Branch Data Isolation)
  const handleSelectBranch = async (
    branch: BranchItem,
    targetTab: string = "room-grid"
  ) => {
    const accessibleBranches = await DatabaseService.getAllProperties();
    if (!accessibleBranches.some((item) => item.id === branch.id)) {
      setBranches(accessibleBranches);
      syncNavigation("branches", true, false);
      showToast("คุณไม่มีสิทธิ์เข้าถึงสาขานี้ กรุณาเลือกสาขาที่ได้รับอนุญาต", "error");
      return;
    }
    DatabaseService.setActivePropertyId(branch.id);
    activeBranchIdRef.current = branch.id;
    setProperty(branch);

    // Load isolated data specific to this branch
    try {
      const [
        branchRooms,
        branchInvoices,
        branchContracts,
        branchRepairs,
        branchExpenses,
        branchTenants,
        branchSettingsData,
        branchDailyBookings,
        branchBroadcasts,
      ] = await Promise.all([
        DatabaseService.getRooms(branch.id),
        DatabaseService.getInvoices(branch.id),
        DatabaseService.getContracts(branch.id),
        DatabaseService.getRepairs(branch.id),
        DatabaseService.getExpenses(branch.id),
        DatabaseService.getTenants(branch.id),
        DatabaseService.getBranchSettings(branch, branch.id),
        DatabaseService.getDailyBookings(branch.id),
        DatabaseService.getBroadcasts(branch.id),
      ]);

      setRooms(branchRooms);
      setInvoices(branchInvoices);
      setContracts(branchContracts);
      setRepairs(branchRepairs);
      setExpenses(branchExpenses);
      setTenants(branchTenants);
      setDailyBookings(branchDailyBookings || []);
      setBroadcasts(branchBroadcasts || []);

      if (branchInvoices.length > 0) {
        setActiveInvoice(branchInvoices[0]);
      } else {
        setActiveInvoice(null);
      }

      const targetName = branchSettingsData?.branchName || branch.name;
      if (branchSettingsData) {
        const freshElectric =
          branchSettingsData.electricRate !== undefined
            ? Number(branchSettingsData.electricRate)
            : branch.electricRate;
        const freshWater =
          branchSettingsData.waterRate !== undefined
            ? Number(branchSettingsData.waterRate)
            : branch.waterRate;

        setBranchSettings({
          ...branchSettingsData,
          branchName: targetName,
          address: branchSettingsData.address || branch.address,
          phone: branchSettingsData.phone || branch.phone,
          promptpayNumber: branchSettingsData.promptpayNumber || branch.promptpayNumber,
          promptpayName: branchSettingsData.promptpayName || branch.promptpayName,
          electricRate: freshElectric,
          waterRate: freshWater,
        });

        setSettingsForm({
          name: targetName,
          address: branchSettingsData.address || branch.address,
          phone: branchSettingsData.phone || branch.phone,
          promptpayNumber: branchSettingsData.promptpayNumber || branch.promptpayNumber,
          promptpayName: branchSettingsData.promptpayName || branch.promptpayName,
          electricRate: freshElectric,
          waterRate: freshWater,
        });

        setProperty({
          ...branch,
          id: branch.id,
          name: targetName,
          electricRate: freshElectric,
          waterRate: freshWater,
          promptpayNumber: branchSettingsData.promptpayNumber || branch.promptpayNumber,
          promptpayName: branchSettingsData.promptpayName || branch.promptpayName,
        });
      }

      // Refresh branches list so currentPropertyId and room counts update immediately
      const freshProps = await DatabaseService.getAllProperties();
      setBranches(freshProps);
    } catch (e) {
      console.error("Error switching branch data:", e);
    }

    syncNavigation(targetTab, false, true);
    if (targetTab === "settings") {
      showToast(`เข้าสู่หน้าตั้งค่าหอพักสาขา "${branch.name}" (9 แท็บ) เรียบร้อยแล้ว`, "success");
    } else {
      showToast(`สลับไปใช้งานสาขา "${branch.name}" เรียบร้อยแล้ว (โหลดข้อมูลเฉพาะสาขานี้)`, "success");
    }
  };

  // URL มีรหัสสาขาเสมอ (/P0001/rooms — ผู้ใช้ขอ 2026-12-23)
  // โหลดสาขาเสร็จ → แก้ URL ให้ตรงกับสาขาที่ใช้อยู่จริง (ลิงก์เก่า /rooms → /P0001/rooms)
  useEffect(() => {
    if (typeof window === "undefined" || !isAuthenticated || isLoading || isBranchSelectorOpen) return;
    if (currentTab === "login" || currentTab === "branches") return;
    if (!branches.some((b) => b.id === property.id)) return;
    activeBranchIdRef.current = property.id;
    const config = ROUTE_CONFIG[currentTab] || ROUTE_CONFIG["room-grid"];
    const desired = withBranchPath(property.id, config.path);
    if (window.location.pathname !== desired) {
      window.history.replaceState({ ...(window.history.state || {}), tab: currentTab, isBranchSelectorOpen: false }, "", desired);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, isLoading, isBranchSelectorOpen, currentTab, property.id, branches]);

  // กดย้อนกลับ/ไปข้างหน้าไปหน้าของอีกสาขา (/P0002/rooms) → สลับสาขาตาม URL
  const selectBranchRef = useRef(handleSelectBranch);
  selectBranchRef.current = handleSelectBranch;
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPop = () => {
      const urlBranch = branchIdFromPath(window.location.pathname);
      if (!urlBranch || urlBranch === activeBranchIdRef.current) return;
      const target = branches.find((b) => b.id === urlBranch);
      if (!target) return;
      const route = parseRouteFromUrl(window.location.pathname, window.location.search);
      void selectBranchRef.current(target, route.isBranches ? "room-grid" : route.tab);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [branches, parseRouteFromUrl]);

  // Handler: Update Branch Details (แก้ไขข้อมูลสาขา)
  const handleUpdateBranch = async (
    branchId: string,
    updates: Partial<Property>
  ): Promise<boolean> => {
    try {
      const ok = await DatabaseService.updateProperty(branchId, updates);
      if (ok) {
        const freshProps = await DatabaseService.getAllProperties();
        setBranches(freshProps);
        if (property.id === branchId) {
          setProperty((prev) => ({ ...prev, ...updates }));
          if (updates.name) {
            setSettingsForm((prev) => ({ ...prev, name: updates.name || prev.name }));
          }
          if (updates.ownerName !== undefined) {
            setSettingsForm((prev) => ({ ...prev, ownerName: updates.ownerName || "" }));
          }
        }
        showToast("บันทึกการแก้ไขข้อมูลสาขาเรียบร้อยแล้ว ✓", "success");
        return true;
      }
      showToast("เกิดข้อผิดพลาดในการแก้ไขข้อมูลสาขา", "error");
      return false;
    } catch (err) {
      console.error("Error updating branch:", err);
      showToast("เกิดข้อผิดพลาดในการแก้ไขข้อมูลสาขา", "error");
      return false;
    }
  };

  // Handler: Create New Branch
  // จำนวนสาขาที่สร้างได้ของบัญชี — จากเซิร์ฟเวอร์ (plan-status)
  // ยังโหลดอยู่ = ยังไม่จำกัด (ตอนกดสร้างจะเช็กอีกรอบ) · โหลดไม่ได้ = คิดจากแพ็กเกจของสาขาที่มี (กันสร้างเกิน)
  const computeBranchQuota = (
    account: PlanStatusData["account"] | undefined,
    pending: boolean
  ): { plan: string; branchCount: number; branchLimit: number | null } => {
    const branchCount = Math.max(account?.branchCount || 0, branches.length);
    if (account) return { plan: account.plan, branchCount, branchLimit: account.branchLimit };
    const plan = bestPlan(branches.map((b) => b.plan));
    if (pending) return { plan, branchCount, branchLimit: null };
    const lim = branchLimitOf(plan);
    return { plan, branchCount, branchLimit: Number.isFinite(lim) ? lim : null };
  };
  const branchQuota = computeBranchQuota(planStatus?.account, !planStatusTried);

  const handleCreateBranch = async (branchData: {
    name: string;
    address: string;
    phone: string;
    ownerName?: string;
    promptpayNumber: string;
    promptpayName: string;
    electricRate: number;
    waterRate: number;
    initialRoomCount: number;
    imageUrl?: string;
    rentalMode?: "both" | "monthly" | "daily";
  }) => {
    // (เอากล่อง "Starter 1 สาขา → อัปเกรดเป็น Pro ฟรีแล้วสร้างสาขา" ออก 2026-12-03 — แพ็กเกจเสียเงินต่อสาขาแล้ว
    //  สาขาใหม่: บัญชีใหม่ได้ทดลองฟรี 30 วัน (สาขาแรก) / ที่เหลือซื้อแพ็กเกจที่หน้า "แพ็กเกจ & อัปเกรด" — src/lib/billing.ts)
    // แพ็กเกจต่อบัญชี: STARTER 1 · PRO 3 · ELITE ไม่จำกัด สาขา (ผู้ใช้กำหนด 2026-12-04)
    // ยังไม่มีข้อมูลบัญชีจากเซิร์ฟเวอร์ → ลองโหลดใหม่ก่อน (ได้ = ใช้ค่าจริง · ไม่ได้ = คิดจากแพ็กเกจของสาขา)
    let account = planStatus?.account;
    if (!account) account = (await refreshPlanStatus())?.account;
    const acct = computeBranchQuota(account, false);
    if (acct.branchLimit !== null && acct.branchCount >= acct.branchLimit) {
      globalPopup.error(
        "สร้างสาขาเพิ่มไม่ได้",
        `แพ็กเกจ ${String(acct.plan).toUpperCase()} ของบัญชีนี้สร้างได้ ${acct.branchLimit} สาขา (มีอยู่ ${acct.branchCount} สาขาแล้ว) — อัปเกรดแพ็กเกจที่หน้า "แพ็กเกจ & อัปเกรด" เพื่อเพิ่มสาขา`
      );
      return false;
    }
    const created = await DatabaseService.createBranch(branchData);
    if (created) {
      // Save the new branch to Supabase, then reload fresh data (incl. other devices' changes)
      await DatabaseService.refreshFromServer();
      const allProps = await DatabaseService.getAllProperties();
      setBranches(allProps);
      void refreshPlanStatus();
      const found = allProps.find((b) => b.id === created.id);
      if (found) {
        // สร้างเสร็จ → ไปหน้า "ตั้งค่าหอพักสาขานี้" ก่อน (ผู้ใช้ขอ 2026-12-03) ให้ตั้งข้อมูลหอ/ค่าน้ำไฟ/บัญชีรับเงินให้ครบ
        await handleSelectBranch(found, "settings");
      }
      showToast(`สร้างสาขาหอพัก "${branchData.name}" สำเร็จ — ตั้งค่าข้อมูลสาขาให้ครบก่อนเริ่มใช้งาน`, "success");
      return true;
    }
    showToast("เกิดข้อผิดพลาดในการสร้างสาขาหอพัก", "error");
    return false;
  };

  // Synchronize URL to /login when unauthenticated
  useEffect(() => {
    if (!isAuthenticated && !isAuthLoading && typeof window !== "undefined" && window.location.pathname !== "/login") {
      window.history.replaceState({ tab: "login", isBranchSelectorOpen: false }, "", "/login");
      document.title = "เข้าสู่ระบบ | พักดี (PAKDEE)";
    }
  }, [isAuthenticated, isAuthLoading]);

  const hasBranchAccess = branchAccessUserId === currentUser?.id &&
    branches.some((branch) => branch.id === property.id);

  useEffect(() => {
    if (isAuthenticated && branchAccessUserId === currentUser?.id && !hasBranchAccess) {
      syncNavigation("branches", true, false);
    }
  }, [isAuthenticated, branchAccessUserId, currentUser?.id, hasBranchAccess, currentTab, isBranchSelectorOpen, syncNavigation]);

  // Auth Loading Gate (Sunlight White Theme)
  if (isAuthLoading || (isAuthenticated && branchAccessUserId !== currentUser?.id)) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-[#f6f3ea] text-slate-800 select-none relative overflow-hidden px-6 text-center">
        <PakdeeLogo size="xl" variant="light" className="animate-pulse mb-4 z-10" />
        <div className="text-sm font-bold text-slate-700 flex items-center gap-2.5 z-10">
          <div className="w-4 h-4 border-2 border-emerald-600/25 border-t-emerald-600 rounded-full animate-spin shrink-0" />
          <span>กำลังเริ่มต้นระบบจัดการหอพัก PAKDEE...</span>
        </div>
      </div>
    );
  }

  // Unauthenticated Gate -> Render Login View
  if (!isAuthenticated) {
    return <LoginView />;
  }

  // Full Screen Branch Selector View if active
  if (!hasBranchAccess || currentTab === "branches" || isBranchSelectorOpen) {
    return (
      <>
        <BranchSelectorView
          branches={branches}
          currentPropertyId={property.id}
          onSelectBranch={(b) => handleSelectBranch(b, "room-grid")}
          onOpenSettings={(b) => handleSelectBranch(b, "settings")}
          onCreateBranch={handleCreateBranch}
          onUpdateBranch={handleUpdateBranch}
          onDeleteBranch={handleDeleteBranch}
          onLogout={handleLogoutPrompt}
          onClose={handleCloseBranchSelector}
          onBranchesChanged={async () => {
            setBranches(await DatabaseService.getAllProperties());
            void refreshPlanStatus();
          }}
          accountPlan={planStatus?.account?.plan}
          branchQuota={branchQuota}
          trial={planStatus?.isOwner ? trialInfo(planStatus.account) : null}
          // หน้าแพ็กเกจในหน้าเลือกสาขา (เจ้าของเท่านั้น · dev ที่เข้าบัญชีแทนไม่เห็น) — ผู้ใช้ขอ 2026-12-04
          billingPanel={(currentUser?.role || "owner") === "owner" && !financeHidden ? <BillingView activePropertyId={property.id} onPlanChanged={refreshPlanStatus} /> : undefined}
          onUpgrade={() => {
            if (planStatus && !planStatus.isOwner) {
              showToast("ครบจำนวนสาขาของแพ็กเกจแล้ว — ให้เจ้าของหออัปเกรดแพ็กเกจ", "warning");
              return;
            }
            syncNavigation("billing", false, true);
          }}
        />
        {/* Global Bento Confirmation Modal (Rendered here so it shows on branch screen!) */}
        <ConfirmModal
          isOpen={confirmDialog.isOpen}
          onClose={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
          onConfirm={confirmDialog.onConfirm}
          title={confirmDialog.title}
          description={confirmDialog.description}
          confirmText={confirmDialog.confirmText}
          cancelText={confirmDialog.cancelText}
          hideCancel={confirmDialog.hideCancel}
          variant={confirmDialog.variant}
          iconType={confirmDialog.iconType}
        />
      </>
    );
  }

  // Lease document modal: the room tenant's own current contract (by tenant id)
  const leaseModalContract = selectedLeaseRoom?.currentTenant
    ? contracts.find(
        (c) =>
          c.tenantId === selectedLeaseRoom.currentTenant!.id &&
          (c.status === "active" || c.status === "pending_signature")
      ) ||
      contracts.find(
        (c) =>
          !c.tenantId &&
          c.roomNumber === selectedLeaseRoom.roomNumber &&
          c.tenantName?.trim() === selectedLeaseRoom.currentTenant!.fullName?.trim() &&
          (c.status === "active" || c.status === "pending_signature")
      )
    : undefined;

  return (
    <div className="h-screen flex overflow-hidden bg-[var(--background)] text-[var(--foreground)] antialiased">
      {/* 1. Left Sidebar */}
      <Sidebar
        currentTab={currentTab}
        onTabChange={handleTabChange}
        onOpenSuperAdmin={() => setIsSuperAdminOpen(true)}
        propertyPlan={property.plan}
        propertyName={property.name}
        propertyAddress={property.address}
        // รูปเดียวกับการ์ดในหน้าเลือกสาขา (รายการสาขาอัปเดตทันทีหลังแก้รูป)
        propertyImageUrl={branches.find((b) => b.id === property.id)?.imageUrl || branchSettings.imageUrl || property.imageUrl}
        onOpenBranches={handleOpenBranchSelector}
        roomsCount={rooms.length}
        dailyCount={rooms.filter((r) => r.status === "daily").length}
        overdueCount={invoices.filter((i) => i.status !== "paid" && i.status !== "carried_forward").length}
        cleaningCount={rooms.filter((r) => r.status === "cleaning").length}
        utilityBillsMissing={utilityReminders.length}
        repairsCount={repairs.filter((r) => r.status !== "completed").length}
        onLogout={handleLogoutPrompt}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        planLocked={planLocked}
        hiddenTabs={rentalHiddenTabs(branchSettings.rentalMode)}
      />

      {/* 2. Main Viewport */}
      <div className="flex-1 flex flex-col h-full overflow-hidden">
        {/* Sticky Header */}
        <Header
          currentBuilding={currentBuilding}
          onBuildingChange={setCurrentBuilding}
          onOpenQuickMeter={rentalHidden.includes("meter") ? undefined : () => {
            setQuickMeterRoomId(undefined);
            setIsQuickMeterOpen(true);
          }}
          onOpenNewContract={() => {
            setSelectedRoom(null);
            setInitialAddTenantRoomId(undefined);
            handleTabChange("tenant-new");
          }}
          onOpenAddRoom={() => setIsAddRoomOpen(true)}
          // ผู้ดูแลกดรีเซ็ตระบบไม่ได้ (src/lib/staff.ts)
          onClearAllData={currentUser?.permissions?.canResetSystem === false ? undefined : handleClearAllData}
          activeViewTitle={(ROUTE_CONFIG[currentTab] || ROUTE_CONFIG["room-grid"]).title}
          totalRooms={rooms.length}
          propertyPlan={property.plan}
          propertyName={property.name}
          onLogout={handleLogoutPrompt}
          onNavigateToTab={handleTabChange}
          onShowToast={showToast}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebar={handleToggleSidebar}
          rooms={rooms}
          invoices={invoices}
          repairs={repairs}
          propertyId={property.id}
          utilityAlerts={utilityReminders}
          onUtilityAlert={handleUtilityAlert}
          planAlert={
            planExpiry
              ? {
                  id: planExpiry.id,
                  title: planExpiry.title,
                  description: canBuyPlan ? planExpiry.description : `${planExpiry.description} — แจ้งเจ้าของหอให้ต่ออายุ`,
                  targetTab: canBuyPlan ? "billing" : undefined,
                }
              : null
          }
        />

        {/* Scrollable Content Workspace */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-6 space-y-4 sm:space-y-6">
          {/* Toast Notification Banner */}
          {toast && <FloatingAlert type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

          {/* (เอาแถบสถานะ Supabase / ดูข้อมูล Database / สำรอง JSON / ซิงค์สด ออก 2026-12-22 — ผู้ใช้ขอ) */}

          {/* VIEW: Executive Dashboard */}
          {/* แพ็กเกจหมดอายุ: แถบเตือน (เจ้าของ อยู่หน้าซื้อ) / หน้าแจ้งล็อก (ผู้ดูแล / dev) */}
          {planLocked && canBuyPlan && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-700 dark:text-rose-400">
              🔒 สาขา <b>{branchPlan?.name}</b>{" "}
              {branchPlan?.expiresAt ? `หมดอายุเมื่อ ${new Date(branchPlan.expiresAt).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" })}` : "ยังไม่ได้ซื้อแพ็กเกจ"}
              {" "}— ใช้งานส่วนอื่นได้อีกครั้งเมื่อชำระแพ็กเกจ (ข้อมูลทั้งหมดยังอยู่ครบ)
            </div>
          )}
          {planExpiry && dismissedPlanAlert !== planExpiry.id && (
            <div
              className={`p-4 rounded-2xl border text-sm flex flex-wrap items-center gap-3 ${
                planExpiry.daysLeft <= 1
                  ? "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-400"
                  : "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300"
              }`}
            >
              <div className="flex-1 min-w-[240px]">
                <div className="font-bold">⏰ {planExpiry.title}</div>
                <div className="text-xs mt-0.5 opacity-90">
                  {planExpiry.description}
                  {!canBuyPlan && " — กรุณาแจ้งเจ้าของหอให้ต่ออายุ"}
                </div>
              </div>
              {canBuyPlan && currentTab !== "billing" && (
                <button
                  type="button"
                  onClick={() => handleTabChange("billing")}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  {planExpiry.trial ? "ซื้อแพ็กเกจ" : "ต่ออายุแพ็กเกจ"}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissPlanAlert(planExpiry.id)}
                className="px-3 py-2 rounded-xl text-xs font-semibold opacity-70 hover:opacity-100 cursor-pointer"
                title="ซ่อนแถบนี้ (จะขึ้นอีกครั้งในรอบเตือนถัดไป)"
              >
                ✕ ซ่อน
              </button>
            </div>
          )}
          {/* เตือนบิลค่าไฟ/ค่าน้ำของหอที่ยังไม่ได้บันทึก — ทุกหน้า (ยกเว้นหน้ารายงานที่มีแถวเตือนอยู่แล้ว)
              ผู้ใช้ขอ 2026-12-23: เข้าระบบแล้วไม่ได้เปิดหน้ารายงาน ก็ต้องเห็น · "ซ่อนวันนี้" ซ่อนแค่แถบนี้ (กระดิ่ง/ป้ายเมนูยังอยู่) */}
          {utilityReminders.length > 0 && currentTab !== "reports" && utilityBannerHiddenOn !== todayStr && (
            <div className="p-4 rounded-2xl border text-sm flex flex-wrap items-center gap-3 bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300">
              <div className="flex-1 min-w-[240px]">
                <div className="font-bold">
                  🧾 ยังไม่ได้บันทึก{utilityReminders.map((u) => (u.category === "electric" ? "ค่าไฟ" : "ค่าน้ำ")).join(" และ ")}หอพักเดือน {utilityReminders[0].monthLabel}
                </div>
                <div className="text-xs mt-0.5 opacity-90">
                  กรอกบิลที่จ่ายให้การไฟฟ้า / การประปา เพื่อให้รายงานกำไรขาดทุนถูกต้อง (ยังไม่กรอก = นับเป็น ฿0)
                </div>
              </div>
              {utilityReminders.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => handleUtilityAlert(u.category, "add")}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
                >
                  บันทึก{u.category === "electric" ? "ค่าไฟ" : "ค่าน้ำ"}
                </button>
              ))}
              <button
                type="button"
                onClick={hideUtilityBannerToday}
                className="px-3 py-2 rounded-xl text-xs font-semibold opacity-70 hover:opacity-100 cursor-pointer"
                title="ซ่อนแถบนี้ถึงพรุ่งนี้ (กระดิ่งและป้ายที่เมนูยังเตือนอยู่)"
              >
                ✕ ซ่อนวันนี้
              </button>
            </div>
          )}
          {currentTab === "plan-locked" && (
            <div className="max-w-lg mx-auto mt-16 p-8 rounded-3xl bg-[var(--card)] border border-[var(--border)] text-center space-y-3">
              <div className="text-4xl">🔒</div>
              <div className="text-lg font-bold">สาขา {branchPlan?.name || property.name} ถูกล็อกชั่วคราว</div>
              <div className="text-sm text-[var(--muted)]">
                แพ็กเกจหมดอายุหรือยังไม่ได้ชำระ — กรุณาแจ้งเจ้าของหอให้ต่ออายุที่เมนู "แพ็กเกจ & อัปเกรด" · ข้อมูลทั้งหมดยังอยู่ครบ
              </div>
              <button onClick={handleOpenBranchSelector} className="px-5 py-2 rounded-full border border-[var(--border)] text-sm font-semibold cursor-pointer">
                เลือกสาขาอื่น
              </button>
            </div>
          )}

          {currentTab === "dashboard" && !financeHidden && (
            <ExecutiveDashboard
              rooms={rooms}
              rentalMode={branchSettings.rentalMode}
              invoices={invoices}
              property={property}
              onOpenQuickMeter={rentalHidden.includes("meter") ? undefined : () => {
                setQuickMeterRoomId(undefined);
                setIsQuickMeterOpen(true);
              }}
              onOpenAddTenant={(roomId) => {
                setSelectedRoom(null);
                setInitialAddTenantRoomId(roomId);
                handleTabChange("tenant-new");
              }}
              onAutoBilling={handleGenerateMonthlyInvoices}
              onNavigateTab={handleTabChange}
              onSelectRoom={(room) => setSelectedRoom(room)}
              onMarkInvoicePaid={requestMarkAsPaid}
              onUpdateRoomStatus={handleUpdateStatus}
            />
          )}

          {/* VIEW: Room Grid Matrix */}
          {currentTab === "room-grid" && (
            <div className="space-y-6">
              {roomOrphans.length > 0 && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-3 space-y-2">
                  <div className="text-sm font-bold text-amber-800 dark:text-amber-300">
                    ⚠ ผังห้องไม่ตรงกับสัญญา {roomOrphans.length} ห้อง
                  </div>
                  <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
                    ห้องเหล่านี้ขึ้นว่างในผัง แต่ยังมีสัญญาใช้งานอยู่ (ข้อมูลห้องอาจถูกเขียนทับ) — ระบบไม่ให้ทำสัญญา/ลงทะเบียนซ้ำจนกว่าจะแก้
                  </p>
                  {roomOrphans.map((o) => (
                    <div key={o.room.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/70 dark:bg-black/20 px-3 py-2 text-xs">
                      <span className="text-[var(--foreground)]">
                        <b>ห้อง {o.room.roomNumber}</b> · สัญญา {o.contract.contractNumber} · {o.contract.tenantName} ({o.contract.startDate} – {o.contract.endDate || "ไม่มีกำหนด"})
                      </span>
                      {o.tenant ? (
                        <button
                          type="button"
                          onClick={() => handleRelinkOrphan(o)}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                        >
                          ผูกผู้เช่ากลับเข้าห้อง
                        </button>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300">ไม่พบผู้เช่าในทะเบียน — ตรวจสัญญานี้ที่หน้าสัญญาเช่า</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <OverviewMetrics
                rooms={rooms}
                rentalMode={branchSettings.rentalMode}
                invoices={invoices}
                overdueAmount={
                  financeHidden
                    ? undefined
                    : invoices
                        .filter((i) => i.status !== "paid" && i.status !== "carried_forward")
                        .reduce((sum, i) => sum + i.totalAmount, 0)
                }
              />
              <RoomMatrix
                rooms={rooms}
                rentalMode={branchSettings.rentalMode}
                dailyBookings={currentBookings}
                nextBookingOf={(roomNumber) => upcomingBookings(dailyBookings, roomNumber, today)[0]}
                invoices={invoices}
                onSelectRoom={(room) => setSelectedRoom(room)}
                onUpdateStatus={handleUpdateStatus}
                onOpenAddTenant={(targetRoomId) => {
                  const sel = rooms.find((r) => r.id === targetRoomId);
                  if (sel && sel.status !== "vacant") {
                    showToast(
                      `ห้อง ${sel.roomNumber} อยู่ในสถานะ "${sel.status === "cleaning" ? "รอทำความสะอาด" : sel.status}" ต้องกดยืนยันเป็นห้องว่างก่อนจึงจะทำสัญญาได้`,
                      "warning"
                    );
                    return;
                  }
                  setSelectedRoom(null);
                  setInitialAddTenantRoomId(targetRoomId);
                  handleTabChange("tenant-new");
                }}
                onOpenAddRoom={() => setIsAddRoomOpen(true)}
                onQuickGenerateStandardRooms={handleQuickGenerateStandardRooms}
                onDeleteRoom={handleDeleteRoom}
                onDeleteRooms={handleDeleteRooms}
                onSetRoomsRentalType={handleSetRoomsRentalType}
                property={property}
              />
            </div>
          )}

          {/* VIEW: Daily Bookings */}
          {currentTab === "daily" && (
            <DailyCalendarView
              dailyBookings={dailyBookings}
              today={today}
              onCancelBooking={handleCancelBooking}
              rooms={rooms.filter((r) => r.status === "daily" || roomAllowsDaily(r, branchSettings.rentalMode))}
              onOpenNewBooking={() => {
                const firstVacant = rooms.find(
                  (r) => roomAllowsDaily(r, branchSettings.rentalMode) && !roomBookingProblem(r, dailyBookings, today, addDays(today, 1), today)
                );
                setNewBookingForm({
                  bookingType: "daily",
                  roomNumber: firstVacant?.roomNumber || "",
                  guestName: "",
                  guestPhone: "",
                  idCard: "",
                  vehiclePlate: "",
                  checkInDate: thaiDate(),
                  checkOutDate: addDays(thaiDate(), 1),
                  nightlyRate: firstVacant?.dailyRate || 0,
                  ...dailyDefaultsOf(firstVacant?.roomNumber),
                });
                setIsNewBookingOpen(true);
              }}
              onDailyCheckIn={handleDailyCheckIn}
              onDailyCheckOut={handleDailyCheckOut}
            />
          )}

          {/* VIEW: Meter Reading (Spreadsheet Fast Entry & Top Summary Banner) */}
          {currentTab === "meter" && (
            <MeterSpreadsheetView
              propertyId={property.id}
              rooms={rooms.filter((r) => roomAllowsMonthly(r, branchSettings.rentalMode))}
              dailyBookings={currentBookings}
              electricRate={property.electricRate}
              waterRate={property.waterRate}
              onSaveMeters={handleSaveMetersBatch}
              onMeterUndone={(roomId, electric, water) =>
                setRooms((prev) =>
                  prev.map((room) =>
                    room.id === roomId ? { ...room, currentElectricMeter: electric, currentWaterMeter: water } : room
                  )
                )
              }
            />
          )}

          {/* VIEW: Invoices */}
          {currentTab === "invoices" && !financeHidden && (
            <InvoicesBillingView
              invoices={invoices}
              propertyName={property.name}
              propertyId={property.id}
              isSendingLineBatch={isSendingLineBatch}
              onSendLineAllInvoices={handleSendLineAllInvoices}
              onGenerateMonthlyInvoices={handleGenerateMonthlyInvoices}
              generateBlockedReason={billingBlockedReason}
              onDeferInvoice={handleDeferInvoice}
              onMarkAsPaid={requestMarkAsPaid}
              onOpenInvoiceModal={(inv) => {
                setActiveInvoice(inv);
                setIsInvoiceModalOpen(true);
              }}
              onShowToast={showToast}
            />
          )}

          {/* VIEW: Slips (AI Slip Verification) */}
          {currentTab === "slips" && !financeHidden && (
            <SlipVerificationView
              invoices={invoices}
              propertyName={property.name}
              propertyId={property.id}
              onVerifySlip={handleVerifySlip}
              onRejectSlip={handleRejectSlip}
              onOpenInvoiceModal={(inv) => {
                // บิลที่ชำระแล้ว → เปิดใบเสร็จรับเงิน, ยังไม่ชำระ → เปิดใบแจ้งหนี้
                if (inv.status === "paid") {
                  setReceiptInvoice(inv);
                  return;
                }
                setActiveInvoice(inv);
                setIsInvoiceModalOpen(true);
              }}
              onShowToast={showToast}
            />
          )}

          {/* VIEW: Receipts */}
          {currentTab === "receipts" && !financeHidden && (
            <ReceiptsListView
              invoices={invoices}
              onOpenReceipt={(inv) => setReceiptInvoice(inv)}
              onSendReceiptLine={async (inv) => {
                try {
                  const res = await fetch("/api/line/notify-slip", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", ...accountAuthHeader() },
                    body: JSON.stringify({ invoiceId: inv.id, action: "receipt", propertyId: property.id, paymentMethod: inv.paymentMethod }),
                  });
                  const data = await res.json().catch(() => ({}));
                  if (data.notified) {
                    showToast(`ส่งใบเสร็จห้อง ${inv.roomNumber} เข้า LINE ผู้เช่าแล้ว`, "success");
                    return true;
                  }
                  showToast(data.message || data.error || "ส่งใบเสร็จเข้า LINE ไม่สำเร็จ", "warning");
                  return false;
                } catch {
                  showToast("ส่งใบเสร็จเข้า LINE ไม่สำเร็จ (เชื่อมต่อเซิร์ฟเวอร์ไม่ได้)", "error");
                  return false;
                }
              }}
            />
          )}

          {/* VIEW: Tenants Directory (รวมทั้งผู้เช่ารายเดือนและผู้เข้าพักรายวัน) */}
          {currentTab === "tenants" && (
            <TenantsListView
              rooms={rooms}
              rentalMode={branchSettings.rentalMode}
              tenants={tenants}
              contracts={contracts}
              invoices={invoices}
              dailyBookings={dailyBookings}
              onOpenNewTenant={() => {
                setSelectedRoom(null);
                setInitialAddTenantRoomId(undefined);
                handleTabChange("tenant-new");
              }}
              onUnlinkLine={async (t) => {
                const updated = await DatabaseService.unbindTenantLine(t.id);
                if (!updated) {
                  showToast("ไม่พบข้อมูลผู้เช่า", "error");
                  return null;
                }
                setTenants((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                setRooms((prev) =>
                  prev.map((r) =>
                    r.currentTenant?.id === updated.id
                      ? { ...r, currentTenant: { ...r.currentTenant, lineId: "", lineUserId: undefined, lineDisplayName: undefined, Line_Acc: "", lineAcc: "", lineLinkedAt: undefined } }
                      : r
                  )
                );
                showToast(`ยกเลิกการผูก LINE ของ ${updated.fullName} แล้ว — ผู้เช่าผูกใหม่ได้โดยพิมพ์เลขห้องใน LINE OA`, "success");
                return updated;
              }}
              onViewContract={(c) => {
                setContractToOpen(c.id);
                handleTabChange("leases");
              }}
            />
          )}

          {/* VIEW: Tenant Registration Full-Page View */}
          {currentTab === "tenant-new" && (
            <TenantRegistrationView
              rooms={rooms.filter((r) => r.currentTenant || (roomAllowsMonthly(r, branchSettings.rentalMode) && !activeContractForRoom(r, contracts)))}
              initialRoomId={initialAddTenantRoomId}
              existingTenants={tenants}
              propertyName={property.name}
              defaultPaymentDueDay={Number(branchSettings.billDueDay) || 5}
              defaultLateFeePerDay={Number(branchSettings.lateFeePerDay ?? 0) || 0}
              savedClauses={branchSettings.contractClauses}
              onSaveDefaultClauses={handleSaveDefaultClauses}
              savedLeaseConditions={branchSettings.leaseConditions}
              onSaveDefaultLeaseConditions={handleSaveDefaultLeaseConditions}
              onBack={() => handleTabChange("tenants")}
              onSubmit={(data) => handleAddTenantComplete(data)}
            />
          )}

          {/* VIEW: Leases & Contracts */}
          {currentTab === "leases" && (
            <ContractManagementView
              contracts={contracts}
              rentalMode={branchSettings.rentalMode}
              defaultPaymentDueDay={Number(branchSettings.billDueDay) || 5}
              defaultLateFeePerDay={Number(branchSettings.lateFeePerDay ?? 0) || 0}
              openContractId={contractToOpen}
              onOpenedContract={() => setContractToOpen(null)}
              propertyName={property.name}
              rooms={rooms}
              onAddContract={(contract) => handleAddContract(contract)}
              onOpenNewTenantRegistration={() => {
                setSelectedRoom(null);
                setInitialAddTenantRoomId(undefined);
                handleTabChange("tenant-new");
              }}
              onUpdateSignature={async (contractId, signatureUrl) => {
                // เซ็นที่หอ: เก็บสำเนาลายเซ็นผู้ให้เช่าไว้ในสัญญาด้วย (ลายเซ็นที่เซ็นในสัญญานี้ก่อน ไม่มีจึงใช้ของตั้งค่าสาขา)
                const landlordSig =
                  contracts.find((c) => c.id === contractId)?.landlordSignatureUrl || branchSettings.signatureUrl || undefined;
                await DatabaseService.updateContractSignature(contractId, signatureUrl, landlordSig);
                setContracts((prev) =>
                  prev.map((c) =>
                    c.id === contractId
                      ? {
                          ...c,
                          signatureUrl,
                          status: "active",
                          signedAt: new Date().toLocaleString("th-TH"),
                          ...(landlordSig ? { landlordSignatureUrl: landlordSig } : {}),
                        }
                      : c
                  )
                );
                showToast("บันทึกลายเซ็นสัญญาอิเล็กทรอนิกส์ (E-Signature) เรียบร้อยแล้ว ✓", "success");
                await applyContractRevision(contractId);
              }}
              onCreateRevision={handleCreateContractRevision}
              propertyId={property.id}
              landlordSignatureUrl={branchSettings.signatureUrl || ""}
              onShowToast={showToast}
              onRemoteSigned={handleRemoteContractSigned}
              onUpdateLandlordSignature={async (contractId, signatureUrl) => {
                setContracts((prev) =>
                  prev.map((c) => (c.id === contractId ? { ...c, landlordSignatureUrl: signatureUrl } : c))
                );
                await DatabaseService.updateContractLandlordSignature(contractId, signatureUrl);
                showToast("ผู้ให้เช่าลงนามในสัญญาเรียบร้อยแล้ว ✓", "success");
              }}
            />
          )}

          {/* VIEW: Checkout & Deposit Refund */}
          {currentTab === 'checkout' && (
            <CheckoutManagementView
              rooms={rooms}
              contracts={contracts}
              invoices={invoices}
              property={property}
              selectedRoomId={checkoutRoomId}
              onSelectRoomId={setCheckoutRoomId}
              onExecuteCheckout={handleExecuteCheckout}
            />
          )}

          {/* VIEW: Cleaning & Maintenance */}
          {currentTab === "cleaning" && (
            <CleaningBoardView
              rooms={rooms}
              onUpdateStatus={handleUpdateStatus}
            />
          )}

          {/* VIEW: Repairs Management */}
          {currentTab === "repairs" && (
            <RepairsManagementView
              repairs={repairs}
              rooms={rooms}
              onAddRepair={handleAddRepair}
              onUpdateStatus={handleUpdateRepairStatus}
              onUpdateRepair={handleUpdateRepair}
              branchName={property.name}
            />
          )}

          {/* VIEW: Reports & Accounting Export */}
          {currentTab === "reports" && !financeHidden && (
            <AccountingExportView
              invoices={invoices}
              rentalMode={branchSettings.rentalMode}
              expenses={expenses}
              electricRate={property.electricRate}
              waterRate={property.waterRate}
              onAddExpense={handleAddExpense}
              onDeleteExpense={handleDeleteExpense}
              utilityMissing={utilityReminders}
              onUtilityAction={(cat, action) => handleUtilityAlert(cat, action)}
              openAddCategory={openExpenseCategory}
              onOpenAddHandled={() => setOpenExpenseCategory(null)}
            />
          )}

          {/* VIEW: LINE OA Broadcast */}
          {currentTab === "broadcast" && (
            <BroadcastLineView
              broadcasts={broadcasts}
              rooms={rooms}
              onSendBroadcast={async (data) => {
                try {
                  // (เอา toast "กำลังส่งประกาศ LINE..." ออก 2026-12-22 — ปุ่มขึ้น "กำลังส่งประกาศ..." อยู่แล้ว
                  //  เดิมเด้ง 2 อันซ้อน: กำลังส่ง + ผลลัพธ์)
                  const res = await fetch("/api/line/broadcast", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", ...accountAuthHeader() },
                    body: JSON.stringify({
                      ...data,
                      propertyId: property.id,
                    }),
                  });
                  const resData = await res.json();
                  if (resData.success) {
                    if (resData.broadcastItem) {
                      setBroadcasts((prev) => [resData.broadcastItem, ...prev]);
                    }
                    showToast(`📢 ${resData.message || "ส่งประกาศ LINE เรียบร้อยแล้ว"}`, "success");
                  } else {
                    showToast(`ส่งประกาศไม่สำเร็จ: ${resData.error || "เกิดข้อผิดพลาด"}`, "error");
                  }
                } catch (err: any) {
                  console.error("Broadcast error:", err);
                  showToast("เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์", "error");
                }
              }}
              branchName={property.name}
              lineChannelId={branchSettings.lineChannelSecret ? `@pakdee_${property.id}` : "@pakdee_mansion"}
            />
          )}

          {/* VIEW: Settings */}
          {/* VIEW: ซื้อแพ็กเกจ (เจ้าของเท่านั้น — ผู้ดูแล/dev ไม่เห็น) */}
          {currentTab === "billing" && !financeHidden && currentUser?.role !== "manager" && (
            <BillingView activePropertyId={property.id} />
          )}

          {currentTab === "settings" && (
            <BranchSettingsView
              settings={branchSettings}
              rooms={rooms}
              onSaveSettings={handleSaveBranchSettings}
              propertyId={property.id}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <RoomDetailModal
        room={selectedRoom}
        rentalMode={branchSettings.rentalMode}
        tenantDocs={(() => {
          // เอกสารจริงของผู้เช่าล่าสุดของห้อง (ผู้ใช้ขอ 2026-12-04) — ไม่มีผู้เช่า = ไม่มีเอกสาร
          const t = selectedRoom?.currentTenant;
          if (!selectedRoom || !t) return undefined;
          const sameTenant = (x: { tenantId?: string; tenantName: string }) =>
            x.tenantId && t.id ? x.tenantId === t.id : (x.tenantName || "").replace(/\s*\(รายวัน\)\s*$/, "").trim() === (t.fullName || "").trim();
          const invs = invoices
            .filter((i) => i.roomNumber === selectedRoom.roomNumber && sameTenant(i) && i.status !== "cancelled" && i.status !== "carried_forward")
            .sort((a, b) => invoiceDateKey(b).localeCompare(invoiceDateKey(a)) || b.invoiceNumber.localeCompare(a.invoiceNumber));
          const contract = contracts
            .filter((c) => c.roomNumber === selectedRoom.roomNumber && sameTenant(c))
            .sort((a, b) => (a.status === "active" ? -1 : 0) - (b.status === "active" ? -1 : 0) || (b.startDate || "").localeCompare(a.startDate || ""))[0];
          // ใบแจ้งหนี้ = เฉพาะบิลที่ยังไม่จ่าย (จ่ายแล้วไปอยู่ที่ใบเสร็จ)
          return { contract, invoice: invs.find((i) => i.status !== "paid"), receipt: invs.find((i) => i.status === "paid") };
        })()}
        onViewContract={(c) => setRoomContractPreviewId(c.id)}
        onViewInvoice={(inv) => {
          returnToRoomRef.current = selectedRoom;
          setSelectedRoom(null);
          setActiveInvoice(inv);
          setIsInvoiceModalOpen(true);
        }}
        onViewReceipt={(inv) => {
          returnToRoomRef.current = selectedRoom;
          setSelectedRoom(null);
          setReceiptInvoice(inv);
        }}
        contracts={contracts}
        dailyBookings={currentBookings}
        upcomingBookings={selectedRoom ? upcomingBookings(dailyBookings, selectedRoom.roomNumber, today) : []}
        onCancelBooking={handleCancelBooking}
        onDailyCheckIn={handleDailyCheckIn}
        onDailyCheckOut={handleDailyCheckOut}
        onClose={() => setSelectedRoom(null)}
        onOpenInvoice={() => setIsInvoiceModalOpen(true)}
        onOpenAddTenant={(targetRoomId) => {
          const sel = rooms.find((r) => r.id === targetRoomId);
          if (sel && sel.status !== "vacant") {
            showToast(
              `ห้อง ${sel.roomNumber} อยู่ในสถานะ "${sel.status === "cleaning" ? "รอทำความสะอาด" : sel.status}" ต้องกดยืนยันเป็นห้องว่างก่อนจึงจะทำสัญญาได้`,
              "warning"
            );
            return;
          }
          setSelectedRoom(null);
          setInitialAddTenantRoomId(targetRoomId);
          handleTabChange("tenant-new");
        }}
        onOpenDailyBooking={(targetRoomNumber, bookingType) => {
          const sel = rooms.find((r) => r.roomNumber === targetRoomNumber);
          if (sel && sel.status !== "vacant") {
            showToast(
              `ห้อง ${targetRoomNumber} อยู่ในสถานะ "${sel.status === "cleaning" ? "รอทำความสะอาด" : sel.status}" ต้องกดยืนยันเป็นห้องว่างก่อนจึงจะจองได้`,
              "warning"
            );
            return;
          }
          setSelectedRoom(null);
          setNewBookingForm({
            bookingType: "daily",
            roomNumber: targetRoomNumber,
            guestName: "",
            guestPhone: "",
            idCard: "",
            vehiclePlate: "",
            checkInDate: thaiDate(),
            checkOutDate: addDays(thaiDate(), 1),
            nightlyRate: sel?.dailyRate || 0,
            ...dailyDefaultsOf(targetRoomNumber),
          });
          setIsNewBookingOpen(true);
        }}
        onOpenCheckout={(targetRoomId) => {
          const r = rooms.find((rm) => rm.id === targetRoomId);
          if (r) {
            // Guard: หากเป็นห้องพักรายวัน ให้เปิดหน้าต่างเช็คเอาท์รายวัน (DailyCheckoutModal - รูปที่ 2) เสมอ! ห้ามไปหน้าระบบสรุปย้ายออก
            if (isDailyStay(r)) {
              openDailyCheckout(r);
              return;
            }

            setCheckoutRoomId(r.id);
            setCheckoutElecPrev(r.currentElectricMeter);
            setCheckoutElecCurr(r.currentElectricMeter);
            setCheckoutWaterPrev(r.currentWaterMeter);
            setCheckoutWaterCurr(r.currentWaterMeter);
            const act = contracts.find((c) => c.roomNumber === r.roomNumber && c.status === "active");
            const dep = act?.depositAmount || (r as any).depositAmount || r.currentTenant?.depositAmount || (r.monthlyRate * 2);
            setCheckoutDepositAmount(dep);
          }
          setSelectedRoom(null);
          handleTabChange("checkout");
        }}
        onUpdateStatus={handleUpdateStatus}
        onDeleteRoom={handleDeleteRoom}
        property={property}
      />

      <QuickMeterModal
        rooms={rooms}
        initialRoomId={quickMeterRoomId}
        isOpen={isQuickMeterOpen && !rentalHidden.includes("meter")}
        onClose={() => setIsQuickMeterOpen(false)}
        onSaveReading={handleSaveReading}
        electricRate={property.electricRate}
        waterRate={property.waterRate}
      />

      <ReceiptPreviewModal
        invoice={receiptInvoice}
        isOpen={Boolean(receiptInvoice)}
        onClose={() => {
          setReceiptInvoice(null);
          reopenRoomAfterDoc();
        }}
        propertyName={property.name}
        propertyAddress={property.address}
        propertyPhone={property.phone}
        taxId={branchSettings.taxId}
        receiverName={branchSettings.ownerName}
        receiverSignatureUrl={branchSettings.signatureUrl}
      />

      {/* เลือกวิธีชำระก่อนยืนยันรับชำระ (บันทึกลงบิล ใช้ในใบเสร็จรับเงิน) */}
      {payMethodInvoiceId && (() => {
        const inv = invoices.find((i) => i.id === payMethodInvoiceId);
        const choose = (method: "cash" | "transfer") => {
          setPayMethodInvoiceId(null);
          handleMarkAsPaid(payMethodInvoiceId, method);
        };
        return (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <div className="bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)] rounded-2xl w-full max-w-sm shadow-2xl p-5 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto">
              <div>
                <h3 className="text-sm font-bold">ยืนยันรับชำระเงิน</h3>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  {inv ? `ห้อง ${inv.roomNumber} · ${inv.tenantName} · ยอด ฿${Number(inv.totalAmount || 0).toLocaleString()}` : ""}
                </p>
              </div>
              <div className="text-xs font-semibold">ชำระโดย</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => choose("cash")}
                  className="py-3 rounded-xl border border-[var(--border)] hover:border-emerald-500 hover:bg-emerald-500/10 text-sm font-bold cursor-pointer transition"
                >
                  💵 เงินสด
                </button>
                <button
                  type="button"
                  onClick={() => choose("transfer")}
                  className="py-3 rounded-xl border border-[var(--border)] hover:border-emerald-500 hover:bg-emerald-500/10 text-sm font-bold cursor-pointer transition"
                >
                  🏦 โอนเงิน / พร้อมเพย์
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPayMethodInvoiceId(null)}
                className="w-full py-2 rounded-xl text-xs font-semibold text-[var(--muted)] hover:bg-[var(--subtle)] cursor-pointer"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        );
      })()}

      {roomContractPreviewId && (
        // เปิดทับหน้าต่างห้อง (ไม่ปิดหน้าต่างห้อง → ไม่กระพริบ) · z สูงกว่าหน้าต่างห้อง
        <div className="relative z-[70]">
        <ContractManagementView
          previewOnly
          contracts={contracts}
          defaultPaymentDueDay={Number(branchSettings.billDueDay) || 5}
          defaultLateFeePerDay={Number(branchSettings.lateFeePerDay ?? 0) || 0}
          rooms={rooms}
          openContractId={roomContractPreviewId}
          onClosePreview={() => setRoomContractPreviewId(null)}
          onAddContract={(contract) => handleAddContract(contract)}
          propertyName={property.name}
          propertyId={property.id}
          landlordSignatureUrl={branchSettings.signatureUrl || ""}
          onShowToast={showToast}
          onRemoteSigned={handleRemoteContractSigned}
        />
        </div>
      )}

      <InvoicePreviewModal
        invoice={activeInvoice}
        isOpen={isInvoiceModalOpen}
        onClose={() => {
          setIsInvoiceModalOpen(false);
          reopenRoomAfterDoc();
        }}
        propertyId={property.id}
        promptpayNumber={property.promptpayNumber}
        propertyName={property.name}
        propertyAddress={property.address}
        propertyPhone={property.phone}
        promptpayName={property.promptpayName}
        onMarkAsPaid={requestMarkAsPaid}
        onInvoiceSent={(invId, status, error) => {
          setInvoices((prev) =>
            prev.map((i) =>
              i.id === invId
                ? {
                    ...i,
                    lineDeliveryStatus: status,
                    lineDeliveryError: status === "failed" ? error : undefined,
                    ...(status === "sent"
                      ? { lineSentAt: new Date().toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) + " น." }
                      : {}),
                  }
                : i
            )
          );
        }}
      />

      <SuperAdminModal
        isOpen={isSuperAdminOpen}
        onClose={() => setIsSuperAdminOpen(false)}
        currentPlan={property.plan}
        onChangePlan={handleChangePlan}
        branches={branches}
        currentPropertyId={property.id}
      />

      {/* Add Tenant Modal (14 Fields) */}
      <AddTenantModal
        isOpen={isAddTenantOpen}
        onClose={() => {
          setIsAddTenantOpen(false);
          setInitialAddTenantRoomId(undefined);
        }}
        rooms={rooms.filter((r) => r.currentTenant || (roomAllowsMonthly(r, branchSettings.rentalMode) && !activeContractForRoom(r, contracts)))}
        initialRoomId={initialAddTenantRoomId}
        existingTenants={tenants}
        onAddTenant={(data) => handleAddTenantComplete(data)}
      />

      {/* Add Room Modal (Single & Batch) */}
      <AddRoomModal
        isOpen={isAddRoomOpen}
        rentalMode={branchSettings.rentalMode}
        onClose={() => setIsAddRoomOpen(false)}
        onAddRoom={handleAddRoom}
        onAddBatchRooms={handleAddBatchRooms}
        roomTypes={branchSettings.roomTypes || defaultRoomTypes}
        existingRoomNumbers={rooms.map((r) => r.roomNumber)}
        onGoToRoomTypes={() => handleTabChange("settings")}
      />

      {/* Database Inspector Modal (ดูข้อมูลจริงใน Supabase Cloud) */}
      <DatabaseInspectorModal
        isOpen={isDbInspectorOpen}
        onClose={() => setIsDbInspectorOpen(false)}
      />

      {/* New Booking Modal (บันทึกการจองห้องพักรายวัน - Requirement 1) */}
      {isNewBookingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            {/* Header: Daily Room Reservation Only */}
            <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-[var(--foreground)] flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <span>บันทึกการจองห้องพักรายวัน (Daily Room Reservation)</span>
                </h3>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  บันทึกข้อมูลผู้เข้าพักรายวัน กำหนดวันเช็คอิน-เช็คเอาท์ ค่ามัดจำ และทะเบียนรถ
                </p>
              </div>
              <button
                onClick={() => setIsNewBookingOpen(false)}
                className="text-[var(--muted)] hover:text-[var(--foreground)] cursor-pointer text-base"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddBooking} className="p-6 space-y-4 text-xs overflow-y-auto">
              {/* เฉพาะห้องที่ว่างตลอดช่วงวันที่เลือก (src/lib/daily-availability.ts) */}
              {(() => {
                const availableRooms = rooms.filter(
                  (r) =>
                    roomAllowsDaily(r, branchSettings.rentalMode) &&
                    newBookingForm.checkInDate < newBookingForm.checkOutDate &&
                    !roomBookingProblem(r, dailyBookings, newBookingForm.checkInDate, newBookingForm.checkOutDate, today)
                );
                const hasNoRooms = availableRooms.length === 0;

                return (
                  <>
                    {/* เลือกวันก่อน แล้วรายการห้องจะเหลือเฉพาะห้องที่ว่างทั้งช่วง */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">วันเช็คอิน</label>
                        <input
                          type="date"
                          value={newBookingForm.checkInDate}
                          onChange={(e) => {
                            const checkInDate = e.target.value;
                            setNewBookingForm({
                              ...newBookingForm,
                              checkInDate,
                              // เลื่อนวันออกตาม ถ้าวันออกเดิมไม่อยู่หลังวันเข้า
                              checkOutDate:
                                checkInDate && newBookingForm.checkOutDate <= checkInDate ? addDays(checkInDate, 1) : newBookingForm.checkOutDate,
                            });
                          }}
                          required
                          className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">วันเช็คเอาท์</label>
                        <input
                          type="date"
                          value={newBookingForm.checkOutDate}
                          min={newBookingForm.checkInDate ? addDays(newBookingForm.checkInDate, 1) : undefined}
                          required
                          onChange={(e) => setNewBookingForm({ ...newBookingForm, checkOutDate: e.target.value })}
                          className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold mb-1">
                        ห้องที่ว่างในช่วงวันที่เลือก <span className="text-rose-500">*</span>
                      </label>
                      {hasNoRooms ? (
                        <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-amber-800 dark:text-amber-300 text-xs leading-relaxed">
                          ไม่มีห้องว่างในช่วงวันที่เลือก ลองเปลี่ยนวันเข้าพัก (ห้องที่มีผู้เช่ารายเดือน ปิดซ่อม หรือมีคนจองแล้วจะไม่แสดง)
                        </div>
                      ) : (
                        <select
                          required
                          value={availableRooms.some((r) => r.roomNumber === newBookingForm.roomNumber) ? newBookingForm.roomNumber : ""}
                          onChange={(e) => {
                            const selRoom = rooms.find((r) => r.roomNumber === e.target.value);
                            setNewBookingForm({
                              ...newBookingForm,
                              roomNumber: e.target.value,
                              nightlyRate: selRoom?.dailyRate || 0,
                              ...dailyDefaultsOf(e.target.value),
                            });
                          }}
                          className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] font-medium"
                        >
                          <option value="">-- กรุณาเลือกห้องพักว่าง --</option>
                          {availableRooms.map((r) => (
                            <option key={r.id} value={r.roomNumber}>
                              ห้อง {r.roomNumber} ({r.type}) • รายวัน {formatCurrency(r.dailyRate || 0)}/คืน
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">
                          ชื่อผู้เข้าพัก <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={100}
                          placeholder="เช่น คุณกานดา รักษ์ดี"
                          value={newBookingForm.guestName}
                          onChange={(e) => setNewBookingForm({ ...newBookingForm, guestName: e.target.value })}
                          className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] font-medium"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold mb-1">เบอร์โทรศัพท์ *</label>
                        <input
                          type="tel"
                          required
                          inputMode="tel"
                          maxLength={12}
                          placeholder="08X-XXX-XXXX"
                          value={newBookingForm.guestPhone}
                          onChange={(e) => setNewBookingForm({ ...newBookingForm, guestPhone: formatThaiPhone(e.target.value) })}
                          className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] font-mono"
                        />
                      </div>
                    </div>

                    {/* เลขบัตรประชาชน และ ทะเบียนรถ (User Requirement 3) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">
                          เลขประจำตัวประชาชน (13 หลัก) <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          inputMode="numeric"
                          maxLength={17}
                          placeholder="1-XXXX-XXXXX-XX-X"
                          value={newBookingForm.idCard}
                          onChange={(e) => setNewBookingForm({ ...newBookingForm, idCard: formatThaiIdCard(e.target.value) })}
                          className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] font-mono"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold mb-1">
                          เลขทะเบียนรถ (ถ้ามี)
                        </label>
                        <input
                          type="text"
                          maxLength={20}
                          placeholder="เช่น 1กข 1234 กทม."
                          value={newBookingForm.vehiclePlate}
                          onChange={(e) => setNewBookingForm({ ...newBookingForm, vehiclePlate: e.target.value })}
                          className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)]"
                        />
                      </div>
                    </div>

                    {/* Rates & Deposits (สามารถลบเลข 0 ออกได้ ไม่ค้าง) */}
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block font-semibold mb-1">ราคาต่อคืน (บาท)</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={newBookingForm.nightlyRate}
                            placeholder="650"
                            onChange={(e) => setNewBookingForm({ ...newBookingForm, nightlyRate: e.target.value === "" ? "" : Number(e.target.value) })}
                            className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">มัดจำคีย์การ์ด/กุญแจ (เก็บตอนเช็คอิน)</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={newBookingForm.depositAmount}
                            placeholder="500"
                            onChange={(e) => setNewBookingForm({ ...newBookingForm, depositAmount: e.target.value === "" ? "" : Number(e.target.value) })}
                            className="w-full p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] font-mono"
                          />
                        </div>
                      </div>

                      {/* ค่าจองห้อง = ส่วนหนึ่งของค่าห้อง เก็บตอนจอง (ผู้ใช้ขอ 2026-12-04) — state เดิมชื่อ roomDeposit */}
                      <div className="p-3 rounded-2xl bg-[var(--subtle)] border border-[var(--border)] space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="block font-semibold text-xs text-[var(--foreground)]">
                            ค่าจองห้อง (เก็บตอนจอง · หักจากค่าห้อง)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setNewBookingForm((prev) => ({ ...prev, roomDeposit: Math.max(0, (Number(prev.roomDeposit) || 0) - 100) }))}
                              className="w-7 h-7 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-blue-500 font-bold text-xs flex items-center justify-center transition cursor-pointer"
                              title="ลด 100 บาท"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={newBookingForm.roomDeposit}
                              placeholder="0"
                              onChange={(e) => setNewBookingForm({ ...newBookingForm, roomDeposit: e.target.value === "" ? "" : Number(e.target.value) })}
                              className="w-24 px-2 py-1 rounded-lg bg-[var(--card)] border border-[var(--border)] text-center font-bold text-xs text-blue-600 dark:text-blue-400 font-mono focus:border-blue-500"
                            />
                            <button
                              type="button"
                              onClick={() => setNewBookingForm((prev) => ({ ...prev, roomDeposit: (Number(prev.roomDeposit) || 0) + 100 }))}
                              className="w-7 h-7 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-blue-500 font-bold text-xs flex items-center justify-center transition cursor-pointer"
                              title="เพิ่ม 100 บาท"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        {/* Quick Add Pills */}
                        <div className="flex items-center gap-1.5 pt-0.5 text-[11px]">
                          <span className="text-[var(--muted)] text-[10px]">เพิ่มด่วน:</span>
                          <button
                            type="button"
                            onClick={() => setNewBookingForm((prev) => ({ ...prev, roomDeposit: (Number(prev.roomDeposit) || 0) + 200 }))}
                            className="px-2 py-0.5 rounded-md bg-[var(--card)] border border-[var(--border)] hover:bg-blue-500/10 hover:text-blue-600 text-[10px] font-semibold transition cursor-pointer"
                          >
                            +200
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewBookingForm((prev) => ({ ...prev, roomDeposit: (Number(prev.roomDeposit) || 0) + 500 }))}
                            className="px-2 py-0.5 rounded-md bg-[var(--card)] border border-[var(--border)] hover:bg-blue-500/10 hover:text-blue-600 text-[10px] font-semibold transition cursor-pointer"
                          >
                            +500
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewBookingForm((prev) => ({ ...prev, roomDeposit: (Number(prev.roomDeposit) || 0) + 1000 }))}
                            className="px-2 py-0.5 rounded-md bg-[var(--card)] border border-[var(--border)] hover:bg-blue-500/10 hover:text-blue-600 text-[10px] font-semibold transition cursor-pointer"
                          >
                            +1,000
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewBookingForm((prev) => ({ ...prev, roomDeposit: "" }))}
                            className="ml-auto px-1.5 py-0.5 rounded-md text-[var(--muted)] hover:text-rose-500 text-[10px] transition cursor-pointer"
                          >
                            ลบหมด
                          </button>
                        </div>
                      </div>

                      {/* สรุปเงิน 3 ช่วง: จอง / เช็คอิน / เช็คเอาท์ */}
                      {(() => {
                        const ci = new Date(newBookingForm.checkInDate).getTime();
                        const co = new Date(newBookingForm.checkOutDate).getTime();
                        const nights = co > ci ? Math.max(1, Math.round((co - ci) / 86400000)) : 0;
                        const roomTotal = nights * (Number(newBookingForm.nightlyRate) || 0);
                        const fee = Number(newBookingForm.roomDeposit) || 0;
                        const key = Number(newBookingForm.depositAmount) || 0;
                        const over = fee > roomTotal;
                        return (
                          <div className="p-3 rounded-2xl border border-blue-500/30 bg-blue-500/5 space-y-1.5 text-xs">
                            <div className="flex justify-between">
                              <span className="text-[var(--muted)]">ค่าห้องรวม ({nights} คืน)</span>
                              <strong className="font-mono">{formatCurrency(roomTotal)}</strong>
                            </div>
                            <div className="flex justify-between text-blue-700 dark:text-blue-300">
                              <span>① ตอนจอง: ค่าจอง</span>
                              <strong className="font-mono">{formatCurrency(fee)}</strong>
                            </div>
                            <div className="flex justify-between text-[var(--foreground)]">
                              <span>② ตอนเช็คอิน: ค่าห้องที่เหลือ + มัดจำ</span>
                              <strong className="font-mono">
                                {formatCurrency(Math.max(0, roomTotal - fee))} + {formatCurrency(key)}
                              </strong>
                            </div>
                            <div className="flex justify-between text-amber-700 dark:text-amber-400">
                              <span>③ ตอนเช็คเอาท์: คืนมัดจำ</span>
                              <strong className="font-mono">{formatCurrency(key)}</strong>
                            </div>
                            {over && <div className="text-rose-600 dark:text-rose-400 font-semibold">ค่าจองต้องไม่เกินค่าห้องรวม</div>}
                            {fee > 0 && (
                              <div className="pt-1.5 border-t border-blue-500/20">
                                <div className="font-semibold mb-1.5">รับค่าจองทาง</div>
                                <PayMethodPicker value={bookingFeeMethod} onChange={setBookingFeeMethod} />
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="pt-2 flex justify-end gap-2 border-t border-[var(--border)]">
                      <button
                        type="button"
                        onClick={() => setIsNewBookingOpen(false)}
                        className="px-4 py-2 rounded-xl border border-[var(--border)] text-[var(--muted)] cursor-pointer"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="submit"
                        disabled={hasNoRooms || !newBookingForm.roomNumber}
                        className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-blue-600 hover:bg-blue-500"
                      >
                        บันทึกการจองรายวัน
                      </button>
                    </div>
                  </>
                );
              })()}
            </form>
          </div>
        </div>
      )}

      {/* Lease Full Agreement Modal */}
      {isLeaseModalOpen && selectedLeaseRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white text-slate-800 rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-3.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                เอกสารสัญญาเช่าห้องพักดิจิทัล
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="p-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition cursor-pointer flex items-center gap-1.5 text-xs font-semibold px-2.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>พิมพ์สัญญา</span>
                </button>
                <button
                  onClick={() => setIsLeaseModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer ml-1"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="p-6 md:p-8 overflow-y-auto space-y-4 text-xs text-slate-700">
              <div className="text-center border-b border-slate-200 pb-4">
                <h2 className="text-lg font-bold text-slate-900">หนังสือสัญญาเช่าห้องพักอาศัย</h2>
                <p className="text-slate-500">{property.name}</p>
              </div>

              <div className="space-y-2 leading-relaxed">
                <p>
                  สัญญานี้ทำขึ้นระหว่าง <strong>{property.name}</strong> (ผู้ให้เช่า) ฝ่ายหนึ่ง กับ{" "}
                  <strong>{selectedLeaseRoom.currentTenant?.fullName}</strong> เลขประจำตัวประชาชน{" "}
                  <strong>{selectedLeaseRoom.currentTenant?.idCard && selectedLeaseRoom.currentTenant.idCard !== "-" ? selectedLeaseRoom.currentTenant.idCard : "-"}</strong> (ผู้เช่า) อีกฝ่ายหนึ่ง
                </p>
                <p>
                  ตกลงเช่าห้องพักหมายเลข <strong>{selectedLeaseRoom.roomNumber}</strong> ชั้น {selectedLeaseRoom.floor} ในอัตราค่าเช่าเดือนละ{" "}
                  <strong>{formatCurrency(leaseModalContract?.monthlyRent || selectedLeaseRoom.monthlyRate)}</strong>{leaseModalContract ? ` ตั้งแต่ ${formatDateThai(leaseModalContract.startDate)}${leaseModalContract.isContinuous ? " (สัญญาต่อเนื่อง)" : ` ถึง ${formatDateThai(leaseModalContract.endDate)}`}` : ""}
                </p>
                <p>
                  ผู้เช่าได้วางเงินประกันความเสียหายและเงินประกันการเช่าเป็นจำนวนเงิน <strong>{formatCurrency(leaseModalContract?.depositAmount ?? selectedLeaseRoom.currentTenant?.depositAmount ?? 0)}</strong>
                  ซึ่งผู้ให้เช่าจะคืนให้เมื่อสิ้นสุดสัญญาและหักค่าใช้จ่ายความเสียหาย ค่าน้ำ-ค่าไฟเรียบร้อยแล้ว
                </p>
              </div>

              <div className="pt-6 grid grid-cols-2 gap-6 text-center border-t border-slate-200 mt-6">
                <div>
                  <div className="h-12 border-b border-dashed border-slate-400 flex items-end justify-center pb-1 text-slate-400 italic">
                    ( ลายมือชื่อผู้ให้เช่า )
                  </div>
                  <div className="mt-1 font-semibold text-slate-800">{property.name}</div>
                </div>
                <div>
                  <div className="h-12 border-b border-dashed border-slate-400 flex items-end justify-center pb-1 text-slate-400 italic">
                    ( ลายมือชื่อดิจิทัลของผู้เช่า )
                  </div>
                  <div className="mt-1 font-semibold text-slate-800">{selectedLeaseRoom.currentTenant?.fullName}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Daily Room Checkout & Billing Settlement Modal */}
      <DailyCheckInModal
        booking={dailyCheckInBooking}
        onClose={() => setDailyCheckInBooking(null)}
        onConfirm={handleConfirmDailyCheckIn}
      />

      <DailyCheckoutModal
        isOpen={Boolean(dailyCheckoutBooking)}
        booking={dailyCheckoutBooking}
        room={rooms.find((r) => r.roomNumber === dailyCheckoutBooking?.roomNumber)}
        electricRate={property.electricRate}
        waterRate={property.waterRate}
        hideMeters={rentalHidden.includes("meter")}
        onClose={() => setDailyCheckoutBooking(null)}
        onConfirmCheckout={handleConfirmDailyCheckout}
      />

      {/* Global Bento Confirmation Modal (Zero Native Alert/Confirm) */}
      <ConfirmModal
        isOpen={confirmDialog.isOpen}
        onClose={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={confirmDialog.onConfirm}
        title={confirmDialog.title}
        description={confirmDialog.description}
        confirmText={confirmDialog.confirmText}
        cancelText={confirmDialog.cancelText}
        hideCancel={confirmDialog.hideCancel}
        variant={confirmDialog.variant}
        iconType={confirmDialog.iconType}
      />
    </div>
  );
}
