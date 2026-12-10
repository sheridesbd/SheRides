import { sendNotification, setVapidDetails } from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readVapidConfig } from "@/lib/nearby-push";
import { gatePushTargets, logPushCounts } from "@/lib/push-gate";

type Sub = { endpoint: string; p256dh: string; auth: string };

/** Tell every admin and moderator, in the inbox and by Web Push. Failures never block signup. */
export async function notifyStaffOfSignup(
  admin: SupabaseClient,
  input: { userId: string; name: string; kind: "passenger" | "partner" },
): Promise<{ stored: number; pushed: number; results: number[] }> {
  const { data: staff } = await admin.from("profiles").select("id").in("role", ["admin", "moderator"]);
  const ids = (staff ?? []).map((row) => String(row.id)).filter(Boolean);
  if (!ids.length) return { stored: 0, pushed: 0, results: [] };

  const body = input.kind === "partner" ? `New partner: ${input.name}` : `New passenger: ${input.name}`;
  const { error } = await admin.from("notifications").insert(
    ids.map((id) => ({
      user_id: id,
      actor_id: input.userId,
      kind: "membership_review",
      body,
      href: "/admin/go",
    })),
  );
  const stored = error ? 0 : ids.length;

  const vapid = readVapidConfig();
  if (!vapid) return { stored, pushed: 0, results: [] };
  try {
    setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  } catch {
    return { stored, pushed: 0, results: [] };
  }

  const { data: subs } = await admin
    .from("push_subscriptions")
    .select("user_id, endpoint, p256dh, auth")
    .in("user_id", ids);
  // Preview gate: outside production only PUSH_TEST_ALLOWLIST gets a push (empty = dry-run).
  const gate = gatePushTargets(((subs ?? []) as (Sub & { user_id: string })[]));
  const rows: Sub[] = gate.allowed;
  if (gate.mode !== "live") logPushCounts("staff-signup-push", { mode: gate.mode, targets: (subs ?? []).length, allowed: rows.length });
  if (gate.mode === "dry-run") return { stored, pushed: 0, results: [] };
  const payload = JSON.stringify({
    title: "SheRides",
    body,
    url: "/admin/go",
    tag: `signup-${input.userId}`,
  });
  const results: number[] = [];
  const dead: string[] = [];
  await Promise.all(
    rows.map(async (row) => {
      try {
        const res = await sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
          { TTL: 12 * 60 * 60, urgency: "high" },
        );
        results.push(res.statusCode);
      } catch (error) {
        const status = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 0;
        results.push(status);
        if (status === 404 || status === 410) dead.push(row.endpoint);
      }
    }),
  );
  if (dead.length) await admin.from("push_subscriptions").delete().in("endpoint", dead);
  return { stored, pushed: results.filter((code) => code >= 200 && code < 300).length, results };
}
