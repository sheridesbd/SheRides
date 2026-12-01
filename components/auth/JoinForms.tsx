"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { bikeBrandNames, bikeBrands, type BikeBrand } from "@/lib/bikes";
import { normalizeChassis } from "@/lib/go-application";

const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-[#2f2347]";

/** Phone photos are often 3–8 MB each; Vercel rejects a request above ~4.5 MB. Shrink images before upload. */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (!blob || blob.size < 1000 || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

function PickFile({ label, hint, file, onPick, selfie, optional }: { label: string; hint: string; file: File | null; onPick: (f: File | null) => void; selfie?: boolean; optional?: boolean }) {
  const [note, setNote] = useState<string | null>(null);
  async function pick(raw: File | null) {
    setNote(null);
    if (!raw) return onPick(null);
    if (raw.type === "application/pdf" && raw.size > 1.2 * 1024 * 1024) {
      setNote("PDF বড় (১ MB-এর বেশি)। ছবি তুলে দিন।");
      return onPick(null);
    }
    onPick(await shrinkImage(raw));
  }
  return (
    <label className="flex cursor-pointer flex-col gap-1 rounded-xl border-2 border-dashed border-[#c9b6ff] bg-[#f7f2ff] p-4 text-center">
      <span className="text-sm font-semibold text-[#7044f5]">
        {file ? `✓ ${label} নেওয়া হয়েছে (বদলাতে আবার tap করুন)` : `${selfie ? "📷" : "📄"} ${label}${optional ? " (ঐচ্ছিক)" : ""}`}
      </span>
      <span className="text-xs text-[#5e5276]">{hint}</span>
      {note ? <span className="text-xs font-semibold text-[#b3261e]">{note}</span> : null}
      <input
        type="file"
        accept={selfie ? "image/*" : "image/*,application/pdf"}
        {...(selfie ? { capture: "user" as const } : {})}
        className="sr-only"
        aria-label={label}
        onChange={(e) => void pick(e.target.files?.[0] ?? null)}
      />
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-base font-bold text-[#2f2347]">{title}</legend>
      {children}
    </fieldset>
  );
}

type Result = { ok?: boolean; error?: string; retry?: boolean };

async function send(form: FormData): Promise<Result> {
  try {
    const res = await fetch("/api/join", { method: "POST", body: form });
    if (res.status === 413) return { error: "ছবিগুলো বেশি বড়। ছবি আবার বেছে নিন, অথবা ছোট ছবি দিন।" };
    const out = (await res.json().catch(() => null)) as Result | null;
    if (!out) return { error: "সংযোগ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।", retry: true };
    return out;
  } catch {
    return { error: "সংযোগ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।", retry: true };
  }
}

/** Take a Ride: name, mobile, one selfie. Then she waits for admin approval. */
export function PassengerJoin() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [selfie, setSelfie] = useState<File | null>(null);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (name.trim().length < 2) return setError("আপনার নাম দিন।");
    if (!/^(\+?88)?01\d{9}$/.test(phone.replace(/[\s-]/g, ""))) return setError("সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।");
    if (!selfie) return setError("একটা selfie তুলুন।");
    if (!declared) return setError("ঘোষণাটি টিক দিন।");
    setBusy(true);
    const form = new FormData();
    form.set("kind", "passenger");
    form.set("name", name);
    form.set("phone", phone);
    form.set("declared", "1");
    form.set("selfie", selfie);
    const out = await send(form);
    if (!out.ok) {
      setBusy(false);
      return setError(out.error ?? "আবার চেষ্টা করুন।");
    }
    window.location.replace("/?flow=ride&submitted=passenger");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <h1 className="text-2xl font-bold">Take a Ride</h1>
      <p className="text-sm text-[#5e5276]">SheRides শুধু মেয়েদের জন্য। নাম, মোবাইল নম্বর আর একটা selfie দিন। অ্যাডমিন দেখে অনুমোদন দিলে ride book করতে পারবেন।</p>
      <input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" placeholder="আপনার নাম" aria-label="Your name" />
      <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="মোবাইল নম্বর (01XXXXXXXXX)" aria-label="Mobile number" />
      <PickFile label="Selfie" hint="শুধু অ্যাডমিন দেখবে, আপনি নারী কিনা নিশ্চিত হতে।" file={selfie} onPick={setSelfie} selfie />
      <label className="flex items-start gap-2 text-sm text-[#2f2347]">
        <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} className="mt-1 h-5 w-5 accent-[#6c5ce7]" />
        <span>আমি একজন নারী এবং এই ছবি আমারই। মিথ্যা তথ্য দিলে আমার account বন্ধ হতে পারে।</span>
      </label>
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <button type="submit" disabled={busy} className="public-action public-mint disabled:opacity-60">{busy ? "জমা হচ্ছে…" : "আবেদন জমা দিন"}</button>
    </form>
  );
}

