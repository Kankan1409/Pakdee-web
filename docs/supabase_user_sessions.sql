-- 1 บัญชี = เข้าใช้งานได้ทีละ 1 เครื่อง (2026-12-22)
-- เก็บ "เครื่องล่าสุด" ของแต่ละบัญชี: เข้าสู่ระบบเครื่องใหม่ = เขียนทับ → เครื่องเก่าตรวจเจอว่าไม่ตรง แล้วเด้งออก
-- รันใน Supabase SQL Editor ของฐานหลัก (main) เท่านั้น — รันซ้ำได้ ไม่เสียหาย
-- ยังไม่รัน = ระบบไม่บังคับเครื่องเดียว (เข้าได้หลายเครื่องเหมือนเดิม ไม่ error)
CREATE TABLE IF NOT EXISTS public.user_sessions (
    user_id    text PRIMARY KEY,
    session_id text NOT NULL,
    device     text DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

-- อ่าน/เขียนได้เฉพาะเซิร์ฟเวอร์ (service role) ผ่าน /api/session — เบราว์เซอร์อ่านตรงไม่ได้
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
