"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { Eye, EyeOff, AlertCircle, Clock, X, KeyRound, TerminalSquare } from "lucide-react";

/**
 * หน้าเข้าสู่ระบบ — แบบแบ่ง 2 ฝั่ง: ภาพลายเส้นหอพัก (ซ้าย) / ฟอร์ม (ขวา) โทนครีม + เขียว (ผู้ใช้ขอ 2026-12-23)
 * มือถือ/แท็บเล็ตแนวตั้ง: เหลือฟอร์มอย่างเดียว ภาพย่อลงไว้ด้านล่าง
 */

const SERIF = { fontFamily: '"Noto Serif Thai", "Prompt", serif' } as const;
const GREEN = "#1f5a43"; // หมึกเขียวหลัก
const CREAM = "#f6f3ea";

const FEATURES = [
  { no: "01", title: "จดมิเตอร์น้ำ-ไฟอัตโนมัติ", sub: "คำนวณค่าน้ำ-ค่าไฟแม่นยำ" },
  { no: "02", title: "บิลพร้อมเพย์ & สัญญา", sub: "สัญญาดิจิทัล · ตรวจสลิปฉับไว" },
  { no: "03", title: "แยกสิทธิ์ความปลอดภัย", sub: "เจ้าของและผู้ดูแล" },
];

/** โลโก้ลายเส้นอาคาร */
function BuildingMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M6 36h28M9 36V12h12v24M21 36V5h10v31" />
      <path d="M12 16h2M16 16h2M12 21h2M16 21h2M12 26h2M16 26h2M24 9h2M27 9h1.5M24 14h2M27 14h1.5M24 19h2M27 19h1.5M24 24h2M27 24h1.5M14 36v-5h3v5M25 36v-6h3v6" />
    </svg>
  );
}

/** ภาพลายเส้นหอพัก 3 ชั้น (วาดเอง — ไม่ใช้รูปภายนอก) */
function DormSketch({ className = "" }: { className?: string }) {
  const wing = (x: number) => (
    <g>
      {/* โครงตึก */}
      <rect x={x} y="70" width="150" height="230" />
      <path d={`M${x - 10} 70h170M${x - 10} 64h170v6`} />
      {/* พื้นแต่ละชั้น */}
      {[145, 222].map((y) => (
        <path key={y} d={`M${x - 6} ${y}h162M${x - 6} ${y + 5}h162`} />
      ))}
      {/* หน้าต่าง + ระเบียง ชั้น 2-3 */}
      {[80, 157].map((y) => (
        <g key={y}>
          <rect x={x + 12} y={y + 8} width="58" height="44" />
          <path d={`M${x + 41} ${y + 8}v44M${x + 12} ${y + 30}h58`} />
          {/* บานเกล็ด */}
          <rect x={x + 88} y={y + 4} width="48" height="58" />
          {Array.from({ length: 9 }, (_, i) => (
            <path key={i} d={`M${x + 88} ${y + 10 + i * 6}h48`} strokeWidth="0.6" />
          ))}
          {/* ราวระเบียง */}
          <path d={`M${x + 4} ${y + 40}h80M${x + 4} ${y + 62}h80`} />
          {Array.from({ length: 11 }, (_, i) => (
            <path key={i} d={`M${x + 8 + i * 7.5} ${y + 40}v22`} strokeWidth="0.7" />
          ))}
        </g>
      ))}
      {/* ชั้นล่าง */}
      <rect x={x + 14} y="240" width="52" height="60" />
      <path d={`M${x + 40} 240v60`} />
      <rect x={x + 88} y="236" width="48" height="50" />
      <path d={`M${x + 112} 236v50M${x + 88} 261h48`} />
    </g>
  );
  const plant = (x: number, y: number, s = 1) => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-8 0h16l-2 14h-12z" />
      <path d="M0 0c-2-10-10-14-14-12M0 0c1-12 6-18 12-16M0 0c-6-6-6-16 0-22M0 0c4-6 12-6 16-2" strokeWidth="0.9" />
    </g>
  );
  return (
    <svg
      viewBox="0 0 520 340"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label="ภาพลายเส้นหอพักสามชั้น"
    >
      {wing(60)}
      {wing(310)}
      {/* แกนกลาง: ทางเข้า + บันได */}
      <rect x="210" y="96" width="100" height="204" />
      <path d="M204 96h112M210 150h100M210 205h100" />
      <rect x="226" y="112" width="68" height="26" />
      <rect x="226" y="166" width="68" height="26" />
      <rect x="234" y="232" width="52" height="68" />
      <path d="M260 232v68M226 300h68M222 306h76M218 312h84" />
      {/* ต้นไม้ซ้าย */}
      <g strokeWidth="0.9">
        <path d="M36 300v-62M36 262l-10-10M36 252l9-9" />
        <circle cx="22" cy="222" r="16" />
        <circle cx="44" cy="214" r="19" />
        <circle cx="34" cy="194" r="15" />
        <circle cx="52" cy="234" r="12" />
      </g>
      {/* แปลงดอกไม้หน้าตึก */}
      <path d="M70 300h120v14H70zM330 300h120v14H330z" />
      <path d="M76 300c6-8 12-8 16 0 4-8 12-8 16 0 4-8 12-8 16 0 4-8 12-8 16 0 4-8 12-8 16 0 4-8 12-8 16 0M336 300c6-8 12-8 16 0 4-8 12-8 16 0 4-8 12-8 16 0 4-8 12-8 16 0 4-8 12-8 16 0 4-8 12-8 16 0" strokeWidth="0.8" />
      {plant(196, 290, 0.9)}
      {plant(476, 290, 0.9)}
      {plant(146, 128, 0.6)}
      {plant(446, 205, 0.6)}
      {/* ทางเดิน + พื้น */}
      <path d="M20 314h480M234 314l-40 22M286 314l40 22" />
      <path d="M200 324h120M188 332h144" strokeWidth="0.6" />
    </svg>
  );
}

