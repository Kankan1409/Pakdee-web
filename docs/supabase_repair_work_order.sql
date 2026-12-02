-- ใบรับแจ้งซ่อม / ใบงานช่าง (หน้า "แจ้งซ่อม") — 2026-12-02
-- รันใน Supabase SQL Editor ครั้งเดียว (รันซ้ำได้ ไม่เสียหาย)

ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS priority VARCHAR(20) NOT NULL DEFAULT 'normal'; -- normal | urgent | emergency
ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS tenant_phone VARCHAR(30) NOT NULL DEFAULT '';      -- เบอร์ผู้แจ้ง
ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS technician_phone VARCHAR(30) NOT NULL DEFAULT '';  -- เบอร์ช่าง
ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS appointment_at VARCHAR(30) NOT NULL DEFAULT '';    -- นัดเข้าซ่อม (YYYY-MM-DDTHH:mm)
ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS work_notes TEXT NOT NULL DEFAULT '';               -- รายละเอียดสำหรับช่าง

-- บอก PostgREST ให้รู้จักคอลัมน์ใหม่ทันที
NOTIFY pgrst, 'reload schema';
