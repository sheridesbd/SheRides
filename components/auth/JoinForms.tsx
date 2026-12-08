"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { enterWithPhone } from "@/components/auth/MemberAccess";
import { bikeBrandNames, bikeBrands, type BikeBrand } from "@/lib/bikes";
import { normalizeChassis } from "@/lib/go-application";
import { prepareUpload, UploadRuleError } from "@/lib/image-policy";
import { localBdPhone, memberPhoneError, normalizeBdPhone } from "@/lib/phone";

const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-base text-[#2f2347]";

function PickFile({ label, hint, file, onPick, selfie, optional }: { label: string; hint: string; file: File | null; onPick: (f: File | null) => void; selfie?: boolean; optional?: boolean }) {
  const [note, setNote] = useState<string | null>(null);
  async function pick(raw: File | null) {
    setNote(null);
    if (!raw) return onPick(null);
    try {
      onPick(await prepareUpload(raw, "document"));
    } catch (err) {
      setNote(err instanceof UploadRuleError ? err.message : "ছবিটি নেওয়া যায়নি। আবার চেষ্টা করুন।");
      onPick(null);
    }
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

type Result = { ok?: boolean; error?: string; retry?: boolean; exists?: boolean; signedIn?: boolean };

function startingPhone(given: string) {
  const canonical = normalizeBdPhone(given);
  return canonical ? localBdPhone(canonical) : given;
}

function Label({ id, bn, en }: { id: string; bn: string; en: string }) {
  return (
    <label htmlFor={id} className="text-sm font-semibold text-[#2f2347]">
      {bn} <span className="font-medium text-[#5e5276]">/ {en}</span>
    </label>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="text-sm text-[#5e5276]">{children}</p>;
}

function FieldError({ id, text }: { id: string; text?: string }) {
  if (!text) return null;
  return <p id={id} role="alert" className="text-sm text-error">{text}</p>;
}

function AccountFound({ phone, message }: { phone: string; message: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function open() {
    setBusy(true);
    setError(null);
    const out = await enterWithPhone(phone);
    if (out.signedIn) {
      window.location.replace("/");
      return;
    }
    setBusy(false);
    setError(out.error ?? "আবার চেষ্টা করুন। / Please try again.");
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-[#e3faf6] p-3">
      <p role="status" className="text-sm text-[#0a3f3a]">{message}</p>
      <button type="button" disabled={busy} onClick={() => void open()} className="public-action public-mint w-full disabled:opacity-60">
        {busy ? "খুলছে…" : "নম্বর দিয়ে ঢুকুন / Open with this number"}
      </button>
      {error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
    </div>
  );
}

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

/** Take a Ride: name first, then one selfie. She waits for admin approval. */
export function PassengerJoin({ phone: givenPhone = "", onChangeNumber }: { phone?: string; onChangeNumber?: () => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState(() => startingPhone(givenPhone));
  const [selfie, setSelfie] = useState<File | null>(null);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [known, setKnown] = useState(false);
  const [invalid, setInvalid] = useState<{ name?: string; phone?: string; selfie?: string; declared?: string }>({});
  const lockedPhone = Boolean(givenPhone) && !memberPhoneError(givenPhone);

  function identityErrors() {
    return {
      name: name.trim().length < 2 ? "নাম অন্তত ২ অক্ষরের হতে হবে। / Name needs at least 2 characters." : undefined,
      phone: memberPhoneError(phone) ?? undefined,
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (step === 1) {
      const next = identityErrors();
      setInvalid(next);
      if (next.name || next.phone) return;
      setStep(2);
      return;
    }
    const next = {
      ...identityErrors(),
      selfie: selfie ? undefined : "একটা selfie তুলুন। / Take a selfie.",
      declared: declared ? undefined : "ঘোষণাটি টিক দিন। / Tick the declaration.",
    };
    setInvalid(next);
    if (next.name || next.phone || next.selfie || next.declared) return;
    setBusy(true);
    const form = new FormData();
    form.set("kind", "passenger");
    form.set("name", name);
    form.set("phone", phone);
    form.set("declared", "1");
    form.set("selfie", selfie!);
    const out = await send(form);
    if (out.signedIn) {
      window.location.replace("/");
      return;
    }
    if (!out.ok) {
      setBusy(false);
      setKnown(Boolean(out.exists));
      return setError(out.error ?? "আবার চেষ্টা করুন। / Please try again.");
    }
    window.location.replace("/?flow=ride&submitted=passenger");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <h1 className="text-2xl font-bold">Take a Ride</h1>
      <p className="text-xs font-semibold text-[#7044f5]">ধাপ {step} / ২ · Step {step} of 2</p>
      {step === 1 ? (
        <>
          <Hint>প্রথমে নাম দিন। মোবাইল নম্বর ভরা আছে। / Start with your name. Your mobile number is already filled in.</Hint>
          <div className="flex flex-col gap-1">
            <Label id="ride-name" bn="আপনার নাম" en="Your name" />
            <input id="ride-name" className={field} value={name} onChange={(e) => { setName(e.target.value); setInvalid((s) => ({ ...s, name: undefined })); }} maxLength={80} autoComplete="name" autoFocus placeholder="যেমন: রুমা আক্তার" aria-label="Your name" aria-invalid={Boolean(invalid.name)} aria-describedby={invalid.name ? "ride-name-error" : undefined} />
            <FieldError id="ride-name-error" text={invalid.name} />
          </div>
          <div className="flex flex-col gap-1">
            <Label id="ride-phone" bn="মোবাইল নম্বর" en="Mobile number" />
            <input id="ride-phone" className={field} value={phone} onChange={(e) => { setPhone(e.target.value); setInvalid((s) => ({ ...s, phone: undefined })); }} readOnly={lockedPhone} inputMode="tel" autoComplete="tel" autoCapitalize="none" placeholder="01XXXXXXXXX" aria-label="Mobile number" aria-invalid={Boolean(invalid.phone)} aria-describedby={invalid.phone ? "ride-phone-error" : undefined} />
            <FieldError id="ride-phone-error" text={invalid.phone} />
          </div>
          <button type="button" className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-[#7044f5]" onClick={() => onChangeNumber?.()}>অন্য নম্বর দিন / Use a different number</button>
          <button type="submit" className="public-action public-mint w-full">পরের ধাপ / Next</button>
        </>
      ) : (
        <>
          <Hint>SheRides শুধু মেয়েদের জন্য। একটা selfie দিন। অ্যাডমিন দেখে অনুমোদন দিলে ride book করতে পারবেন। / SheRides is for women. Add one selfie. After admin approval you can book a ride.</Hint>
          <PickFile label="Selfie" hint="শুধু অ্যাডমিন দেখবে, আপনি নারী কিনা নিশ্চিত হতে। / Only admin sees this, to confirm you are a woman." file={selfie} onPick={(file) => { setSelfie(file); setInvalid((s) => ({ ...s, selfie: undefined })); }} selfie />
          <FieldError id="ride-selfie-error" text={invalid.selfie} />
          <label className="flex items-start gap-2 text-sm text-[#2f2347]">
            <input type="checkbox" checked={declared} onChange={(e) => { setDeclared(e.target.checked); setInvalid((s) => ({ ...s, declared: undefined })); }} className="mt-1 h-5 w-5 accent-[#6c5ce7]" />
            <span>আমি একজন নারী এবং এই ছবি আমারই। মিথ্যা তথ্য দিলে আমার account বন্ধ হতে পারে। / I am a woman and this photo is of me. False information can close my account.</span>
          </label>
          <FieldError id="ride-declared-error" text={invalid.declared} />
          {known ? <AccountFound phone={phone} message={error ?? "এই নম্বরে account আছে। সেটাই খুলে দেওয়া হচ্ছে। / This number already has an account. Opening it."} /> : error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
          <button type="button" className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-[#7044f5]" onClick={() => { setStep(1); setError(null); }}>আগের ধাপ / Previous step</button>
          <button type="submit" disabled={busy} className="public-action public-mint w-full disabled:opacity-60">{busy ? "জমা হচ্ছে…" : "আবেদন জমা দিন / Submit application"}</button>
        </>
      )}
    </form>
  );
}

/** Become a Partner: name first, then the same rider documents, one step at a time. */
export function RiderJoin({ phone: givenPhone = "", onChangeNumber }: { phone?: string; onChangeNumber?: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [v, setV] = useState({ name: "", phone: startingPhone(givenPhone), nid: "", emergencyName: "", emergencyPhone: "", licenseNo: "", bikeBrand: "", bikeModel: "", bikePlate: "", bikeChassis: "" });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => {
    setV((s) => ({ ...s, [k]: e.target.value }));
    setInvalid((s) => ({ ...s, [k]: undefined }));
  };
  const [selfie, setSelfie] = useState<File | null>(null);
  const [nidFront, setNidFront] = useState<File | null>(null);
  const [nidBack, setNidBack] = useState<File | null>(null);
  const [licenseFile, setLicenseFile] = useState<File | null>(null);
  const [bikePapers, setBikePapers] = useState<File | null>(null);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [known, setKnown] = useState(false);
  const [invalid, setInvalid] = useState<Record<string, string | undefined>>({});
  const lockedPhone = Boolean(givenPhone) && !memberPhoneError(givenPhone);

  function stepErrors(which: 1 | 2 | 3) {
    const errors: Record<string, string | undefined> = {};
    if (which === 1) {
      if (v.name.trim().length < 2) errors.name = "পুরো নাম দিন (NID অনুযায়ী)। / Enter your full name (as on your NID).";
      const phoneErr = memberPhoneError(v.phone);
      if (phoneErr) errors.phone = phoneErr;
    }
    if (which === 2) {
      if (!selfie) errors.selfie = "একটা selfie তুলুন। / Take a selfie.";
      if (!/^\d{10,17}$/.test(v.nid)) errors.nid = "সঠিক NID নম্বর দিন (১০–১৭ সংখ্যা)। / Enter a valid NID number (10–17 digits).";
      if (!nidFront) errors.nidFront = "NID-এর সামনের ছবি দিন। / Add a photo of the front of your NID.";
      if (!v.emergencyName.trim()) errors.emergencyName = "জরুরি যোগাযোগের নাম দিন। / Enter an emergency contact name.";
      if (!/^(\+?88)?01[3-9]\d{8}$/.test(v.emergencyPhone.trim())) {
        errors.emergencyPhone = "জরুরি যোগাযোগের সঠিক মোবাইল নম্বর দিন। / Enter a valid emergency mobile number.";
      }
    }
    if (which === 3) {
      if (!v.licenseNo.trim()) errors.licenseNo = "লাইসেন্স নম্বর দিন। / Enter the licence number.";
      if (!licenseFile) errors.licenseFile = "লাইসেন্সের ছবি দিন। / Add a photo of the licence.";
      if (!v.bikeBrand.trim()) errors.bikeBrand = "বাইকের ব্র্যান্ড দিন। / Enter the bike brand.";
      if (!v.bikeModel.trim()) errors.bikeModel = "বাইকের মডেল দিন। / Enter the bike model.";
      if (!v.bikePlate.trim()) errors.bikePlate = "নম্বর প্লেট দিন। / Enter the number plate.";
      if (!/^[A-Z0-9-]{6,25}$/.test(v.bikeChassis)) errors.bikeChassis = "সঠিক chassis নম্বর দিন (৬–২৫ অক্ষর বা সংখ্যা)। / Enter a valid chassis number (6–25 letters or digits).";
      if (!bikePapers) errors.bikePapers = "বাইকের কাগজের ছবি দিন। / Add a photo of the bike papers.";
      if (!declared) errors.declared = "ঘোষণাটি টিক দিন। / Tick the declaration.";
    }
    return errors;
  }

  function go(which: 1 | 2 | 3) {
    const errors = stepErrors(step);
    setInvalid(errors);
    if (Object.values(errors).some(Boolean)) return;
    setError(null);
    setStep(which);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step < 3) return go((step + 1) as 2 | 3);
    const errors = stepErrors(3);
    setInvalid(errors);
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    setError(null);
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
    if (out.signedIn) {
      window.location.replace("/");
      return;
    }
    if (!out.ok) {
      setBusy(false);
      setKnown(Boolean(out.exists));
      return setError(out.error ?? "আবার চেষ্টা করুন। / Please try again.");
    }
    window.location.replace("/?flow=partner&submitted=rider");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">Become a Partner</h1>
        <p className="text-xs font-semibold text-[#7044f5]">ধাপ {step} / ৩ · Step {step} of 3</p>
        <Hint>অ্যাডমিন হাতে দেখে অনুমোদন দেবেন। ডকুমেন্ট শুধু অ্যাডমিন দেখতে পাবে। / Admin reviews this by hand. Only admin can see the documents.</Hint>
      </div>
      {step === 1 && (
        <Group title="১. আপনার নাম / Your name">
          <div className="flex flex-col gap-1">
            <Label id="partner-name" bn="পুরো নাম" en="Full name" />
            <input id="partner-name" className={field} value={v.name} onChange={set("name")} maxLength={80} autoComplete="name" autoFocus placeholder="NID অনুযায়ী" aria-label="Full name" aria-invalid={Boolean(invalid.name)} />
            <FieldError id="partner-name-error" text={invalid.name} />
          </div>
          <div className="flex flex-col gap-1">
            <Label id="partner-phone" bn="মোবাইল নম্বর" en="Mobile number" />
            <input id="partner-phone" className={field} value={v.phone} onChange={set("phone")} readOnly={lockedPhone} inputMode="tel" autoComplete="tel" autoCapitalize="none" placeholder="01XXXXXXXXX" aria-label="Mobile number" aria-invalid={Boolean(invalid.phone)} />
            <FieldError id="partner-phone-error" text={invalid.phone} />
          </div>
          <button type="button" className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-[#7044f5]" onClick={() => onChangeNumber?.()}>অন্য নম্বর দিন / Use a different number</button>
        </Group>
      )}
      {step === 2 && (
        <>
          <Group title="২. পরিচয় / Identity">
            <PickFile label="Selfie" hint="মুখ পরিষ্কার দেখা যায় এমন ছবি। / A photo where your face is clear." file={selfie} onPick={(file) => { setSelfie(file); setInvalid((s) => ({ ...s, selfie: undefined })); }} selfie />
            <FieldError id="partner-selfie-error" text={invalid.selfie} />
            <div className="flex flex-col gap-1">
              <Label id="partner-nid" bn="NID নম্বর" en="NID number" />
              <input id="partner-nid" className={field} value={v.nid} onChange={(e) => { setV((s) => ({ ...s, nid: e.target.value.replace(/\D/g, "").slice(0, 17) })); setInvalid((s) => ({ ...s, nid: undefined })); }} inputMode="numeric" placeholder="১০–১৭ সংখ্যা" aria-label="NID number" aria-invalid={Boolean(invalid.nid)} />
              <FieldError id="partner-nid-error" text={invalid.nid} />
            </div>
            <PickFile label="NID-এর সামনের ছবি" hint="চার কোণা পরিষ্কার দেখা যায় এমন ছবি। / All four corners visible." file={nidFront} onPick={(file) => { setNidFront(file); setInvalid((s) => ({ ...s, nidFront: undefined })); }} />
            <FieldError id="partner-nid-front-error" text={invalid.nidFront} />
            <PickFile label="NID-এর পেছনের ছবি" hint="কার্ডের উল্টো পিঠ। / The back of the card." file={nidBack} onPick={setNidBack} optional />
          </Group>
          <Group title="৩. জরুরি যোগাযোগ / Emergency contact">
            <div className="flex flex-col gap-1">
              <Label id="partner-emergency-name" bn="নাম" en="Name" />
              <input id="partner-emergency-name" className={field} value={v.emergencyName} onChange={set("emergencyName")} maxLength={80} placeholder="যেমন মা, বোন" aria-label="Emergency contact name" aria-invalid={Boolean(invalid.emergencyName)} />
              <FieldError id="partner-emergency-name-error" text={invalid.emergencyName} />
            </div>
            <div className="flex flex-col gap-1">
              <Label id="partner-emergency-phone" bn="মোবাইল নম্বর" en="Mobile number" />
              <input id="partner-emergency-phone" className={field} value={v.emergencyPhone} onChange={(e) => { setV((s) => ({ ...s, emergencyPhone: e.target.value.replace(/[\s-]/g, "").slice(0, 14) })); setInvalid((s) => ({ ...s, emergencyPhone: undefined })); }} inputMode="tel" autoComplete="tel" autoCapitalize="none" placeholder="01XXXXXXXXX" aria-label="Emergency contact mobile" aria-invalid={Boolean(invalid.emergencyPhone)} />
              <FieldError id="partner-emergency-phone-error" text={invalid.emergencyPhone} />
            </div>
          </Group>
        </>
      )}
      {step === 3 && (
        <Group title="৪. লাইসেন্স ও বাইক / Licence and bike">
          <div className="flex flex-col gap-1">
            <Label id="partner-licence" bn="ড্রাইভিং লাইসেন্স নম্বর" en="Driving licence number" />
            <input id="partner-licence" className={field} value={v.licenseNo} onChange={set("licenseNo")} maxLength={40} aria-label="Licence number" aria-invalid={Boolean(invalid.licenseNo)} />
            <FieldError id="partner-licence-error" text={invalid.licenseNo} />
          </div>
          <PickFile label="লাইসেন্সের ছবি" hint="ছবি বা PDF। / Photo or PDF." file={licenseFile} onPick={(file) => { setLicenseFile(file); setInvalid((s) => ({ ...s, licenseFile: undefined })); }} />
          <FieldError id="partner-licence-file-error" text={invalid.licenseFile} />
          <div className="flex flex-col gap-1">
            <Label id="partner-brand" bn="বাইকের ব্র্যান্ড" en="Bike brand" />
            <input id="partner-brand" className={field} value={v.bikeBrand} onChange={set("bikeBrand")} maxLength={40} list="join-bike-brands" autoComplete="off" placeholder="যেমন Yamaha, Honda" aria-label="Bike brand" aria-invalid={Boolean(invalid.bikeBrand)} />
            <FieldError id="partner-brand-error" text={invalid.bikeBrand} />
          </div>
          <datalist id="join-bike-brands">{bikeBrandNames.map((n) => <option key={n} value={n} />)}</datalist>
          <div className="flex flex-col gap-1">
            <Label id="partner-model" bn="মডেল" en="Model" />
            <input id="partner-model" className={field} value={v.bikeModel} onChange={set("bikeModel")} maxLength={60} list="join-bike-models" autoComplete="off" placeholder="যেমন Fascino, Ray ZR" aria-label="Bike model" aria-invalid={Boolean(invalid.bikeModel)} />
            <FieldError id="partner-model-error" text={invalid.bikeModel} />
          </div>
          <datalist id="join-bike-models">{(bikeBrands[v.bikeBrand as BikeBrand] ?? []).map((n) => <option key={n} value={n} />)}</datalist>
          <div className="flex flex-col gap-1">
            <Label id="partner-plate" bn="নম্বর প্লেট" en="Number plate" />
            <input id="partner-plate" className={field} value={v.bikePlate} onChange={set("bikePlate")} maxLength={30} aria-label="Number plate" aria-invalid={Boolean(invalid.bikePlate)} />
            <FieldError id="partner-plate-error" text={invalid.bikePlate} />
          </div>
          <div className="flex flex-col gap-1">
            <Label id="partner-chassis" bn="Chassis নম্বর" en="Chassis number" />
            <input id="partner-chassis" className={`${field} font-mono tracking-wider`} value={v.bikeChassis} onChange={(e) => { setV((s) => ({ ...s, bikeChassis: normalizeChassis(e.target.value).slice(0, 25) })); setInvalid((s) => ({ ...s, bikeChassis: undefined })); }} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="রেজিস্ট্রেশনের কাগজ থেকে" aria-label="Chassis number" aria-invalid={Boolean(invalid.bikeChassis)} />
            <FieldError id="partner-chassis-error" text={invalid.bikeChassis} />
          </div>
          <PickFile label="বাইকের কাগজ" hint="রেজিস্ট্রেশন ও ট্যাক্স টোকেন (ছবি বা PDF)। / Registration and tax token (photo or PDF)." file={bikePapers} onPick={(file) => { setBikePapers(file); setInvalid((s) => ({ ...s, bikePapers: undefined })); }} />
          <FieldError id="partner-papers-error" text={invalid.bikePapers} />
          <label className="flex items-start gap-2 text-sm text-[#2f2347]">
            <input type="checkbox" checked={declared} onChange={(e) => { setDeclared(e.target.checked); setInvalid((s) => ({ ...s, declared: undefined })); }} className="mt-1 h-5 w-5 accent-[#6c5ce7]" />
            <span>আমি একজন নারী এবং এই ডকুমেন্ট আমারই। মিথ্যা আবেদন বা অন্য কাউকে আমার account ব্যবহার করতে দিলে স্থায়ী নিষেধাজ্ঞা হতে পারে। / I am a woman and these documents are mine. A false application, or letting someone else use my account, can lead to a permanent ban.</span>
          </label>
          <FieldError id="partner-declared-error" text={invalid.declared} />
          {known ? <AccountFound phone={v.phone} message={error ?? "এই নম্বরে account আছে। সেটাই খুলে দেওয়া হচ্ছে। / This number already has an account. Opening it."} /> : error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
        </Group>
      )}
      <div className="flex flex-col gap-3">
        {step > 1 ? <button type="button" className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-[#7044f5]" onClick={() => { setStep((step - 1) as 1 | 2); setError(null); }}>আগের ধাপ / Previous step</button> : null}
        <button type="submit" disabled={busy} className="public-action public-mint w-full disabled:opacity-60">
          {busy ? "জমা হচ্ছে…" : step < 3 ? "পরের ধাপ / Next" : "আবেদন জমা দিন / Submit application"}
        </button>
      </div>
    </form>
  );
}
