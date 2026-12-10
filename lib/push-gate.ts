/**
 * Preview safety gate for every Web Push send.
 * Production (VERCEL_ENV=production) sends to everyone as before.
 * Anywhere else (preview, development, local) sends only to entries in PUSH_TEST_ALLOWLIST
 * (comma separated push endpoints or user ids). An empty allowlist means dry-run: nothing is sent.
 */
export type PushGateMode = "live" | "allowlist" | "dry-run";

export type PushGateTarget = { user_id: string; endpoint: string };

export function pushGateMode(env: Record<string, string | undefined> = process.env): PushGateMode {
  if (env.VERCEL_ENV === "production") return "live";
  return readAllowlist(env).length ? "allowlist" : "dry-run";
}

export function readAllowlist(env: Record<string, string | undefined> = process.env): string[] {
  return (env.PUSH_TEST_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Returns the targets that may really receive a push in this environment. */
export function gatePushTargets<T extends PushGateTarget>(
  targets: T[],
  env: Record<string, string | undefined> = process.env,
): { mode: PushGateMode; allowed: T[]; held: number } {
  const mode = pushGateMode(env);
  if (mode === "live") return { mode, allowed: targets, held: 0 };
  if (mode === "dry-run") return { mode, allowed: [], held: targets.length };
  const list = new Set(readAllowlist(env));
  const allowed = targets.filter((row) => list.has(row.endpoint) || list.has(row.user_id));
  return { mode, allowed, held: targets.length - allowed.length };
}

/** One log line with counts only. Never endpoints, keys or user ids. */
export function logPushCounts(event: string, counts: Record<string, string | number | boolean>) {
  try {
    console.info(`[push] ${JSON.stringify({ event, ...counts })}`);
  } catch {
    /* logging never blocks a send */
  }
}
