"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from "react";
import { clearLocalBusinessData } from "@/lib/database.service";

export type UserRole = "owner" | "manager";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  roleTitle: string;
  avatarText: string;
  phone?: string;
  assignedBranches?: string[]; // สาขาที่ได้รับอนุญาตให้ดูแล (ผู้ดูแล: ["all"] หรือ ["P0001", ...])
  /** ผู้ดูแล: เจ้าของที่สร้างบัญชีนี้ (สาขาเป็นของเจ้าของ) */
  ownerId?: string;
  ownerPhone?: string;
  ownerName?: string;
  /** dev ที่เข้าบัญชีนี้แทนลูกค้า (หน้าผู้ดูแลระบบ → "เข้าบัญชีนี้") */
  impersonatedBy?: string;
  /** ฐานข้อมูลหอของบัญชีนี้ (user_profiles.data_db) — ว่าง = ฐานหลัก */
  dataDb?: string;
  /** ผู้ดูแล: หน้าที่เจ้าของให้เข้าได้ (src/lib/staff.ts STAFF_PAGES) · ไม่มี = ทุกหน้า */
  allowedTabs?: string[];
  permissions?: {
    canDeleteBranch: boolean;
    canEditBankSettings: boolean;
    /** เปลี่ยนประเภทการเช่าของสาขา (เจ้าของ / ผู้ดูแลที่ได้ perm:rental) */
    canEditRentalMode?: boolean;
    canViewExecutivePL: boolean;
    canResetSystem: boolean;
    canManageManagers: boolean;
  };
}

export interface RegisterPayload {
  fullName: string;
  phone: string;
  email?: string;
  dormitoryName?: string;
  role?: UserRole;
  password: string;
}

interface StoredRegisteredUser {
  user: AuthUser;
  password: string;
  dormitoryName?: string;
  createdAt: string;
}

