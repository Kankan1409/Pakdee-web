-- บันทึกการใช้งานฝั่งลูกค้า (เจ้าของ / ผู้จัดการ-ลูกน้อง): ใครแก้อะไร เมื่อไร ค่าเดิม → ค่าใหม่
-- รันใน "ทุกฐานที่มีข้อมูลหอ" (main, db2, ...) — รันซ้ำได้ ไม่ลบข้อมูล  (2026-12-02)
-- เพิ่มได้อย่างเดียว: หน้าเว็บ (publishable key) insert ได้ แต่ select / update / delete ไม่ได้
-- ไม่มี FK ไปที่สาขา → ลบสาขา / กด "รีเซ็ตระบบ" แล้ว log ยังอยู่

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  property_id TEXT,                    -- สาขา (P0001 ...)
  user_id TEXT,                        -- บัญชีที่ทำ (U0001 ...) NULL = ระบบอัตโนมัติ / LINE
  user_name TEXT NOT NULL DEFAULT '',
  user_role TEXT NOT NULL DEFAULT '',  -- owner = เจ้าของ · manager = ผู้จัดการ/ลูกน้อง · system
  user_role_title TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,                -- CREATE / UPDATE / DELETE / SEND / PAYMENT / VERIFY / RESET
  entity TEXT NOT NULL,                -- SETTINGS / CONTRACT / ROOM / TENANT / INVOICE / METER / REPAIR ...
  entity_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  changes JSONB,                       -- [{ "field": "ค่าไฟ/หน่วย", "from": "7", "to": "8" }, ...]
  account_id TEXT,                     -- บัญชีเจ้าของ (U0001 ...) ผู้ดูแลทำ = เจ้าของของผู้ดูแล
  page TEXT                            -- หน้าที่ทำ (รหัสเมนู: tenants, leases, daily ...)
);
-- ตารางที่สร้างก่อน 2026-12-25 ยังไม่มีสองช่องนี้ (เติม log เก่า: docs/supabase_audit_logs_account_page.sql)
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS account_id TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS page TEXT;
CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_property_id_idx ON public.audit_logs (property_id);
CREATE INDEX IF NOT EXISTS audit_logs_account_id_idx ON public.audit_logs (account_id, created_at DESC);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT TO anon, authenticated WITH CHECK (true);
-- ไม่มีกฎ SELECT / UPDATE / DELETE = หน้าเว็บเขียนได้อย่างเดียว อ่าน / แก้ / ลบ log ไม่ได้ (หน้าผู้ดูแลระบบอ่านผ่านเซิร์ฟเวอร์)
REVOKE SELECT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM anon, authenticated;
GRANT INSERT ON public.audit_logs TO anon, authenticated;
GRANT ALL ON public.audit_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.audit_logs_id_seq TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
