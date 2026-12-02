/** จำนวนเงินเป็นตัวอักษรภาษาไทย (ใช้ได้ทั้งฝั่งเว็บและเซิร์ฟเวอร์) */
export function numberToThaiBahtText(amount: number): string {
  if (!amount || isNaN(amount) || amount <= 0) return "ศูนย์บาทถ้วน";
  const numStr = Math.floor(amount).toString();
  const digits = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
  const positions = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน", "ล้าน"];

  let result = "";
  const len = numStr.length;

  for (let i = 0; i < len; i++) {
    const digit = parseInt(numStr[i], 10);
    const pos = len - i - 1;
    const posMod = pos % 6;

    if (digit !== 0) {
      if (posMod === 1 && digit === 1) {
        result += "สิบ";
      } else if (posMod === 1 && digit === 2) {
        result += "ยี่สิบ";
      } else if (posMod === 0 && digit === 1 && len > 1 && numStr[i - 1] !== "0") {
        result += "เอ็ด";
      } else {
        result += digits[digit] + positions[posMod];
      }
    }
    if (pos > 0 && posMod === 0) {
      result += "ล้าน";
    }
  }

  return `${result}บาทถ้วน`;
}

/** รวมสตางค์ เช่น 273.50 → สองร้อยเจ็ดสิบสามบาทห้าสิบสตางค์ */
export function amountInThaiWords(amount: number): string {
  const baht = Math.floor(amount);
  const satang = Math.round((amount - baht) * 100);
  if (satang === 0) return numberToThaiBahtText(baht);
  const bahtPart = baht > 0 ? numberToThaiBahtText(baht).replace("ถ้วน", "") : "";
  return `${bahtPart}${numberToThaiBahtText(satang).replace("บาทถ้วน", "")}สตางค์`;
}
