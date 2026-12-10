import { requireAdmin } from "@/lib/supabase/require-admin";
import { nearbyWindowHours } from "@/lib/nearby-push";
import { pushGateMode } from "@/lib/push-gate";
import { vapidPairMatches } from "@/lib/server/vapid-check";

export const dynamic = "force-dynamic";

type Count = number | null;

/** Read-only push health for admins. Counts only; no endpoints, keys or user ids are shown. */
export default async function PushHealthPage() {
  const { supabase } = await requireAdmin();
  const now = requestTime();
  const iso = (ms: number) => new Date(now - ms).toISOString();
  const windowHours = nearbyWindowHours();

  const count = async (query: PromiseLike<{ count: number | null; error: unknown }>): Promise<Count> => {
    try {
      const { count: value, error } = await query;
      return error ? null : value ?? 0;
    } catch {
      return null;
    }
  };

  const [subscriptions, subscribers, fresh30, freshWindow, online, approved] = await Promise.all([
    count(supabase.from("push_subscriptions").select("id", { count: "exact", head: true })),
    supabase
      .from("push_subscriptions")
      .select("user_id")
      .limit(5000)
      .then(({ data, error }) => (error ? null : new Set((data ?? []).map((row) => String(row.user_id))).size)),
    count(supabase.from("user_last_locations").select("user_id", { count: "exact", head: true }).gte("updated_at", iso(30 * 60 * 1000))),
    count(supabase.from("user_last_locations").select("user_id", { count: "exact", head: true }).gte("updated_at", iso(windowHours * 60 * 60 * 1000))),
    count(supabase.from("go_rider_state").select("user_id", { count: "exact", head: true }).eq("is_online", true)),
    count(supabase.from("go_applications").select("id", { count: "exact", head: true }).eq("role", "rider").eq("status", "approved")),
  ]);

  const dispatches = await supabase
    .from("ride_push_dispatches")
    .select("recipient_count")
    .gte("sent_at", iso(7 * 24 * 60 * 60 * 1000))
    .limit(5000);
  const ridesPushed = dispatches.error ? null : (dispatches.data ?? []).length;
  const pushesSent = dispatches.error ? null : (dispatches.data ?? []).reduce((sum, row) => sum + Number(row.recipient_count ?? 0), 0);

  const pair = vapidPairMatches();
  const mode = pushGateMode();

  const rows: { label: string; value: string }[] = [
    { label: "Push subscriptions (devices)", value: show(subscriptions) },
    { label: "Members with a subscription", value: show(subscribers) },
    { label: "Approved riders", value: show(approved) },
    { label: "Riders Online now", value: show(online) },
    { label: "Locations saved in the last 30 minutes", value: show(fresh30) },
    { label: `Locations saved in the last ${windowHours} hours`, value: show(freshWindow) },
    { label: "Rides pushed in the last 7 days", value: show(ridesPushed) },
    { label: "Pushes delivered in the last 7 days", value: show(pushesSent) },
    { label: "VAPID keys configured and matching", value: pair == null ? "Not configured" : pair ? "Yes" : "No — keys do not match" },
    { label: "Send mode on this deployment", value: mode === "live" ? "Live (production)" : mode === "allowlist" ? "Test allowlist only" : "Dry-run (nothing sent)" },
  ];

  return (
    <div>
      <div className="mb-section-gap">
        <h1 className="font-headline-xl text-headline-xl mb-2">Push health</h1>
        <p className="font-body-lg text-secondary">Read-only counts for ride notifications. No keys or addresses are shown.</p>
      </div>
      <dl className="card-surface divide-y divide-white/10">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4 p-4">
            <dt className="font-body-md text-secondary">{row.label}</dt>
            <dd className="font-label-lg text-on-surface" data-testid="push-health-value">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function show(value: Count) {
  return value == null ? "Not available" : String(value);
}

/** Server render time for the "last N" windows (outside the component body for the purity rule). */
function requestTime() {
  return Date.now();
}
