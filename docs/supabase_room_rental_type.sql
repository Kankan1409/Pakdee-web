-- ประเภทการเช่าของห้อง (2026-12-23): สาขา "รายเดือน + รายวัน" แยกห้อง/ชั้นเป็นรายเดือนหรือรายวันได้
-- 'monthly' = รายเดือน · 'daily' = รายวัน · NULL = ได้ทั้งคู่ (ห้องเดิมทั้งหมด)
-- รันใน Supabase SQL Editor ของทุกฐาน (main + db2 ...) — รันซ้ำได้ ไม่เสียหาย
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS rental_type TEXT;
NOTIFY pgrst, 'reload schema';
