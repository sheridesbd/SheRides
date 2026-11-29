import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Saves a NEW captain's application while her membership is not approved yet
 * (same checks as go_submit_application). Approving the application approves her membership too.
 */
export async function POST(request: Request) {
  const session = await createServerSupabase();
  const admin = createAdminClient();
  if (!session || !admin) return NextResponse.json({ error: "Not configured on the server." }, { status: 500 });
  const { data } = await session.auth.getUser();
  const me = data.user?.id;
  if (!me) return NextResponse.json({ error: "Open SheRides again and try once more." }, { status: 401 });

  const p = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (p.p_role !== "rider" || p.p_declared_female !== true) return NextResponse.json({ error: "SheRides rides are for women only." }, { status: 400 });
  const nid = text(p.p_nid_number, 17);
  if (!/^\d{10,17}$/.test(nid)) return NextResponse.json({ error: "Enter a valid NID number." }, { status: 400 });
  const fullName = text(p.p_full_name, 80);
  if (fullName.length < 2) return NextResponse.json({ error: "Enter your full name." }, { status: 400 });
  const prefix = `${me}/go/`;
  const paths = ["p_nid_front_path", "p_nid_back_path", "p_selfie_path", "p_license_path", "p_bike_papers_path"].map((k) => text(p[k], 300) || null);
  const [nidFront, nidBack, selfieP, licence, papers] = paths;
  if (!nidFront || !selfieP || !licence || !papers || paths.some((v) => v && !v.startsWith(prefix))) {
    return NextResponse.json({ error: "Invalid document upload." }, { status: 400 });
  }
  const chassis = text(p.p_bike_chassis, 40).replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
  if (!text(p.p_bike_brand, 40)) return NextResponse.json({ error: "Add the bike brand." }, { status: 400 });
  if (!/^[A-Z0-9-]{6,25}$/.test(chassis)) return NextResponse.json({ error: "Add a valid chassis number." }, { status: 400 });
  const licenceNo = text(p.p_license_number, 40);
  const model = text(p.p_bike_model, 60);
  const plate = text(p.p_bike_plate, 30).toUpperCase();
  if (!licenceNo || !model || !plate) return NextResponse.json({ error: "Add licence number, bike model and number plate." }, { status: 400 });

  const { data: existing } = await admin.from("go_applications").select("status").eq("user_id", me).eq("role", "rider").maybeSingle();
  if (existing && (existing.status === "pending" || existing.status === "approved")) {
    return NextResponse.json({ error: `You already have a rider application (${existing.status}).` }, { status: 409 });
  }
  if (existing?.status === "suspended") return NextResponse.json({ error: "This account is suspended from SheRides rides. Contact an admin." }, { status: 403 });

  const row = {
    user_id: me, role: "rider", status: "pending", full_name: fullName, nid_number: nid,
    emergency_contact_name: text(p.p_emergency_name, 80) || null, emergency_contact_phone: text(p.p_emergency_phone, 20) || null,
    nid_front_path: nidFront, nid_back_path: nidBack, selfie_path: selfieP, license_number: licenceNo, license_path: licence,
    bike_brand: text(p.p_bike_brand, 40), bike_model: model, bike_plate: plate, bike_chassis: chassis, bike_papers_path: papers,
    declared_female: true, admin_notes: null, reviewed_by: null, reviewed_at: null, updated_at: new Date().toISOString(),
  };
  const { error } = await admin.from("go_applications").upsert(row, { onConflict: "user_id,role" });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
