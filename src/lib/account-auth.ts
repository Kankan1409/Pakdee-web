// ใช้ในเบราว์เซอร์ — แนบบัญชีที่ล็อกอินอยู่ไปกับคำขอ /api/... ให้เซิร์ฟเวอร์ตรวจสิทธิ์
export function accountAuthHeader(): Record<string, string> {
  try {
    const user = JSON.parse(localStorage.getItem("pakdee_auth_session_v1") || "null");
    const password = localStorage.getItem("pakdee_user_password");
    if (!user?.id || !password) return {};
    const bytes = new TextEncoder().encode(`${user.id}:${password}`);
    return { Authorization: `Basic ${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))}` };
  } catch {
    return {};
  }
}
