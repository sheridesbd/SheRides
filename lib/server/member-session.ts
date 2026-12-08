import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";

const STAFF_ROLES = new Set(["admin", "moderator"]);

/**
 * One mobile number, one account. member_phones is the source of truth.
 * Older rows that only stored the number on the profile still count.
 */
export async function findMemberId(admin: SupabaseClient, phone: string): Promise<{ userId: string | null; error?: string }> {
  const { data: owner, error } = await admin.from("member_phones").select("user_id").eq("phone", phone).maybeSingle();
  if (error) return { userId: null, error: "এখন দেখা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন। / Could not look up that number. Try again." };
  if (owner?.user_id) return { userId: String(owner.user_id) };

  const local = phone.startsWith("880") ? `0${phone.slice(2)}` : phone;
  for (const candidate of [phone, local, `+${phone}`]) {
    const fallback = await admin.from("profiles").select("id").eq("mobile_number", candidate).limit(1);
    if (fallback.error) return { userId: null };
    const id = fallback.data?.[0]?.id;
    if (id) return { userId: String(id) };
  }
  return { userId: null };
}

/**
 * Opens this phone's account. Staff stay on their own admin door, so a mobile number
 * never becomes a way into the admin panel.
 */
export async function openMemberByPhone(admin: SupabaseClient, userId: string): Promise<{ error?: string; staff?: boolean }> {
  const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (profileError) return { error: "এখন ঢোকানো যাচ্ছে না। একটু পরে আবার চেষ্টা করুন। / Could not open your account. Try again in a moment." };
  if (STAFF_ROLES.has(String(profile?.role ?? ""))) {
    return { staff: true, error: "স্টাফ নিজের admin link দিয়ে ঢুকবেন। / Staff use their own admin link." };
  }
  const { data: user, error: userError } = await admin.auth.admin.getUserById(userId);
  const email = user?.user?.email;
  if (userError || !email) return { error: "Account খোলা যাচ্ছে না। অ্যাডমিনকে জানান। / This account could not be opened. Please tell an admin." };
  const failed = await openSession(admin, email);
  return failed ? { error: "এখন ঢোকানো যাচ্ছে না। একটু পরে আবার চেষ্টা করুন। / Could not open your account. Try again in a moment." } : {};
}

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
