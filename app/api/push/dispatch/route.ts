import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Job = { notification_id: string; subscription_id: string; kind: string; body: string; endpoint: string; p256dh: string; auth: string };

function allowed(request: Request) {
  const expected = Buffer.from(process.env.PUSH_DISPATCH_SECRET ?? "");
  const given = Buffer.from(request.headers.get("x-push-secret") ?? "");
  return expected.length >= 16 && given.length === expected.length && timingSafeEqual(given, expected);
}

/** Sends waiting Web Push messages. Called by the database (on a new event, and once a minute). */
export async function POST(request: Request) {
  if (!allowed(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const admin = createAdminClient();
  if (!publicKey || !privateKey || !admin) return NextResponse.json({ error: "Push is not configured" }, { status: 503 });
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://sherides.online", publicKey, privateKey);

  // Raise any due 30-minute admin alert first, so one schedule is enough. It re-checks the booking itself.
  await admin.rpc("go_alert_unassigned_rides");
  const { data, error } = await admin.rpc("go_claim_push_jobs", { p_limit: 100 });
  if (error) return NextResponse.json({ error: "Could not read the queue" }, { status: 500 });

  const jobs = (data ?? []) as Job[];
  const results = await Promise.all(jobs.map(async (job) => {
    let sent = false;
    let gone = false;
    try {
      await webpush.sendNotification(
        { endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth } },
        // Only the generic text leaves the server: it is shown on the lock screen.
        JSON.stringify({ id: job.notification_id, body: job.body, url: `/open?n=${job.notification_id}` }),
        { TTL: 3600, urgency: "high", timeout: 8000 },
      );
      sent = true;
    } catch (failure) {
      const status = (failure as { statusCode?: number }).statusCode;
      gone = status === 404 || status === 410;
    }
    await admin.rpc("go_finish_push_job", { p_notification: job.notification_id, p_subscription: job.subscription_id, p_sent: sent, p_gone: gone });
    return sent;
  }));
  return NextResponse.json({ claimed: jobs.length, sent: results.filter(Boolean).length });
}
