"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, X } from "lucide-react";
import { copyText } from "@/lib/copy-text";
import { GRACE_DAYS, hasGrace, nextExpiry } from "@/lib/plan-rules";

/**
 * หน้าผู้ดูแลระบบ → แท็บ "แพ็กเกจ & ราคา" (src/lib/billing.ts)
 * - ตั้งราคา PRO / ELITE (รายเดือน / รายปี) + พร้อมเพย์รับเงินของบริษัท
 * - ดูแพ็กเกจ + วันหมดอายุของทุกสาขาทุกฐาน · ตั้งแพ็กเกจให้เอง (แทนหน้า Super Admin เดิมในแอปลูกค้า)
 * - ประวัติการชำระค่าแพ็กเกจ (ผ่าน / ไม่ผ่าน)
 */

type Call = (body: Record<string, unknown>) => Promise<any>;
type Plan = "starter" | "pro" | "elite";
/** manual = กำหนดวันเอง / ไม่หมดอายุ */
type EditPeriod = "monthly" | "yearly" | "manual";
type EditState = { row: BranchRow; plan: Plan; period: EditPeriod; expiresAt: string };

/** แพ็กเกจต่อบัญชี (2026-12-04): 1 แถว = 1 บัญชีเจ้าของ */
interface BranchRow {
  db: string;
  ownerId: string;
  ownerName: string;
  active?: boolean;
  branches: { id: string; name: string }[];
  /** null = ไม่จำกัด */
  branchLimit: number | null;
  plan: Plan;
  period: string | null;
  expiresAt: string | null;
  updatedBy: string | null;
  locked?: boolean;
  trial?: boolean;
  graceUntil?: string | null;
}

const thaiDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }) : "";
const bkkDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
/** กดรอบ / เปลี่ยนแพ็กเกจ → วันหมดอายุคำนวณให้ (กติกาเดียวกับลูกค้าซื้อเอง) · กำหนดเอง = คงวันเดิม */
const withAutoExpiry = (e: EditState): EditState =>
  e.period === "manual"
    ? e
    : { ...e, expiresAt: bkkDay(nextExpiry(e.period, { plan: e.row.plan, period: e.row.period, expires_at: e.row.expiresAt }, e.plan).toISOString()) };
const PERIOD_TH: Record<string, string> = { monthly: "รายเดือน", yearly: "รายปี", manual: "ทีมงานตั้งให้", trial: "ทดลองฟรี", unpaid: "ยังไม่ชำระ" };
const PLAN_TONE: Record<string, string> = {
  starter: "bg-slate-500/10 text-slate-600",
  pro: "bg-emerald-500/10 text-emerald-700",
  elite: "bg-violet-500/10 text-violet-700",
};

