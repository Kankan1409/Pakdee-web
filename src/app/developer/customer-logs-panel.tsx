"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HelpCircle, RefreshCw, Search, Users } from "lucide-react";
import { expandChange } from "@/lib/audit-log";
import { AUDIT_PAGES, auditPageLabel } from "@/lib/audit-pages";
import { Badge, CUSTOMER_ACTION_TH, CUSTOMER_ENTITY_TH, DateRange, inDateRange, Pager, showChangeValue } from "./log-ui";

/**
 * log ลูกค้าในหน้าผู้ดูแลระบบ: เลือกลูกค้าก่อน แล้วเห็นเฉพาะ log ของรายนั้น (ไม่มีมุมมองรวมทุกคน)
 * กรองต่อได้ตามหน้า / สาขา / หมวด / คนทำ / วันที่ / คำค้น
 */

export interface CustomerLogRow {
  id: number;
  db: string;
  created_at: string;
  property_id: string | null;
  branch_name: string;
  user_id: string | null;
  user_name: string;
  user_role: string;
  user_role_title: string;
  action: string;
  entity: string;
  entity_id: string | null;
  description: string;
  changes: { field: string; from: any; to: any }[] | null;
  page?: string;
  /** true = log เก่าที่ไม่ได้เก็บหน้าไว้ เดาจากเนื้อหา */
  page_guessed?: boolean;
}

interface Account {
  id: string;
  name: string;
  phone: string;
  role: string;
  active: boolean;
  db: string;
  branchCount: number;
  branchNames?: string[];
}
interface Result {
  logs: CustomerLogRow[];
  branches: { id: string; name: string }[];
  missingDbs: string[];
  needsColumnsDbs: string[];
  errors: string[];
  truncated: boolean;
  released: boolean;
}

const UNKNOWN = "__unknown";
const NO_FILTER = { page: "all", branch: "all", entity: "all", role: "all", q: "" };
const selectCls = "px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs cursor-pointer";

