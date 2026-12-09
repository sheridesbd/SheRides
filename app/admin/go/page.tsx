import { GoAdminBoard, type AdminGoApplication, type AdminGoRide, type AdminPassenger, type AdminPhoneChange, type AdminResetRequest, type AdminWaitingMember } from "@/components/admin/GoAdminBoard";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/supabase/require-admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DOC_FIELDS = ["nid_front_path", "nid_back_path", "selfie_path", "license_path", "bike_papers_path"] as const;
const DOC_LABEL: Record<(typeof DOC_FIELDS)[number], string> = {
  nid_front_path: "NID front",
  nid_back_path: "NID back",
  selfie_path: "Selfie",
  license_path: "Licence",
  bike_papers_path: "Bike papers",
};

export default async function AdminGoPage() {
  const { supabase, permissions, role } = await requireStaff();

  // Rides nobody picked up within 3 hours are cancelled (the database also does this every 10 minutes).
  await createAdminClient()?.rpc("go_expire_stale_rides");

  const [{ data: appRows, error: appError }, { data: rideRows, error: rideError }, queueResult, captainResult] = await Promise.all([
    supabase
      .from("go_applications")
      .select("*, profile:profiles!go_applications_user_id_fkey(full_name, username, avatar_url)")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("go_rides")
      .select(
        "id, rider_id, passenger_id, kind, status, pickup_text, drop_text, fare, completed_at, scheduled_at, created_at, rider_rating, rider_feedback, passenger_rating, passenger_feedback, passenger:profiles!go_rides_passenger_id_fkey(full_name), rider:profiles!go_rides_rider_id_fkey(full_name)"
      )
      .order("created_at", { ascending: false })
      .limit(300),
    supabase.from("go_rides")
      .select("id, kind, fare, hire_hours, pickup_text, drop_text, scheduled_at, passenger:profiles!go_rides_passenger_id_fkey(full_name)")
      .eq("status", "requested").is("rider_id", null).order("created_at", { ascending: true }),
    supabase.from("go_applications").select("user_id, full_name").eq("role", "rider").eq("status", "approved").order("full_name"),
  ]);

  // Sign every private document link in ONE storage call (was one network call per photo).
  // Without the "review" permission a moderator never receives applications or their private documents.
  const rowsList = (permissions.review ? (appRows ?? []) : []) as Record<string, unknown>[];
  const allPaths = rowsList.flatMap((row) => DOC_FIELDS.map((field) => row[field] as string | null).filter((v): v is string => Boolean(v)));
  const signedMap = new Map<string, string>();
  if (allPaths.length) {
    const { data: signedList } = await supabase.storage.from("verifications").createSignedUrls(allPaths, 600);
    for (const item of signedList ?? []) if (item.path && item.signedUrl) signedMap.set(item.path, item.signedUrl);
  }

  const applications: AdminGoApplication[] = await Promise.all(
    rowsList.map(async (row: Record<string, unknown>) => {
      const docs: { label: string; url: string; field: string }[] = [];
      for (const field of DOC_FIELDS) {
        const path = row[field] as string | null;
        const url = path ? signedMap.get(path) : undefined;
        if (url) docs.push({ label: DOC_LABEL[field], url, field });
      }
      const profile = (Array.isArray(row.profile) ? row.profile[0] : row.profile) as
        | { full_name: string; username: string; avatar_url: string | null }
        | null;
      return {
        id: row.id as string,
        user_id: row.user_id as string,
        role: row.role as "passenger" | "rider",
        status: row.status as AdminGoApplication["status"],
        full_name: row.full_name as string,
        nid_number: row.nid_number as string,
        emergency_contact_name: (row.emergency_contact_name as string | null) ?? null,
        emergency_contact_phone: (row.emergency_contact_phone as string | null) ?? null,
        license_number: (row.license_number as string | null) ?? null,
        bike_brand: (row.bike_brand as string | null) ?? null,
        bike_model: (row.bike_model as string | null) ?? null,
        bike_chassis: (row.bike_chassis as string | null) ?? null,
        bike_plate: (row.bike_plate as string | null) ?? null,
        admin_notes: (row.admin_notes as string | null) ?? null,
        created_at: row.created_at as string,
        profile,
        docs,
      };
    })
  );

  const rides = (permissions.rides ? (rideRows ?? []) : []).map((row: Record<string, unknown>) => {
    const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { full_name: string } | null;
    return { ...row, passenger: one(row.passenger), rider: one(row.rider) } as AdminGoRide;
  });

  const setupMissing = Boolean(appError || rideError);
  const [members, passengers, resets, phoneChanges] = permissions.review
    ? await Promise.all([loadWaitingMembers(), loadPassengers(applications), loadResetRequests(), loadPhoneChanges()])
    : [[], [], [], []];

  return (
    <div>
      {setupMissing ? (
        <p className="card-surface p-4 font-body-sm text-error">
          Ride booking database tables are not installed yet. Run the ride booking SQL in Supabase first.
          {appError ? ` (${appError.message})` : ""}
        </p>
      ) : (
        <GoAdminBoard
          applications={applications}
          members={members}
          passengers={passengers}
          resets={resets}
          phoneChanges={phoneChanges}
          rides={rides}
          queue={(permissions.rides ? (queueResult.data ?? []) : []).map((ride) => ({
            ...ride, passenger: (Array.isArray(ride.passenger) ? ride.passenger[0] : ride.passenger)?.full_name,
          }))}
          captains={permissions.rides ? (captainResult.data ?? []) : []}
          canResetPassword={role === "admin"}
          assignmentError={queueResult.error?.message ?? captainResult.error?.message ?? null}
        />
      )}
    </div>
  );
}

