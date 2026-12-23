-- ข้อสัญญา + เงื่อนไขสัญญาเช่า ที่ล็อกไว้เป็นค่าเริ่มต้นของสาขา (2026-12-23)
-- หน้าลงทะเบียนผู้เช่า → ข้อ 5 เงื่อนไขสัญญาเช่า / ข้อ 6 แก้ไขข้อสัญญา → กด "ล็อกชุดนี้"
-- contract_clauses: [{ id, title, content, enabled }] · enabled = false คือเก็บไว้แต่ไม่ใส่ในสัญญา
-- lease_conditions: { noticeDays, depositRefundDays, overdueGraceDays, allowPets, noSmoking, additionalRules[] }
-- รันใน Supabase SQL Editor ของทุกฐาน (main + db2 ...) — รันซ้ำได้ ไม่เสียหาย (เคยรันแล้วให้รันอีกครั้งเพื่อเพิ่ม lease_conditions)
ALTER TABLE public.branch_settings ADD COLUMN IF NOT EXISTS contract_clauses JSONB;
ALTER TABLE public.branch_settings ADD COLUMN IF NOT EXISTS lease_conditions JSONB;
NOTIFY pgrst, 'reload schema';