const thaiTime = (iso: string) =>
  new Date(iso).toLocaleString("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export function CustomerLogsPanel({ call, accounts }: { call: (body: Record<string, unknown>) => Promise<any>; accounts: Account[] }) {
  const owners = useMemo(() => accounts.filter((a) => a.role !== "manager"), [accounts]);
  const [accountId, setAccountId] = useState("");
  const [accountSearch, setAccountSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilterState] = useState(NO_FILTER);
  const [pageNo, setPageNo] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const setFilter = (patch: Partial<typeof NO_FILTER>) => {
    setFilterState((f) => ({ ...f, ...patch }));
    setPageNo(1);
  };

  const callRef = useRef(call);
  useEffect(() => {
    callRef.current = call;
  });
  // คำตอบที่มาช้ากว่าการเปลี่ยนลูกค้าต้องทิ้ง — ไม่งั้น log ของอีกคนโผล่ใต้ชื่อคนนี้
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    if (!accountId) return;
    setLoading(true);
    setError("");
    try {
      const r = await callRef.current({ action: "customerLogs", accountId, from, to });
      if (mine === seq.current) setResult(r);
    } catch (e: any) {
      if (mine === seq.current) {
        setResult(null);
        setError(e.message);
      }
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [accountId, from, to]);
  useEffect(() => {
    void load();
  }, [load]);

  const pick = (id: string) => {
    if (id === accountId) return;
    seq.current++;
    setAccountId(id);
    setResult(null);
    setError("");
    setFilterState(NO_FILTER);
    setPageNo(1);
  };

  const q = accountSearch.trim().toLowerCase();
  const shownOwners = owners.filter(
    (a) => !q || [a.id, a.name, a.phone, ...(a.branchNames || [])].some((v) => String(v || "").toLowerCase().includes(q))
  );
  const account = owners.find((a) => a.id === accountId);
  const unknown = accountId === UNKNOWN;

  // ทุกตัวกรองยกเว้น "หน้า" → ใช้นับจำนวนบนปุ่มหน้า
  const beforePage = useMemo(() => {
    const text = filter.q.trim().toLowerCase();
    return (result?.logs || []).filter((l) => {
      if (!inDateRange(l.created_at, from, to)) return false;
      if (filter.branch !== "all" && String(l.property_id || "") !== filter.branch) return false;
      if (filter.entity !== "all" && l.entity !== filter.entity) return false;
      if (filter.role !== "all" && l.user_role !== filter.role) return false;
      if (!text) return true;
      return [l.user_name, l.user_id, l.branch_name, l.property_id, l.description, l.entity_id, JSON.stringify(l.changes || "")]
        .join(" ")
        .toLowerCase()
        .includes(text);
    });
  }, [result, from, to, filter.branch, filter.entity, filter.role, filter.q]);
  const pageCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of beforePage) m.set(l.page || "", (m.get(l.page || "") || 0) + 1);
    return m;
  }, [beforePage]);
  const rows = filter.page === "all" ? beforePage : beforePage.filter((l) => (l.page || "") === filter.page);
  const pageChips = [...AUDIT_PAGES.map((p) => p.id), ""].filter((id) => pageCounts.has(id) || filter.page === id);
  const entities = Array.from(new Set((result?.logs || []).map((l) => l.entity)));
  // สาขาที่ถูกลบไปแล้วแต่ยังมี log อยู่ ก็เลือกได้
  const branchOptions = new Map((result?.branches || []).map((b) => [b.id, b.name]));
  for (const l of result?.logs || []) {
    if (l.property_id && !branchOptions.has(l.property_id)) branchOptions.set(l.property_id, l.branch_name || "สาขาที่ลบแล้ว");
  }
  const curPage = Math.min(pageNo, Math.max(1, Math.ceil(rows.length / pageSize)));

  const chip = (id: string, label: string, count: number) => (
    <button
      key={id || "none"}
      type="button"
      aria-pressed={filter.page === id}
      onClick={() => setFilter({ page: id })}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap cursor-pointer ${
        filter.page === id ? "bg-emerald-600 border-emerald-600 text-white" : "border-[var(--border)] hover:bg-[var(--subtle)]"
      }`}
    >
      {label} <span className={filter.page === id ? "text-white/80" : "text-[var(--muted)]"}>{count.toLocaleString()}</span>
    </button>
  );

  return (
    <div className="grid lg:grid-cols-[250px_minmax(0,1fr)]">
      {/* ---------- รายชื่อลูกค้า ---------- */}
      <aside className="border-b lg:border-b-0 lg:border-r border-[var(--border)]">
        <div className="p-3 border-b border-[var(--border)]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input
              value={accountSearch}
              onChange={(e) => setAccountSearch(e.target.value)}
              placeholder="ค้นหาลูกค้า ชื่อ เบอร์ สาขา..."
              aria-label="ค้นหาลูกค้า"
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs"
            />
          </div>
        </div>
        <div className="p-2 space-y-1 max-h-56 lg:max-h-[640px] overflow-y-auto">
          {shownOwners.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={a.id === accountId}
              onClick={() => pick(a.id)}
              className={`w-full text-left px-3 py-2 rounded-xl text-xs cursor-pointer ${
                a.id === accountId ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "hover:bg-[var(--subtle)]"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="font-semibold truncate">{a.name || a.id}</span>
                {!a.active && <Badge tone="muted">ปิด</Badge>}
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                <span className="font-mono">{a.id}</span> · {a.branchCount} สาขา
              </div>
            </button>
          ))}
          {shownOwners.length === 0 && <div className="px-3 py-6 text-center text-xs text-[var(--muted)]">ไม่พบลูกค้า</div>}
        </div>
        <div className="p-2 border-t border-[var(--border)]">
          <button
            type="button"
            aria-pressed={unknown}
            onClick={() => pick(UNKNOWN)}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center gap-2 cursor-pointer ${
              unknown ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "text-[var(--muted)] hover:bg-[var(--subtle)]"
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" /> log ที่หาเจ้าของไม่เจอ
          </button>
        </div>
      </aside>

      {/* ---------- log ของลูกค้าที่เลือก ---------- */}
      <div className="min-w-0">
        {!accountId ? (
          <div className="px-4 py-16 text-center text-xs text-[var(--muted)]">
            <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
            เลือกลูกค้าเพื่อดูบันทึกการใช้งานของรายนั้น
          </div>
        ) : (
          <>
            <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center gap-2">
              <div className="mr-auto min-w-0">
                <div className="font-bold text-sm">{unknown ? "log ที่หาเจ้าของไม่เจอ" : account?.name || accountId}</div>
                <div className="text-[11px] text-[var(--muted)]">
                  {unknown ? (
                    "เช่น สาขาหรือบัญชีที่ถูกลบไปแล้ว"
                  ) : (
                    <>
                      <span className="font-mono">{accountId}</span> · ฐาน <span className="font-mono">{account?.db}</span>
                      {account?.phone ? ` · ${account.phone}` : ""}
                    </>
                  )}
                </div>
              </div>
              <DateRange
                from={from}
                to={to}
                onChange={(f, t) => {
                  setFrom(f);
                  setTo(t);
                  setPageNo(1);
                }}
              />
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> รีเฟรช
              </button>
            </div>

            <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center gap-2">
              <select value={filter.branch} onChange={(e) => setFilter({ branch: e.target.value })} aria-label="สาขา" className={selectCls}>
                <option value="all">ทุกสาขา</option>
                {Array.from(branchOptions, ([id, name]) => (
                  <option key={id} value={id}>
                    {name} ({id})
                  </option>
                ))}
              </select>
              <select value={filter.entity} onChange={(e) => setFilter({ entity: e.target.value })} aria-label="หมวด" className={selectCls}>
                <option value="all">ทุกหมวด</option>
                {entities.map((e) => (
                  <option key={e} value={e}>
                    {CUSTOMER_ENTITY_TH[e] || e}
                  </option>
                ))}
              </select>
              <select value={filter.role} onChange={(e) => setFilter({ role: e.target.value })} aria-label="คนทำ" className={selectCls}>
                <option value="all">ทุกคน</option>
                <option value="owner">เจ้าของ</option>
                <option value="manager">ผู้จัดการ/ผู้ดูแล</option>
                <option value="system">ระบบอัตโนมัติ / LINE</option>
                <option value="dev">dev ทำแทนลูกค้า</option>
              </select>
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  value={filter.q}
                  onChange={(e) => setFilter({ q: e.target.value })}
                  placeholder="ค้นหา ห้อง ชื่อ รายละเอียด..."
                  aria-label="ค้นหาใน log"
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs"
                />
              </div>
            </div>

            {result && result.logs.length > 0 && (
              <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-[var(--muted)] mr-1">หน้า</span>
                {chip("all", "ทั้งหมด", beforePage.length)}
                {pageChips.map((id) => chip(id, auditPageLabel(id), pageCounts.get(id) || 0))}
              </div>
            )}

            {error && <div className="px-4 py-3 text-xs text-rose-600">{error}</div>}
            {result && result.errors.length > 0 && <div className="px-4 py-3 text-xs text-rose-600">{result.errors.join(" · ")}</div>}
            {result && result.missingDbs.length > 0 && (
              <div className="px-4 py-3 text-xs bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-400">
                ฐาน {result.missingDbs.join(", ")} ยังไม่มีตาราง log ลูกค้า ให้รัน <code className="font-mono">docs/supabase_audit_logs.sql</code> ใน SQL Editor ของฐานนั้น
              </div>
            )}
            {result && result.needsColumnsDbs.length > 0 && (
              <div className="px-4 py-3 text-xs bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-400">
                ฐาน {result.needsColumnsDbs.join(", ")} ยังไม่เก็บชื่อหน้า ตอนนี้เดาจากเนื้อหา ให้รัน{" "}
                <code className="font-mono">docs/supabase_audit_logs_account_page.sql</code> ใน SQL Editor ของฐานนั้น
              </div>
            )}
            {result?.truncated && (
              <div className="px-4 py-3 text-xs bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-400">
                log เยอะเกินดึงครั้งเดียว แสดงเฉพาะช่วงล่าสุด เลือกวันที่ให้แคบลงเพื่อดูรายการเก่า
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[720px]">
                <thead className="text-[11px] text-[var(--muted)] bg-[var(--subtle)] border-b border-[var(--border)]">
                  <tr>
                    {["เวลา", "หน้า", "การกระทำ", "รายละเอียด", "ผู้ทำ", "สาขา"].map((h) => (
                      <th key={h} className="px-4 py-3 text-left font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[var(--muted)]">
                        {loading
                          ? "กำลังโหลด..."
                          : error
                            ? "โหลดไม่สำเร็จ"
                            : result?.released
                              ? "ฐานข้อมูลของบัญชีนี้ถูกคืนแล้ว log ถูกล้างไปพร้อมกัน"
                              : result?.logs.length
                                ? "ไม่มีรายการที่ตรงกับตัวกรอง"
                                : "ยังไม่มีบันทึก"}
                      </td>
                    </tr>
                  ) : (
                    rows.slice((curPage - 1) * pageSize, curPage * pageSize).map((l) => {
                      const changes = Array.isArray(l.changes) ? l.changes.flatMap(expandChange) : [];
                      return (
                        <tr key={`${l.db}-${l.id}`} className={l.action === "RESET" ? "bg-rose-500/5 align-top" : "align-top"}>
                          <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px]">{thaiTime(l.created_at)}</td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-semibold">{auditPageLabel(l.page || "")}</div>
                            {l.page_guessed && l.page && (
                              <div className="text-[10px] text-[var(--muted)]" title="log นี้ไม่ได้เก็บชื่อหน้าไว้ จึงเดาจากเนื้อหา">
                                โดยประมาณ
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <Badge tone={l.action === "RESET" || l.action === "DELETE" ? "danger" : l.action === "UPDATE" ? "warn" : "info"}>
                              {CUSTOMER_ACTION_TH[l.action] || l.action}
                            </Badge>
                            <div className="text-[11px] text-[var(--muted)] mt-0.5">{CUSTOMER_ENTITY_TH[l.entity] || l.entity}</div>
                          </td>
                          <td className="px-4 py-3 min-w-[240px]">
                            <div>{l.description}</div>
                            {changes.length > 0 && (
                              <details className="mt-1">
                                <summary className="text-[11px] text-emerald-600 cursor-pointer">ดูค่าที่เปลี่ยน ({changes.length})</summary>
                                <table className="mt-2 w-full text-[11px] border border-[var(--border)]">
                                  <thead className="bg-[var(--subtle)] text-[var(--muted)]">
                                    <tr>
                                      {["ช่อง", "ค่าเดิม", "ค่าใหม่"].map((h) => (
                                        <th key={h} className="px-2 py-1.5 text-left font-semibold">
                                          {h}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[var(--border)]">
                                    {changes.map((c, i) => (
                                      <tr key={i}>
                                        <td className="px-2 py-1.5 font-semibold">{c.field}</td>
                                        <td className="px-2 py-1.5 text-rose-600 break-all">{showChangeValue(c.from)}</td>
                                        <td className="px-2 py-1.5 text-emerald-600 break-all">{showChangeValue(c.to)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </details>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-semibold">{l.user_name || "-"}</div>
                            <div className="mt-0.5 flex items-center gap-1">
                              <Badge tone={l.user_role === "owner" ? "info" : l.user_role === "manager" ? "warn" : l.user_role === "dev" ? "danger" : "muted"}>
                                {l.user_role_title || l.user_role}
                              </Badge>
                              {l.user_id && <span className="font-mono text-[10px] text-[var(--muted)]">{l.user_id}</span>}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div>{l.branch_name || (l.property_id ? "สาขาที่ลบแล้ว" : "-")}</div>
                            {l.property_id && (
                              <div className="font-mono text-[11px] text-[var(--muted)]">
                                {unknown ? `${l.db} · ` : ""}
                                {l.property_id}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pager
              total={rows.length}
              page={curPage}
              size={pageSize}
              onPage={setPageNo}
              onSize={(n) => {
                setPageSize(n);
                setPageNo(1);
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
