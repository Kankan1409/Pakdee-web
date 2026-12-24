-- จ่ายค่าแพ็กเกจด้วย QR ที่ตรวจเงินเข้าเอง (Beam): รายการ QR ที่สร้างไว้ 1 แถว = 1 ใบ
-- รันใน "ฐานหลัก (main)" เท่านั้น หลัง docs/supabase_plan_billing.sql — รันซ้ำได้ ไม่ลบข้อมูล  (2026-12-24)
-- ไม่รัน = หน้าแพ็กเกจใช้แบบแนบสลิปอย่างเดียวเหมือนเดิม (ไม่ error)

CREATE TABLE IF NOT EXISTS public.plan_charges (
  id TEXT PRIMARY KEY,                 -- เลขอ้างอิงที่ส่งให้ Beam (PK...)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  account_id TEXT NOT NULL,            -- เจ้าของ U0001 ...
  db_key TEXT NOT NULL,                -- main / db2 / ...
  branch_name TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL,
  period TEXT NOT NULL,                -- monthly / yearly
  amount NUMERIC(12, 2) NOT NULL,
  mode TEXT NOT NULL,                  -- mock / playground / live
  charge_id TEXT UNIQUE,               -- เลขรายการของ Beam
  status TEXT NOT NULL DEFAULT 'pending', -- pending / received / paid / failed
  error TEXT,
  qr_expires_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  plan_expires_at TIMESTAMPTZ          -- วันหมดอายุแพ็กเกจหลังชำระรายการนี้
);
CREATE INDEX IF NOT EXISTS plan_charges_account_idx ON public.plan_charges (account_id, created_at DESC);

-- เซิร์ฟเวอร์ (service role) เท่านั้น: เปิด RLS ไม่มีกฎ = หน้าเว็บลูกค้าอ่าน/แก้ตรงไม่ได้
ALTER TABLE public.plan_charges ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
