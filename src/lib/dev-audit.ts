// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — ตัวตนผู้ดูแลระบบ (dev) + บันทึกว่าใครทำอะไรในหน้า /developer
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, MAIN_DB_KEY, serviceKeyFor } from "@/lib/db-registry";

/**
 * รหัสเข้าหน้าผู้ดูแลระบบ แยกคนละรหัสต่อ dev (ใน .env):
 *   DEV_PANEL_USERS='{"ชื่อคนที่1":"รหัส1","ชื่อคนที่2":"รหัส2","ชื่อคนที่3":"รหัส3"}'
 * - รหัสอย่างน้อย 6 ตัว ห้ามซ้ำกัน · ชื่อ = ชื่อที่ขึ้นใน log
 * - ตั้ง DEV_PANEL_USERS แล้ว รหัสกลาง DEV_PANEL_CODE ใช้ไม่ได้อีก (ทุกคนต้องใช้รหัสของตัวเอง log จะได้รู้ว่าใคร)
 * - ยังไม่ตั้ง DEV_PANEL_USERS = ใช้ DEV_PANEL_CODE แบบเดิม (ขึ้นใน log ว่า "รหัสกลาง")
 *
 * log เก็บในตาราง dev_audit_logs ของฐานหลัก (docs/supabase_dev_audit_logs.sql) — ไม่เก็บรหัส/กุญแจ/รหัสผ่านเด็ดขาด
 */

export const SHARED_CODE_NAME = "รหัสกลาง";

type DevUser = { name: string; code: string };

export function devUsers(): DevUser[] {
  const raw = (process.env.DEV_PANEL_USERS || "").trim().replace(/^'|'$/g, "");
  if (raw) {
    try {
      const obj = JSON.parse(raw);
      const list = Object.entries(obj || {})
        .map(([name, code]) => ({ name: String(name).trim(), code: String(code ?? "").trim() }))
        .filter((u) => u.name && u.code.length >= 6);
      // รหัสซ้ำกัน = แยกคนไม่ได้ → ตัดทิ้งทั้งคู่
      const dup = new Set(list.map((u) => u.code).filter((c, i, a) => a.indexOf(c) !== i));
      const ok = list.filter((u) => !dup.has(u.code));
      if (ok.length) return ok;
    } catch {
      console.warn("[dev-audit] DEV_PANEL_USERS อ่านไม่ได้ (ต้องเป็น JSON object {\"ชื่อ\":\"รหัส\"})");
    }
  }
  const shared = (process.env.DEV_PANEL_CODE || "").trim();
  return shared.length >= 6 ? [{ name: SHARED_CODE_NAME, code: shared }] : [];
}

/** รหัสนี้เป็นของ dev คนไหน (ไม่ตรง = null) — เทียบแบบ timing-safe */
export function identifyDev(code: unknown): string | null {
  const given = Buffer.from(String(code || "").trim());
  if (!given.length) return null;
  let found: string | null = null;
  for (const u of devUsers()) {
    const expected = Buffer.from(u.code);
    if (expected.length === given.length && timingSafeEqual(expected, given)) found = u.name;
  }
  return found;
}

export const devPanelConfigured = () => devUsers().length > 0;

