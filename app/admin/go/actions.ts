"use server";

import { revalidatePath } from "next/cache";
import { reviewInputError } from "@/lib/approval";
import { requirePermission } from "@/lib/supabase/require-admin";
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
export async function passengerSelfie(userId: string): Promise<{ url: string | null; error?: string }> {
  if (!UUID.test(userId)) return { url: null, error: "Invalid request." };
  await requirePermission("review");
  const admin = createAdminClient();
  if (!admin) return { url: null };
  const { data } = await admin.auth.admin.getUserById(userId);
  const path = data.user?.user_metadata?.selfie_path as string | undefined;
  if (!path) return { url: null };
  const { data: signed } = await admin.storage.from("verifications").createSignedUrl(path, 600);
  return { url: signed?.signedUrl ?? null };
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
"use server";

import { revalidatePath } from "next/cache";
import { reviewInputError } from "@/lib/approval";
import { requirePermission } from "@/lib/supabase/require-admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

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
      if (admin && app?.user_id) await admin.from("profiles").update({ verified: true }).eq("id", app.user_id);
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
      const { error } = await admin.from("profiles").update({ verified: true }).eq("id", userId);
      if (error) return { error: error.message };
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