/** New sign-ups whose membership is not approved yet (rejected ones are hidden). */
async function loadWaitingMembers(): Promise<AdminWaitingMember[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  const { data: rows } = await admin
    .from("profiles")
    .select("id, full_name, created_at, role")
    .eq("verified", false)
    .order("created_at", { ascending: false })
    .limit(200);
  const waiting = (rows ?? []).filter((row) => row.role !== "admin" && row.role !== "moderator");
  if (!waiting.length) return [];
  const ids = waiting.map((row) => row.id as string);
  const [{ data: phones }, { data: rejected }, { data: captains }] = await Promise.all([
    admin.from("member_phones").select("user_id, phone").in("user_id", ids),
    admin.from("notifications").select("user_id").eq("kind", "member_review").like("body", "did not approve%").in("user_id", ids),
    // She already sent a captain application: that card covers her, so no second card here.
    admin.from("go_applications").select("user_id").eq("role", "rider").in("user_id", ids),
  ]);
  const phoneOf = new Map((phones ?? []).map((row) => [row.user_id as string, row.phone as string]));
  const rejectedIds = new Set([...(rejected ?? []), ...(captains ?? [])].map((row) => row.user_id as string));
  const shown = waiting.filter((row) => !rejectedIds.has(row.id as string));
  // Passenger selfie (taken once on her first open) so staff can see she is a woman.
  const extras = await Promise.all(
    shown.map(async (row) => {
      const { data } = await admin.auth.admin.getUserById(row.id as string);
      const meta = data.user?.user_metadata ?? {};
      const path = meta.selfie_path as string | undefined;
      const claimed = typeof meta.claimed_phone === "string" ? meta.claimed_phone : null;
      if (!path) return { selfie: null, claimed };
      const { data: signed } = await admin.storage.from("verifications").createSignedUrl(path, 600);
      return { selfie: signed?.signedUrl ?? null, claimed };
    })
  );
  return shown.map((row, i) => ({
    id: row.id as string,
    full_name: (row.full_name as string) || "New member",
    phone: phoneOf.get(row.id as string) ?? (extras[i].claimed ? `${extras[i].claimed} ⚠ এই নম্বর আগে থেকে অন্য account-এ আছে, মিলিয়ে দেখুন` : null),
    created_at: row.created_at as string,
    selfie: extras[i].selfie,
  }));
}

/** Approved members who are not captains: the passenger list staff can open for details. */
async function loadPassengers(applications: AdminGoApplication[]): Promise<AdminPassenger[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  const { data: rows } = await admin
    .from("profiles")
    .select("id, full_name, created_at, role")
    .eq("verified", true)
    .order("created_at", { ascending: false })
    .limit(500);
  const captains = new Set(applications.filter((a) => a.role === "rider" && a.status !== "rejected").map((a) => a.user_id));
  const list = (rows ?? []).filter((row) => row.role !== "admin" && row.role !== "moderator" && !captains.has(row.id as string));
  if (!list.length) return [];
  const { data: phones } = await admin.from("member_phones").select("user_id, phone").in("user_id", list.map((row) => row.id as string));
  const phoneOf = new Map((phones ?? []).map((row) => [row.user_id as string, row.phone as string]));
  return list.map((row) => ({
    id: row.id as string,
    full_name: (row.full_name as string) || "Passenger",
    phone: phoneOf.get(row.id as string) ?? null,
    created_at: row.created_at as string,
  }));
}

/** Open "password ভুলে গেছি" requests from the mobile-number door. */
async function loadResetRequests(): Promise<AdminResetRequest[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  const { data: rows, error } = await admin
    .from("password_reset_requests")
    .select("id, user_id, phone, created_at")
    .is("handled_at", null)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !rows?.length) return [];
  const { data: profiles } = await admin.from("profiles").select("id, full_name").in("id", rows.map((r) => r.user_id as string));
  return rows.map((r) => ({
    id: r.id as string,
    user_id: r.user_id as string,
    phone: r.phone as string,
    created_at: r.created_at as string,
    full_name: ((profiles ?? []).find((p) => p.id === r.user_id)?.full_name as string) || "Member",
  }));
}

/** Mobile number changes asked from members' profiles, waiting for approval. */
async function loadPhoneChanges(): Promise<AdminPhoneChange[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  const { data: rows, error } = await admin
    .from("phone_change_requests")
    .select("id, user_id, old_phone, new_phone, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !rows?.length) return [];
  const { data: profiles } = await admin.from("profiles").select("id, full_name, avatar_url").in("id", rows.map((r) => r.user_id as string));
  return rows.map((r) => {
    const p = (profiles ?? []).find((x) => x.id === r.user_id);
    return {
      id: r.id as string,
      user_id: r.user_id as string,
      old_phone: (r.old_phone as string | null) ?? null,
      new_phone: r.new_phone as string,
      created_at: r.created_at as string,
      full_name: (p?.full_name as string) || "Member",
      avatar: (p?.avatar_url as string | null) ?? null,
    };
  });
}
