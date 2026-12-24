-- ปิดไม่ให้หน้าเว็บอ่าน/แก้ตารางบัญชีผู้ใช้โดยตรง (2026-12-24)
-- เดิมกฎ "Public Access" ทำให้ใครก็ได้ที่เปิดหน้าเว็บอ่านรหัสผ่านของทุกบัญชีได้
--
-- รันใน: main, db2 และ pakdee3 (Supabase → SQL Editor)
-- รันหลังจากเว็บใช้โค้ดใหม่แล้วเท่านั้น (เข้าสู่ระบบผ่าน /api/auth/login) — โค้ดเก่าจะเข้าสู่ระบบไม่ได้
-- ต้องมี SUPABASE_SERVICE_ROLE_KEY ใน .env (เซิร์ฟเวอร์ใช้กุญแจนี้ ไม่โดนกฎนี้)
-- รันซ้ำได้ ไม่ลบข้อมูล

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

-- ลบกฎทุกข้อของตารางนี้ (ชื่อกฎอาจต่างกันในแต่ละฐาน)
DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_profiles' LOOP
    EXECUTE format('DROP POLICY %I ON public.user_profiles', p.policyname);
  END LOOP;
END $$;

REVOKE ALL ON public.user_profiles FROM anon, authenticated;

-- ตรวจผล: ต้องไม่มีแถวออกมา
SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_profiles';

-- ถอยกลับ (เฉพาะกรณีต้องกลับไปใช้โค้ดเก่า — รหัสผ่านจะเปิดให้อ่านอีกครั้ง):
-- GRANT ALL ON public.user_profiles TO anon, authenticated;
-- CREATE POLICY "Public Access on user_profiles" ON public.user_profiles FOR ALL USING (true) WITH CHECK (true);
