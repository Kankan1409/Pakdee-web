/**
 * เลขที่สัญญา: CT-<ปี ค.ศ.>-<ห้อง>-<ลำดับ 3 หลัก> เช่น CT-2026-A1-001 (ผู้ใช้เลือก 2026-12-03 ให้เหมือนเลขบิล)
 * - ลำดับนับต่อห้องต่อปี · ขึ้นปีใหม่เริ่ม 001 · ปีตามเวลาไทย
 * - ไม่ซ้ำกับเลขที่มีอยู่แล้วทุกสาขา (เลยเลขที่ใช้แล้วไปเรื่อย ๆ)
 * - นับต่อจากเลขลำดับที่ออกแล้ว: แบบ 3 หลักขึ้นต้นด้วย 0 (001–099) และแบบ 2 หลักช่วงแรก (01, 02)
 *   ไม่นับเลขสุ่มแบบเก่า 100–999 (เช่น CT-2026-A1-295) · เลขเดิมไม่เปลี่ยน
 * - ฉบับแก้ไขต่อท้าย -R1, -R2 จากเลขเดิม (DatabaseService.createContractRevision) — ไม่ผ่านฟังก์ชันนี้
 */
export function nextContractNumber(
  existing: { contractNumber?: string | null }[],
  roomNumber: string,
  now: Date = new Date()
): string {
  const year = now.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }).slice(0, 4);
  const room = String(roomNumber || "00").trim() || "00";
  const prefix = `CT-${year}-${room}-`;
  const used = new Set(existing.map((c) => String(c.contractNumber || "").replace(/(-R\d+)+$/, "")));
  let seq = 0;
  for (const no of used) {
    if (!no.startsWith(prefix)) continue;
    const tail = no.slice(prefix.length);
    if (/^0\d{2}$/.test(tail) || /^\d{2}$/.test(tail)) seq = Math.max(seq, Number(tail));
  }
  let candidate = "";
  do {
    seq += 1;
    candidate = `${prefix}${String(seq).padStart(3, "0")}`;
  } while (used.has(candidate));
  return candidate;
}
