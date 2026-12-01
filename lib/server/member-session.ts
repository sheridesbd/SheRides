import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";

/** Opens a signed-in session on this phone for an existing auth user (no password involved). */
export async function openSession(admin: SupabaseClient, email: string) {
  const session = await createServerSupabase();
  if (!session) return "Login is not configured on the server.";
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) return "Could not open SheRides. Try again.";
  const { error } = await session.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  return error ? "Could not open SheRides. Try again." : null;
}

export async function createMember(admin: SupabaseClient, email: string, meta: Record<string, string>, verified: boolean) {
  const password = `${crypto.randomUUID()}${crypto.randomUUID()}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta });
  const id = created.data.user?.id;
  if (created.error || !id) return { error: created.error?.message ?? "Could not create the account." };
  if (verified) await admin.from("profiles").update({ verified: true }).eq("id", id);
  return { id };
}
