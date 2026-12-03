/**
 * Next.js runs register() once when the server starts (npm run dev / npm start).
 * Starts the LINE automatic reminder scheduler: every 10 minutes it sends the reminders
 * that are due today for every branch whose send time has passed (see src/lib/line/reminders.ts).
 * Already-sent reminders are never repeated (line_reminder_logs).
 * Works only while this server is running. Set LINE_REMINDERS_DISABLED=1 to turn it off.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.LINE_REMINDERS_DISABLED === "1") return;

  const g = globalThis as unknown as { __pakdeeReminderTimer?: ReturnType<typeof setInterval> };
  if (g.__pakdeeReminderTimer) return; // dev hot-reload: start only once

  const INTERVAL_MS = 10 * 60 * 1000;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    // แพ็กเกจที่หมดอายุ → ลดเป็น STARTER (src/lib/billing.ts) — ล้มก็ไม่กระทบการแจ้งเตือน
    try {
      const { applyExpiredPlans } = await import("@/lib/billing");
      const n = await applyExpiredPlans();
      if (n) console.log(`[PLAN] ${n} branch(es) expired → STARTER`);
      // เตือนต่ออายุทาง LINE OA ของ PAKDEE ก่อนหมด 7 / 3 / 1 วัน (หลัง 09:00 น.) — src/lib/system-line.ts
      const { runPlanRenewalReminders } = await import("@/lib/system-line");
      const r = await runPlanRenewalReminders();
      if (r.sent) console.log(`[PLAN] renewal reminders sent: ${r.sent}`);
    } catch (e: any) {
      console.warn("[PLAN] expiry check failed:", e?.message || e);
    }
    try {
      const { runLineReminders } = await import("@/lib/line/reminders");
      const { forEachDatabase } = await import("@/lib/db-context-server");
      // ทุกฐานข้อมูลที่ตั้งค่าไว้ (หลาย Supabase project) — แต่ละฐานทำงานแยกกัน ฐานหนึ่งล้มไม่กระทบฐานอื่น
      await forEachDatabase(async (dbKey) => {
        const result = await runLineReminders();
        const sent = result.items.filter((i) => i.status === "sent").length;
        const failed = result.items.filter((i) => i.status === "failed").length;
        if (sent || failed) {
          console.log(`[LINE-REMINDERS] [${dbKey}] ${result.today} ${result.time}: sent ${sent}, failed ${failed}`);
        }
      });
    } catch (e: any) {
      console.error("[LINE-REMINDERS] run failed:", e?.message || e);
    } finally {
      running = false;
    }
  };

  // First run shortly after start (let the server finish booting), then every 10 minutes
  setTimeout(tick, 60 * 1000);
  g.__pakdeeReminderTimer = setInterval(tick, INTERVAL_MS);
  console.log("[LINE-REMINDERS] scheduler started (every 10 minutes)");
}
