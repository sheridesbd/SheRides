import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeBdPhone, phoneAuthEmail } from "@/lib/phone";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Light per-instance limit so one phone cannot create accounts in a loop. */
const hits = new Map<string, number[]>();
function tooMany(key: string, max: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > max;
}

async function openSession(admin: SupabaseClient, email: string) {
  const session = await createServerSupabase();
  if (!session) return "Login is not configured on the server.";
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) return "Could not open SheRides. Try again.";
  const { error } = await session.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  return error ? "Could not open SheRides. Try again." : null;
}

async function createMember(admin: SupabaseClient, email: string, meta: Record<string, string>, verified: boolean) {
  const password = `${crypto.randomUUID()}${crypto.randomUUID()}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta });
  const id = created.data.user?.id;
  if (created.error || !id) return { error: created.error?.message ?? "Could not create the account." };
  if (verified) await admin.from("profiles").update({ verified: true }).eq("id", id);
  return { id };
}

const SELFIE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const sameName = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * No sign-up and no sign-in for members.
 * - passenger: first open asks name + mobile + selfie once; an admin checks the face (women only) and approves.
 *   Reinstalled app: the same mobile + name opens her old account.
 * - rider: mobile + NID. Known captain → her old account opens on this phone.
 *   New mobile → with her name, a new account is made and she continues to the rider form.
 */
export async function POST(request: Request) {
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Login is not configured on the server." }, { status: 500 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

  const current = await createServerSupabase();
  const { data: me } = current ? await current.auth.getUser() : { data: { user: null } };
  const signedIn = me.user?.id ?? null;
  const isMultipart = (request.headers.get("content-type") ?? "").includes("multipart/form-data");
  if (signedIn && isMultipart) return NextResponse.json({ ok: true });
  // A captain may be signed in on this phone with a second account that has no rider application
  // (e.g. she signed up twice). Mobile + NID then switches the phone to her real captain account.
  if (signedIn) {
    const { data: own } = await admin.from("go_applications").select("id").eq("user_id", signedIn).eq("role", "rider").maybeSingle();
    if (own) return NextResponse.json({ ok: true, existing: true });
  }

  if (isMultipart) {
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    const name = String(form.get("name") ?? "").trim().slice(0, 80);
    const phone = normalizeBdPhone(String(form.get("phone") ?? ""));
    const selfie = form.get("selfie");
    if (name.length < 2) return NextResponse.json({ error: "আপনার নাম দিন।" }, { status: 400 });
    if (!phone) return NextResponse.json({ error: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।" }, { status: 400 });
    if (tooMany(`passenger:${ip}`, 15)) return NextResponse.json({ error: "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।" }, { status: 429 });
    await new Promise((r) => setTimeout(r, 400));

    const { data: phoneRow, error: phoneError } = await admin.from("member_phones").select("user_id").eq("phone", phone).maybeSingle();
    // A database error is not "number not found": never treat her as new, ask her to retry.
    if (phoneError) return NextResponse.json({ error: "এখন নম্বরটা খুঁজে দেখা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।", retry: true }, { status: 503 });
    if (phoneRow?.user_id) {
      // Reinstalled app: same mobile + same name opens her old account (approval is kept).
      const uid = phoneRow.user_id as string;
      const { data: profile } = await admin.from("profiles").select("full_name, role").eq("id", uid).maybeSingle();
      if (profile?.role === "admin" || profile?.role === "moderator") return NextResponse.json({ error: "Staff use their own admin link." }, { status: 403 });
      const { data: captain } = await admin.from("go_applications").select("id").eq("user_id", uid).eq("role", "rider").maybeSingle();
      if (captain) return NextResponse.json({ error: "আপনি rider। Back চেপে Become a Partner এ মোবাইল + NID দিন।" }, { status: 409 });
      if (!profile || !sameName(String(profile.full_name ?? ""), name)) {
        return NextResponse.json({ error: "এই নম্বরে আগে অন্য নামে account আছে। আগের নামটা হুবহু দিন।" }, { status: 401 });
      }
      const { data: user } = await admin.auth.admin.getUserById(uid);
      const email = user.user?.email;
      if (!email) return NextResponse.json({ error: "Account problem. Ask the admin." }, { status: 500 });
      const failed = await openSession(admin, email);
      return failed ? NextResponse.json({ error: failed }, { status: 500 }) : NextResponse.json({ ok: true, existing: true });
    }

    // Number not found: she chooses (fix the number / log in to her old account / apply as new). A selfie is asked only for a new application.
    if (String(form.get("newApplication") ?? "") !== "1") return NextResponse.json({ notFound: true });
    if (!(selfie instanceof File) || selfie.size === 0) return NextResponse.json({ needsSelfie: true });
    if (!SELFIE_TYPES.has(selfie.type) || selfie.size > 10 * 1024 * 1024 || selfie.size < 1000) {
      return NextResponse.json({ error: "একটা পরিষ্কার selfie তুলুন (ছবি, ১০ MB এর কম)।" }, { status: 400 });
    }
    const made = await createMember(admin, phoneAuthEmail(phone), { full_name: name, username: phone, phone }, false);
    if (made.error || !made.id) return NextResponse.json({ error: made.error ?? "Could not create the account." }, { status: 500 });
    const ext = selfie.type === "image/png" ? "png" : selfie.type === "image/webp" ? "webp" : "jpg";
    const path = `${made.id}/go/passenger-selfie-${crypto.randomUUID()}.${ext}`;
    const up = await admin.storage.from("verifications").upload(path, selfie, { contentType: selfie.type, upsert: false });
    if (!up.error) await admin.auth.admin.updateUserById(made.id, { user_metadata: { full_name: name, username: phone, phone, selfie_path: path } });
    const failed = await openSession(admin, phoneAuthEmail(phone));
    return failed ? NextResponse.json({ error: failed }, { status: 500 }) : NextResponse.json({ ok: true, existing: false });
  }

  let body: { kind?: unknown; phone?: unknown; nid?: unknown; name?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  if (body.kind !== "rider") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const phone = normalizeBdPhone(typeof body.phone === "string" ? body.phone : "");
  const nid = typeof body.nid === "string" ? body.nid.replace(/\D/g, "") : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!phone) return NextResponse.json({ error: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।" }, { status: 400 });
  if (!/^\d{10,17}$/.test(nid)) return NextResponse.json({ error: "সঠিক NID নম্বর দিন (১০–১৭ সংখ্যা)।" }, { status: 400 });
  if (tooMany(`rider:${ip}`, 15)) return NextResponse.json({ error: "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।" }, { status: 429 });
  await new Promise((r) => setTimeout(r, 400));

  // Who is this captain? Her mobile first; older accounts made with an email are found by her NID.
  const { data: phoneRow, error: phoneLookupError } = await admin.from("member_phones").select("user_id").eq("phone", phone).maybeSingle();
  if (phoneLookupError) return NextResponse.json({ error: "এখন নম্বরটা খুঁজে দেখা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।", retry: true }, { status: 503 });
  let userId = (phoneRow?.user_id as string | undefined) ?? null;
  const { data: apps } = await admin
    .from("go_applications")
    .select("user_id, nid_number, status, updated_at")
    .eq("role", "rider")
    .eq("nid_number", nid)
    .order("updated_at", { ascending: false });
  const byNid = (apps ?? []) as { user_id: string; status: string }[];

  const captainByNid = byNid.length ? (byNid.find((a) => a.status === "approved") ?? byNid[0]).user_id : null;
  if (userId) {
    const { data: mine } = await admin.from("go_applications").select("nid_number").eq("user_id", userId).eq("role", "rider").maybeSingle();
    if (mine && mine.nid_number !== nid) {
      return NextResponse.json({ error: "এই মোবাইল নম্বরের সাথে NID মিলছে না।" }, { status: 401 });
    }
    // Her mobile sits on a second account with no rider application: open her real captain account instead.
    if (!mine && captainByNid) userId = captainByNid;
  } else {
    userId = captainByNid;
  }

  // Her mobile belongs to the account already on this phone, which has no rider application yet: go to the form.
  if (userId && userId === signedIn && !byNid.some((a) => a.user_id === userId)) return NextResponse.json({ ok: true, existing: false });

  if (userId) {
    const { data: profile } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
    if (profile?.role === "admin" || profile?.role === "moderator") {
      return NextResponse.json({ error: "Staff use their own admin link." }, { status: 403 });
    }
    const { data: user } = await admin.auth.admin.getUserById(userId);
    const email = user.user?.email;
    if (!email) return NextResponse.json({ error: "Account problem. Ask the admin." }, { status: 500 });
    const failed = await openSession(admin, email);
    return failed ? NextResponse.json({ error: failed }, { status: 500 }) : NextResponse.json({ ok: true, existing: true });
  }

  // Signed in already and no captain found for this mobile/NID: apply with the account on this phone.
  if (signedIn) return NextResponse.json({ ok: true, existing: false });
  if (name.length < 2) return NextResponse.json({ needsName: true });
  // Until her rider application is approved she is not a member, so she cannot book as a passenger either.
  const made = await createMember(admin, phoneAuthEmail(phone), { full_name: name, username: phone, phone }, false);
  if (made.error) return NextResponse.json({ error: made.error }, { status: 500 });
  const failed = await openSession(admin, phoneAuthEmail(phone));
  return failed ? NextResponse.json({ error: failed }, { status: 500 }) : NextResponse.json({ ok: true, existing: false });
}
