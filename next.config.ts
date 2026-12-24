import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // ซ่อนปุ่ม N (Next.js Dev Tools) มุมจอตอน npm run dev — error ตอนคอมไพล์ยังแสดงตามปกติ
  devIndicators: false,
  // ปิด Next DevTools MCP: บน Windows (Next 16.4.6) ตัวนี้เขียน log ของเบราว์เซอร์ลง .next/dev/logs ทุกครั้งที่โหลดหน้า
  // → ตัวรันเว็บคอมไพล์ใหม่ → หน้าเว็บรีเฟรชเองวนไม่หยุด (หน้า login กระพริบ)
  experimental: {
    mcpServer: false,
  },
  allowedDevOrigins: [
    "192.168.7.126",
    "192.168.7.126:3000",
    "192.168.7.126:3001",
    "192.168.7.124",
    "192.168.7.124:3000",
    "192.168.7.124:3001",
    "localhost",
    "localhost:3000",
    "localhost:3001",
    "127.0.0.1",
    "127.0.0.1:3000",
    "127.0.0.1:3001",
    "0.0.0.0",
    "0.0.0.0:3000",
    "0.0.0.0:3001",
    // Cloudflare quick tunnel (ที่อยู่เปลี่ยนทุกครั้ง) — ให้หน้าเซ็นสัญญาที่ผู้เช่าเปิดจาก LINE โหลด JavaScript ได้ตอน npm run dev
    "*.trycloudflare.com",
    // ngrok (ngrok http 3000) — โดเมนฟรีเก่าและใหม่
    "*.ngrok-free.app",
    "*.ngrok-free.dev",
  ],
  async rewrites() {
    return [
      { source: "/branches", destination: "/" },
      { source: "/branches/:accountId", destination: "/" },
      { source: "/dashboard", destination: "/" },
      { source: "/rooms", destination: "/" },
      { source: "/room-grid", destination: "/" },
      { source: "/daily", destination: "/" },
      { source: "/meter", destination: "/" },
      { source: "/invoices", destination: "/" },
      { source: "/slips", destination: "/" },
      { source: "/receipts", destination: "/" },
      { source: "/tenants", destination: "/" },
      { source: "/contracts", destination: "/" },
      { source: "/leases", destination: "/" },
      { source: "/checkout", destination: "/" },
      { source: "/cleaning", destination: "/" },
      { source: "/repairs", destination: "/" },
      { source: "/accounting", destination: "/" },
      { source: "/reports", destination: "/" },
      { source: "/broadcast", destination: "/" },
      { source: "/settings", destination: "/" },
      { source: "/billing", destination: "/" },
      // รหัสสาขาใน URL (/P0001/rooms, /P0001/tenants/new) — ต้องตรงกับ src/lib/branch-url.ts (2026-12-23)
      { source: "/:branchId(P\\d{1,10}|p\\d{1,10}|prop-\\d{1,10})", destination: "/" },
      { source: "/:branchId(P\\d{1,10}|p\\d{1,10}|prop-\\d{1,10})/:path*", destination: "/" },
    ];
  },
};

export default nextConfig;