export function LoginView() {
  const { login, sessionExpired, kickedOut } = useAuth();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // ลืมรหัสผ่าน: ยังไม่มีระบบส่ง SMS OTP จริง จึงไม่จำลอง OTP/บัญชีตั้งต้นอีกต่อไป
  // (ของเดิมโชว์ OTP บนจอ + เขียนรหัสใหม่ลง localStorage ที่ไม่มีใครอ่าน — รีเซ็ตไม่ได้จริง)
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!phone.trim()) {
      setErrorMessage("กรุณากรอกเบอร์โทรศัพท์หรืออีเมลสำหรับเข้าสู่ระบบ");
      return;
    }
    if (!password) {
      setErrorMessage("กรุณากรอกรหัสผ่าน");
      return;
    }

    setIsLoading(true);
    try {
      const result = await login(phone, password);
      if (!result.success) {
        setErrorMessage(result.error || "เข้าสู่ระบบไม่สำเร็จ");
      } else if (typeof window !== "undefined") {
        window.location.href = "/branches";
      }
    } catch {
      setErrorMessage("เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setIsLoading(false);
    }
  };

  const inputCls =
    "w-full bg-white border border-[#d9d3c4] hover:border-[#c8c0ad] rounded-lg px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1f5a43] focus:ring-2 focus:ring-[#1f5a43]/15 transition";

  return (
    <div className="min-h-screen w-full flex flex-col text-slate-800" style={{ background: CREAM }}>
      {/* ส่วนหัว */}
      <header className="w-full border-b border-[#e2dccd]">
        <div className="px-5 sm:px-10 lg:px-[4.5vw] py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3" style={{ color: GREEN }}>
            <BuildingMark className="w-12 h-12 sm:w-14 sm:h-14" />
            <div className="leading-tight">
              <div className="text-2xl sm:text-[28px] font-bold tracking-wide" style={SERIF}>
                PAKDEE
              </div>
              <div className="hidden min-[420px]:block text-[11px] sm:text-xs text-slate-600">ระบบบริหารจัดการหอพักและอพาร์ตเมนต์</div>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs">
            {/* หน้าผู้ดูแลระบบ (/developer) — ซ่อนไว้เป็นไอคอนเล็ก ๆ สีจาง ไม่มีข้อความ (ผู้ใช้ขอ 2026-12-23) */}
            <Link
              href="/developer"
              aria-label="ระบบ"
              className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-300 hover:text-slate-500 transition opacity-60 hover:opacity-100"
            >
              <TerminalSquare className="w-3.5 h-3.5" />
            </Link>
            <span className="hidden sm:inline text-slate-500 tracking-wide">v2.4 PRO</span>
          </div>
        </div>
      </header>

      {/* เนื้อหา: ภาพ (ซ้าย) / ฟอร์ม (ขวา) */}
      <main className="flex-1 w-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {/* ฝั่งภาพ — จอใหญ่เท่านั้น */}
        <section className="hidden lg:flex flex-col justify-center gap-8 border-r border-[#e2dccd] px-[4.5vw] py-12">
          <h2 className="text-2xl xl:text-[30px] font-semibold leading-snug max-w-2xl mx-auto text-center translate-y-20" style={{ ...SERIF, color: GREEN }}>
            ศูนย์กลางควบคุมผังห้องพัก สัญญาเช่าดิจิทัล
            <br />
            จดมิเตอร์น้ำไฟ และออกใบเสร็จอัตโนมัติ
          </h2>
          <div className="flex items-center justify-center" style={{ color: GREEN }}>
            <DormSketch className="w-full max-w-[760px] max-h-[52vh] h-auto" />
          </div>
          <ul className="grid grid-cols-3 gap-6 border-t border-[#e2dccd] pt-6">
            {FEATURES.map((f) => (
              <li key={f.no} className="text-sm">
                <div className="text-slate-800">
                  <span className="text-slate-500">{f.no} —</span> <span className="font-semibold">{f.title}</span>
                </div>
                <div className="text-xs text-slate-500 mt-0.5">{f.sub}</div>
              </li>
            ))}
          </ul>
        </section>

        {/* ฝั่งฟอร์ม */}
        <section className="flex flex-col justify-center px-5 sm:px-10 lg:px-[5vw] py-10 lg:py-12">
          <div className="w-full max-w-md lg:max-w-[460px] mx-auto lg:mx-0">
            <h1 className="text-4xl sm:text-[44px] font-bold leading-tight" style={{ ...SERIF, color: GREEN }}>
              เข้าสู่ระบบ
            </h1>
            <p className="text-sm text-slate-600 mt-1 mb-7">ระบบบริหารจัดการหอพัก PAKDEE</p>

            {sessionExpired && (
              <div className="mb-5 p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
                <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="flex-1 leading-snug">
                  หมดเวลาเข้าใช้งาน (ไม่ได้ใช้งานเกิน 15 นาที หรือรหัสผ่านถูกเปลี่ยน) กรุณาเข้าสู่ระบบใหม่
                </div>
              </div>
            )}

            {/* ถูกเด้งออก: บัญชีนี้เข้าสู่ระบบจากเครื่องอื่น (1 บัญชี = 1 เครื่อง — ผู้ใช้ขอ 2026-12-22) */}
            {kickedOut && (
              <div className="mb-5 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <div className="flex-1 leading-snug">
                  บัญชีนี้ถูกเข้าสู่ระบบจากอุปกรณ์อื่น — 1 บัญชีใช้งานได้ทีละ 1 เครื่อง ระบบจึงออกจากระบบที่เครื่องนี้ให้
                  ถ้าไม่ใช่คุณ กรุณาเปลี่ยนรหัสผ่าน
                </div>
              </div>
            )}

            {errorMessage && (
              <div className="mb-5 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <div className="flex-1 leading-snug">{errorMessage}</div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="login-phone" className="block text-sm font-semibold text-slate-800 mb-1.5">
                  เบอร์โทรศัพท์หรืออีเมล
                </label>
                <input
                  id="login-phone"
                  type="text"
                  inputMode="email"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="เช่น 0812345678 หรือ name@example.com"
                  autoComplete="username"
                  required
                  className={inputCls}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="text-sm font-semibold text-slate-800">
                    รหัสผ่าน
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsForgotModalOpen(true)}
                    className="text-sm hover:underline cursor-pointer"
                    style={{ color: GREEN }}
                  >
                    ลืมรหัสผ่าน?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    required
                    className={inputCls + " pr-11"}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 transition p-2 cursor-pointer"
                    tabIndex={-1}
                    aria-label={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full text-white font-semibold py-3 px-4 rounded-lg flex items-center justify-center gap-2 transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60 cursor-pointer text-[15px]"
                style={{ background: GREEN }}
              >
                {isLoading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>กำลังตรวจสอบ...</span>
                  </>
                ) : (
                  <span>เข้าสู่ระบบ</span>
                )}
              </button>
            </form>

            <p className="mt-6 text-sm text-center text-slate-700">
              ยังไม่มีบัญชีผู้ใช้งาน?{" "}
              <Link href="/register" className="font-semibold underline underline-offset-2" style={{ color: GREEN }}>
                สมัครสมาชิกใหม่
              </Link>
            </p>
          </div>

          {/* จอเล็ก: ภาพ + จุดเด่นย่อไว้ใต้ฟอร์ม */}
          <div className="lg:hidden mt-12 w-full max-w-md mx-auto">
            <div style={{ color: GREEN }} className="opacity-80">
              <DormSketch className="w-full h-auto" />
            </div>
            <ul className="mt-6 space-y-3">
              {FEATURES.map((f) => (
                <li key={f.no} className="text-sm">
                  <span className="text-slate-500">{f.no} —</span> <span className="font-semibold">{f.title}</span>
                  <span className="text-xs text-slate-500"> · {f.sub}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      {/* ส่วนท้าย */}
      <footer className="w-full border-t border-[#e2dccd]">
        <div className="px-5 sm:px-10 lg:px-[4.5vw] py-4 flex flex-col lg:flex-row items-center justify-between gap-1.5 text-center text-[11px] text-slate-500 tracking-wide">
          <span>PAKDEE DORMITORY & APARTMENT MANAGEMENT PLATFORM © 2026 สงวนลิขสิทธิ์ทั้งหมด</span>
          <span>ระบบรักษาความปลอดภัยและการเข้ารหัสตามมาตรฐานสากล</span>
        </div>
      </footer>

      {/* ลืมรหัสผ่าน */}
      {isForgotModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-[#e2dccd] shadow-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto" style={{ background: CREAM }}>
            <div className="px-5 py-4 flex items-center justify-between border-b border-[#e2dccd]">
              <div className="flex items-center gap-2.5" style={{ color: GREEN }}>
                <KeyRound className="w-5 h-5" />
                <h3 className="font-bold text-lg" style={SERIF}>
                  ลืมรหัสผ่าน
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsForgotModalOpen(false)}
                aria-label="ปิด"
                className="w-9 h-9 rounded-full hover:bg-black/5 flex items-center justify-center text-slate-600 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700 leading-relaxed">
                กรุณาติดต่อเจ้าของหอพักหรือผู้ดูแลของสาขา เพื่อให้ตั้งรหัสผ่านใหม่ให้กับบัญชีของคุณ
              </p>
              <button
                type="button"
                onClick={() => setIsForgotModalOpen(false)}
                className="w-full text-white font-semibold py-2.5 px-4 rounded-lg text-sm transition hover:brightness-110 cursor-pointer"
                style={{ background: GREEN }}
              >
                กลับสู่หน้าเข้าสู่ระบบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
