"use server";

import { revalidatePath } from "next/cache";
import { reviewInputError } from "@/lib/approval";
import { requireAdmin, requirePermission } from "@/lib/supabase/require-admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>;

/** Sets verified = true and reads it back, so a database rule that silently undoes it shows an error instead of nothing. */
async function approveProfile(admin: AdminClient, userId: string): Promise<string | null> {
  const { data, error } = await admin.from("profiles").update({ verified: true }).eq("id", userId).select("verified").maybeSingle();
  if (error) return error.message;
  if (!data?.verified) return "Approval was blocked by the database. Run the latest SheRides database update (fix_server_member_approval).";
  return null;
}

/** Selfie link for one approved passenger (signed for 10 minutes, loaded only when staff open her). */
export async function passengerSelfie(userId: string): Promise<{ url: string | null; nid?: string | null; error?: string }> {
  if (!UUID.test(userId)) return { url: null, error: "Invalid request." };
  await requirePermission("review");
  const admin = createAdminClient();
  if (!admin) return { url: null };
  const { data } = await admin.auth.admin.getUserById(userId);
  const path = data.user?.user_metadata?.selfie_path as string | undefined;
  const nidPath = data.user?.user_metadata?.nid_front_path as string | undefined;
  const sign = async (p?: string) => (p ? ((await admin.storage.from("verifications").createSignedUrl(p, 600)).data?.signedUrl ?? null) : null);
  const [url, nid] = await Promise.all([sign(path), sign(nidPath)]);
  return { url, nid };
}

export type MemberLogin = {
  method: "mobile" | "email" | "none";
  mobile: string | null;
  email: string | null;
  lastSignIn: string | null;
  createdAt: string | null;
  duplicates: { name: string; status: string; mobile: string | null }[];
};

