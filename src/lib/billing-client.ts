import { requireAccountAuthHeader } from "@/lib/account-auth";

/** เรียก /api/billing ด้วยบัญชีที่ล็อกอินอยู่ — ไม่สำเร็จ = throw ข้อความที่แสดงให้ผู้ใช้ได้ */
export async function requestBilling(action: string, body: Record<string, unknown> = {}) {
  const auth = requireAccountAuthHeader();
  const res = await fetch("/api/billing", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...body }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "ดำเนินการไม่สำเร็จ");
  return data;
}