/** Become a Partner: the whole rider application in one form. */
export function RiderJoin() {
  const [v, setV] = useState({ name: "", phone: "", nid: "", emergencyName: "", emergencyPhone: "", licenseNo: "", bikeBrand: "", bikeModel: "", bikePlate: "", bikeChassis: "" });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const [selfie, setSelfie] = useState<File | null>(null);
  const [nidFront, setNidFront] = useState<File | null>(null);
  const [nidBack, setNidBack] = useState<File | null>(null);
  const [licenseFile, setLicenseFile] = useState<File | null>(null);
  const [bikePapers, setBikePapers] = useState<File | null>(null);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const bad =
      v.name.trim().length < 2 ? "পুরো নাম দিন (NID অনুযায়ী)।"
      : !/^(\+?88)?01\d{9}$/.test(v.phone.replace(/[\s-]/g, "")) ? "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।"
      : !selfie ? "একটা selfie তুলুন।"
      : !/^\d{10,17}$/.test(v.nid) ? "সঠিক NID নম্বর দিন (১০–১৭ সংখ্যা)।"
      : !nidFront ? "NID-এর সামনের ছবি দিন।"
      : !v.emergencyName.trim() || !/^(\+?88)?01[3-9]\d{8}$/.test(v.emergencyPhone.trim()) ? "জরুরি যোগাযোগের নাম ও সঠিক মোবাইল নম্বর দিন।"
      : !v.licenseNo.trim() || !licenseFile ? "লাইসেন্স নম্বর ও লাইসেন্সের ছবি দিন।"
      : !v.bikeBrand.trim() || !v.bikeModel.trim() || !v.bikePlate.trim() ? "বাইকের ব্র্যান্ড, মডেল ও নম্বর প্লেট দিন।"
      : !/^[A-Z0-9-]{6,25}$/.test(v.bikeChassis) ? "সঠিক chassis নম্বর দিন (৬–২৫ অক্ষর বা সংখ্যা)।"
      : !bikePapers ? "বাইকের কাগজের ছবি দিন।"
      : !declared ? "ঘোষণাটি টিক দিন।"
      : null;
    if (bad) return setError(bad);
    setBusy(true);
    const form = new FormData();
    form.set("kind", "rider");
    form.set("declared", "1");
    for (const [k, val] of Object.entries(v)) form.set(k, val);
    form.set("selfie", selfie!);
    form.set("nidFront", nidFront!);
    if (nidBack) form.set("nidBack", nidBack);
    form.set("licenseFile", licenseFile!);
    form.set("bikePapers", bikePapers!);
    const out = await send(form);
    if (!out.ok) {
      setBusy(false);
      return setError(out.error ?? "আবার চেষ্টা করুন।");
    }
    window.location.replace("/?flow=partner&submitted=rider");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">Become a Partner</h1>
        <p className="text-sm text-[#5e5276]">সব তথ্য একবারেই দিন। অ্যাডমিন হাতে দেখে অনুমোদন দেবেন। আপনার ডকুমেন্ট শুধু অ্যাডমিন দেখতে পাবে।</p>
      </div>
      <Group title="১. আপনার পরিচয়">
        <input className={field} value={v.name} onChange={set("name")} maxLength={80} autoComplete="name" placeholder="পুরো নাম (NID অনুযায়ী)" aria-label="Full name" />
        <input className={field} value={v.phone} onChange={set("phone")} inputMode="tel" autoComplete="tel" placeholder="মোবাইল নম্বর (01XXXXXXXXX)" aria-label="Mobile number" />
        <PickFile label="Selfie" hint="মুখ পরিষ্কার দেখা যায় এমন ছবি।" file={selfie} onPick={setSelfie} selfie />
        <input className={field} value={v.nid} onChange={(e) => setV((s) => ({ ...s, nid: e.target.value.replace(/\D/g, "").slice(0, 17) }))} inputMode="numeric" placeholder="NID নম্বর" aria-label="NID number" />
        <PickFile label="NID-এর সামনের ছবি" hint="চার কোণা পরিষ্কার দেখা যায় এমন ছবি।" file={nidFront} onPick={setNidFront} />
        <PickFile label="NID-এর পেছনের ছবি" hint="কার্ডের উল্টো পিঠ।" file={nidBack} onPick={setNidBack} optional />
      </Group>
      <Group title="২. জরুরি যোগাযোগ">
        <input className={field} value={v.emergencyName} onChange={set("emergencyName")} maxLength={80} placeholder="নাম (যেমন মা, বোন)" aria-label="Emergency contact name" />
        <input className={field} value={v.emergencyPhone} onChange={set("emergencyPhone")} inputMode="tel" placeholder="মোবাইল নম্বর (01XXXXXXXXX)" aria-label="Emergency contact mobile" />
      </Group>
      <Group title="৩. লাইসেন্স ও বাইক">
        <input className={field} value={v.licenseNo} onChange={set("licenseNo")} maxLength={40} placeholder="ড্রাইভিং লাইসেন্স নম্বর" aria-label="Licence number" />
        <PickFile label="লাইসেন্সের ছবি" hint="ছবি বা PDF।" file={licenseFile} onPick={setLicenseFile} />
        <input className={field} value={v.bikeBrand} onChange={set("bikeBrand")} maxLength={40} list="join-bike-brands" autoComplete="off" placeholder="বাইকের ব্র্যান্ড (যেমন Yamaha, Honda)" aria-label="Bike brand" />
        <datalist id="join-bike-brands">{bikeBrandNames.map((n) => <option key={n} value={n} />)}</datalist>
        <input className={field} value={v.bikeModel} onChange={set("bikeModel")} maxLength={60} list="join-bike-models" autoComplete="off" placeholder="মডেল (যেমন Fascino, Ray ZR)" aria-label="Bike model" />
        <datalist id="join-bike-models">{(bikeBrands[v.bikeBrand as BikeBrand] ?? []).map((n) => <option key={n} value={n} />)}</datalist>
        <input className={field} value={v.bikePlate} onChange={set("bikePlate")} maxLength={30} placeholder="নম্বর প্লেট" aria-label="Number plate" />
        <input className={`${field} font-mono tracking-wider`} value={v.bikeChassis} onChange={(e) => setV((s) => ({ ...s, bikeChassis: normalizeChassis(e.target.value).slice(0, 25) }))} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="Chassis নম্বর (রেজিস্ট্রেশনের কাগজ থেকে)" aria-label="Chassis number" />
        <PickFile label="বাইকের কাগজ" hint="রেজিস্ট্রেশন ও ট্যাক্স টোকেন (ছবি বা PDF)।" file={bikePapers} onPick={setBikePapers} />
      </Group>
      <label className="flex items-start gap-2 text-sm text-[#2f2347]">
        <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} className="mt-1 h-5 w-5 accent-[#6c5ce7]" />
        <span>আমি একজন নারী এবং এই ডকুমেন্ট আমারই। মিথ্যা আবেদন বা অন্য কাউকে আমার account ব্যবহার করতে দিলে স্থায়ী নিষেধাজ্ঞা হতে পারে।</span>
      </label>
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <button type="submit" disabled={busy} className="public-action public-mint disabled:opacity-60">{busy ? "জমা হচ্ছে…" : "আবেদন জমা দিন"}</button>
    </form>
  );
}
