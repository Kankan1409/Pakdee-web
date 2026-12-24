-- ============================================================================
-- ⚠️ ล้างข้อมูล "ทุกตาราง" ในฐานนี้ — กู้คืนไม่ได้ (โครงตารางและกฎสิทธิ์ยังอยู่ครบ)  (2026-12-24)
-- รันใน Supabase > SQL Editor ทีละฐาน ใช้ไฟล์เดียวกันทั้ง main, db2, pakdee3
-- ก่อนรัน: ปิดแท็บ PAKDEE ทุกเครื่อง เพราะเบราว์เซอร์มีสำเนาข้อมูลและอาจบันทึกกลับขึ้นฐาน
-- ============================================================================
DO $$
DECLARE
  -- ตารางที่ไม่ต้องการล้าง · ว่าง = ล้างทั้งหมด
  -- เก็บบัญชีล็อกอินและค่าตั้งระบบไว้: ARRAY['user_profiles', 'system_settings']
  keep   TEXT[] := ARRAY[]::TEXT[];
  tables TEXT;
  s      RECORD;
BEGIN
  SELECT string_agg(format('%I.%I', schemaname, tablename), ', ')
    INTO tables
    FROM pg_tables
   WHERE schemaname = 'public' AND tablename <> ALL (keep);

  -- ไม่ใช้ CASCADE: ถ้ามีตารางที่เก็บไว้อ้างถึงตารางที่จะล้าง จะแจ้ง error และไม่ลบอะไรเลย
  IF tables IS NOT NULL THEN
    EXECUTE 'TRUNCATE TABLE ' || tables || ' RESTART IDENTITY';
  END IF;

  -- เริ่มเลขรหัสใหม่ (P0001, T0001 ...) · เก็บบัญชีไว้ = ไม่เริ่มเลขบัญชีใหม่ กันรหัสซ้ำ
  FOR s IN
    SELECT sequencename FROM pg_sequences
     WHERE schemaname = 'public'
       AND sequencename LIKE '%\_seq'
       AND NOT (sequencename = 'user_seq' AND 'user_profiles' = ANY (keep))
       AND NOT EXISTS (                      -- เลขของตารางที่เก็บไว้ ไม่แตะ
         SELECT 1 FROM pg_depend d
           JOIN pg_class t ON t.oid = d.refobjid
          WHERE d.objid = format('public.%I', sequencename)::regclass
            AND d.deptype IN ('a', 'i') AND t.relname = ANY (keep))
  LOOP
    EXECUTE format('ALTER SEQUENCE public.%I RESTART', s.sequencename);
  END LOOP;
END $$;

-- ตรวจผล: rows ต้องเป็น 0 ทุกตาราง (ยกเว้นตารางที่ใส่ไว้ใน keep)
SELECT tablename,
       (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', tablename), false, true, '')))[1]::text::int AS rows
  FROM pg_tables
 WHERE schemaname = 'public'
 ORDER BY rows DESC, tablename;
