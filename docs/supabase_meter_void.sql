-- ปุ่ม "ย้อนกลับ" เลขมิเตอร์ (หน้าจดมิเตอร์): ไม่ลบรายการทิ้ง แค่ทำเครื่องหมายว่ายกเลิก
-- รายการที่ยกเลิกยังอยู่ในประวัติครบ (ใคร ยกเลิกเมื่อไร) แต่ไม่นับยอด / ไม่ใช้ออกบิล
-- รันในทุกฐานที่มีข้อมูลหอ (main, db2, ...) — รันซ้ำได้ ไม่ลบข้อมูล  (2026-12-02)

ALTER TABLE public.meter_readings ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE public.meter_readings ADD COLUMN IF NOT EXISTS voided_by TEXT;

NOTIFY pgrst, 'reload schema';
