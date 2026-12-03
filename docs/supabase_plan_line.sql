-- เตือนต่ออายุแพ็กเกจทาง LINE OA ของ PAKDEE + ส่งสลิปในแชตเพื่อต่ออายุอัตโนมัติ
-- รันใน "ฐานหลัก (main)" เท่านั้น — รันหลัง docs/supabase_plan_billing.sql · รันซ้ำได้ ไม่ลบข้อมูล  (2026-12-03)

-- เจ้าของหอ ↔ LINE (ผูกด้วยรหัส 6 หลักจากหน้า "แพ็กเกจ & อัปเกรด")
CREATE TABLE IF NOT EXISTS public.owner_line_links (
  account_id TEXT PRIMARY KEY,           -- U0001 ...
  line_user_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- รหัสผูก LINE (ใช้ครั้งเดียว อายุ 30 นาที)
CREATE TABLE IF NOT EXISTS public.owner_line_codes (
  code TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- กันส่งเตือนซ้ำ: สาขา + วันหมดอายุรอบนั้น + เตือนก่อนกี่วัน
CREATE TABLE IF NOT EXISTS public.plan_reminder_logs (
  db_key TEXT NOT NULL,
  property_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  days_before INT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'sent',   -- sent / failed / no_line
  error TEXT,
  PRIMARY KEY (db_key, property_id, expires_at, days_before)
);

ALTER TABLE public.owner_line_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_line_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_reminder_logs ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
