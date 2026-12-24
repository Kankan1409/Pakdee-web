// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — เข้ารหัสรหัสผ่านก่อนเก็บลงแท็ก "pwd:" ของ user_profiles.assigned_branch_ids
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** รูปแบบที่เก็บ: scrypt$<salt 32 hex>$<hash 128 hex> — ถอดกลับเป็นรหัสผ่านไม่ได้ */
const HASHED = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/;

export const isHashedPassword = (stored: string): boolean => HASHED.test(stored || "");

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`;
}

// scrypt ตั้งใจให้ช้า แต่ทุกเครื่องเช็กเซสชันทุก 15 วินาที → จำคู่ที่ตรวจผ่านแล้วไว้ในหน่วยความจำ
// (เก็บเป็น HMAC ด้วยกุญแจสุ่มต่อการเปิดเซิร์ฟเวอร์ ไม่เก็บรหัสผ่าน · เปลี่ยนรหัส = stored เปลี่ยน = ไม่ตรงของเดิม)
const cacheKey = randomBytes(32);
const verified = new Set<string>();
const MAX_VERIFIED = 500;

/** รหัสที่กรอกตรงกับที่เก็บไว้ไหม · รองรับบัญชีเดิมที่ยังเก็บเป็นข้อความตรง ๆ (จะถูกเข้ารหัสตอนเข้าสู่ระบบครั้งถัดไป) */
export function passwordMatches(stored: string, given: string): boolean {
  if (!stored || !given) return false;
  const m = HASHED.exec(stored);
  if (!m) {
    const a = Buffer.from(given);
    const b = Buffer.from(stored);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  const id = createHmac("sha256", cacheKey).update(`${stored}\n${given}`).digest("hex");
  if (verified.has(id)) return true;
  if (!timingSafeEqual(scryptSync(given, m[1], 64), Buffer.from(m[2], "hex"))) return false;
  if (verified.size >= MAX_VERIFIED) verified.clear();
  verified.add(id);
  return true;
}
