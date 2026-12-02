-- วันย้ายเข้า / ย้ายออก เก็บที่ตัวผู้เช่า (หน้า "ทะเบียนประวัติผู้เช่า") — 2026-12-01
-- รันใน Supabase SQL Editor ครั้งเดียว (รันซ้ำได้ ไม่เขียนทับค่าที่มีอยู่แล้ว)

ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS move_in_date DATE;
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS move_out_date DATE;

-- เติมย้อนหลัง 1) วันเข้า = วันเริ่มสัญญาแรกของผู้เช่าคนนั้น (contracts.tenant_id)
UPDATE public.tenants AS t
SET move_in_date = c.first_start
FROM (
  SELECT tenant_id, MIN(start_date)::date AS first_start
  FROM public.contracts
  WHERE tenant_id IS NOT NULL AND start_date IS NOT NULL
  GROUP BY tenant_id
) AS c
WHERE c.tenant_id = t.id
  AND t.move_in_date IS NULL;

-- 2) วันออก = วันย้ายออกที่บันทึกในสัญญาที่ยกเลิกแล้ว (contract_details.movedOutAt)
UPDATE public.tenants AS t
SET move_out_date = c.moved_out
FROM (
  SELECT tenant_id, MAX((contract_details->>'movedOutAt')::date) AS moved_out
  FROM public.contracts
  WHERE tenant_id IS NOT NULL
    AND contract_details ? 'movedOutAt'
    AND (contract_details->>'movedOutAt') ~ '^\d{4}-\d{2}-\d{2}'
  GROUP BY tenant_id
) AS c
WHERE c.tenant_id = t.id
  AND t.move_out_date IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.rooms r WHERE r.current_tenant_id = t.id);

-- 3) ผู้เช่าที่ไม่มีสัญญาเลย: วันเข้า = วันที่ลงทะเบียนในระบบ
UPDATE public.tenants
SET move_in_date = created_at::date
WHERE move_in_date IS NULL
  AND created_at IS NOT NULL
  AND COALESCE(tenant_type, 'monthly') = 'monthly';

-- บอก PostgREST ให้รู้จักคอลัมน์ใหม่ทันที
NOTIFY pgrst, 'reload schema';
