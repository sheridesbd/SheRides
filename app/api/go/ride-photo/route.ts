import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Face photo of the other person on a ride, for safety:
 * the passenger sees her captain's application selfie, the captain sees the passenger's join selfie.
 * Only the two people on that ride get a short-lived private link.
 */
export async function GET(request: Request) {
  const ride = new URL(request.url).searchParams.get("ride") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(ride)) return NextResponse.json({ url: null }, { status: 400 });
  const session = await createServerSupabase();
  const admin = createAdminClient();
  if (!session || !admin) return NextResponse.json({ url: null });
  const { data } = await session.auth.getUser();
  const me = data.user?.id;
  if (!me) return NextResponse.json({ url: null }, { status: 401 });

  const { data: row } = await admin.from("go_rides").select("passenger_id, rider_id").eq("id", ride).maybeSingle();
  if (!row || (row.passenger_id !== me && row.rider_id !== me) || !row.rider_id) return NextResponse.json({ url: null });

  let path: string | null = null;
  if (row.passenger_id === me) {
    const { data: app } = await admin.from("go_applications").select("selfie_path").eq("user_id", row.rider_id).eq("role", "rider").maybeSingle();
    path = (app?.selfie_path as string | null) ?? null;
  } else {
    const { data: user } = await admin.auth.admin.getUserById(row.passenger_id as string);
    path = (user.user?.user_metadata?.selfie_path as string | undefined) ?? null;
  }
  if (!path) return NextResponse.json({ url: null });
  const { data: signed } = await admin.storage.from("verifications").createSignedUrl(path, 1800);
  return NextResponse.json({ url: signed?.signedUrl ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}
