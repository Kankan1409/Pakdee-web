import React from "react";

type Plan = "starter" | "pro" | "elite";
interface Building {
  x: number;
  cols: number;
  floors: number;
  /** แทงก์น้ำบนดาดฟ้า */
  tank?: boolean;
}

/**
 * ภาพลายเส้นตึกบนการ์ดแพ็กเกจ — จำนวนตึก = จำนวนสาขาที่สร้างได้
 * Starter 1 ตึก 30 หน้าต่าง (30 ห้อง) · Pro 3 ตึก · Elite ทั้งย่าน + ตึกเส้นประ (สร้างเพิ่มได้ไม่จำกัด)
 */
const SCENES: Record<Plan, { buildings: Building[]; future?: Building }> = {
  starter: { buildings: [{ x: 153, cols: 6, floors: 5, tank: true }] },
  pro: {
    buildings: [
      { x: 84, cols: 4, floors: 4 },
      { x: 162, cols: 5, floors: 6, tank: true },
      { x: 254, cols: 4, floors: 5 },
    ],
  },
  elite: {
    buildings: [
      { x: 18, cols: 3, floors: 4 },
      { x: 78, cols: 4, floors: 6, tank: true },
      { x: 152, cols: 3, floors: 5 },
      { x: 212, cols: 4, floors: 7, tank: true },
      { x: 286, cols: 3, floors: 4 },
    ],
    future: { x: 346, cols: 2, floors: 6 },
  },
};

const CELL_W = 14;
const CELL_H = 16;
const GROUND = 146;
const widthOf = (b: Building) => b.cols * CELL_W + 10;
const topOf = (b: Building) => GROUND - b.floors * CELL_H - 10;

/** lit = ไฟเปิดค้าง (แพ็กเกจที่ใช้อยู่) · ไม่งั้นไฟติดทีละห้องตอนชี้/โฟกัสการ์ด หรือปัดมาอยู่กลางจอบนมือถือ (ต้องอยู่ใน element ที่มี class "group") */
export function PlanSkyline({ plan, lit }: { plan: Plan; lit: boolean }) {
  const { buildings, future } = SCENES[plan];
  return (
    <svg viewBox="0 8 400 146" className="w-full h-auto" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d={`M8 ${GROUND}H392`} />
      {buildings.map((b, bi) => (
        <g key={b.x}>
          {b.tank && <path d={`M${b.x + 10} ${topOf(b)}v-9h14v9M${b.x + 8} ${topOf(b) - 9}h18`} />}
          <rect x={b.x} y={topOf(b)} width={widthOf(b)} height={GROUND - topOf(b)} className="fill-[var(--card)]" />
          {Array.from({ length: b.cols * b.floors }, (_, i) => {
            const col = i % b.cols;
            const floor = Math.floor(i / b.cols);
            return (
              <rect
                key={i}
                x={b.x + 5 + col * CELL_W + 3.5}
                y={topOf(b) + 8 + floor * CELL_H}
                width={7}
                height={8}
                strokeWidth="1"
                // ลำดับไฟติดกระจายแบบคงที่ (ไม่สุ่ม — กันเซิร์ฟเวอร์กับเบราว์เซอร์ไม่ตรงกัน)
                style={{ transitionDelay: `${((i * 7 + bi * 5) % 17) * 35}ms` }}
                className={`transition-[fill] duration-200 motion-reduce:transition-none ${
                  lit ? "fill-amber-300" : "fill-transparent group-hover:fill-amber-300 group-focus-within:fill-amber-300 max-md:group-data-[active=true]:fill-amber-300"
                }`}
              />
            );
          })}
        </g>
      ))}
      {future && (
        <rect x={future.x} y={topOf(future)} width={widthOf(future)} height={GROUND - topOf(future)} strokeDasharray="4 4" />
      )}
    </svg>
  );
}
