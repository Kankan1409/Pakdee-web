import { AlertTriangle } from "lucide-react";
import { isMeterDecreased } from "@/lib/meter-check";

/** คำเตือนใต้ช่องมิเตอร์เมื่อเลขต่ำกว่าเดิม (จดมิเตอร์ด่วน / ย้ายออก / เช็คเอาท์รายวัน) */
export function MeterDecreaseWarning({ prev, curr }: { prev: number; curr: number | "" }) {
  if (!isMeterDecreased(prev, curr)) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-[11px] font-semibold leading-snug text-rose-600 dark:text-rose-400">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
      <span>เลขต่ำกว่าเดิม ({prev}) กรุณาแก้เลข ถ้าครั้งก่อนจดผิดหรือเปลี่ยนมิเตอร์ใหม่ ให้กดย้อนกลับหรือรีเซ็ตที่หน้าจดมิเตอร์ก่อน</span>
    </p>
  );
}
