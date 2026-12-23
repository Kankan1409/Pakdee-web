/**
 * ที่อยู่แบบแยกช่อง (ผู้ใช้ขอ 2026-12-23)
 * เก็บในฐานข้อมูลเป็นข้อความบรรทัดเดียวเหมือนเดิม (ช่อง address) — ไม่ต้องเพิ่มคอลัมน์
 * ประกอบด้วย composeThaiAddress() และแยกกลับด้วย parseThaiAddress()
 * ที่อยู่เก่าที่พิมพ์อิสระ: แยกตามคำนำหน้า (หมู่/ซอย/ถนน/ตำบล/แขวง/อำเภอ/เขต/จังหวัด) ส่วนที่แยกไม่ได้อยู่ในช่องบ้านเลขที่
 */
export interface ThaiAddressParts {
  houseNo: string;
  moo: string;
  soi: string;
  road: string;
  subdistrict: string;
  district: string;
  province: string;
  postalCode: string;
}

export const EMPTY_THAI_ADDRESS: ThaiAddressParts = {
  houseNo: "",
  moo: "",
  soi: "",
  road: "",
  subdistrict: "",
  district: "",
  province: "",
  postalCode: "",
};

export const isBangkok = (province: string) => /^(กรุงเทพ|กทม)/.test(province.trim());

const clean = (s: string | undefined) => (s || "").replace(/\s+/g, " ").trim();

export function composeThaiAddress(p: ThaiAddressParts): string {
  const bkk = isBangkok(p.province);
  const out: string[] = [];
  if (clean(p.houseNo)) out.push(clean(p.houseNo));
  if (clean(p.moo)) out.push(`หมู่ ${clean(p.moo)}`);
  if (clean(p.soi)) out.push(`ซอย${clean(p.soi)}`);
  if (clean(p.road)) out.push(`ถนน${clean(p.road)}`);
  if (clean(p.subdistrict)) out.push(`${bkk ? "แขวง" : "ตำบล"}${clean(p.subdistrict)}`);
  if (clean(p.district)) out.push(`${bkk ? "เขต" : "อำเภอ"}${clean(p.district)}`);
  if (clean(p.province)) out.push(bkk ? "กรุงเทพมหานคร" : `จังหวัด${clean(p.province)}`);
  if (clean(p.postalCode)) out.push(clean(p.postalCode));
  return out.join(" ");
}

const ADDRESS_RE = new RegExp(
  "^(.*?)" +
    "(?:\\s*หมู่(?!บ้าน)(?:ที่)?\\s*(.+?))?" +
    "(?:\\s*(?:ซอย|ซ\\.)\\s*(.+?))?" +
    "(?:\\s*(?:ถนน|ถ\\.)\\s*(.+?))?" +
    "(?:\\s*(?:ตำบล|แขวง|ต\\.)\\s*(.+?))?" +
    "(?:\\s*(?:อำเภอ|เขต|อ\\.)\\s*(.+?))?" +
    "(?:\\s*(?:จังหวัด|จ\\.)\\s*(.+?)|\\s*(กรุงเทพมหานคร|กรุงเทพฯ|กรุงเทพ|กทม\\.?))?" +
    "(?:\\s+(\\d{5}))?\\s*$",
);

export function parseThaiAddress(address: string | undefined): ThaiAddressParts {
  const text = clean(address);
  if (!text) return { ...EMPTY_THAI_ADDRESS };
  const m = text.match(ADDRESS_RE);
  if (!m) return { ...EMPTY_THAI_ADDRESS, houseNo: text };
  const bkk = m[8];
  return {
    houseNo: clean(m[1]),
    moo: clean(m[2]),
    soi: clean(m[3]),
    road: clean(m[4]),
    subdistrict: clean(m[5]),
    district: clean(m[6]),
    province: bkk ? "กรุงเทพมหานคร" : clean(m[7]),
    postalCode: clean(m[9]),
  };
}

/** ช่องบังคับของที่อยู่ — key = "address.<ช่อง>" */
export function thaiAddressIssues(address: string | undefined): { key: string; label: string }[] {
  const p = parseThaiAddress(address);
  const bkk = isBangkok(p.province);
  const issues: { key: string; label: string }[] = [];
  if (!p.houseNo) issues.push({ key: "address.houseNo", label: "บ้านเลขที่" });
  if (!p.subdistrict) issues.push({ key: "address.subdistrict", label: bkk ? "แขวง" : "ตำบล / แขวง" });
  if (!p.district) issues.push({ key: "address.district", label: bkk ? "เขต" : "อำเภอ / เขต" });
  if (!p.province) issues.push({ key: "address.province", label: "จังหวัด" });
  if (!/^\d{5}$/.test(p.postalCode)) issues.push({ key: "address.postalCode", label: "รหัสไปรษณีย์ (5 หลัก)" });
  return issues;
}
