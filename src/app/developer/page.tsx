"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Plus,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  TerminalSquare,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import { PakdeeLogo } from "@/components/ui/pakdee-logo";

/**
 * หน้าผู้ดูแลระบบ PAKDEE (Developer Console) — /developer
 * จัดการลูกค้าทุกบัญชี ทุกฐานข้อมูล: เปลี่ยนรหัสผ่าน, เปิด/ปิดบัญชี, ตั้ง LINE OA, ดูฐานข้อมูล
 * เข้าได้ด้วยรหัส DEV_PANEL_CODE ใน .env (ตรวจฝั่งเซิร์ฟเวอร์ที่ /api/dev/line)
 */

interface BranchRow {
  propertyId: string;
  name: string;
  ownerId: string;
  ownerName: string;
  tokenTail: string;
  secretTail: string;
}
interface DbRow {
  key: string;
  host?: string;
  error?: string;
  branches: BranchRow[];
}
interface AccountRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: string;
  active: boolean;
  db: string;
  createdAt: string;
  branchCount: number;
  lineConnected: boolean;
}
interface ListResult {
  webhookUrl: string;
  slip2goConfigured: boolean;
  slip2goSource: "db" | "env" | "none";
  slip2goTail: string;
  accounts: AccountRow[];
  databases: DbRow[];
}

type Tab = "overview" | "accounts" | "line" | "databases";

const CODE_KEY = "pakdee_dev_code";

