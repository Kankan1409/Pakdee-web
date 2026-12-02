"use client";

import React, { useCallback, useEffect, useState } from "react";

/**
 * หน้าสำหรับ dev เท่านั้น: ตั้ง LINE OA (Channel Access Token / Secret) ของทุกสาขา ทุกฐานข้อมูล
 * Slip2Go ใช้คีย์กลางคีย์เดียวทุกสาขา (SLIP2GO_SECRET_KEY ใน .env) — แสดงแค่สถานะ
 * เข้าได้ด้วยรหัส DEV_PANEL_CODE ใน .env (ตรวจฝั่งเซิร์ฟเวอร์ที่ /api/dev/line)
 * หน้าตั้งค่าของลูกค้าไม่มีช่องเหล่านี้แล้ว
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
interface ListResult {
  webhookUrl: string;
  slip2goConfigured: boolean;
  accounts: { id: string; name: string; db: string }[];
  databases: DbRow[];
}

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

export default function DevPanelPage() {
  const [code, setCode] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [data, setData] = useState<ListResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<{ db: string; branch: BranchRow } | null>(null);
  const [form, setForm] = useState({ token: "", secret: "" });
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async (c: string) => {
    setLoading(true);
    setError("");
    try {
      const d = await callDev({ code: c, action: "list" });
      setData(d);
      setCode(c);
      try {
        sessionStorage.setItem(CODE_KEY, c);
      } catch {}
    } catch (e: any) {
      setError(e.message);
      setData(null);
      try {
        sessionStorage.removeItem(CODE_KEY);
      } catch {}
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let saved = "";
    try {
      saved = sessionStorage.getItem(CODE_KEY) || "";
    } catch {}
    if (saved) void load(saved);
  }, [load]);

  const openEdit = (db: string, branch: BranchRow) => {
    setEditing({ db, branch });
    setForm({ token: "", secret: "" });
    setSaveMsg("");
  };

  const save = async (clear?: "line") => {
    if (!editing) return;
    setSaving(true);
    setSaveMsg("");
    try {
      const body: Record<string, unknown> = { code, action: "save", db: editing.db, propertyId: editing.branch.propertyId };
      if (clear === "line") {
        body.lineChannelAccessToken = "";
        body.lineChannelSecret = "";
      } else {
        if (form.token.trim()) body.lineChannelAccessToken = form.token.trim();
        if (form.secret.trim()) body.lineChannelSecret = form.secret.trim();
      }
      const r = await callDev(body);
      setSaveMsg(`✓ บันทึกแล้ว (${(r.updated || []).join(", ")})`);
      await load(code);
      setEditing(null);
    } catch (e: any) {
      setSaveMsg("✗ " + e.message);
    } finally {
      setSaving(false);
    }
  };

  const copyWebhook = async () => {
    if (!data?.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(data.webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("คัดลอก Webhook URL:", data.webhookUrl);
    }
  };

  const badge = (ok: boolean, text: string) => (
    <span
      className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
        ok ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"
      }`}
    >
      {text}
    </span>
  );

  // ---------- หน้าใส่รหัส ----------
  if (!data) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load(codeInput);
          }}
          className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4"
        >
          <div>
            <h1 className="text-lg font-bold text-slate-900">PAKDEE — หน้า dev</h1>
            <p className="text-xs text-slate-500 mt-1">ตั้ง LINE OA ของทุกสาขา (เฉพาะผู้ดูแลระบบ)</p>
          </div>
          <input
            type="password"
            autoFocus
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="รหัส dev (DEV_PANEL_CODE)"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
          {error && <div className="text-xs text-rose-600">{error}</div>}
          <button
            type="submit"
            disabled={loading || !codeInput}
            className="w-full py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-40"
          >
            {loading ? "กำลังตรวจ..." : "เข้าหน้า dev"}
          </button>
        </form>
      </main>
    );
  }

  // ---------- หน้าหลัก ----------
  return (
    <main className="min-h-screen bg-slate-50 p-4 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">PAKDEE — หน้า dev: LINE OA</h1>
            <p className="text-xs text-slate-500">ทุกสาขา ทุกฐานข้อมูล · ลูกค้าไม่เห็นหน้านี้ และแก้ค่าเหล่านี้ไม่ได้</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => load(code)} className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
              {loading ? "กำลังโหลด..." : "↻ โหลดใหม่"}
            </button>
            <button
              onClick={() => {
                try {
                  sessionStorage.removeItem(CODE_KEY);
                } catch {}
                setData(null);
                setCode("");
                setCodeInput("");
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
            >
              ออก
            </button>
          </div>
        </div>

        {/* Webhook */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <div className="text-sm font-bold text-slate-900">Webhook URL (ใช้ร่วมกันทุก OA)</div>
          <div className="flex gap-2">
            <input
              readOnly
              value={data.webhookUrl || "ยังไม่รู้ที่อยู่สาธารณะ — เปิดเว็บผ่าน npm run dev (มี Cloudflare tunnel) แล้วโหลดใหม่"}
              className="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-emerald-700"
            />
            <button
              onClick={copyWebhook}
              disabled={!data.webhookUrl}
              className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40"
            >
              {copied ? "คัดลอกแล้ว ✓" : "คัดลอก"}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            ระบบดูเองว่าข้อความเป็นของ OA / ฐานไหนจาก Channel Secret · ที่อยู่ tunnel เปลี่ยนทุกครั้งที่รีสตาร์ท — <code>npm run dev</code>{" "}
            ตั้ง Webhook ให้ทุก OA ที่บันทึก Token ไว้ให้อัตโนมัติ
          </p>
        </section>

        {/* Slip2Go: คีย์กลางคีย์เดียวทุกสาขา */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-bold text-slate-900">ตรวจสลิป Slip2Go (คีย์กลาง ใช้ร่วมกันทุกสาขา ทุกฐาน)</div>
            <p className="text-[11px] text-slate-500">
              ตั้งที่ <code>SLIP2GO_SECRET_KEY</code> ใน .env · ไม่มีคีย์ = สลิปรอแอดมินตรวจเอง ไม่ตัดยอดอัตโนมัติ
            </p>
          </div>
          {badge(data.slip2goConfigured, data.slip2goConfigured ? "ตั้งคีย์แล้ว" : "ยังไม่ได้ตั้ง")}
        </section>

        {/* Branches per database */}
        {data.databases.map((db) => (
          <section key={db.key} className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-900">
                ฐาน <span className="font-mono">{db.key}</span>{" "}
                <span className="text-xs font-normal text-slate-500 font-mono">{db.host}</span>
              </div>
              <div className="text-[11px] text-slate-500">
                บัญชี: {data.accounts.filter((a) => a.db === db.key).map((a) => `${a.name} (${a.id})`).join(", ") || "—"}
              </div>
            </div>
            {db.error && <div className="px-4 py-2 text-xs text-rose-600">{db.error}</div>}
            {db.branches.length === 0 ? (
              <div className="px-4 py-6 text-xs text-slate-400 text-center">ยังไม่มีสาขาในฐานนี้</div>
            ) : (
              <table className="w-full text-xs">
                <thead className="text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="px-4 py-2 text-left font-semibold">สาขา</th>
                    <th className="px-4 py-2 text-left font-semibold">เจ้าของ</th>
                    <th className="px-4 py-2 text-left font-semibold">LINE Token</th>
                    <th className="px-4 py-2 text-left font-semibold">LINE Secret</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.branches.map((b) => (
                    <tr key={b.propertyId}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{b.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{b.propertyId}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {b.ownerName || "—"} <span className="text-[10px] text-slate-400 font-mono">{b.ownerId}</span>
                      </td>
                      <td className="px-4 py-2.5">{badge(!!b.tokenTail, b.tokenTail || "ยังไม่ตั้ง")}</td>
                      <td className="px-4 py-2.5">{badge(!!b.secretTail, b.secretTail || "ยังไม่ตั้ง")}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => openEdit(db.key, b)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold"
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

      {/* Edit modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => !saving && setEditing(null)} />
          <div className="relative w-full max-w-lg bg-white rounded-2xl p-5 space-y-4 shadow-2xl">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {editing.branch.name} <span className="text-xs font-normal text-slate-500">ฐาน {editing.db}</span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-1">
                ช่องที่เว้นว่าง = ไม่เปลี่ยนค่าเดิม · LINE OA ตั้งให้ทุกสาขาของเจ้าของเดียวกันในฐานนี้ · 1 OA ใช้ได้กับ 1 บัญชี
              </p>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">
                Channel Access Token (Long-lived) {editing.branch.tokenTail && <span className="text-slate-400">ปัจจุบัน {editing.branch.tokenTail}</span>}
              </span>
              <textarea
                rows={3}
                value={form.token}
                onChange={(e) => setForm({ ...form, token: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                autoComplete="off"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">
                Channel Secret {editing.branch.secretTail && <span className="text-slate-400">ปัจจุบัน {editing.branch.secretTail}</span>}
              </span>
              <input
                value={form.secret}
                onChange={(e) => setForm({ ...form, secret: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                autoComplete="off"
              />
            </label>
            {saveMsg && <div className={`text-xs ${saveMsg.startsWith("✓") ? "text-emerald-600" : "text-rose-600"}`}>{saveMsg}</div>}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex gap-2">
                {(editing.branch.tokenTail || editing.branch.secretTail) && (
                  <button
                    disabled={saving}
                    onClick={() => window.confirm("ลบ LINE OA ของบัญชีนี้ (ทุกสาขาของเจ้าของเดียวกัน)?") && save("line")}
                    className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 text-xs font-semibold"
                  >
                    ลบ LINE OA
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <button disabled={saving} onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold">
                  ยกเลิก
                </button>
                <button
                  disabled={saving || (!form.token.trim() && !form.secret.trim())}
                  onClick={() => save()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-40"
                >
                  {saving ? "กำลังบันทึก..." : "บันทึก"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
