/** เลขมิเตอร์ใหม่ต่ำกว่าเลขเดิม = ห้ามบันทึก (เงื่อนไขเดียวกับหน้าจดมิเตอร์) · ช่องว่าง = ใช้เลขเดิม */
export function isMeterDecreased(prev: number, curr: number | "" | undefined): boolean {
  return curr !== "" && curr !== undefined && Number(curr) < Number(prev || 0);
}

interface MeterPair {
  prev: number;
  curr: number | "" | undefined;
}

/** ข้อความเตือนเมื่อเลขไฟ/น้ำต่ำกว่าเดิม · "" = ผ่าน */
export function meterDecreaseMessage(electric: MeterPair, water: MeterPair): string {
  const lines: string[] = [];
  if (isMeterDecreased(electric.prev, electric.curr)) lines.push(`มิเตอร์ไฟ ${electric.curr} ต่ำกว่าเลขเดิม ${electric.prev}`);
  if (isMeterDecreased(water.prev, water.curr)) lines.push(`มิเตอร์น้ำ ${water.curr} ต่ำกว่าเลขเดิม ${water.prev}`);
  return lines.length > 0 ? `${lines.join(" · ")} กรุณาแก้เลข ถ้าครั้งก่อนจดผิดหรือเปลี่ยนมิเตอร์ใหม่ ให้กดย้อนกลับหรือรีเซ็ตที่หน้าจดมิเตอร์ก่อน` : "";
}
