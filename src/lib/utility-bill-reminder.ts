/**
 * เตือนบันทึกบิลค่าไฟ / ค่าน้ำ ที่หอจ่ายให้การไฟฟ้า-การประปา (ผู้ใช้ขอ 2026-12-23)
 * - เตือนในเว็บเท่านั้น (กระดิ่ง + ป้ายเมนู + แถวในหน้ารายงาน) — ไม่ส่ง LINE (เปลืองโควตาข้อความ)
 * - เดือนนี้มีรายจ่ายหมวดนั้นแล้ว = ไม่เตือน (กรอกแล้วหายเอง)
 * - เริ่มเตือนวันไหน: เรียนรู้จากประวัติ (วันที่จ่ายของแต่ละเดือน ≥ 2 เดือน → ค่ากลาง + 3 วัน)
 *   ยังไม่มีประวัติ = วันที่ 20
 * - "เตือนอีกครั้งพรุ่งนี้" / "เดือนนี้ไม่มีจ่าย" เก็บในเครื่อง (localStorage) แยกตามสาขา
 */
import type { ExpenseItem } from "@/types/dormitory";

export type UtilityBillCategory = "electric" | "water";

export interface UtilityBillReminder {
  id: string; // utility-bill-<YYYY-MM>-<category>
  category: UtilityBillCategory;
  label: string; // "ค่าไฟหอพัก"
  monthKey: string; // YYYY-MM
  monthLabel: string; // "ธ.ค."
  remindFromDay: number;
  learned: boolean;
}

export const UTILITY_DEFAULT_REMIND_DAY = 20;
const GRACE_DAYS = 3;
const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const LABEL: Record<UtilityBillCategory, string> = { electric: "ค่าไฟหอพัก", water: "ค่าน้ำหอพัก" };

const pad = (n: number) => String(n).padStart(2, "0");
const monthKeyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const todayKey = (d: Date) => `${monthKeyOf(d)}-${pad(d.getDate())}`;

/** วันที่เริ่มเตือนของหมวดนี้ (เรียนรู้จากประวัติ 6 เดือนล่าสุด ไม่นับเดือนปัจจุบัน) */
export function learnedRemindDay(expenses: ExpenseItem[], category: UtilityBillCategory, now = new Date()) {
  const thisMonth = monthKeyOf(now);
  const firstDayByMonth = new Map<string, number>();
  for (const e of expenses) {
    if (e.category !== category || !e.date) continue;
    const mk = String(e.date).slice(0, 7);
    const day = Number(String(e.date).slice(8, 10));
    if (!/^\d{4}-\d{2}$/.test(mk) || !day || mk >= thisMonth) continue;
    const prev = firstDayByMonth.get(mk);
    if (prev === undefined || day < prev) firstDayByMonth.set(mk, day);
  }
  const days = Array.from(firstDayByMonth.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .slice(0, 6)
    .map(([, d]) => d)
    .sort((a, b) => a - b);
  if (days.length < 2) return { day: UTILITY_DEFAULT_REMIND_DAY, learned: false };
  const median = days[Math.floor((days.length - 1) / 2)];
  return { day: Math.min(28, median + GRACE_DAYS), learned: true };
}

interface ReminderPrefs {
  skip?: Record<string, boolean>; // "<YYYY-MM>:<category>" = เดือนนี้ไม่มีจ่าย
  snoozeUntil?: Record<string, string>; // category → YYYY-MM-DD (ซ่อนถึงวันนี้)
}
const prefsKey = (propertyId: string) => `pakdee_utility_reminder_${propertyId || "default"}`;

export function readReminderPrefs(propertyId: string): ReminderPrefs {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(prefsKey(propertyId)) || "{}") || {};
  } catch {
    return {};
  }
}
function writeReminderPrefs(propertyId: string, prefs: ReminderPrefs) {
  try {
    localStorage.setItem(prefsKey(propertyId), JSON.stringify(prefs));
    window.dispatchEvent(new Event("pakdee_utility_reminder_changed"));
  } catch {
    // ignore
  }
}

/** "เตือนอีกครั้งพรุ่งนี้" */
export function snoozeUtilityReminder(propertyId: string, category: UtilityBillCategory, now = new Date()) {
  const prefs = readReminderPrefs(propertyId);
  prefs.snoozeUntil = { ...(prefs.snoozeUntil || {}), [category]: todayKey(now) };
  writeReminderPrefs(propertyId, prefs);
}

/** "เดือนนี้ไม่มีจ่าย" */
export function skipUtilityReminderThisMonth(propertyId: string, category: UtilityBillCategory, now = new Date()) {
  const prefs = readReminderPrefs(propertyId);
  prefs.skip = { ...(prefs.skip || {}), [`${monthKeyOf(now)}:${category}`]: true };
  writeReminderPrefs(propertyId, prefs);
}

/** การเตือนที่ต้องแสดงตอนนี้ (ว่าง = ไม่มีอะไรค้าง) */
export function utilityBillReminders(
  expenses: ExpenseItem[],
  propertyId: string,
  opts: { enabled?: boolean; now?: Date; prefs?: ReminderPrefs } = {}
): UtilityBillReminder[] {
  if (opts.enabled === false) return [];
  const now = opts.now || new Date();
  const mk = monthKeyOf(now);
  const prefs = opts.prefs || readReminderPrefs(propertyId);
  const out: UtilityBillReminder[] = [];
  for (const category of ["electric", "water"] as const) {
    const paidThisMonth = expenses.some((e) => e.category === category && String(e.date || "").slice(0, 7) === mk);
    if (paidThisMonth) continue;
    if (prefs.skip?.[`${mk}:${category}`]) continue;
    if (prefs.snoozeUntil?.[category] === todayKey(now)) continue;
    const { day, learned } = learnedRemindDay(expenses, category, now);
    if (now.getDate() < day) continue;
    out.push({
      id: `utility-bill-${mk}-${category}`,
      category,
      label: LABEL[category],
      monthKey: mk,
      monthLabel: TH_MONTHS[now.getMonth()],
      remindFromDay: day,
      learned,
    });
  }
  return out;
}
