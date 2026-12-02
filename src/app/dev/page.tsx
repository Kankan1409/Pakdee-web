import { redirect } from "next/navigation";

// หน้า dev เดิม → ย้ายไปหน้าผู้ดูแลระบบใหม่ /developer
export default function DevRedirect() {
  redirect("/developer");
}
