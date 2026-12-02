-- บันทึกการใช้งานหน้าผู้ดูแลระบบ (/developer): dev คนไหน ทำอะไร กับอะไร เมื่อไร สำเร็จไหม
-- รันใน "ฐานหลัก (main)" เท่านั้น — รันซ้ำได้ ไม่ลบข้อมูล  (2026-12-02)
-- ไม่เก็บรหัส / กุญแจ / รหัสผ่าน · เพิ่มได้อย่างเดียว (ไม่มีปุ่มลบในหน้าเว็บ)

CREATE TABLE IF NOT EXISTS public.dev_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  dev_name TEXT,                       -- ชื่อ dev จาก DEV_PANEL_USERS (NULL = ใส่รหัสผิด)
  action TEXT NOT NULL,                -- login / login_failed / setPassword / save / resetDb / ...
  target TEXT,                         -- เช่น บัญชี U0002 / ฐาน db2 / สาขา P0001
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  success BOOLEAN NOT NULL DEFAULT true,
  error TEXT,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS dev_audit_logs_created_at_idx ON public.dev_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS dev_audit_logs_dev_name_idx ON public.dev_audit_logs (dev_name);

-- อ่าน/เขียนผ่านเซิร์ฟเวอร์ (service role) เท่านั้น: เปิด RLS ไม่มีกฎ = หน้าเว็บลูกค้าอ่านไม่ได้
ALTER TABLE public.dev_audit_logs ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
ของลู