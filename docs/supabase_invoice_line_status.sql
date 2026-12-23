-- สถานะการส่งบิลเข้า LINE (2026-12-23)
-- รันใน Supabase SQL Editor ทั้งฐานหลัก และ db2 (รันซ้ำได้)
--   line_delivery_status: sent = ถึง LINE ผู้เช่าจริง · pending_link = ห้องยังไม่ผูก LINE (ยังไม่ได้ส่ง) · failed = LINE ปฏิเสธ
--   line_sent_at: เวลาที่ส่งถึงจริงครั้งล่าสุด (ข้อความเวลาไทย เช่น "23/12/69 10:15 น.")
--   line_delivery_error: สาเหตุที่ส่งไม่สำเร็จ (เฉพาะ failed)
-- ก่อนรัน: เว็บใช้ได้ปกติ แต่สถานะการส่งไม่ถูกเก็บถาวร (รีเฟรชแล้วหาย)

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS line_delivery_status TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS line_sent_at TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS line_delivery_error TEXT;

NOTIFY pgrst, 'reload schema';
