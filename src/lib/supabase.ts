import { createClient, SupabaseClient } from "@supabase/supabase-js";

// ฐานข้อมูลที่ใช้ = ค่าใน .env เท่านั้น (เลิกค่าสำรองที่ฝังไว้ในโค้ด — เดิมถ้า .env ไม่มีค่า
// เว็บจะแอบต่อฐานหลัก qygelgekosmklwrgnaxq ทั้งที่ตั้งใจใช้ฐานอื่น)
const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");

const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  "";

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    "ยังไม่ได้ตั้งค่าฐานข้อมูล: ใส่ NEXT_PUBLIC_SUPABASE_URL และ NEXT_PUBLIC_SUPABASE_ANON_KEY ใน .env แล้วรัน npm run dev ใหม่"
  );
}
if (/^sb_secret_/.test(supabaseAnonKey) || /service_role/.test(supabaseAnonKey)) {
  // กุญแจลับห้ามอยู่ในตัวแปรที่ส่งไปเบราว์เซอร์
  throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY ต้องเป็น publishable key (sb_publishable_...) ไม่ใช่ secret key");
}

export const ACTIVE_SUPABASE_URL = supabaseUrl;

// Resilient fetch wrapper: enforces a 3.5s timeout and strips Cloudflare 522 HTML pages
const resilientFetch: typeof fetch = async (input, init) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(input, {
      ...init,
      signal: init?.signal || controller.signal,
    });
    const contentType = res.headers.get("content-type") || "";
    if (!res.ok && contentType.includes("text/html")) {
      return new Response(
        JSON.stringify({
          message: `Supabase Cloud temporarily unavailable (HTTP ${res.status})`,
          code: String(res.status),
        }),
        {
          status: res.status,
          headers: { "Content-Type": "application/json" },
        }
      );
    }
    return res;
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        message: err?.name === "AbortError" ? "Supabase Cloud request timeout (3.5s)" : "Supabase Cloud network error",
        code: "TIMEOUT",
      }),
      {
        status: 504,
        headers: { "Content-Type": "application/json" },
      }
    );
  } finally {
    clearTimeout(timeoutId);
  }
};

export const supabase: SupabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  global: {
    fetch: resilientFetch,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});
