/**
 * เลขบิล = <ฐาน>-<ลำดับ 3 หลัก> เริ่ม 001 (ผู้ใช้เลือก 2026-12-03) เช่น INV-202612-A1-001, -002 …
 * (เดิม: ใบแรก INV-202612-A1 เปล่า ๆ · ใบถัดไปต่อท้ายเลขเวลา 4 หลัก เช่น -2976)
 * - ลำดับนับในชุดเดียวกัน (ห้องเดียวกัน เดือนเดียวกัน สาขาเดียวกัน)
 * - เลขเก่าในชุดเดียวกัน (INV-202612-A1 เปล่า ๆ / -2976 เวลา) ยังนับว่าเป็นบิลของชุดนี้ แต่ไม่เอามานับเลขลำดับ
 * - ใบเสร็จใช้เลขบิล (REC-…) จึงเป็นลำดับตามไปด้วย · บิลเก่าไม่เปลี่ยนเลข
 */

/** เลขบิลนี้อยู่ในชุดของ base ไหม (base เปล่า / base-001 / base-2976 แบบเก่า) — ไม่ปนห้องอื่น เช่น A1 กับ A10 */
export function isInvoiceSeries(invoiceNumber: string | null | undefined, base: string): boolean {
  const no = String(invoiceNumber || "");
  return no === base || (no.startsWith(`${base}-`) && /^\d+$/.test(no.slice(base.length + 1)));
}

export function nextInvoiceNumber(existingNumbers: (string | null | undefined)[], base: string): string {
  const used = new Set(existingNumbers.map((n) => String(n || "")));
  let seq = 0;
  for (const no of used) {
    if (!no.startsWith(`${base}-`)) continue;
    const tail = no.slice(base.length + 1);
    // นับเฉพาะลำดับ 3 หลักแบบใหม่ (ไม่นับเลขเวลา 4 หลักแบบเก่า)
    if (/^\d{3}$/.test(tail)) seq = Math.max(seq, Number(tail));
  }
  let candidate = "";
  do {
    seq += 1;
    candidate = `${base}-${String(seq).padStart(3, "0")}`;
  } while (used.has(candidate));
  return candidate;
}
