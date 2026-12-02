-- รูปแจ้งซ่อม (ผู้เช่าถ่าย/เลือกรูปส่งมาทาง LINE) — 2026-12-02
-- รันใน Supabase SQL Editor ครั้งเดียว (รันซ้ำได้ ไม่เสียหาย)

-- 1) คอลัมน์เก็บลิงก์รูปของใบแจ้งซ่อม (รายการลิงก์)
ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 2) ที่เก็บไฟล์รูป (Supabase Storage) — อ่านได้ผ่านลิงก์ (ชื่อไฟล์สุ่ม เดาไม่ได้), อัปโหลดได้เฉพาะเซิร์ฟเวอร์ (service role)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('repair-photos', 'repair-photos', true, 5242880, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

-- บอก PostgREST ให้รู้จักคอลัมน์ใหม่ทันที
NOTIFY pgrst, 'reload schema';
