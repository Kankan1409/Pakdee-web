-- ประเภทการเช่าของสาขา (2026-12-04): both = รายเดือน + รายวัน · monthly = รายเดือนอย่างเดียว · daily = รายวันอย่างเดียว
-- รันใน Supabase SQL Editor ของทุกฐาน (main + db2 ...) — ยังไม่รัน = ค่าเก็บแค่ในเบราว์เซอร์
ALTER TABLE public.branch_settings ADD COLUMN IF NOT EXISTS rental_mode text DEFAULT 'both';
NOTIFY pgrst, 'reload schema';