/** How a member signs in (mobile or email + password), when she last did, and any other account with the same NID or mobile. */
export async function memberLogin(userId: string): Promise<{ login?: MemberLogin; error?: string }> {
  if (!UUID.test(userId)) return { error: "Invalid request." };
  try {
    await requirePermission("review");
    const admin = createAdminClient();
    if (!admin) return { error: "Not configured on this server." };
    const [{ data: auth, error }, { data: phoneRow }, { data: myApps }] = await Promise.all([
      admin.auth.admin.getUserById(userId),
      admin.from("member_phones").select("phone").eq("user_id", userId).maybeSingle(),
      admin.from("go_applications").select("nid_number").eq("user_id", userId),
    ]);
    if (error || !auth.user) return { error: error?.message ?? "Account not found." };
    const user = auth.user;
    const email = user.email ?? "";
    const meta = user.user_metadata ?? {};
    const mobile = (phoneRow?.phone as string | undefined) ?? null;
    const method: MemberLogin["method"] = email.endsWith("@phone.sherides.online") ? "mobile" : email.endsWith("@review.sherides.online") || !email ? "none" : "email";

    // Other accounts that look like the same woman: same NID, or the mobile she claimed / owns.
    const nids = [...new Set((myApps ?? []).map((a) => a.nid_number as string).filter(Boolean))];
    const others = new Set<string>();
    if (nids.length) {
      const { data } = await admin.from("go_applications").select("user_id").in("nid_number", nids).neq("user_id", userId);
      for (const row of data ?? []) others.add(row.user_id as string);
    }
    if (typeof meta.phone_conflict_with === "string" && UUID.test(meta.phone_conflict_with)) others.add(meta.phone_conflict_with);
    const ids = [...others].slice(0, 5);
    const duplicates: MemberLogin["duplicates"] = [];
    if (ids.length) {
      const [{ data: profiles }, { data: apps }, { data: phones }] = await Promise.all([
        admin.from("profiles").select("id, full_name, verified").in("id", ids),
        admin.from("go_applications").select("user_id, status").in("user_id", ids),
        admin.from("member_phones").select("user_id, phone").in("user_id", ids),
      ]);
      for (const id of ids) {
        const profile = (profiles ?? []).find((p) => p.id === id);
        const app = (apps ?? []).find((a) => a.user_id === id);
        duplicates.push({
          name: (profile?.full_name as string) || "Member",
          status: (app?.status as string) ?? (profile?.verified ? "approved" : "waiting"),
          mobile: ((phones ?? []).find((p) => p.user_id === id)?.phone as string | undefined) ?? null,
        });
      }
    }
    return {
      login: {
        method,
        mobile: mobile ?? (typeof meta.claimed_phone === "string" ? meta.claimed_phone : null),
        email: method === "email" ? email : null,
        lastSignIn: user.last_sign_in_at ?? null,
        createdAt: user.created_at ?? null,
        duplicates,
      },
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not load sign-in details." };
  }
}

/**
 * Main admin only: a one-time link that signs this member in on whatever phone opens it (new phone,
 * cleared app, or she made a duplicate). Members have no login screen, so this is how she gets back in.
 */
export async function memberLoginLink(userId: string): Promise<{ url?: string; error?: string }> {
  if (!UUID.test(userId)) return { error: "Invalid request." };
  try {
    await requireAdmin();
    const admin = createAdminClient();
    if (!admin) return { error: "Not configured on this server." };
    const { data: auth } = await admin.auth.admin.getUserById(userId);
    const email = auth.user?.email;
    if (!email || email.endsWith("@review.sherides.online")) return { error: "This is a duplicate sign-up. Send the link from her original account." };
    const { data: profile } = await admin.from("profiles").select("verified, role").eq("id", userId).maybeSingle();
    if (!profile?.verified || profile.role === "admin" || profile.role === "moderator") return { error: "Only approved members can get a login link." };
    const generated = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = generated.data?.properties?.hashed_token;
    if (generated.error || !tokenHash) return { error: "Could not make the link. Try again." };
    const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "https://sherides.online";
    return { url: `${site}/auth/callback?token_hash=${encodeURIComponent(tokenHash)}&type=magiclink&flow=oauth` };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not make the link." };
  }
}

/** Mark a "password ভুলে গেছি" request as answered (after sending her a login link). */
export async function closeResetRequest(requestId: string) {
  if (!UUID.test(requestId)) return { error: "Invalid request." };
  try {
    const { profile } = await requirePermission("review");
    const admin = createAdminClient();
    if (!admin) return { error: "Not configured on this server." };
    const { error } = await admin.from("password_reset_requests").update({ handled_at: new Date().toISOString(), handled_by: profile?.id ?? null }).eq("id", requestId);
    if (error) return { error: error.message };
    revalidatePath("/admin/go");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not close this request." };
  }
}

/** Mobile number change asked from her profile: approve moves her login to the new number, reject keeps the old one. */
export async function reviewPhoneChange(requestId: string, status: "approved" | "rejected", reason: string) {
  if (!UUID.test(requestId) || (status !== "approved" && status !== "rejected")) return { error: "Invalid request." };
  const note = reason.trim().slice(0, 300);
  if (status === "rejected" && note.length < 2) return { error: "Write a short reason before rejecting." };
  try {
    const { profile } = await requirePermission("review");
    const admin = createAdminClient();
    if (!admin) return { error: "Not configured on this server." };
    const { data: req } = await admin.from("phone_change_requests").select("id, user_id, new_phone, status").eq("id", requestId).maybeSingle();
    if (!req || req.status !== "pending") return { error: "This request was already handled." };
    const userId = req.user_id as string;
    const newPhone = req.new_phone as string;

    if (status === "approved") {
      const { data: taken } = await admin.from("member_phones").select("user_id").eq("phone", newPhone).maybeSingle();
      if (taken?.user_id && taken.user_id !== userId) return { error: "This number now belongs to another account. Reject it with a reason." };
      const { data: current } = await admin.from("member_phones").select("phone").eq("user_id", userId).maybeSingle();
      const saved = current
        ? await admin.from("member_phones").update({ phone: newPhone, verified_at: new Date().toISOString() }).eq("user_id", userId)
        : await admin.from("member_phones").insert({ phone: newPhone, user_id: userId, verified_at: new Date().toISOString() });
      if (saved.error) return { error: saved.error.message };
      await admin.from("profiles").update({ mobile_number: newPhone }).eq("id", userId);
      // Password sign-in with a mobile number uses <number>@phone.sherides.online: move it to the new number.
      const { data: auth } = await admin.auth.admin.getUserById(userId);
      const email = auth.user?.email ?? "";
      if (email.endsWith("@phone.sherides.online")) {
        const moved = await admin.auth.admin.updateUserById(userId, { email: `${newPhone}@phone.sherides.online`, email_confirm: true });
        if (moved.error) return { error: `Number saved, but password sign-in could not move: ${moved.error.message}` };
      }
    }

    const { error } = await admin
      .from("phone_change_requests")
      .update({ status, reason: note || null, reviewed_at: new Date().toISOString(), reviewed_by: profile?.id ?? null })
      .eq("id", requestId);
    if (error) return { error: error.message };
    const shown = `0${newPhone.slice(3)}`;
    await admin.rpc("notify_member", {
      target_user_id: userId,
      actor: profile?.id ?? null,
      note_kind: "phone_change",
      note_body: status === "approved" ? `approved your new mobile number ${shown}.` : `did not approve your new mobile number. ${note}`,
      note_href: "/profile",
    });
    revalidatePath("/admin/go");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save this review." };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["approved", "rejected", "suspended", "pending"]);

export async function reviewGoApplication(applicationId: string, status: string, notes: string) {
  if (!UUID.test(applicationId) || !STATUSES.has(status)) return { error: "Invalid request." };
  const invalid = reviewInputError(status, notes);
  if (invalid) return { error: invalid };
  try {
    await requirePermission("review");
    // The review RPC checks auth.uid() is an admin, so it must run with the admin's own session.
    const session = await createServerSupabase();
    if (!session) return { error: "Supabase is not configured." };
    const { error } = await session.rpc("go_admin_review", {
      p_application_id: applicationId,
      p_status: status,
      p_notes: notes.slice(0, 500),
    });
    if (error) return { error: error.message };
    // One approval: approving a captain also approves her SheRides membership.
    if (status === "approved") {
      const admin = createAdminClient();
      const { data: app } = await session.from("go_applications").select("user_id").eq("id", applicationId).maybeSingle();
      if (admin && app?.user_id) {
        const blocked = await approveProfile(admin, app.user_id);
        if (blocked) return { error: blocked };
      }
    }
    revalidatePath("/admin/go");
    revalidatePath("/admin");
    revalidatePath("/pending-approval");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save this review." };
  }
}

/** New member waiting to join: approve, or reject with a reason she sees on her waiting screen. */
export async function reviewMember(userId: string, status: "approved" | "rejected", reason: string) {
  if (!UUID.test(userId) || (status !== "approved" && status !== "rejected")) return { error: "Invalid request." };
  const note = reason.trim().slice(0, 500);
  if (status === "rejected" && note.length < 2) return { error: "Write a short reason before rejecting." };
  try {
    const { profile } = await requirePermission("review");
    const admin = createAdminClient();
    if (!admin) return { error: "Member approval is not configured on this server." };
    const { data: target } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
    if (!target || target.role === "admin" || target.role === "moderator") return { error: "Invalid request." };
    if (status === "approved") {
      const blocked = await approveProfile(admin, userId);
      if (blocked) return { error: blocked };
    }
    await admin.rpc("notify_member", {
      target_user_id: userId,
      actor: profile?.id ?? null,
      note_kind: "member_review",
      note_body: status === "approved" ? "approved your SheRides membership. Welcome!" : `did not approve your membership. ${note}`,
      note_href: status === "approved" ? "/go" : "/pending-approval",
    });
    revalidatePath("/admin/go");
    revalidatePath("/admin");
    revalidatePath("/pending-approval");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save this review." };
  }
}

export async function reviewPartnerApplication(applicationId: string, status: string, notes: string) {
  if (!UUID.test(applicationId) || !new Set(["approved", "rejected", "pending"]).has(status)) {
    return { error: "Invalid request." };
  }
  const invalid = reviewInputError(status, notes);
  if (invalid) return { error: invalid };
  try {
    await requirePermission("review");
    const session = await createServerSupabase();
    if (!session) return { error: "Supabase is not configured." };
    const { error } = await session.rpc("admin_review_partner_application", {
      p_id: applicationId,
      p_status: status,
      p_notes: notes.slice(0, 500),
    });
    if (error) return { error: error.message };
    revalidatePath("/admin/go");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save this review." };
  }
}

export async function adminCancelGoRide(rideId: string) {
  if (!UUID.test(rideId)) return { error: "Invalid request." };
  try {
    await requirePermission("rides");
    const session = await createServerSupabase();
    if (!session) return { error: "Supabase is not configured." };
    const { error } = await session.rpc("go_cancel_ride", { p_ride_id: rideId, p_reason: "Cancelled by SheRides admin" });
    if (error) return { error: error.message };
    revalidatePath("/admin/go");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not cancel this ride." };
  }
}

export async function adminAssignGoRide(rideId: string, riderId: string) {
  if (!UUID.test(rideId) || !UUID.test(riderId)) return { error: "Select an approved captain." };
  await requirePermission("rides");
  const session = await createServerSupabase();
  if (!session) return { error: "Supabase is not configured." };
  const { error } = await session.rpc("go_admin_assign_ride", { p_ride_id: rideId, p_rider_id: riderId });
  if (error) return { error: error.message };
  revalidatePath("/admin/go");
  revalidatePath("/admin");
  return {};
}

/** Staff set the final fare (hire hours, extra km) before the ride starts. */
export async function adminSetRideFare(rideId: string, fare: number) {
  if (!UUID.test(rideId) || !Number.isInteger(fare) || fare < 0 || fare > 50000) return { error: "Enter a fare between ৳0 and ৳50,000." };
  await requirePermission("rides");
  const session = await createServerSupabase();
  if (!session) return { error: "Supabase is not configured." };
  const { error } = await session.rpc("go_admin_set_fare", { p_ride_id: rideId, p_fare: fare });
  if (error) return { error: /go_admin_set_fare|schema cache/i.test(error.message) ? "Run the latest SheRides database update first." : error.message };
  revalidatePath("/admin/go");
  return {};
}

const DOC_COLUMNS = new Set(["nid_front_path", "nid_back_path", "selfie_path", "license_path", "bike_papers_path"]);

/**
 * Staff can remove any one uploaded document during review (e.g. a blurry or wrong photo).
 * The file is deleted from private storage and the column is emptied (kept as "" because the
 * table requires some of these columns), so the rider sees it missing and can upload again.
 */
export async function deleteApplicationDocument(applicationId: string, field: string) {
  if (!UUID.test(applicationId) || !DOC_COLUMNS.has(field)) return { error: "Invalid request." };
  try {
    await requirePermission("review");
    const admin = createAdminClient();
    if (!admin) return { error: "Document removal is not configured on this server." };
    const { data: app } = await admin.from("go_applications").select(field).eq("id", applicationId).maybeSingle();
    if (!app) return { error: "Application not found." };
    const path = (app as unknown as Record<string, string | null>)[field];
    if (path) {
      const { error: removeError } = await admin.storage.from("verifications").remove([path]);
      if (removeError) return { error: removeError.message };
    }
    const { error } = await admin.from("go_applications").update({ [field]: "" }).eq("id", applicationId);
    if (error) return { error: error.message };
    revalidatePath("/admin/go");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not delete this document." };
  }
}
