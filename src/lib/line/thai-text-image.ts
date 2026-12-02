import path from "node:path";
import sharp from "sharp";

/**
 * วาดข้อความ (ภาษาไทย) เป็นรูป PNG ด้วย sharp (Pango + HarfBuzz)
 * ใช้แทนตัวอักษรใน next/og เพราะ next/og วางวรรณยุกต์ซ้อนสระบนไม่ได้ (เช่น "ที่" กลายเป็น "ที")
 */

const FONT_DIR = path.join(process.cwd(), "src", "assets", "fonts");
const FONT_REGULAR = path.join(FONT_DIR, "Sarabun-Regular.ttf");
const FONT_BOLD = path.join(FONT_DIR, "Sarabun-Bold.ttf");

export interface TextImage {
  src: string;
  width: number;
  height: number;
}

const cache = new Map<string, TextImage>();
const strutWidths = new Map<string, number>();
const STRUT = "ป๋ฐูน้ำปั้|";

function escapeMarkup(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function thaiTextImage(
  text: string,
  options: { size: number; bold?: boolean; color?: string; maxWidth?: number; align?: "left" | "centre" | "right" }
): Promise<TextImage> {
  const value = String(text ?? "").trim() || "-";
  const { size, bold = false, color = "#0F172A", maxWidth, align = "left" } = options;
  const key = JSON.stringify([value, size, bold, color, maxWidth, align]);
  const hit = cache.get(key);
  if (hit) return hit;

  // sharp ตัดรูปพอดีตัวอักษร ทำให้ข้อความแต่ละชิ้นสูงไม่เท่ากัน → ต่อท้ายด้วย "ตัวค้ำ" โปร่งใส
  // (สูงตั้งแต่วรรณยุกต์บนสุดถึงสระล่างสุด) แล้วตัดตัวค้ำทิ้ง → ทุกชิ้นสูงเท่ากันและเส้นบรรทัดตรงกัน
  const render = async (markup: string, extraWidth = 0) =>
    sharp({
      text: {
        text: markup,
        font: `Sarabun ${bold ? "Bold " : ""}${size}`,
        fontfile: bold ? FONT_BOLD : FONT_REGULAR,
        rgba: true,
        dpi: 72,
        align,
        ...(maxWidth ? { width: Math.floor(maxWidth + extraWidth), wrap: "word-char" as const } : {}),
      },
    })
      .png()
      .toBuffer({ resolveWithObject: true });

  const strut = `<span alpha="1">${STRUT}</span>`;
  const strutKey = JSON.stringify(["strut", size, bold]);
  let strutWidth = strutWidths.get(strutKey);
  if (strutWidth === undefined) {
    strutWidth = (await render(strut)).info.width;
    strutWidths.set(strutKey, strutWidth);
  }
  let { data, info } = await render(`<span foreground="${color}">${escapeMarkup(value)}</span>${strut}`, strutWidth);
  const singleLine = info.height < size * 2.2;
  if (singleLine && info.width - strutWidth > 0) {
    const width = info.width - strutWidth;
    data = await sharp(data).extract({ left: 0, top: 0, width, height: info.height }).png().toBuffer();
    info = { ...info, width };
  }

  const result = { src: `data:image/png;base64,${data.toString("base64")}`, width: info.width, height: info.height };
  if (cache.size > 2000) cache.clear();
  cache.set(key, result);
  return result;
}