interface AuthContextType {
  currentUser: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionExpired: boolean;
  /** ถูกเด้งออกเพราะบัญชีนี้เข้าสู่ระบบจากเครื่องอื่น */
  kickedOut: boolean;
  clearSessionExpired: () => void;
  login: (email: string, pass: string) => Promise<{ success: boolean; error?: string }>;
  register: (payload: RegisterPayload) => Promise<{ success: boolean; error?: string; user?: AuthUser }>;
  verifyPassword: (pass: string) => boolean;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AUTH_STORAGE_KEY = "pakdee_auth_session_v1";
const REGISTERED_USERS_KEY = "pakdee_registered_users_v1";
const INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000; // 15 นาที (900,000 ms)

// ---------- 1 บัญชี = 1 เครื่อง (ผู้ใช้ขอ 2026-12-22) — src/app/api/session/route.ts ----------
// เข้าสู่ระบบ (กรอกรหัส) = "จอง" เครื่องนี้ · เครื่องอื่นของบัญชีเดียวกันเช็กทุก 15 วินาที เจอว่าไม่ใช่เครื่องปัจจุบัน → เด้งออก
// รีเฟรชหน้า = ไม่จองใหม่ (ไม่งั้นเครื่องเก่ารีเฟรชแล้วแย่งกลับ) · แท็บในเบราว์เซอร์เดียวกันใช้เลขเดียวกัน
const SESSION_ID_KEY = "pakdee_session_id";
const SESSION_CHECK_MS = 15 * 1000;

async function sessionRequest(
  userId: string,
  password: string,
  action: "claim" | "check",
  sessionId = ""
): Promise<{ ok?: boolean; active?: boolean; sessionId?: string } | null> {
  try {
    const encoded = btoa(Array.from(new TextEncoder().encode(`${userId}:${password}`), (b) => String.fromCharCode(b)).join(""));
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { Authorization: `Basic ${encoded}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action, sessionId }),
      cache: "no-store",
    });
    return await res.json().catch(() => null);
  } catch {
    return null; // เน็ตหลุด / เซิร์ฟเวอร์ไม่ตอบ = ไม่เตะออก
  }
}

/** จองเครื่องนี้เป็นเครื่องปัจจุบันของบัญชี (เรียกตอนกรอกรหัสเข้าสู่ระบบ / สมัครเสร็จ) */
async function claimDeviceSession(userId: string, password: string): Promise<void> {
  const r = await sessionRequest(userId, password, "claim");
  try {
    if (r?.ok && r.sessionId) localStorage.setItem(SESSION_ID_KEY, r.sessionId);
  } catch {}
}

async function postAuth(url: string, body: unknown): Promise<{ session?: AuthUser; error?: string } | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    return await res.json();
  } catch {
    return null;
  }
}

function getAvatarInitials(fullName: string): string {
  const cleaned = fullName.replace(/^(คุณ|นาย|นาง|นางสาว)\s*/g, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }
  return (cleaned.slice(0, 2) || "พด").toUpperCase();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [kickedOut, setKickedOut] = useState(false);
  const lastActivityRef = React.useRef<number>(0);

  const saveUserSession = useCallback((user: AuthUser | null) => {
    setCurrentUser(user);
    try {
      if (user) {
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        // ไม่มีผู้ใช้ล็อกอิน → ไม่เก็บข้อมูลผู้เช่า/บิล/สัญญาไว้ในเบราว์เซอร์ (2026-12-23)
        clearLocalBusinessData();
      }
    } catch (e) {
      console.warn("Failed to write Pakdee auth session:", e);
    }
  }, []);

  // Revalidate saved credentials against the database before restoring access.
  useEffect(() => {
    let mounted = true;
    const safetyTimer = setTimeout(() => {
      if (mounted) setIsLoading(false);
    }, 2000);

    const restore = async () => {
      try {
        const saved = localStorage.getItem(AUTH_STORAGE_KEY);
        const password = localStorage.getItem("pakdee_user_password");
        const user = saved ? JSON.parse(saved) : null;
        // dev เข้าบัญชีลูกค้าแทน (กุญแจชั่วคราว "imp:..." จากหน้าผู้ดูแลระบบ) → ตรวจกุญแจที่เซิร์ฟเวอร์
        if (user && password?.startsWith("imp:")) {
          const res = await fetch("/api/impersonate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: password }),
          }).catch(() => null);
          const data = res ? await res.json().catch(() => null) : null;
          if (data?.ok && data.session) {
            lastActivityRef.current = Date.now();
            saveUserSession(data.session);
            return;
          }
        }
        if (user && password && !password.startsWith("imp:")) {
          // รีเฟรชหน้า: ตรวจรหัสอีกรอบ แต่ไม่จองเครื่องใหม่ (เครื่องถูกเด้งไปแล้วจะรู้จากการเช็กด้านล่าง)
          const result = await login(user.email || user.phone || "", password, { restore: true });
          if (result.success) return;
        }
        saveUserSession(null);
        localStorage.removeItem("pakdee_user_password");
      } catch {
        saveUserSession(null);
      } finally {
        if (mounted) setIsLoading(false);
        clearTimeout(safetyTimer);
      }
    };
    void restore();

    return () => {
      mounted = false;
      clearTimeout(safetyTimer);
    };
  }, []);

  // 15-Minute Inactivity Session Monitor
  useEffect(() => {
    if (!currentUser) return;
    lastActivityRef.current = Date.now();

    const updateActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events = ["mousemove", "mousedown", "keydown", "touchstart", "scroll"];
    let throttleTimeout: NodeJS.Timeout | null = null;
    const handleEvent = () => {
      if (!throttleTimeout) {
        updateActivity();
        throttleTimeout = setTimeout(() => {
          throttleTimeout = null;
        }, 1000);
      }
    };

    events.forEach((evt) => window.addEventListener(evt, handleEvent, { passive: true }));

    // เช็คทุก 5 วินาที หากไม่มีการขยับเมาส์/กดคีย์บอร์ดเกิน 15 นาที ให้ตัดเซสชันทันที
    const interval = setInterval(() => {
      if (lastActivityRef.current > 0 && Date.now() - lastActivityRef.current >= INACTIVITY_TIMEOUT_MS) {
        setSessionExpired(true);
        saveUserSession(null);
      }
    }, 5000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleEvent));
      clearInterval(interval);
      if (throttleTimeout) clearTimeout(throttleTimeout);
    };
  }, [currentUser, saveUserSession]);

  // เช็กว่าเครื่องนี้ยังเป็นเครื่องปัจจุบันของบัญชีไหม — ไม่ใช่ = เด้งออก (1 บัญชี = 1 เครื่อง)
  useEffect(() => {
    if (!currentUser) return;
    let password = "";
    try {
      password = localStorage.getItem("pakdee_user_password") || "";
    } catch {}
    // dev เข้าบัญชีแทนลูกค้า: ไม่นับเป็นเครื่องของลูกค้า
    if (!password || password.startsWith("imp:")) return;
    let stopped = false;
    let busy = false;
    const check = async () => {
      if (stopped || busy) return;
      busy = true;
      try {
        let sid = "";
        try {
          sid = localStorage.getItem(SESSION_ID_KEY) || "";
        } catch {}
        // เครื่องที่ล็อกอินไว้ก่อนเปิดระบบนี้ (ยังไม่มีเลขเครื่อง) → จองครั้งเดียว
        if (!sid) {
          await claimDeviceSession(currentUser.id, password);
          return;
        }
        const r = await sessionRequest(currentUser.id, password, "check", sid);
        if (stopped || !r?.ok || r.active !== false) return;
        stopped = true;
        try {
          localStorage.removeItem("pakdee_user_password");
          localStorage.removeItem(SESSION_ID_KEY);
        } catch {}
        lastActivityRef.current = 0;
        setKickedOut(true);
        saveUserSession(null);
      } finally {
        busy = false;
      }
    };
    void check();
    const interval = setInterval(check, SESSION_CHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      stopped = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [currentUser?.id, saveUserSession]);

  const login = async (
    identifier: string,
    pass: string,
    opts: { restore?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    await new Promise((res) => setTimeout(res, 300));
    const term = identifier.trim().toLowerCase();
    const cleanPhone = identifier.replace(/[-\s]/g, "").trim();

    if (!term) {
      return { success: false, error: "กรุณากรอกเบอร์โทรศัพท์หรืออีเมล" };
    }
    if (term.includes("@") ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(term) : !/^0\d{8,9}$/.test(cleanPhone)) {
      return { success: false, error: term.includes("@") ? "รูปแบบอีเมลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง" : "กรุณากรอกเบอร์โทรศัพท์ 9–10 หลักที่ขึ้นต้นด้วย 0 หรืออีเมลให้ถูกต้อง" };
    }
    if (!pass) {
      return { success: false, error: "กรุณากรอกรหัสผ่าน" };
    }

    // ตรวจรหัสผ่านที่เซิร์ฟเวอร์ (src/lib/accounts-server.ts) — เบราว์เซอร์ไม่อ่านตารางบัญชีเอง
    const r = await postAuth("/api/auth/login", { identifier, password: pass });
    if (!r?.session) return { success: false, error: r?.error || "เชื่อมต่อฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
    await enterSession(r.session, pass, !opts.restore);
    return { success: true };
  };

  /** บันทึกการเข้าสู่ระบบในเครื่องนี้ · claim = เครื่องนี้เป็นเครื่องปัจจุบัน (เครื่องอื่นของบัญชีนี้จะเด้งออก) */
  const enterSession = async (session: AuthUser, pass: string, claim: boolean): Promise<AuthUser> => {
    const user: AuthUser = { ...session, avatarText: getAvatarInitials(session.name || "พด") };
    setSessionExpired(false);
    lastActivityRef.current = Date.now();
    try {
      localStorage.setItem("pakdee_user_password", pass);
    } catch {}
    if (claim) {
      setKickedOut(false);
      await claimDeviceSession(String(user.id), pass);
    }
    saveUserSession(user);
    return user;
  };

  const register = async (
    payload: RegisterPayload
  ): Promise<{ success: boolean; error?: string; user?: AuthUser }> => {
    await new Promise((res) => setTimeout(res, 450));

    const cleanPhone = payload.phone.replace(/[-\s]/g, "").trim();
    const cleanEmail = (payload.email || "").trim().toLowerCase();

    if (!payload.fullName.trim()) {
      return { success: false, error: "กรุณากรอกชื่อ-นามสกุลผู้ใช้งาน" };
    }
    if (cleanPhone.length < 9) {
      return { success: false, error: "กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (9-10 หลัก)" };
    }
    if (!payload.password || payload.password.length < 6) {
      return { success: false, error: "รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร" };
    }

    try {
      // Clear any legacy localStorage user cache so Supabase `user_profiles` is the 100% single source of truth
      try {
        localStorage.removeItem(REGISTERED_USERS_KEY);
      } catch {}

      const r = await postAuth("/api/auth/register", {
        fullName: payload.fullName,
        phone: cleanPhone,
        email: cleanEmail,
        password: payload.password,
      });
      if (!r?.session) return { success: false, error: r?.error || "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
      const user = await enterSession(r.session, payload.password, true);
      return { success: true, user };
    } catch (e) {
      console.error("Registration error:", e);
      return { success: false, error: "เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่อีกครั้ง" };
    }
  };

  const verifyPassword = (pass: string): boolean => {
    try {
      const stored = localStorage.getItem("pakdee_user_password");
      // dev ที่เข้าบัญชีแทนไม่รู้รหัสลูกค้า — ยืนยันแล้วตอนใส่รหัส dev (ทุกการกระทำมี log ว่า dev คนไหนทำ)
      if (stored?.startsWith("imp:")) return true;
      if (stored && stored === pass) return true;
    } catch {}
    return false;
  };

  const logout = () => {
    saveUserSession(null);
    setSessionExpired(false);
    lastActivityRef.current = 0;
    try {
      localStorage.removeItem("pakdee_user_password");
      localStorage.removeItem(SESSION_ID_KEY);
    } catch {}
  };

  const clearSessionExpired = () => {
    setSessionExpired(false);
    setKickedOut(false);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated: !!currentUser,
        isLoading,
        sessionExpired,
        kickedOut,
        clearSessionExpired,
        login,
        register,
        verifyPassword,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