function mainClient() {
  const url = getDbConfig(MAIN_DB_KEY).url;
  const key = serviceKeyFor(MAIN_DB_KEY);
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export interface DevLogEntry {
  dev: string | null; // null = รหัสผิด (ไม่รู้ว่าใคร)
  action: string;
  target?: string;
  detail?: Record<string, unknown>;
  success: boolean;
  error?: string;
  ip?: string;
}

/** บันทึก log (ไม่สำเร็จ = แค่เตือนใน console ไม่ทำให้งานหลักล้ม) */
export async function writeDevLog(entry: DevLogEntry): Promise<void> {
  try {
    const db = mainClient();
    if (!db) return;
    const { error } = await db.from("dev_audit_logs").insert({
      dev_name: entry.dev,
      action: entry.action,
      target: entry.target || null,
      detail: entry.detail || {},
      success: entry.success,
      error: entry.error ? String(entry.error).slice(0, 500) : null,
      ip: entry.ip || null,
    });
    if (error) console.warn("[dev-audit] เขียน log ไม่ได้:", error.message);
  } catch (e: any) {
    console.warn("[dev-audit] เขียน log ไม่ได้:", e?.message);
  }
}

/** อ่าน log ล่าสุด — ตารางยังไม่มี = needsSql */
export async function readDevLogs(
  limit = 500,
  range: { from?: string; to?: string } = {}
): Promise<{ logs: any[]; needsSql: boolean; error?: string }> {
  const db = mainClient();
  if (!db) return { logs: [], needsSql: false, error: "ไม่มี service key ของฐานหลัก" };
  let q = db.from("dev_audit_logs").select("*");
  if (range.from) q = q.gte("created_at", range.from);
  if (range.to) q = q.lte("created_at", range.to);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(Math.min(Math.max(limit, 1), 2000));
  if (error) {
    const needsSql = /dev_audit_logs/.test(error.message);
    return { logs: [], needsSql, error: needsSql ? undefined : error.message };
  }
  return { logs: data || [], needsSql: false };
}

/* ───────────── จำกัดการใส่รหัสผิด (กันเดารหัสหน้า /developer) — 2026-12-23 ─────────────
 * - ผิด 5 ครั้ง / 15 นาที จาก IP เดียว → ล็อก IP นั้นจนกว่าครั้งเก่าสุดใน 15 นาทีจะพ้นไป
 * - ผิดรวมทุก IP 20 ครั้ง / 15 นาที → ล็อกทั้งหน้า (IP ปลอมผ่าน x-forwarded-for ได้ จึงต้องมีเพดานรวม)
 * - ระหว่างล็อก ไม่ตรวจรหัสเลย (รหัสถูกก็เข้าไม่ได้) → เดาต่อไม่มีประโยชน์
 * - นับในหน่วยความจำ (นับทันทีก่อน await → ยิงพร้อมกันหลายร้อยครั้งก็นับครบ)
 *   รีสตาร์ทเซิร์ฟเวอร์ → โหลดครั้งที่ผิดใน 15 นาทีล่าสุดจาก dev_audit_logs กลับมา
 */
export const DEV_LOCK_WINDOW_MS = 15 * 60 * 1000;
export const DEV_LOCK_PER_IP = 5;
export const DEV_LOCK_GLOBAL = 20;

type Fail = { ip: string; t: number };
const g = globalThis as any;
const fails: Fail[] = (g.__pakdeeDevFails ||= []);
let seeded: Promise<void> | null = g.__pakdeeDevFailsSeeded || null;

function prune(now: number) {
  while (fails.length && now - fails[0].t >= DEV_LOCK_WINDOW_MS) fails.shift();
}

function seedFromLog(): Promise<void> {
  if (seeded) return seeded;
  seeded = (async () => {
    try {
      const db = mainClient();
      if (!db) return;
      const since = new Date(Date.now() - DEV_LOCK_WINDOW_MS).toISOString();
      const { data } = await db
        .from("dev_audit_logs")
        .select("ip, created_at")
        .eq("action", "login_failed")
        .gte("created_at", since)
        .order("created_at", { ascending: true })
        .limit(500);
      const loaded = (data || []).map((r: any) => ({ ip: String(r.ip || ""), t: new Date(r.created_at).getTime() }));
      fails.unshift(...loaded.filter((f) => Number.isFinite(f.t)));
      fails.sort((a, b) => a.t - b.t);
    } catch {
      // ตาราง log ยังไม่มี/ต่อไม่ได้ → นับจากหน่วยความจำอย่างเดียว
    }
  })();
  g.__pakdeeDevFailsSeeded = seeded;
  return seeded;
}

export interface DevLockStatus {
  locked: boolean;
  scope?: "ip" | "global";
  retryAfterSec?: number;
}

function statusNow(ip: string, now: number): DevLockStatus {
  prune(now);
  if (fails.length >= DEV_LOCK_GLOBAL) {
    const unlockAt = fails[fails.length - DEV_LOCK_GLOBAL].t + DEV_LOCK_WINDOW_MS;
    return { locked: true, scope: "global", retryAfterSec: Math.max(1, Math.ceil((unlockAt - now) / 1000)) };
  }
  const mine = fails.filter((f) => f.ip === ip);
  if (mine.length >= DEV_LOCK_PER_IP) {
    const unlockAt = mine[mine.length - DEV_LOCK_PER_IP].t + DEV_LOCK_WINDOW_MS;
    return { locked: true, scope: "ip", retryAfterSec: Math.max(1, Math.ceil((unlockAt - now) / 1000)) };
  }
  return { locked: false };
}

/** เช็กก่อนตรวจรหัส: ถูกล็อกอยู่หรือไม่ */
export async function devLockStatus(ip: string): Promise<DevLockStatus> {
  await seedFromLog();
  return statusNow(ip, Date.now());
}

/** รหัสผิด 1 ครั้ง (เรียกทันทีหลังรู้ว่าผิด ก่อน await อื่น) → คืนสถานะหลังนับครั้งนี้ */
export function recordDevLoginFailure(ip: string): DevLockStatus {
  const now = Date.now();
  fails.push({ ip, t: now });
  return statusNow(ip, now);
}

/** เข้าได้ถูกต้อง → ล้างครั้งที่ผิดของ IP นี้ (ไม่ล้างเพดานรวม) */
export function clearDevLoginFailures(ip: string) {
  for (let i = fails.length - 1; i >= 0; i--) if (fails[i].ip === ip) fails.splice(i, 1);
}
