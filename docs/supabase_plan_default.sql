-- สาขาใหม่เริ่มที่แพ็กเกจ STARTER (ฟรี) — ซื้อ PRO / ELITE ในหน้า "แพ็กเกจ & อัปเกรด"
-- (เดิมค่าเริ่มต้น = 'pro' → สาขาใหม่ได้ PRO ฟรีไม่มีวันหมดอายุ)
-- รันใน "ทุกฐานที่มีข้อมูลหอ" (main, db2, ...) — ไม่เปลี่ยนแพ็กเกจของสาขาที่มีอยู่แล้ว  (2026-12-03)

ALTER TABLE public.properties ALTER COLUMN plan SET DEFAULT 'starter';

NOTIFY pgrst, 'reload schema';
