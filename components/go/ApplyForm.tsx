"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { CameraCapture } from "@/components/ui/CameraCapture";
import { Icon } from "@/components/ui/Icon";
import { useAuth } from "@/lib/auth-context";
import { createSubmitLock, runGoApplicationSubmit, validateGoApplication } from "@/lib/go-application";
import { bikeBrandNames, bikeBrands, type BikeBrand } from "@/lib/bikes";
import { uploadGoDocument, type GoRole } from "@/lib/go";
import { createClient } from "@/lib/supabase/client";

const field =
  "h-10 w-full rounded-lg border border-surface-border bg-soft-off-white px-3 text-sm focus:outline-none focus:border-accent-magenta focus:ring-2 focus:ring-accent-magenta/20";
const action =
  "inline-flex h-11 min-h-11 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-sm font-semibold";

function PhotoButtons({
  file,
  onPick,
  capture = "environment",
  label,
}: {
  file: File | null;
  onPick: (file: File | null) => void;
  capture?: "user" | "environment";
  label: string;
}) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const selfie = capture === "user";
  return (
    <>
      <div className="flex gap-2">
        <button type="button" onClick={() => setCameraOpen(true)} className={`${action} bg-accent-magenta text-white`}>
          <Icon name={selfie ? "photo_camera_front" : "photo_camera"} size={18} />
          {file ? "Retake" : "Take photo"}
        </button>
        <button type="button" onClick={() => uploadRef.current?.click()} className={`${action} border border-surface-border bg-surface`}>
          <Icon name="upload_file" size={18} />
          Upload
        </button>
      </div>
      <input
        ref={uploadRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        accept={selfie ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,application/pdf"}
        aria-label={label}
        onChange={(event) => {
          const selected = event.target.files?.[0];
          if (selected) onPick(selected);
          event.currentTarget.value = "";
        }}
      />
      <CameraCapture
        open={cameraOpen}
        facing={selfie ? "user" : "environment"}
        guide={selfie ? "face" : "card"}
        title={label}
        allowSwitch={!selfie}
        onCapture={onPick}
        onClose={() => setCameraOpen(false)}
        onFallbackUpload={() => {
          setCameraOpen(false);
          uploadRef.current?.click();
        }}
      />
    </>
  );
}

function FilePick({
  label,
  hint,
  file,
  onPick,
  capture,
  required = true,
}: {
  label: string;
  hint?: string;
  file: File | null;
  onPick: (file: File | null) => void;
  /** "user" = selfie (front camera or gallery), "environment" = document (back camera + upload) */
  capture?: "user" | "environment";
  required?: boolean;
}) {
  const selfie = capture === "user";

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed border-surface-border bg-soft-off-white p-2">
      <div className="flex items-center gap-2">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${file ? "bg-green-600 text-white" : "bg-accent-magenta/10 text-accent-magenta"}`}>
          <Icon name={file ? "check" : selfie ? "photo_camera_front" : "badge"} size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold leading-tight">
            {label} {required ? <span className="text-accent-magenta">*</span> : <span className="text-xs font-normal text-tertiary">optional</span>}
          </span>
          {file ? <span className="block truncate text-xs text-secondary">✓ {file.name}</span> : hint ? <span className="block text-xs text-secondary">{hint}</span> : null}
        </span>
      </div>
      <PhotoButtons file={file} onPick={onPick} capture={capture} label={label} />
    </div>
  );
}

function NidCard({
  front,
  back,
  onFront,
  onBack,
}: {
  front: File | null;
  back: File | null;
  onFront: (file: File | null) => void;
  onBack: (file: File | null) => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed border-surface-border bg-soft-off-white p-2">
      <span className="text-sm font-semibold leading-tight">NID card <span className="text-accent-magenta">*</span></span>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-secondary">Front {front ? <span className="font-normal">✓ {front.name}</span> : null}</span>
        <PhotoButtons file={front} onPick={onFront} label="NID card front" />
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-secondary">Back <span className="font-normal text-tertiary">optional</span> {back ? <span className="font-normal">✓ {back.name}</span> : null}</span>
        <PhotoButtons file={back} onPick={onBack} label="NID card back" />
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card-surface flex flex-col gap-2 !rounded-xl p-3">
      <h2 className="text-base font-bold leading-tight">{title}</h2>
      {children}
    </section>
  );
}

export function ApplyForm({ role }: { role: GoRole }) {
  const router = useRouter();
  const { user } = useAuth();

  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [emergencyName, setEmergencyName] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [nidFront, setNidFront] = useState<File | null>(null);
  const [nidBack, setNidBack] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [licenseFile, setLicenseFile] = useState<File | null>(null);
  const [bikeBrand, setBikeBrand] = useState("");
  const [bikeModel, setBikeModel] = useState("");
  const [bikePapers, setBikePapers] = useState<File | null>(null);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(createSubmitLock());

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const draft = {
      role,
      userId: user?.id ?? null,
      fullName,
      nid: "",
      emergencyName,
      emergencyPhone,
      hasNidFront: Boolean(nidFront),
      hasNidBack: Boolean(nidBack),
      hasSelfie: Boolean(selfie),
      licenseNo: "",
      hasLicenseFile: Boolean(licenseFile),
      bikeBrand,
      bikeModel,
      bikePlate: "",
      bikeChassis: "",
      hasBikePapers: Boolean(bikePapers),
      declared,
    };
    const problem = validateGoApplication(draft);
    if (problem) {
      setError(problem);
      return;
    }
    const supabase = createClient();
    if (!supabase) {
      setError("SheRides could not connect. Please try again.");
      return;
    }
    setBusy(true);
    const result = await runGoApplicationSubmit({
      draft,
      files: { nidFront, nidBack, selfie, licenseFile, bikePapers },
      lock: lockRef.current,
      onProgress: setProgress,
      transport: {
        upload: async (slot) => {
          if (!user) throw new Error("Sign in to submit your application.");
          const file =
            slot === "nid-front" ? nidFront
            : slot === "nid-back" ? nidBack
            : slot === "selfie" ? selfie
            : slot === "licence" ? licenseFile
            : bikePapers;
          const label =
            slot === "nid-front" ? "NID front"
            : slot === "nid-back" ? "NID back"
            : slot === "selfie" ? "Selfie"
            : slot === "licence" ? "Licence"
            : "Bike papers";
          if (!file) throw new Error(`${label} is missing.`);
          return uploadGoDocument(supabase, user.id, file, label);
        },
        save: async (payload) => {
          const { error: rpcError } = await supabase.rpc("go_submit_application", payload);
          if (!rpcError) return;
          // A new captain is not a member yet: the server saves her application with the same checks.
          if (/membership must be approved/i.test(rpcError.message ?? "")) {
            const res = await fetch("/api/go/rider-apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
            const out = (await res.json().catch(() => ({}))) as { error?: string };
            if (!res.ok) throw new Error(out.error ?? "Could not save your application.");
            return;
          }
          // Database not yet migrated for brand/chassis: save with the original fields so the
          // application is never lost; the brand is kept inside the model text.
          if (rpcError.code !== "PGRST202") throw rpcError;
          const { p_bike_brand, p_bike_chassis, ...legacy } = payload;
          void p_bike_chassis;
          const model = [p_bike_brand, legacy.p_bike_model].filter(Boolean).join(" ").slice(0, 60) || null;
          const { error: legacyError } = await supabase.rpc("go_submit_application", { ...legacy, p_bike_model: model });
          if (legacyError) throw legacyError;
        },
      },
    });
    if (result.ok) {
      setSaved(true);
      setProgress(null);
      router.replace(`/?flow=${role === "rider" ? "partner" : "ride"}&submitted=${role}`);
      router.refresh();
      return;
    }
    if (!result.duplicate) {
      setError(result.error ?? "Something went wrong. Please try again.");
      setProgress(null);
    }
    setBusy(false);
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-3 py-3 lg:px-0">

      <h1 className="text-2xl font-bold leading-tight">
        {role === "rider" ? "Become a SheRides rider" : "Get verified to book rides"}
      </h1>
      {role === "rider" && (
        <p className="mt-1 text-sm text-secondary">SheRides rides are only for women. An admin checks your face, name and NID.</p>
      )}

      <form id="go-apply-form" onSubmit={(event) => void submit(event)} className="mt-3 flex flex-col gap-2 pb-3">
        <Section title="Your identity">
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={80} placeholder="Full name (as on NID)" aria-label="Full name (as on NID)" className={field} />
          <FilePick label="Selfie" file={selfie} onPick={setSelfie} capture="user" />
          <NidCard front={nidFront} back={nidBack} onFront={setNidFront} onBack={setNidBack} />
        </Section>

        <Section title="Emergency contact">
          <input value={emergencyName} onChange={(e) => setEmergencyName(e.target.value)} maxLength={80} placeholder="Contact name" aria-label="Emergency contact name" className={field} />
          <input value={emergencyPhone} onChange={(e) => setEmergencyPhone(e.target.value)} inputMode="tel" placeholder="01XXXXXXXXX" aria-label="Emergency phone" className={field} />
        </Section>

        {role === "rider" && (
          <Section title="Licence">
            <FilePick label="Driving licence" file={licenseFile} onPick={setLicenseFile} />
            <p className="text-sm font-semibold">Bike details</p>
            <input value={bikeBrand} onChange={(e) => setBikeBrand(e.target.value)} maxLength={40} list="sr-bike-brands" autoComplete="off" placeholder="Brand" aria-label="Bike brand" className={field} />
            <datalist id="sr-bike-brands">
              {bikeBrandNames.map((name) => <option key={name} value={name} />)}
            </datalist>
            <input value={bikeModel} onChange={(e) => setBikeModel(e.target.value)} maxLength={60} list="sr-bike-models" autoComplete="off" placeholder="Model" aria-label="Bike model" className={field} />
            <datalist id="sr-bike-models">
              {(bikeBrands[bikeBrand as BikeBrand] ?? []).map((name) => <option key={name} value={name} />)}
            </datalist>
            <FilePick label="Bike papers" file={bikePapers} onPick={setBikePapers} />
          </Section>
        )}

        <label className="card-surface flex cursor-pointer items-center gap-2 !rounded-xl p-2.5">
          <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} className="h-5 w-5 accent-[#6c5ce7]" />
          <span className="text-sm">I confirm I am a woman.</span>
        </label>

        {error && (
          <p id="go-apply-error" className="text-center font-body-sm text-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || saved}
          aria-busy={busy}
          aria-describedby={error ? "go-apply-error" : undefined}
          className="inline-flex h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#241b4a] via-[#6c5ce7] to-[#16708a] text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7044f5] disabled:opacity-70"
        >
          <Icon name="verified_user" />
          {saved ? "Application saved" : busy ? progress ?? "Submitting…" : "Confirm and submit"}
        </button>
      </form>
    </div>
  );
}
