-- ซื้อแพ็กเกจ (PRO / ELITE) ต่อสาขา: วันหมดอายุ + ประวัติการชำระ (โอนพร้อมเพย์ + ตรวจสลิปด้วย Slip2Go)
-- รันใน "ฐานหลัก (main)" เท่านั้น — รันซ้ำได้ ไม่ลบข้อมูล  (2026-12-03)
-- ราคา + พร้อมเพย์รับเงินของบริษัท เก็บใน system_settings key "billing_config" (ตั้งในหน้าผู้ดูแลระบบ)

-- แพ็กเกจปัจจุบันของแต่ละสาขา (ทุกฐาน) — หมดอายุแล้วระบบลดเป็น STARTER เอง (ข้อมูลไม่หาย)
CREATE TABLE IF NOT EXISTS public.plan_subscriptions (
  db_key TEXT NOT NULL,                -- main / db2 / ...
  property_id TEXT NOT NULL,           -- สาขา P0001 ...
  account_id TEXT,                     -- เจ้าของ U0001 ...
  plan TEXT NOT NULL DEFAULT 'starter',
  period TEXT,                         -- monthly / yearly / manual (dev ตั้งให้)
  expires_at TIMESTAMPTZ,              -- NULL = ไม่หมดอายุ
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT,                     -- "payment" / ชื่อ dev
  PRIMARY KEY (db_key, property_id)
);

-- ประวัติการชำระค่าแพ็กเกจ (สลิปที่ผ่านแล้วใช้ซ้ำไม่ได้: trans_ref UNIQUE)
CREATE TABLE IF NOT EXISTS public.plan_payments (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  account_id TEXT,
  paid_by TEXT,                        -- บัญชีที่กดจ่าย
  db_key TEXT NOT NULL,
  property_id TEXT NOT NULL,
  branch_name TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL,
  period TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL,                -- passed / failed
  error TEXT,
  trans_ref TEXT UNIQUE,
  sender_bank TEXT,
  slip_sha256 TEXT,
  expires_at TIMESTAMPTZ               -- วันหมดอายุหลังชำระครั้งนี้
);
CREATE INDEX IF NOT EXISTS plan_payments_account_idx ON public.plan_payments (account_id, created_at DESC);

-- เซิร์ฟเวอร์ (service role) เท่านั้น: เปิด RLS ไม่มีกฎ = หน้าเว็บลูกค้าอ่าน/แก้ตรงไม่ได้
ALTER TABLE public.plan_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_payments ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
