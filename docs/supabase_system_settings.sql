-- ค่าตั้งของทั้งระบบ (ใช้ร่วมกันทุกบัญชี ทุกฐาน) เช่น คีย์ Slip2Go กลาง — ตั้งจากหน้าผู้ดูแลระบบ /developer
-- รันใน "ฐานหลัก (main)" เท่านั้น — รันซ้ำได้ ไม่ลบข้อมูล  (2026-12-02)

CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- อ่าน/เขียนผ่านเซิร์ฟเวอร์ (service role) เท่านั้น: เปิด RLS ไม่มีกฎ = หน้าเว็บ (publishable key) อ่านคีย์ไม่ได้
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