export function BillingPanel({ call, toast }: { call: Call; toast: (m: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [cfg, setCfg] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [editErr, setEditErr] = useState("");
  // LINE OA ของ PAKDEE: token/secret ไม่โหลดกลับมา (เห็นแค่ 4 ตัวท้าย) · addFriendUrl undefined = ใช้ค่าที่บันทึกไว้
  const [sysLine, setSysLine] = useState<{ token: string; secret: string; addFriendUrl?: string }>({ token: "", secret: "", addFriendUrl: undefined });
  const [savingLine, setSavingLine] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await call({ action: "billingGet" });
      setData(r);
      setCfg(r.config);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [call]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveConfig = async () => {
    setSaving(true);
    try {
      await call({ action: "billingSetConfig", config: cfg });
      toast("บันทึกราคา / พร้อมเพย์แล้ว");
      await load();
    } catch (e: any) {
      window.alert(e.message);
    } finally {
      setSaving(false);
    }
  };

  const savePlan = async () => {
    if (!edit) return;
    setEditErr("");
    try {
      await call({
        action: "billingSetPlan",
        db: edit.row.db,
        ownerId: edit.row.ownerId,
        plan: edit.plan,
        period: edit.period,
        expiresAt: edit.expiresAt || null,
      });
      toast(`ตั้งแพ็กเกจบัญชี ${edit.row.ownerName || edit.row.ownerId} เป็น ${edit.plan.toUpperCase()} แล้ว (ทุกสาขา)`);
      setEdit(null);
      await load();
    } catch (e: any) {
      setEditErr(e.message);
    }
  };

  const input = "w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs";
  const priceInput = (plan: "starter" | "pro" | "elite", period: "monthly" | "yearly") => (
    <input
      type="number"
      min={0}
      value={cfg?.prices?.[plan]?.[period] ?? 0}
      onChange={(e) =>
        setCfg({ ...cfg, prices: { ...cfg.prices, [plan]: { ...cfg.prices[plan], [period]: Number(e.target.value) } } })
      }
      className={input + " text-right font-mono"}
    />
  );

  if (error) return <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] text-xs text-rose-600">{error}</div>;
  if (!data || !cfg) return <div className="p-6 text-xs text-[var(--muted)]">กำลังโหลด...</div>;

  return (
    <div className="space-y-4">
      {data.needsSql && (
        <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700">
          ยังไม่ได้สร้างตารางแพ็กเกจ — รัน <code className="font-mono">docs/supabase_plan_billing.sql</code> ใน SQL Editor ของฐาน main
        </div>
      )}
      {!data.slip2goReady && (
        <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700">
          ยังไม่มีคีย์ Slip2Go — ลูกค้าจะชำระเงินไม่ได้ (ตั้งที่แท็บภาพรวม)
        </div>
      )}

      {/* ราคา + พร้อมเพย์ */}
      <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-bold">ราคาแพ็กเกจ (ต่อสาขา) & บัญชีรับเงิน</div>
          <button onClick={load} className="p-2 rounded-xl border border-[var(--border)] cursor-pointer" title="รีเฟรช">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="font-semibold">พร้อมเพย์รับเงิน (เบอร์ 10 หลัก / เลขนิติบุคคล 13 หลัก)</span>
            <input
              value={cfg.promptpayNumber}
              onChange={(e) => setCfg({ ...cfg, promptpayNumber: e.target.value.replace(/\D/g, "") })}
              className={input + " font-mono"}
              inputMode="numeric"
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold">ชื่อบัญชี (แสดงใต้ QR)</span>
            <input value={cfg.promptpayName} onChange={(e) => setCfg({ ...cfg, promptpayName: e.target.value })} className={input} />
          </label>
        </div>
        <table className="w-full text-xs max-w-lg">
          <thead className="text-[11px] text-[var(--muted)]">
            <tr>
              <th className="text-left py-1">แพ็กเกจ</th>
              <th className="text-right py-1">รายเดือน (บาท)</th>
              <th className="text-right py-1">รายปี (บาท)</th>
            </tr>
          </thead>
          <tbody>
            {(["starter", "pro", "elite"] as const).map((p) => (
              <tr key={p}>
                <td className="py-1 font-bold">{p.toUpperCase()}</td>
                <td className="py-1 pl-2">{priceInput(p, "monthly")}</td>
                <td className="py-1 pl-2">{priceInput(p, "yearly")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="text-[11px] text-[var(--muted)]">ราคา 0 = ยังไม่เปิดขายแพ็กเกจ/รอบนั้น · ทุกแพ็กเกจต้องจ่าย · บัญชีใหม่ทดลอง Starter ฟรี 30 วัน (สาขาแรก) · รายปีหมดสิ้นเดือน · รายเดือน/รายปีหมดแล้วใช้ต่อได้อีก 7 วันก่อนล็อก · ปลดล็อก/ขยายเวลาให้ได้ที่ "ตั้งแพ็กเกจ"</div>
        <button
          onClick={saveConfig}
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? "กำลังบันทึก..." : "บันทึก"}
        </button>
      </section>

      {/* LINE OA ของ PAKDEE — เตือนต่ออายุ + รับสลิปในแชต */}
      <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <div className="text-sm font-bold">LINE OA ของ PAKDEE (เตือนต่ออายุ + ส่งสลิปต่ออายุในแชต)</div>
          {data.systemLine?.ready ? (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 font-bold text-[10px]">พร้อมใช้</span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 font-bold text-[10px]">ยังไม่ตั้ง</span>
          )}
        </div>
        <div className="text-[11px] text-[var(--muted)]">
          ใช้ OA ของบริษัท (ไม่ใช่ OA ของหอลูกค้า) · เจ้าของหอผูก LINE ที่หน้า "แพ็กเกจ & อัปเกรด" แล้วจะได้รับเตือนก่อนหมด 7 / 3 / 1 วัน (หลัง 09:00 น.)
        </div>
        <div className="p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)] space-y-1">
          <div className="font-semibold">Webhook URL (ใส่ใน LINE Developers ของ OA นี้ → Messaging API → Webhook)</div>
          <div className="flex items-center gap-2">
            <code className="font-mono break-all flex-1">{data.systemWebhookUrl || "(เปิดหน้านี้ผ่านโดเมนจริงเพื่อดู URL)"}</code>
            {data.systemWebhookUrl && (
              <button
                onClick={() => copyText(data.systemWebhookUrl).then((ok) => (ok ? toast("คัดลอก Webhook URL แล้ว") : window.prompt("คัดลอก Webhook URL:", data.systemWebhookUrl)))}
                className="px-2.5 py-1 rounded-lg border border-[var(--border)] font-semibold cursor-pointer"
              >
                คัดลอก
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1">
            <span className="font-semibold">Channel Access Token {data.systemLine?.tokenTail && <span className="text-[var(--muted)] font-mono">({data.systemLine.tokenTail})</span>}</span>
            <input
              type="password"
              autoComplete="off"
              placeholder={data.systemLine?.tokenTail ? "เว้นว่าง = ไม่เปลี่ยน" : "วาง Token"}
              value={sysLine.token}
              onChange={(e) => setSysLine({ ...sysLine, token: e.target.value })}
              className={input + " font-mono"}
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold">Channel Secret {data.systemLine?.secretTail && <span className="text-[var(--muted)] font-mono">({data.systemLine.secretTail})</span>}</span>
            <input
              type="password"
              autoComplete="off"
              placeholder={data.systemLine?.secretTail ? "เว้นว่าง = ไม่เปลี่ยน" : "วาง Secret"}
              value={sysLine.secret}
              onChange={(e) => setSysLine({ ...sysLine, secret: e.target.value })}
              className={input + " font-mono"}
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold">ลิงก์เพิ่มเพื่อน (https://lin.ee/…)</span>
            <input
              placeholder="https://lin.ee/xxxxxxx"
              value={sysLine.addFriendUrl ?? data.systemLine?.addFriendUrl ?? ""}
              onChange={(e) => setSysLine({ ...sysLine, addFriendUrl: e.target.value })}
              className={input}
            />
          </label>
        </div>
        <button
          disabled={savingLine}
          onClick={async () => {
            setSavingLine(true);
            try {
              await call({
                action: "systemLineSave",
                ...(sysLine.token ? { token: sysLine.token } : {}),
                ...(sysLine.secret ? { secret: sysLine.secret } : {}),
                ...(sysLine.addFriendUrl !== undefined ? { addFriendUrl: sysLine.addFriendUrl } : {}),
              });
              setSysLine({ token: "", secret: "", addFriendUrl: undefined });
              toast("บันทึก LINE OA ของ PAKDEE แล้ว");
              await load();
            } catch (e: any) {
              window.alert(e.message);
            } finally {
              setSavingLine(false);
            }
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
        >
          <Save className="w-3.5 h-3.5" /> {savingLine ? "กำลังบันทึก..." : "บันทึก"}
        </button>
      </section>

      {/* แพ็กเกจทุกสาขา */}
      <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] text-sm font-bold">
          แพ็กเกจของทุกบัญชี ({(data.accounts || []).length})
          <span className="ml-2 text-[11px] font-normal text-[var(--muted)]">แพ็กเกจต่อบัญชี ใช้ทุกสาขา · STARTER 1 สาขา · PRO 3 สาขา · ELITE ไม่จำกัด</span>
        </div>
        <table className="w-full text-xs">
          <thead className="text-[11px] text-[var(--muted)] bg-[var(--subtle)] border-b border-[var(--border)]">
            <tr>
              <th className="px-4 py-2.5 text-left font-semibold">บัญชี</th>
              <th className="px-4 py-2.5 text-left font-semibold">สาขา</th>
              <th className="px-4 py-2.5 text-left font-semibold">แพ็กเกจ</th>
              <th className="px-4 py-2.5 text-left font-semibold">หมดอายุ</th>
              <th className="px-4 py-2.5 text-right font-semibold">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {(data.accounts || []).map((b: BranchRow) => (
              <tr key={`${b.db}-${b.ownerId}`} className={b.active === false ? "opacity-60" : ""}>
                <td className="px-4 py-2.5">
                  <div className="font-semibold">{b.ownerName || "-"}</div>
                  <div className="font-mono text-[10px] text-[var(--muted)]">
                    {b.db} · {b.ownerId}
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <div className={b.branchLimit !== null && b.branches.length > b.branchLimit ? "text-rose-600 font-semibold" : ""}>
                    {b.branches.length}/{b.branchLimit === null ? "ไม่จำกัด" : b.branchLimit} สาขา
                  </div>
                  <div className="text-[10px] text-[var(--muted)]">{b.branches.map((x) => x.name).join(", ") || "ยังไม่มีสาขา"}</div>
                </td>
                <td className="px-4 py-2.5">
                  <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${PLAN_TONE[b.plan] || ""}`}>{b.plan.toUpperCase()}</span>
                  {b.period && <span className="ml-1.5 text-[10px] text-[var(--muted)]">{PERIOD_TH[b.period] || b.period}</span>}
                </td>
                <td className="px-4 py-2.5">
                  {b.expiresAt ? thaiDate(b.expiresAt) : <span className="text-[var(--muted)]">ไม่หมดอายุ (ของเดิม)</span>}
                  {b.locked && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-700 text-[10px] font-bold">ล็อก</span>}
                  {b.graceUntil && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-700 text-[10px] font-bold">หมดแล้ว · ล็อก {thaiDate(b.graceUntil)}</span>}
                  {b.trial && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 text-[10px] font-bold">ทดลองฟรี</span>}
                  {b.updatedBy && <div className="text-[10px] text-[var(--muted)]">ตั้งโดย {b.updatedBy === "payment" ? "ลูกค้าชำระเงิน" : b.updatedBy}</div>}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    onClick={() => {
                      setEdit({ row: b, plan: b.plan, period: b.period === "monthly" || b.period === "yearly" ? b.period : "manual", expiresAt: b.expiresAt ? bkkDay(b.expiresAt) : "" });
                      setEditErr("");
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-semibold cursor-pointer"
                  >
                    ตั้งแพ็กเกจ
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* ประวัติชำระ */}
      <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] text-sm font-bold">ประวัติการชำระค่าแพ็กเกจ (ล่าสุด 200)</div>
        <table className="w-full text-xs">
          <thead className="text-[11px] text-[var(--muted)] bg-[var(--subtle)] border-b border-[var(--border)]">
            <tr>
              <th className="px-4 py-2.5 text-left font-semibold">เวลา</th>
              <th className="px-4 py-2.5 text-left font-semibold">บัญชี / สาขา</th>
              <th className="px-4 py-2.5 text-left font-semibold">แพ็กเกจ</th>
              <th className="px-4 py-2.5 text-right font-semibold">ยอด</th>
              <th className="px-4 py-2.5 text-left font-semibold">ผล</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {data.payments.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-[var(--muted)]">
                  ยังไม่มีการชำระ
                </td>
              </tr>
            ) : (
              data.payments.map((p: any) => (
                <tr key={p.id} className={p.status === "passed" ? "" : "bg-rose-500/5"}>
                  <td className="px-4 py-2.5 whitespace-nowrap font-mono text-[11px]">
                    {new Date(p.created_at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}
                  </td>
                  <td className="px-4 py-2.5">
                    {p.account_id} · {p.branch_name} <span className="font-mono text-[10px] text-[var(--muted)]">({p.db_key})</span>
                  </td>
                  <td className="px-4 py-2.5">
                    {String(p.plan).toUpperCase()} · {PERIOD_TH[p.period] || p.period}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono">฿{Number(p.amount).toLocaleString("th-TH")}</td>
                  <td className="px-4 py-2.5">
                    {p.status === "passed" ? (
                      <span className="text-emerald-600 font-semibold">
                        ผ่าน · ถึง {thaiDate(p.expires_at)}
                        {p.sender_bank ? ` · ${p.sender_bank}` : ""}
                      </span>
                    ) : (
                      <span className="text-rose-600">ไม่ผ่าน: {p.error || "-"}</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      {edit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--card)] border border-[var(--border)] p-6 space-y-4 text-xs max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">ตั้งแพ็กเกจบัญชี: {edit.row.ownerName || edit.row.ownerId}</h3>
              <button onClick={() => setEdit(null)} className="p-1 text-[var(--muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(["starter", "pro", "elite"] as Plan[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setEdit(withAutoExpiry({ ...edit, plan: p }))}
                  className={`py-2 rounded-xl border font-bold cursor-pointer ${
                    edit.plan === p ? "border-emerald-500 bg-emerald-500/10" : "border-[var(--border)]"
                  }`}
                >
                  {p.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(["monthly", "yearly", "manual"] as EditPeriod[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setEdit(withAutoExpiry({ ...edit, period: p }))}
                  className={`py-2 rounded-xl border font-bold cursor-pointer ${
                    edit.period === p ? "border-emerald-500 bg-emerald-500/10" : "border-[var(--border)]"
                  }`}
                >
                  {p === "monthly" ? "รายเดือน" : p === "yearly" ? "รายปี" : "กำหนดเอง"}
                </button>
              ))}
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">หมดอายุวันที่ (เว้นว่าง = ไม่หมดอายุ)</span>
              <input type="date" value={edit.expiresAt} onChange={(e) => setEdit({ ...edit, expiresAt: e.target.value })} className={input} />
              {edit.expiresAt && (
                <span className="block text-[11px] text-emerald-700 font-semibold">
                  หมดอายุ {thaiDate(`${edit.expiresAt}T23:59:59+07:00`)}
                  {hasGrace(edit.period)
                    ? ` · ใช้ต่อได้ถึง ${thaiDate(new Date(new Date(`${edit.expiresAt}T23:59:59+07:00`).getTime() + GRACE_DAYS * 86_400_000).toISOString())} แล้วล็อกถ้าไม่ชำระ`
                    : " แล้วล็อกทันที"}
                </span>
              )}
            </label>
            <div className="text-[11px] text-[var(--muted)]">
              กดรายเดือน/รายปี = คำนวณวันให้ (แพ็กเกจเดิมที่ยังไม่หมด นับต่อจากวันหมดเดิม · นอกนั้นนับจากวันนี้) แก้วันเองได้ · ใช้กับทุกสาขาของบัญชีนี้ ({edit.row.branches.length} สาขา) · บันทึก log ว่า dev คนไหนตั้งให้ · ไม่ผ่านการชำระเงิน
            </div>
            {editErr && <div className="text-rose-600 font-semibold">{editErr}</div>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setEdit(null)} className="px-4 py-2 rounded-xl border border-[var(--border)] cursor-pointer">
                ยกเลิก
              </button>
              <button onClick={savePlan} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">
                บันทึก
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
