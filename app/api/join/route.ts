import { NextResponse } from "next/server";
import { normalizeBdPhone, phoneAuthEmail } from "@/lib/phone";
import { createAdminClient } from "@/lib/supabase/admin";
import { createMember, findMemberId, openMemberByPhone, openSession } from "@/lib/server/member-session";
import { notifyStaffOfSignup } from "@/lib/server/admin-push";
import { checkUploadedFile } from "@/lib/server/upload-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const hits = new Map<string, number[]>();
function tooMany(key: string, max: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > max;
}

const IMAGE = new Set(["image/jpeg", "image/png", "image/webp"]);
const DOC = new Set([...IMAGE, "application/pdf"]);
const text = (form: FormData, key: string, max: number) => {
  const v = form.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
};
const extOf = (type: string) => (type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg");

function fileOf(form: FormData, key: string, allowed: Set<string>, label: string, required: boolean): { file: File | null; error?: string } {
  const v = form.get(key);
  if (!(v instanceof File) || v.size === 0) return required ? { file: null, error: `${label} দিন।` } : { file: null };
  if (!allowed.has(v.type)) return { file: null, error: `${label}: JPG, PNG বা PDF দিন।` };
  const problem = checkUploadedFile(v, label);
  if (problem) return { file: null, error: problem };
  return { file: v };
}

/**
 * Public sign-up, one step. No sign-in and no recovery screen.
 * - kind=passenger: name + mobile + NID card photo + selfie. She can book immediately. Staff still get an alert.
 * - kind=rider: the whole rider application at once. Waits in the admin applications list.
 * A mobile number that already belongs to someone signs that account in on this phone.
 * One number never becomes two accounts.
 */
export async function POST(request: Request) {
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "সার্ভার ঠিকভাবে চালু নেই। একটু পরে আবার চেষ্টা করুন।", retry: true }, { status: 500 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (tooMany(`join:${ip}`, 12)) return NextResponse.json({ error: "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।" }, { status: 429 });

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const kind = text(form, "kind", 10);
  if (kind !== "passenger" && kind !== "rider") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const rider = kind === "rider";

  const name = text(form, "name", 80);
  const phone = normalizeBdPhone(text(form, "phone", 20));
  if (name.length < 2) return NextResponse.json({ error: "আপনার নাম দিন।" }, { status: 400 });
  if (!phone) return NextResponse.json({ error: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।" }, { status: 400 });
  if (text(form, "declared", 5) !== "1") return NextResponse.json({ error: "ঘোষণাটি টিক দিন।" }, { status: 400 });

  const selfie = fileOf(form, "selfie", IMAGE, "Selfie", true);
  if (selfie.error) return NextResponse.json({ error: selfie.error }, { status: 400 });
  // Passenger: NID card photo once, on her first open (staff check she is a woman).
  const passengerNid = rider ? { file: null } : fileOf(form, "nidFront", DOC, "NID card-এর ছবি", true);
  if (passengerNid.error) return NextResponse.json({ error: passengerNid.error }, { status: 400 });

  const nid = text(form, "nid", 17).replace(/\D/g, "");
  const emergencyName = text(form, "emergencyName", 80);
  const emergencyPhone = text(form, "emergencyPhone", 20);
  const licenceNo = text(form, "licenseNo", 40);
  const bikeBrand = text(form, "bikeBrand", 40);
  const bikeModel = text(form, "bikeModel", 60);
  const bikePlate = text(form, "bikePlate", 30).toUpperCase();
  const chassis = text(form, "bikeChassis", 40).replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
  let nidFront: File | null = null, nidBack: File | null = null, licence: File | null = null, papers: File | null = null;
  if (rider) {
    if (nid && !/^\d{10,17}$/.test(nid)) return NextResponse.json({ error: "সঠিক NID নম্বর দিন (১০–১৭ সংখ্যা)।" }, { status: 400 });
    if (!emergencyName || !/^(\+?88)?01[3-9]\d{8}$/.test(emergencyPhone)) return NextResponse.json({ error: "জরুরি যোগাযোগের নাম ও সঠিক মোবাইল নম্বর দিন।" }, { status: 400 });
    if (!bikeBrand || !bikeModel) return NextResponse.json({ error: "বাইকের ব্র্যান্ড ও মডেল দিন।" }, { status: 400 });
    if (chassis && !/^[A-Z0-9-]{6,25}$/.test(chassis)) return NextResponse.json({ error: "সঠিক chassis নম্বর দিন (৬–২৫ অক্ষর বা সংখ্যা)।" }, { status: 400 });
    const files = [
      fileOf(form, "nidFront", DOC, "NID-এর সামনের ছবি", true),
      fileOf(form, "nidBack", DOC, "NID-এর পেছনের ছবি", false),
      fileOf(form, "licenseFile", DOC, "লাইসেন্সের ছবি", true),
      fileOf(form, "bikePapers", DOC, "বাইকের কাগজ", true),
    ];
    const bad = files.find((f) => f.error);
    if (bad) return NextResponse.json({ error: bad.error }, { status: 400 });
    [nidFront, nidBack, licence, papers] = files.map((f) => f.file);
  }

  // Is this mobile already someone's? A lookup error is never treated as "not found".
  const found = await findMemberId(admin, phone);
  if (found.error) return NextResponse.json({ error: "এখন জমা নেওয়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।", retry: true }, { status: 503 });
  const conflictOwner = found.userId;
  // One mobile number = one account. She is signed in, not shown an error.
  if (conflictOwner) {
    const opened = await openMemberByPhone(admin, conflictOwner);
    if (opened.staff) return NextResponse.json({ error: opened.error, exists: true, staff: true }, { status: 403 });
    if (opened.error) return NextResponse.json({ error: opened.error, exists: true, signedIn: false, retry: true }, { status: 500 });
    return NextResponse.json({ ok: true, exists: true, signedIn: true });
  }

  let conflictNote: string | null = null;
  if (conflictOwner) {
    const { data: ownerProfile } = await admin.from("profiles").select("full_name").eq("id", conflictOwner).maybeSingle();
    conflictNote = `Phone conflict: ${phone} already belongs to account ${conflictOwner}${ownerProfile?.full_name ? ` (${String(ownerProfile.full_name).slice(0, 60)})` : ""}. Check it is the same woman before approving.`;
  }

  const email = conflictOwner ? `review-${crypto.randomUUID()}@review.sherides.online` : phoneAuthEmail(phone);
  // A review-only record carries no phone in its metadata, so it cannot take over or duplicate the number.
  const meta: Record<string, string> = conflictOwner ? { full_name: name, claimed_phone: phone, phone_conflict_with: conflictOwner } : { full_name: name, username: phone, phone };
  const made = await createMember(admin, email, meta, !rider);
  if (made.error || !made.id) {
    const raced = /already|registered|duplicate|exists/i.test(made.error ?? "");
    if (raced) {
      const again = await findMemberId(admin, phone);
      if (again.userId) {
        const opened = await openMemberByPhone(admin, again.userId);
        if (!opened.error) return NextResponse.json({ ok: true, exists: true, signedIn: true });
      }
    }
    return NextResponse.json({ error: raced ? "এই নম্বর দিয়ে একটু আগেই জমা হয়েছে। আবার চেষ্টা করুন।" : "জমা দেওয়া যায়নি। আবার চেষ্টা করুন।", retry: true }, { status: raced ? 409 : 500 });
  }
  const uid = made.id;
  const uploaded: string[] = [];
  const put = async (slot: string, file: File | null) => {
    if (!file) return null;
    const path = `${uid}/go/${slot}-${crypto.randomUUID()}.${extOf(file.type)}`;
    const { error } = await admin.storage.from("verifications").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new Error("upload");
    uploaded.push(path);
    return path;
  };
  try {
    const selfiePath = await put(rider ? "selfie" : "passenger-selfie", selfie.file);
    if (rider) {
      const row = {
        user_id: uid, role: "rider", status: "pending", full_name: name, nid_number: nid || null,
        emergency_contact_name: emergencyName, emergency_contact_phone: emergencyPhone,
        nid_front_path: await put("nid-front", nidFront), nid_back_path: await put("nid-back", nidBack), selfie_path: selfiePath,
        license_number: licenceNo || null, license_path: await put("licence", licence),
        bike_brand: bikeBrand, bike_model: bikeModel, bike_plate: bikePlate || null, bike_chassis: chassis || null, bike_papers_path: await put("bike-papers", papers),
        declared_female: true, admin_notes: conflictNote,
      };
      const { error } = await admin.from("go_applications").insert(row);
      if (error) throw new Error("save");
      await notifyStaffOfSignup(admin, { userId: uid, name, kind: "partner" }).catch(() => undefined);
    } else {
      const nidPath = await put("passenger-nid", passengerNid.file);
      const { error } = await admin.auth.admin.updateUserById(uid, { user_metadata: { ...meta, selfie_path: selfiePath, nid_front_path: nidPath } });
      if (error) throw new Error("save");
      await notifyStaffOfSignup(admin, { userId: uid, name, kind: "passenger" }).catch(() => undefined);
    }
  } catch {
    // Nothing half-made is left behind: only this request's own new record and files are removed.
    if (uploaded.length) await admin.storage.from("verifications").remove(uploaded);
    await admin.auth.admin.deleteUser(uid);
    return NextResponse.json({ error: "জমা দেওয়া যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।", retry: true }, { status: 500 });
  }

  const failed = await openSession(admin, email);
  if (failed) return NextResponse.json({ ok: true, kind, reviewed: Boolean(conflictOwner), signedIn: false });
  return NextResponse.json({ ok: true, kind, reviewed: Boolean(conflictOwner), signedIn: true });
}
