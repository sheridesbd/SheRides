import type { SupabaseClient } from "@supabase/supabase-js";

export type StaffPermission = "review" | "rides" | "places";
export type StaffPermissions = Record<StaffPermission, boolean>;

export const ALL_PERMISSIONS: StaffPermissions = { review: true, rides: true, places: true };

export const PERMISSION_LABELS: Record<StaffPermission, string> = {
  review: "Review applications & members",
  rides: "Manage rides & assignments",
  places: "Manage places",
};

/** Admins always have every permission. A moderator without a saved row keeps full moderator access. */
export async function loadPermissions(db: SupabaseClient, userId: string, role: "admin" | "moderator"): Promise<StaffPermissions> {
  if (role === "admin") return ALL_PERMISSIONS;
  const { data, error } = await db
    .from("staff_permissions")
    .select("can_review, can_rides, can_places")
    .eq("user_id", userId)
    .maybeSingle();
  // Table missing (migration not applied yet) or no row: default moderator access.
  if (error || !data) return ALL_PERMISSIONS;
  return { review: data.can_review !== false, rides: data.can_rides !== false, places: data.can_places !== false };
}
