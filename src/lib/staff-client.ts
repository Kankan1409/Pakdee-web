// ใช้ในเบราว์เซอร์ — เรียก /api/staff ด้วยบัญชีที่ล็อกอินอยู่ (แบบเดียวกับ requestPaymentSlips)
import { requireAccountAuthHeader } from "@/lib/account-auth";

const SESSION_KEY = "pakdee_auth_session_v1";

export async function requestStaff(action: string, body: Record<string, unknown> = {}) {
  const auth = requireAccountAuthHeader();
  const res = await fetch("/api/staff", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...body }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "ดำเนินการไม่สำเร็จ");
  return data;
}

/** ผู้ดูแลที่ดูแลเฉพาะบางสาขาสร้างสาขาใหม่ → เพิ่มสาขานั้นให้ตัวเอง (เซิร์ฟเวอร์ + session ในเครื่อง) */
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
    console.warn("[staff] เพิ่มสาขาให้ผู้ดูแลไม่สำเร็จ:", e?.message);
  }
}
