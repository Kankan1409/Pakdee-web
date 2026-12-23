"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from "react";
// บัญชีผู้ใช้ทุกคนอยู่ในฐานหลักเสมอ (ข้อมูลหอของแต่ละบัญชีอาจอยู่คนละฐาน — ดู user_profiles.data_db)
import { supabaseMain as supabase } from "@/lib/supabase";
import { isReleasedDb, listDatabases, MAIN_DB_KEY } from "@/lib/db-registry";
import { parseStaffTags, STAFF_ROLE_TITLE } from "@/lib/staff";
import { toUuid } from "@/lib/supabase-relational";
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

    // 1. Check Registered Users in Supabase `user_profiles` table first
    try {
      const { data: sbUsers, error: sbErr } = await supabase
        .from("user_profiles")
        .select("*");

      if (sbErr || !Array.isArray(sbUsers)) {
        return { success: false, error: "เชื่อมต่อฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
      }
      if (Array.isArray(sbUsers)) {
        const matchedSb = sbUsers.find((row: any) => {
          const rowPhoneClean = String(row.phone || "").replace(/[-\s]/g, "").trim();
          const rowEmail = String(row.email || "").trim().toLowerCase();
          return (
            (cleanPhone.length >= 9 && rowPhoneClean === cleanPhone) ||
            (term && rowEmail === term)
          );
        });

        if (!matchedSb) {
          return { success: false, error: "ไม่พบบัญชีเบอร์โทรศัพท์หรืออีเมลนี้ในฐานข้อมูล กรุณาตรวจสอบข้อมูล หรือสมัครสมาชิกก่อนเข้าสู่ระบบ" };
        }
        if (isReleasedDb(matchedSb.data_db)) {
          return { success: false, error: "บัญชีนี้ถูกปิดและล้างข้อมูลแล้ว กรุณาติดต่อผู้ดูแลระบบ" };
        }
        if (matchedSb.is_active !== true || !["owner", "manager"].includes(matchedSb.role)) {
          return { success: false, error: "บัญชีนี้ยังไม่เปิดใช้งานหรือไม่มีสิทธิ์เข้าใช้งาน กรุณาติดต่อผู้ดูแลระบบ" };
        }
        if (matchedSb) {
          const branchArr: string[] = Array.isArray(matchedSb.assigned_branch_ids)
            ? matchedSb.assigned_branch_ids
            : [];
          const pwdTag = branchArr.find((x) => typeof x === "string" && x.startsWith("pwd:"));
          const storedPwd = pwdTag ? pwdTag.slice(4) : null;

          if (!storedPwd) {
            return { success: false, error: "บัญชีนี้ยังไม่มีรหัสผ่านในฐานข้อมูล กรุณาติดต่อผู้ดูแลระบบ" };
          }
          if (pass !== storedPwd) {
            return {
              success: false,
              error: "รหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบรหัสผ่านของคุณอีกครั้ง",
            };
          }
          const isOwner = (matchedSb.role || "owner") === "owner";
          // ผู้ดูแล (src/lib/staff.ts): ใช้สาขา/ฐานข้อมูลของเจ้าของ · เจ้าของถูกปิดบัญชี = ผู้ดูแลเข้าไม่ได้ด้วย
          const staff = parseStaffTags(matchedSb.assigned_branch_ids);
          const owner = isOwner ? null : sbUsers.find((u: any) => String(u.id) === staff.ownerId);
          if (!isOwner) {
            if (!owner) {
              return { success: false, error: "ไม่พบบัญชีเจ้าของหอของบัญชีนี้ กรุณาติดต่อเจ้าของหอ" };
            }
            if (owner.is_active !== true || isReleasedDb(owner.data_db)) {
              return { success: false, error: "บัญชีเจ้าของหอถูกปิดใช้งาน ผู้ดูแลจึงเข้าใช้งานไม่ได้ กรุณาติดต่อเจ้าของหอ" };
            }
          }
          const dataDb = isOwner ? matchedSb.data_db : owner?.data_db;
          const sbAuthUser: AuthUser = {
            id: matchedSb.id,
            name: matchedSb.full_name,
            email: matchedSb.email || `${cleanPhone}@pakdee.com`,
            phone: matchedSb.phone,
            role: isOwner ? "owner" : "manager",
            roleTitle: isOwner ? "เจ้าของหอพัก (Owner / Super Admin)" : STAFF_ROLE_TITLE,
            avatarText: getAvatarInitials(matchedSb.full_name || "พด"),
            assignedBranches: isOwner ? ["all"] : staff.branches,
            ownerId: isOwner ? undefined : String(owner.id),
            ownerPhone: isOwner ? undefined : String(owner.phone || ""),
            ownerName: isOwner ? undefined : String(owner.full_name || ""),
            dataDb: dataDb ? String(dataDb) : undefined,
            // ผู้ดูแล: หน้าที่เจ้าของเลือกให้เข้าได้ (2026-12-04)
            allowedTabs: isOwner ? undefined : staff.pages || undefined,
            // สิทธิ์ผู้ดูแล (เจ้าของเลือก 2026-12-02): ห้ามรีเซ็ตระบบ + ห้ามจัดการผู้ดูแล · บัญชีธนาคารเปิดได้ด้วย perm:bank
            permissions: {
              canDeleteBranch: true,
              canEditBankSettings: isOwner || (staff.perms || []).includes("bank"),
              canEditRentalMode: isOwner || (staff.perms || []).includes("rental"),
              canViewExecutivePL: true,
              canResetSystem: isOwner,
              canManageManagers: isOwner,
            },
          };
          setSessionExpired(false);
          lastActivityRef.current = Date.now();
          try {
            localStorage.setItem("pakdee_user_password", pass);
          } catch {}
          // กรอกรหัสเข้าสู่ระบบเอง = เครื่องนี้เป็นเครื่องปัจจุบัน (เครื่องอื่นของบัญชีนี้จะเด้งออก)
          if (!opts.restore) {
            setKickedOut(false);
            await claimDeviceSession(String(matchedSb.id), pass);
          }
          saveUserSession(sbAuthUser);
          return { success: true };
        }
      }
    } catch (e) {
      return { success: false, error: "เชื่อมต่อฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
    }

    return { success: false, error: "ไม่สามารถตรวจสอบบัญชีได้ กรุณาลองใหม่อีกครั้ง" };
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

      // Check Supabase `user_profiles` table as primary source of truth
      const { data: sbUsers, error: sbCheckErr } = await supabase
        .from("user_profiles")
        .select("id, full_name, phone, email, data_db");

      if (!sbCheckErr && Array.isArray(sbUsers)) {
        const sbDuplicate = sbUsers.find((row: any) => {
          const rowPhone = String(row.phone || "").replace(/[-\s]/g, "").trim();
          const rowEmail = String(row.email || "").trim().toLowerCase();
          return (
            rowPhone === cleanPhone ||
            (cleanEmail && rowEmail && rowEmail === cleanEmail)
          );
        });

        if (sbDuplicate) {
          const isPhoneDup = String(sbDuplicate.phone || "").replace(/[-\s]/g, "").trim() === cleanPhone;
          return {
            success: false,
            error: isPhoneDup
              ? "เบอร์โทรศัพท์นี้ถูกใช้งานในระบบแล้ว กรุณาเข้าสู่ระบบด้วยเบอร์นี้ หรือใช้เบอร์โทรศัพท์อื่น"
              : "อีเมลนี้ถูกใช้งานในระบบแล้ว กรุณาเข้าสู่ระบบหรือใช้อีเมลอื่น",
          };
        }
      }

      const assignedBranches: string[] = ["all", `pwd:${payload.password}`];
      const existingNums = (sbUsers || []).map((u: any) => {
        const m = String(u.id || "").match(/^U(\d+)$/i);
        return m ? parseInt(m[1], 10) : 0;
      });
      const nextNum = Math.max(0, ...existingNums) + 1;

      // ลูกค้าใหม่ 1 คน = ฐานข้อมูลของตัวเอง 1 ฐาน: ได้ฐานแรก (ตามลำดับใน .env, main ก่อน) ที่ยังไม่มีบัญชีใช้
      // ไม่มีฐานว่างเหลือ → สมัครไม่ได้ (ผู้ดูแลต้องสร้างฐานใหม่ + เพิ่มใน .env ก่อน)
      // ตั้งค่าไว้ฐานเดียว (ไม่มี NEXT_PUBLIC_EXTRA_DATABASES) = ทุกบัญชีใช้ main เหมือนเดิม
      const dbKeys = listDatabases().map((d) => d.key);
      let assignedDb = MAIN_DB_KEY;
      if (dbKeys.length > 1) {
        if (sbCheckErr || !Array.isArray(sbUsers)) {
          return { success: false, error: "ตรวจสอบฐานข้อมูลว่างไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
        }
        const usedDbs = new Set(sbUsers.map((u: any) => String(u.data_db || MAIN_DB_KEY)));
        const freeDb = dbKeys.find((k) => !usedDbs.has(k));
        if (!freeDb) {
          return {
            success: false,
            error: "ขณะนี้ยังไม่มีพื้นที่ฐานข้อมูลว่างสำหรับบัญชีใหม่ กรุณาติดต่อผู้ดูแลระบบ PAKDEE เพื่อเปิดใช้งานบัญชี",
          };
        }
        assignedDb = freeDb;
      }
      const newUserId = `U${String(nextNum).padStart(4, "0")}`;
      const newUser: AuthUser = {
        id: newUserId,
        name: payload.fullName.trim(),
        email: cleanEmail || `${cleanPhone}@pakdee.com`,
        phone: cleanPhone,
        role: "owner",
        dataDb: assignedDb === MAIN_DB_KEY ? undefined : assignedDb,
        roleTitle: "เจ้าของหอพัก (Owner / Super Admin)",
        avatarText: getAvatarInitials(payload.fullName),
        assignedBranches,
        permissions: {
          canDeleteBranch: true,
          canEditBankSettings: true,
          canEditRentalMode: true,
          canViewExecutivePL: true,
          canResetSystem: true,
          canManageManagers: true,
        },
      };

      // 1. Direct Persist to Supabase `user_profiles` table (Pure Cloud Source of Truth)
      const { error: sbInsertErr } = await supabase.from("user_profiles").insert({
        id: newUserId,
        full_name: payload.fullName.trim(),
        phone: cleanPhone,
        email: cleanEmail || `${cleanPhone}@pakdee.com`,
        role: "owner",
        is_active: true,
        assigned_branch_ids: assignedBranches,
        data_db: assignedDb === MAIN_DB_KEY ? null : assignedDb,
      });

      if (sbInsertErr) {
        console.error("Supabase user_profiles insert error:", sbInsertErr);
        return { success: false, error: "ไม่สามารถบันทึกบัญชีลงฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง" };
      }

      // Auto login
      setSessionExpired(false);
      lastActivityRef.current = Date.now();
      try {
        localStorage.setItem("pakdee_user_password", payload.password);
      } catch {}
      setKickedOut(false);
      await claimDeviceSession(String(newUser.id), payload.password);
      saveUserSession(newUser);

      return { success: true, user: newUser };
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
