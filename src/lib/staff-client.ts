// ใช้ในเบราว์เซอร์ — เรียก /api/staff ด้วยบัญชีที่ล็อกอินอยู่ (แบบเดียวกับ requestPaymentSlips)

const SESSION_KEY = "pakdee_auth_session_v1";

export async function requestStaff(action: string, body: Record<string, unknown> = {}) {
  const user = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
  const password = localStorage.getItem("pakdee_user_password");
  if (!user?.id || !password) throw new Error("กรุณาเข้าสู่ระบบใหม่");
  const encoded = btoa(Array.from(new TextEncoder().encode(`${user.id}:${password}`), (b) => String.fromCharCode(b)).join(""));
  const res = await fetch("/api/staff", {
    method: "POST",
    headers: { Authorization: `Basic ${encoded}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...body }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "ดำเนินการไม่สำเร็จ");
  return data;
}

/** ลูกน้องที่ดูแลเฉพาะบางสาขาสร้างสาขาใหม่ → เพิ่มสาขานั้นให้ตัวเอง (เซิร์ฟเวอร์ + session ในเครื่อง) */
export async function addBranchToStaffSession(propertyId: string): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const r = await requestStaff("addMyBranch", { propertyId });
    const raw = localStorage.getItem(SESSION_KEY);
    const user = raw ? JSON.parse(raw) : null;
    if (user && Array.isArray(r.branches)) {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ ...user, assignedBranches: r.branches }));
    }
  } catch (e: any) {
    console.warn("[staff] เพิ่มสาขาให้ลูกน้องไม่สำเร็จ:", e?.message);
  }
}
