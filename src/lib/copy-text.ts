/**
 * คัดลอกข้อความลงคลิปบอร์ด — ใช้ได้ทั้ง https/localhost และ http://192.168.x.x
 *
 * navigator.clipboard ใช้ได้เฉพาะหน้าที่ปลอดภัย (https / localhost) — เปิดเว็บผ่าน IP ในวง LAN
 * (http://192.168.7.126:3000) จะไม่มีตัวนี้ → เดิมขึ้น "คัดลอกไม่สำเร็จ" (ผู้ใช้แจ้ง 2026-12-04)
 * จึงสำรองด้วยวิธีเก่า: textarea ซ่อน + document.execCommand("copy")
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    if (window.isSecureContext && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // ตกไปใช้วิธีสำรอง
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
