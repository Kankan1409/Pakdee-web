-- รูปสาขา (2026-12-22): เดิมเก็บแค่ในเบราว์เซอร์ รีเฟรชแล้วรูปหาย
-- เก็บเป็น data URL ที่ย่อแล้ว (ด้านยาวสุด 512px JPEG) ในตาราง branch_settings
-- รันใน Supabase SQL Editor ของทุกฐาน (main + db2 ...) — รันซ้ำได้ ไม่เสียหาย
ALTER TABLE public.branch_settings ADD COLUMN IF NOT EXISTS image_url text DEFAULT '';
NOTIFY pgrst, 'reload schema';
