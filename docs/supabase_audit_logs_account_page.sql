-- log ลูกค้า (audit_logs): แยกตามบัญชีเจ้าของ + ตามหน้า และปิดไม่ให้หน้าเว็บอ่าน log  (2026-12-25)
-- รันใน "ทุกฐานที่มีข้อมูลหอ" (main, db2, pakdee3, ...) หลัง docs/supabase_audit_logs.sql
-- รันซ้ำได้ ไม่ลบ log เดิม · ไม่รัน = ระบบยังใช้ได้ แต่ log ไม่เก็บชื่อหน้า และคนที่มี public key ยังอ่าน log ทั้งฐานได้

ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS account_id TEXT;  -- บัญชีเจ้าของ (U0001 ...) ผู้ดูแลทำ = เจ้าของของผู้ดูแล
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS page TEXT;        -- หน้าที่ทำ (รหัสเมนู: tenants, leases, daily ...)
CREATE INDEX IF NOT EXISTS audit_logs_account_id_idx ON public.audit_logs (account_id, created_at DESC);

-- เติมบัญชีให้ log เก่า: เจ้าของทำเอง = ตัวเอง · ผู้ดูแล / ระบบ / dev = เจ้าของสาขา
-- (page ของ log เก่าปล่อยว่าง — หน้าผู้ดูแลระบบเดาให้และบอกว่า "โดยประมาณ")
UPDATE public.audit_logs SET account_id = user_id
WHERE account_id IS NULL AND user_role = 'owner' AND user_id IS NOT NULL;

UPDATE public.audit_logs l SET account_id = p.owner_id
FROM public.properties p
WHERE l.account_id IS NULL AND p.id::text = l.property_id AND COALESCE(p.owner_id, '') <> '';

-- หน้าเว็บเขียน log ได้อย่างเดียว อ่านไม่ได้ (หน้าผู้ดูแลระบบอ่านผ่านเซิร์ฟเวอร์ด้วย service key)
DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
REVOKE SELECT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM anon, authenticated;
GRANT INSERT ON public.audit_logs TO anon, authenticated;
GRANT ALL ON public.audit_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.audit_logs_id_seq TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ตรวจผล: rows_without_account = log ที่หาเจ้าของไม่เจอ · web_can_read ต้องเป็น false
SELECT count(*) AS rows_total,
       count(*) FILTER (WHERE account_id IS NULL) AS rows_without_account,
       has_table_privilege('anon', 'public.audit_logs', 'SELECT') AS web_can_read
FROM public.audit_logs;
