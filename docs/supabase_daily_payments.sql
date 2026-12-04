-- เก็บเงินห้องรายวัน 3 ช่วง (2026-12-04)
--   จอง: ค่าจอง (ส่วนหนึ่งของค่าห้อง) · เช็คอิน: ค่าห้องที่เหลือ + มัดจำคีย์การ์ด · เช็คเอาท์: คืนมัดจำ
-- รันใน Supabase SQL Editor ของ **main และ db2** (ไม่รัน = ข้อมูลอยู่แค่ในเครื่อง/เซิร์ฟเวอร์ ไม่ขึ้นฐาน)
ALTER TABLE daily_bookings ADD COLUMN IF NOT EXISTS booking_fee numeric DEFAULT 0;
ALTER TABLE daily_bookings ADD COLUMN IF NOT EXISTS booking_fee_paid_at timestamptz;
ALTER TABLE daily_bookings ADD COLUMN IF NOT EXISTS check_in_paid_at timestamptz;
NOTIFY pgrst, 'reload schema';