async function callDev(body: Record<string, unknown>) {
  const res = await fetch("/api/dev/line", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const thaiDate = (iso: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" })
    : "-";
};

function Badge({ tone, children }: { tone: "ok" | "warn" | "muted" | "info" | "danger"; children: React.ReactNode }) {
  const cls = {
    ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
    muted: "bg-[var(--subtle)] text-[var(--muted)] border-[var(--border)]",
    info: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
    danger: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
  }[tone];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cls}`}>{children}</span>;
}

export default function DeveloperConsolePage() {
  const [code, setCode] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [data, setData] = useState<ListResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>("overview");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");

  // modals
  const [lineEdit, setLineEdit] = useState<{ db: string; branch: BranchRow } | null>(null);
  const [lineForm, setLineForm] = useState({ token: "", secret: "" });
  const [pwdEdit, setPwdEdit] = useState<AccountRow | null>(null);
  const [pwdForm, setPwdForm] = useState({ pwd: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  // ตัวช่วยเพิ่มฐานข้อมูลใหม่
  const [addDbOpen, setAddDbOpen] = useState(false);
  const [setupSql, setSetupSql] = useState("");
  const [sqlCopied, setSqlCopied] = useState(false);
  const [newDb, setNewDb] = useState({ key: "", url: "", anonKey: "", secretKey: "" });
  const [dbTest, setDbTest] = useState<{ ok: boolean; problems: string[]; tables: number } | null>(null);
  const [dbBusy, setDbBusy] = useState(false);
  const [dbDone, setDbDone] = useState<{ key: string; backup: string } | null>(null);
  const [slip2goInput, setSlip2goInput] = useState("");
  const [slip2goBusy, setSlip2goBusy] = useState(false);
  const [slip2goError, setSlip2goError] = useState("");
  const [modalError, setModalError] = useState("");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  const load = useCallback(async (c: string) => {
    setLoading(true);
    setError("");
    try {
      const d = await callDev({ code: c, action: "list" });
      setData(d);
      setCode(c);
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // ไม่จำรหัสไว้ในเบราว์เซอร์: เปิด/รีเฟรชหน้าต้องใส่รหัสใหม่ทุกครั้ง (เดิมจำไว้ในแท็บ → เด้งเข้าเอง)
  // ล้างรหัสที่หน้าเก่าเคยจำไว้ด้วย
  useEffect(() => {
    try {
      sessionStorage.removeItem(CODE_KEY);
    } catch {}
  }, []);

  const logout = () => {
    setData(null);
    setCode("");
    setCodeInput("");
  };

  const stats = useMemo(() => {
    if (!data) return null;
    const branches = data.databases.flatMap((d) => d.branches);
    const usedDbs = new Set(data.accounts.map((a) => a.db));
    return {
      accounts: data.accounts.length,
      activeAccounts: data.accounts.filter((a) => a.active).length,
      dbs: data.databases.length,
      freeDbs: data.databases.filter((d) => !usedDbs.has(d.key)).length,
      branches: branches.length,
      lineConnected: branches.filter((b) => b.tokenTail && b.secretTail).length,
    };
  }, [data]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.accounts || []).filter(
      (a) => !q || [a.id, a.name, a.phone, a.email, a.db].some((v) => String(v).toLowerCase().includes(q))
    );
  }, [data, search]);

  // ---------- actions ----------
  const saveLine = async (clear = false) => {
    if (!lineEdit) return;
    setBusy(true);
    setModalError("");
    try {
      const body: Record<string, unknown> = { code, action: "save", db: lineEdit.db, propertyId: lineEdit.branch.propertyId };
      if (clear) {
        body.lineChannelAccessToken = "";
        body.lineChannelSecret = "";
      } else {
        if (lineForm.token.trim()) body.lineChannelAccessToken = lineForm.token.trim();
        if (lineForm.secret.trim()) body.lineChannelSecret = lineForm.secret.trim();
      }
      await callDev(body);
      setLineEdit(null);
      showToast(clear ? "ลบ LINE OA แล้ว" : "บันทึก LINE OA แล้ว — รีสตาร์ทเว็บเพื่อให้ระบบตั้ง Webhook ให้ OA นี้");
      await load(code);
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async () => {
    if (!pwdEdit) return;
    if (pwdForm.pwd.length < 6) return setModalError("รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร");
    if (pwdForm.pwd !== pwdForm.confirm) return setModalError("ยืนยันรหัสผ่านไม่ตรงกัน");
    setBusy(true);
    setModalError("");
    try {
      await callDev({ code, action: "setPassword", accountId: pwdEdit.id, newPassword: pwdForm.pwd });
      showToast(`เปลี่ยนรหัสผ่านของ ${pwdEdit.name} แล้ว`);
      setPwdEdit(null);
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (a: AccountRow) => {
    const next = !a.active;
    if (!window.confirm(next ? `เปิดใช้งานบัญชี ${a.name}?` : `ปิดบัญชี ${a.name}? (ล็อกอินไม่ได้ ข้อมูลหอไม่ถูกลบ)`)) return;
    try {
      await callDev({ code, action: "setActive", accountId: a.id, active: next });
      showToast(next ? `เปิดบัญชี ${a.name} แล้ว` : `ปิดบัญชี ${a.name} แล้ว`);
      await load(code);
    } catch (e: any) {
      showToast("ไม่สำเร็จ: " + e.message);
    }
  };

  const openAddDb = async () => {
    setAddDbOpen(true);
    setDbTest(null);
    setDbDone(null);
    setModalError("");
    setNewDb({ key: "", url: "", anonKey: "", secretKey: "" });
    if (!setupSql) {
      try {
        const r = await callDev({ code, action: "setupSql" });
        setSetupSql(r.sql || "");
      } catch (e: any) {
        setModalError("โหลด SQL ไม่สำเร็จ: " + e.message);
      }
    }
  };

  const copySetupSql = async () => {
    try {
      await navigator.clipboard.writeText(setupSql);
      setSqlCopied(true);
      setTimeout(() => setSqlCopied(false), 2000);
    } catch {
      setModalError("คัดลอกอัตโนมัติไม่ได้ — เปิดไฟล์ docs/setup_new_database.sql แล้วคัดลอกเอง");
    }
  };

  const testNewDb = async () => {
    setDbBusy(true);
    setModalError("");
    try {
      const r = await callDev({ code, action: "testDb", ...newDb });
      setDbTest(r.result);
      if (!newDb.key && r.suggestedKey) setNewDb((s) => ({ ...s, key: r.suggestedKey }));
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setDbBusy(false);
    }
  };

  const addNewDb = async () => {
    setDbBusy(true);
    setModalError("");
    try {
      const r = await callDev({ code, action: "addDb", ...newDb });
      setDbDone({ key: r.key, backup: r.backup });
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setDbBusy(false);
    }
  };

  const saveSlip2go = async (clear = false) => {
    if (clear && !window.confirm("ลบคีย์ Slip2Go ที่ตั้งในหน้านี้? (ถ้ามีคีย์ใน .env ระบบจะกลับไปใช้คีย์นั้น)")) return;
    setSlip2goBusy(true);
    setSlip2goError("");
    try {
      await callDev({ code, action: "setSlip2go", key: clear ? "" : slip2goInput.trim() });
      setSlip2goInput("");
      showToast(clear ? "ลบคีย์ Slip2Go แล้ว" : "บันทึกคีย์ Slip2Go แล้ว — ใช้กับทุกสาขาทันที");
      await load(code);
    } catch (e: any) {
      setSlip2goError(e.message);
    } finally {
      setSlip2goBusy(false);
    }
  };

  const copyWebhook = async () => {
    if (!data?.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(data.webhookUrl);
      showToast("คัดลอก Webhook URL แล้ว");
    } catch {
      window.prompt("คัดลอก Webhook URL:", data.webhookUrl);
    }
  };

  const input = "w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-emerald-500/30";

  // ---------- หน้าใส่รหัส ----------
  if (!data) {
    return (
      <main className="min-h-screen bg-[var(--background,#f8fafc)] flex items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load(codeInput);
          }}
          className="w-full max-w-sm bg-[var(--card)] rounded-2xl border border-[var(--border)] shadow-sm p-6 space-y-4"
        >
          <PakdeeLogo size="sm" showText subtitle="Developer Console" />
          <div>
            <h1 className="text-base font-bold text-[var(--foreground)]">เข้าสู่หน้าผู้ดูแลระบบ</h1>
            <p className="text-xs text-[var(--muted)] mt-1">จัดการบัญชีลูกค้า รหัสผ่าน และ LINE OA ทุกฐานข้อมูล</p>
          </div>
          <input
            type="password"
            autoFocus
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="รหัสผู้ดูแลระบบ (DEV_PANEL_CODE)"
            className={input + " text-sm"}
          />
          {error && <div className="text-xs text-rose-600">{error}</div>}
          <button
            type="submit"
            disabled={loading || !codeInput}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-sm font-semibold disabled:opacity-40"
          >
            {loading ? "กำลังตรวจ..." : "เข้าสู่ระบบผู้ดูแล"}
          </button>
          <a href="/login" className="flex items-center justify-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--foreground)]">
            <ArrowLeft className="w-3.5 h-3.5" /> กลับหน้าเข้าสู่ระบบ
          </a>
        </form>
      </main>
    );
  }

  const nav: { id: Tab; label: string; icon: React.ElementType; badge?: string }[] = [
    { id: "overview", label: "ภาพรวมระบบ", icon: LayoutDashboard },
    { id: "accounts", label: "บัญชีลูกค้า", icon: Users, badge: String(data.accounts.length) },
    { id: "line", label: "LINE OA", icon: MessageSquare, badge: `${stats?.lineConnected}/${stats?.branches}` },
    { id: "databases", label: "ฐานข้อมูล", icon: Database, badge: String(data.databases.length) },
  ];
  const tabTitle = nav.find((n) => n.id === tab)?.label || "";

  // ---------- หน้าหลัก ----------
  return (
    <div className="min-h-screen flex bg-[var(--background,#f8fafc)] text-[var(--foreground)]">
      {/* Sidebar */}
      <aside className="w-64 shrink-0 hidden md:flex flex-col border-r border-[var(--border)] bg-[var(--sidebar)]">
        <div className="px-4 py-4 border-b border-[var(--border)]">
          <PakdeeLogo size="sm" showText subtitle="Developer Console" />
        </div>
        <div className="px-3 pt-3">
          <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--subtle)] flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <TerminalSquare className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold">ผู้ดูแลระบบ PAKDEE</div>
              <div className="text-[10px] text-[var(--muted)]">{data.databases.length} ฐานข้อมูล · {data.accounts.length} บัญชี</div>
            </div>
          </div>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1">
          <div className="px-3 mb-1.5 text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">จัดการระบบ</div>
          {nav.map((n) => {
            const Icon = n.icon;
            const active = tab === n.id;
            return (
              <button
                key={n.id}
                onClick={() => setTab(n.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition cursor-pointer ${
                  active
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-sm"
                    : "text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--subtle)]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  {n.label}
                </span>
                {n.badge && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--subtle)] border border-[var(--border)]">{n.badge}</span>}
              </button>
            );
          })}
        </nav>
        <div className="p-3 border-t border-[var(--border)] space-y-1">
          <a href="/login" className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] text-[var(--muted)] hover:bg-[var(--subtle)]">
            <ArrowLeft className="w-4 h-4" /> หน้าเข้าสู่ระบบลูกค้า
          </a>
          <button onClick={logout} className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] text-rose-600 hover:bg-rose-500/10 cursor-pointer">
            <LogOut className="w-4 h-4" /> ออกจากหน้าผู้ดูแล
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-10 px-5 py-3 border-b border-[var(--border)] bg-[var(--card)]/90 backdrop-blur flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-full border border-[var(--border)] font-semibold">ผู้ดูแลระบบ</span>
            <span className="text-[var(--muted)]">/</span>
            <span className="font-bold">{tabTitle}</span>
          </div>
          <div className="flex items-center gap-2">
            {/* เมนูบนมือถือ */}
            <select value={tab} onChange={(e) => setTab(e.target.value as Tab)} className="md:hidden px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs">
              {nav.map((n) => (
                <option key={n.id} value={n.id}>{n.label}</option>
              ))}
            </select>
            <button onClick={() => load(code)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--subtle)] cursor-pointer">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> ซิงค์สด
            </button>
          </div>
        </header>

        <main className="p-5 space-y-5">
          {/* Banner */}
          <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs flex flex-wrap items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <b className="text-emerald-700 dark:text-emerald-400">เชื่อมต่อฐานข้อมูล {data.databases.filter((d) => !d.error).length}/{data.databases.length} ฐาน</b>
            <span className="text-[var(--muted)]">| {data.databases.map((d) => `${d.key} (${d.host})`).join(" · ")}</span>
          </div>

          {/* KPI */}
          {stats && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: "บัญชีลูกค้า", value: stats.accounts, sub: `เปิดใช้งาน ${stats.activeAccounts} บัญชี`, dot: "bg-emerald-500" },
                { label: "ฐานข้อมูล", value: stats.dbs, sub: stats.freeDbs > 0 ? `ว่าง ${stats.freeDbs} ฐาน (รับลูกค้าใหม่ได้)` : "ไม่มีฐานว่าง — ลูกค้าใหม่สมัครไม่ได้", dot: stats.freeDbs > 0 ? "bg-blue-500" : "bg-rose-500" },
                { label: "สาขาทั้งหมด", value: stats.branches, sub: "รวมทุกฐาน", dot: "bg-violet-500" },
                { label: "LINE OA เชื่อมแล้ว", value: `${stats.lineConnected}/${stats.branches}`, sub: data.slip2goConfigured ? "Slip2Go: ตั้งคีย์กลางแล้ว" : "Slip2Go: ยังไม่ได้ตั้งคีย์", dot: "bg-[#06C755]" },
              ].map((k) => (
                <div key={k.label} className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-xs">
                  <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                    {k.label} <span className={`w-2 h-2 rounded-full ${k.dot}`} />
                  </div>
                  <div className="text-2xl font-bold mt-1.5">{k.value}</div>
                  <div className="text-[11px] text-[var(--muted)] mt-1">{k.sub}</div>
                </div>
              ))}
            </div>
          )}

          {/* ---------- ภาพรวม ---------- */}
          {tab === "overview" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
                <h3 className="text-sm font-bold">Webhook URL (ใช้ร่วมกันทุก LINE OA)</h3>
                <div className="flex gap-2">
                  <input readOnly value={data.webhookUrl || "ยังไม่รู้ที่อยู่สาธารณะ — รันเว็บด้วย npm run dev (มี tunnel)"} className={input + " font-mono text-emerald-700"} />
                  <button onClick={copyWebhook} disabled={!data.webhookUrl} className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-[var(--muted)]">ที่อยู่ tunnel เปลี่ยนทุกครั้งที่รีสตาร์ท — npm run dev ตั้ง Webhook ให้ทุก OA ที่บันทึกไว้ให้อัตโนมัติ</p>
              </section>
              <section className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">ตรวจสลิป Slip2Go (คีย์กลาง ใช้ร่วมกันทุกสาขา ทุกฐาน)</h3>
                  {data.slip2goSource === "db" ? (
                    <Badge tone="ok">ตั้งในหน้านี้ {data.slip2goTail}</Badge>
                  ) : data.slip2goSource === "env" ? (
                    <Badge tone="info">ใช้คีย์ใน .env {data.slip2goTail}</Badge>
                  ) : (
                    <Badge tone="warn">ยังไม่ได้ตั้ง</Badge>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={slip2goInput}
                    onChange={(e) => setSlip2goInput(e.target.value)}
                    placeholder="Slip2Go Secret Key จาก slip2go.com (ใส่ใหม่เพื่อเปลี่ยน)"
                    className={input + " font-mono"}
                    autoComplete="off"
                  />
                  <button
                    onClick={() => saveSlip2go()}
                    disabled={slip2goBusy || !slip2goInput.trim()}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    {slip2goBusy ? "กำลังบันทึก..." : "บันทึก"}
                  </button>
                </div>
                {slip2goError && <div className="text-xs text-rose-600">{slip2goError}</div>}
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-[var(--muted)]">
                    ลำดับที่ใช้: คีย์ที่ตั้งในหน้านี้ → <code>SLIP2GO_SECRET_KEY</code> ใน .env · ไม่มีคีย์ = สลิปรอแอดมินตรวจเอง
                  </p>
                  {data.slip2goSource === "db" && (
                    <button onClick={() => saveSlip2go(true)} disabled={slip2goBusy} className="text-[11px] text-rose-600 hover:underline whitespace-nowrap cursor-pointer">
                      ลบคีย์
                    </button>
                  )}
                </div>
              </section>
              <section className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
                <h3 className="text-sm font-bold">ต้องดำเนินการ</h3>
                <ul className="space-y-2 text-xs">
                  {stats && stats.freeDbs === 0 && (
                    <li className="flex items-start gap-2 text-rose-600"><X className="w-4 h-4 shrink-0" /> ไม่มีฐานว่าง — สร้างฐานใหม่ก่อนรับลูกค้าคนถัดไป (docs/วิธีเพิ่มฐานข้อมูลลูกค้าใหม่.pdf)</li>
                  )}
                  {data.accounts.filter((a) => a.branchCount > 0 && !a.lineConnected).map((a) => (
                    <li key={a.id} className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                      <MessageSquare className="w-4 h-4 shrink-0" /> {a.name} ({a.id}) ยังไม่ได้ตั้ง LINE OA
                    </li>
                  ))}
                  {data.accounts.filter((a) => !a.active).map((a) => (
                    <li key={a.id} className="flex items-start gap-2 text-[var(--muted)]"><UserX className="w-4 h-4 shrink-0" /> {a.name} ({a.id}) ถูกปิดบัญชีอยู่</li>
                  ))}
                  {stats && stats.freeDbs > 0 && data.accounts.every((a) => a.branchCount === 0 || a.lineConnected) && data.accounts.every((a) => a.active) && (
                    <li className="flex items-start gap-2 text-emerald-600"><CheckCircle2 className="w-4 h-4 shrink-0" /> เรียบร้อยทุกอย่าง</li>
                  )}
                </ul>
              </section>
            </div>
          )}

          {/* ---------- บัญชีลูกค้า ---------- */}
          {tab === "accounts" && (
            <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
              <div className="p-3 border-b border-[var(--border)] bg-[var(--subtle)] flex items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหาชื่อ เบอร์ อีเมล รหัสบัญชี..." className={input + " pl-9 bg-[var(--card)]"} />
                </div>
                <span className="text-xs text-[var(--muted)] whitespace-nowrap">{filteredAccounts.length} บัญชี</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[860px]">
                  <thead className="text-[11px] text-[var(--muted)] border-b border-[var(--border)]">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold">บัญชี</th>
                      <th className="px-4 py-3 text-left font-semibold">ติดต่อ</th>
                      <th className="px-4 py-3 text-left font-semibold">ฐานข้อมูล</th>
                      <th className="px-4 py-3 text-left font-semibold">สาขา</th>
                      <th className="px-4 py-3 text-left font-semibold">LINE OA</th>
                      <th className="px-4 py-3 text-left font-semibold">สถานะ</th>
                      <th className="px-4 py-3 text-right font-semibold">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {filteredAccounts.map((a) => (
                      <tr key={a.id} className="hover:bg-[var(--subtle)]/60">
                        <td className="px-4 py-3">
                          <div className="font-semibold">{a.name}</div>
                          <div className="text-[10px] text-[var(--muted)] font-mono">{a.id} · สมัคร {thaiDate(a.createdAt)}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div>{a.phone || "-"}</div>
                          <div className="text-[10px] text-[var(--muted)]">{a.email}</div>
                        </td>
                        <td className="px-4 py-3"><Badge tone="info">{a.db}</Badge></td>
                        <td className="px-4 py-3">{a.branchCount}</td>
                        <td className="px-4 py-3">{a.branchCount === 0 ? <Badge tone="muted">ยังไม่มีสาขา</Badge> : a.lineConnected ? <Badge tone="ok">เชื่อมแล้ว</Badge> : <Badge tone="warn">ยังไม่ตั้ง</Badge>}</td>
                        <td className="px-4 py-3">{a.active ? <Badge tone="ok">เปิดใช้งาน</Badge> : <Badge tone="danger">ปิดบัญชี</Badge>}</td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => {
                                setPwdEdit(a);
                                setPwdForm({ pwd: "", confirm: "" });
                                setModalError("");
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] font-semibold hover:bg-[var(--subtle)] cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" /> รหัสผ่าน
                            </button>
                            <button
                              onClick={() => setTab("line")}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] font-semibold hover:bg-[var(--subtle)] cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" /> LINE
                            </button>
                            <button
                              onClick={() => toggleActive(a)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer ${
                                a.active ? "border border-rose-200 text-rose-600 hover:bg-rose-500/10" : "bg-emerald-600 text-white"
                              }`}
                            >
                              {a.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                              {a.active ? "ปิดบัญชี" : "เปิดบัญชี"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredAccounts.length === 0 && (
                      <tr><td colSpan={7} className="px-4 py-10 text-center text-[var(--muted)]">ไม่พบบัญชี</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* ---------- LINE OA ---------- */}
          {tab === "line" && (
            <div className="space-y-4">
              {data.databases.map((db) => (
                <section key={db.key} className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
                  <div className="px-4 py-3 bg-[var(--subtle)] border-b border-[var(--border)] flex items-center justify-between">
                    <div className="text-sm font-bold">ฐาน {db.key} <span className="text-xs font-normal text-[var(--muted)] font-mono">{db.host}</span></div>
                    <div className="text-[11px] text-[var(--muted)]">{data.accounts.filter((a) => a.db === db.key).map((a) => a.name).join(", ") || "ยังไม่มีบัญชี (ฐานว่าง)"}</div>
                  </div>
                  {db.error && <div className="px-4 py-2 text-xs text-rose-600">{db.error}</div>}
                  {db.branches.length === 0 ? (
                    <div className="px-4 py-6 text-xs text-[var(--muted)] text-center">ยังไม่มีสาขาในฐานนี้</div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead className="text-[11px] text-[var(--muted)] border-b border-[var(--border)]">
                        <tr>
                          <th className="px-4 py-2.5 text-left font-semibold">สาขา</th>
                          <th className="px-4 py-2.5 text-left font-semibold">เจ้าของ</th>
                          <th className="px-4 py-2.5 text-left font-semibold">Channel Access Token</th>
                          <th className="px-4 py-2.5 text-left font-semibold">Channel Secret</th>
                          <th className="px-4 py-2.5" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {db.branches.map((b) => (
                          <tr key={b.propertyId}>
                            <td className="px-4 py-3"><div className="font-semibold">{b.name}</div><div className="text-[10px] text-[var(--muted)] font-mono">{b.propertyId}</div></td>
                            <td className="px-4 py-3">{b.ownerName || "—"} <span className="text-[10px] text-[var(--muted)] font-mono">{b.ownerId}</span></td>
                            <td className="px-4 py-3">{b.tokenTail ? <Badge tone="ok">{b.tokenTail}</Badge> : <Badge tone="muted">ยังไม่ตั้ง</Badge>}</td>
                            <td className="px-4 py-3">{b.secretTail ? <Badge tone="ok">{b.secretTail}</Badge> : <Badge tone="muted">ยังไม่ตั้ง</Badge>}</td>
                            <td className="px-4 py-3 text-right">
                              <button
                                onClick={() => {
                                  setLineEdit({ db: db.key, branch: b });
                                  setLineForm({ token: "", secret: "" });
                                  setModalError("");
                                }}
                                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer"
                              >
                                ตั้งค่า
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              ))}
            </div>
          )}

          {/* ---------- ฐานข้อมูล ---------- */}
          {tab === "databases" && (
            <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold">ฐานข้อมูลทั้งหมด <span className="text-xs font-normal text-[var(--muted)]">ลูกค้า 1 คน = 1 ฐาน · ฐานว่างพร้อมให้ลูกค้าใหม่สมัคร</span></div>
                <button onClick={openAddDb} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold shadow-sm cursor-pointer">
                  <Plus className="w-4 h-4" /> เพิ่มฐานข้อมูลใหม่
                </button>
              </div>
              <table className="w-full text-xs">
                <thead className="text-[11px] text-[var(--muted)] bg-[var(--subtle)] border-b border-[var(--border)]">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold">ฐาน</th>
                    <th className="px-4 py-3 text-left font-semibold">Supabase project</th>
                    <th className="px-4 py-3 text-left font-semibold">ใช้โดย</th>
                    <th className="px-4 py-3 text-left font-semibold">สาขา</th>
                    <th className="px-4 py-3 text-left font-semibold">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.databases.map((d) => {
                    const owners = data.accounts.filter((a) => a.db === d.key);
                    return (
                      <tr key={d.key}>
                        <td className="px-4 py-3 font-mono font-bold">{d.key}</td>
                        <td className="px-4 py-3 font-mono text-[var(--muted)]">{d.host}</td>
                        <td className="px-4 py-3">{owners.length ? owners.map((a) => `${a.name} (${a.id})`).join(", ") : "—"}</td>
                        <td className="px-4 py-3">{d.branches.length}</td>
                        <td className="px-4 py-3">{d.error ? <Badge tone="danger">เชื่อมต่อไม่ได้</Badge> : owners.length ? <Badge tone="info">มีเจ้าของแล้ว</Badge> : <Badge tone="ok">ว่าง — รับลูกค้าใหม่ได้</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="px-4 py-3 border-t border-[var(--border)] text-[11px] text-[var(--muted)] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" /> กด "เพิ่มฐานข้อมูลใหม่" แล้วทำตามขั้นตอน · ฉบับเอกสาร: docs/วิธีเพิ่มฐานข้อมูลลูกค้าใหม่.pdf
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Modal: เพิ่มฐานข้อมูลใหม่ (ทีละขั้น) */}
      {addDbOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => !dbBusy && setAddDbOpen(false)} />
          <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-[var(--card)] rounded-2xl shadow-2xl border border-[var(--border)]">
            <div className="sticky top-0 z-10 px-5 py-4 border-b border-[var(--border)] bg-[var(--card)] flex items-center justify-between">
              <h2 className="text-base font-bold flex items-center gap-2"><Database className="w-4 h-4 text-emerald-600" /> เพิ่มฐานข้อมูลใหม่</h2>
              <button onClick={() => setAddDbOpen(false)} className="p-1 rounded-lg hover:bg-[var(--subtle)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {dbDone ? (
              <div className="p-6 space-y-4 text-sm">
                <div className="flex items-center gap-2 text-emerald-600 font-bold text-base"><CheckCircle2 className="w-5 h-5" /> เพิ่มฐาน {dbDone.key} ลงไฟล์ .env แล้ว</div>
                <ol className="list-decimal pl-5 space-y-1.5 text-xs">
                  <li><b>รีสตาร์ทเว็บ:</b> ที่เทอร์มินัลกด Ctrl+C แล้ว <code>npm run dev</code></li>
                  <li>กลับมาหน้านี้ → แท็บฐานข้อมูล ฐาน {dbDone.key} จะขึ้นสถานะ <b>“ว่าง — รับลูกค้าใหม่ได้”</b></li>
                  <li>ลูกค้าใหม่สมัคร 1 คน จะได้ฐานนี้อัตโนมัติ</li>
                </ol>
                <p className="text-[11px] text-[var(--muted)]">สำรอง .env เดิมไว้ที่ไฟล์ {dbDone.backup} (ไม่ขึ้น GitHub)</p>
                <div className="flex justify-end"><button onClick={() => setAddDbOpen(false)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">เสร็จ</button></div>
              </div>
            ) : (
              <div className="p-5 space-y-5 text-xs">
                {/* ขั้น 1 */}
                <div className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">1</span>
                  <div className="space-y-1.5 flex-1">
                    <div className="font-bold text-sm">สร้าง project ใหม่ใน Supabase</div>
                    <p className="text-[var(--muted)]">ตั้งชื่อ เช่น pakdee-db3 · Region: Southeast Asia (Singapore) · จดรหัสผ่านฐานข้อมูลไว้ · แผนฟรีได้ 2 project ต่อบัญชี Supabase</p>
                    <a href="https://supabase.com/dashboard/new" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border)] font-semibold hover:bg-[var(--subtle)]">
                      เปิดหน้าสร้าง project <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
                {/* ขั้น 2 */}
                <div className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">2</span>
                  <div className="space-y-1.5 flex-1">
                    <div className="font-bold text-sm">สร้างตาราง (รัน SQL)</div>
                    <p className="text-[var(--muted)]">project ใหม่ → SQL Editor → New query → วาง SQL ที่คัดลอก → Run · ตอนท้ายต้องขึ้นรายชื่อ 17 ตาราง · <b className="text-rose-600">ห้ามรันกับฐานที่มีข้อมูลแล้ว</b></p>
                    <div className="flex items-center gap-2">
                      <button onClick={copySetupSql} disabled={!setupSql} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold disabled:opacity-40 cursor-pointer">
                        <Copy className="w-3.5 h-3.5" /> {sqlCopied ? "คัดลอกแล้ว ✓" : "คัดลอก SQL สร้างตาราง"}
                      </button>
                      <span className="text-[10px] text-[var(--muted)]">{setupSql ? `${setupSql.split("\n").length} บรรทัด` : "กำลังโหลด..."}</span>
                    </div>
                  </div>
                </div>
                {/* ขั้น 3 */}
                <div className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">3</span>
                  <div className="space-y-2 flex-1">
                    <div className="font-bold text-sm">ใส่กุญแจของฐานใหม่</div>
                    <p className="text-[var(--muted)]">project ใหม่ → Project Settings → API Keys</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="font-semibold">ชื่อฐาน</span>
                        <input value={newDb.key} onChange={(e) => setNewDb({ ...newDb, key: e.target.value })} placeholder="อัตโนมัติ เช่น db3" className={input + " font-mono"} />
                      </label>
                      <label className="space-y-1 sm:col-span-2">
                        <span className="font-semibold">Project URL</span>
                        <input value={newDb.url} onChange={(e) => { setNewDb({ ...newDb, url: e.target.value }); setDbTest(null); }} placeholder="https://xxxx.supabase.co" className={input + " font-mono"} />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span className="font-semibold">Publishable key <span className="font-normal text-[var(--muted)]">(sb_publishable_...)</span></span>
                      <input value={newDb.anonKey} onChange={(e) => { setNewDb({ ...newDb, anonKey: e.target.value }); setDbTest(null); }} className={input + " font-mono"} autoComplete="off" />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-semibold">Secret key <span className="font-normal text-[var(--muted)]">(sb_secret_... — ความลับ)</span></span>
                      <input type="password" value={newDb.secretKey} onChange={(e) => { setNewDb({ ...newDb, secretKey: e.target.value }); setDbTest(null); }} className={input + " font-mono"} autoComplete="off" />
                    </label>
                  </div>
                </div>
                {/* ขั้น 4 */}
                <div className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">4</span>
                  <div className="space-y-2 flex-1">
                    <div className="font-bold text-sm">ทดสอบ แล้วเพิ่มฐาน</div>
                    {dbTest && (
                      dbTest.ok ? (
                        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold">✓ เชื่อมต่อได้ · มีครบ {dbTest.tables} ตาราง · กุญแจถูกต้อง</div>
                      ) : (
                        <div className="px-3 py-2 rounded-lg bg-rose-500/10 text-rose-600 space-y-0.5">
                          {dbTest.problems.map((p) => <div key={p}>✗ {p}</div>)}
                        </div>
                      )
                    )}
                    {modalError && <div className="text-rose-600">{modalError}</div>}
                    <div className="flex flex-wrap gap-2">
                      <button onClick={testNewDb} disabled={dbBusy || !newDb.url || !newDb.anonKey || !newDb.secretKey} className="px-4 py-2 rounded-xl border border-[var(--border)] font-semibold disabled:opacity-40 cursor-pointer">
                        {dbBusy ? "กำลังทดสอบ..." : "ทดสอบการเชื่อมต่อ"}
                      </button>
                      <button onClick={addNewDb} disabled={dbBusy || !dbTest?.ok} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-40 cursor-pointer">
                        เพิ่มฐาน (บันทึกลง .env)
                      </button>
                    </div>
                    <p className="text-[10px] text-[var(--muted)]">ระบบสำรอง .env เดิมไว้ก่อนแก้ทุกครั้ง · ใช้ได้ตอนรันในเครื่อง (npm run dev) · เพิ่มแล้วต้องรีสตาร์ทเว็บ</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-[60] px-4 py-3 rounded-xl bg-[var(--card)] border border-emerald-500/40 shadow-lg text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {toast}
        </div>
      )}

      {/* Modal: LINE OA */}
      {lineEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => !busy && setLineEdit(null)} />
          <div className="relative w-full max-w-lg bg-[var(--card)] rounded-2xl p-5 space-y-4 shadow-2xl border border-[var(--border)]">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold">LINE OA — {lineEdit.branch.name}</h2>
                <p className="text-[11px] text-[var(--muted)] mt-1">ฐาน {lineEdit.db} · ช่องว่าง = ไม่เปลี่ยน · ตั้งให้ทุกสาขาของเจ้าของเดียวกัน · 1 OA ใช้ได้กับ 1 บัญชี</p>
              </div>
              <button onClick={() => setLineEdit(null)} className="p-1 rounded-lg hover:bg-[var(--subtle)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Channel Access Token (Long-lived) {lineEdit.branch.tokenTail && <span className="text-[var(--muted)] font-normal">ปัจจุบัน {lineEdit.branch.tokenTail}</span>}</span>
              <textarea rows={3} value={lineForm.token} onChange={(e) => setLineForm({ ...lineForm, token: e.target.value })} className={input + " font-mono"} autoComplete="off" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Channel Secret {lineEdit.branch.secretTail && <span className="text-[var(--muted)] font-normal">ปัจจุบัน {lineEdit.branch.secretTail}</span>}</span>
              <input value={lineForm.secret} onChange={(e) => setLineForm({ ...lineForm, secret: e.target.value })} className={input + " font-mono"} autoComplete="off" />
            </label>
            {modalError && <div className="text-xs text-rose-600">{modalError}</div>}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
              {lineEdit.branch.tokenTail || lineEdit.branch.secretTail ? (
                <button disabled={busy} onClick={() => window.confirm("ลบ LINE OA ของบัญชีนี้ (ทุกสาขาของเจ้าของเดียวกัน)?") && saveLine(true)} className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 text-xs font-semibold cursor-pointer">
                  ลบ LINE OA
                </button>
              ) : <span />}
              <div className="flex gap-2">
                <button disabled={busy} onClick={() => setLineEdit(null)} className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer">ยกเลิก</button>
                <button disabled={busy || (!lineForm.token.trim() && !lineForm.secret.trim())} onClick={() => saveLine()} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">
                  {busy ? "กำลังบันทึก..." : "บันทึก"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: เปลี่ยนรหัสผ่าน */}
      {pwdEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => !busy && setPwdEdit(null)} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void savePassword();
            }}
            className="relative w-full max-w-md bg-[var(--card)] rounded-2xl p-5 space-y-4 shadow-2xl border border-[var(--border)]"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold">เปลี่ยนรหัสผ่าน — {pwdEdit.name}</h2>
                <p className="text-[11px] text-[var(--muted)] mt-1">{pwdEdit.id} · {pwdEdit.phone} · ลูกค้าต้องล็อกอินใหม่ด้วยรหัสนี้ (บอกลูกค้าเอง)</p>
              </div>
              <button type="button" onClick={() => setPwdEdit(null)} className="p-1 rounded-lg hover:bg-[var(--subtle)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)</span>
              <input type="text" value={pwdForm.pwd} onChange={(e) => setPwdForm({ ...pwdForm, pwd: e.target.value })} className={input} autoComplete="new-password" autoFocus />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">ยืนยันรหัสผ่านใหม่</span>
              <input type="text" value={pwdForm.confirm} onChange={(e) => setPwdForm({ ...pwdForm, confirm: e.target.value })} className={input} autoComplete="new-password" />
            </label>
            {modalError && <div className="text-xs text-rose-600">{modalError}</div>}
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" disabled={busy} onClick={() => setPwdEdit(null)} className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer">ยกเลิก</button>
              <button type="submit" disabled={busy || !pwdForm.pwd} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">
                {busy ? "กำลังบันทึก..." : "เปลี่ยนรหัสผ่าน"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
