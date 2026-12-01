"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { CameraCapture } from "@/components/ui/CameraCapture";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { prepareUpload, UploadRuleError } from "@/lib/image-policy";
import { PandaStandaloneFrame } from "@/components/brand/PandaStandaloneFrame";
import { BackLink } from "@/components/ui/BackLink";
import { Logo } from "@/components/ui/Logo";


export default function VerificationPage() {
  const router = useRouter();
  const [nid, setNid] = useState("");
  const [license, setLicense] = useState("");
  const [chassis, setChassis] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!/^\d{10,17}$/.test(nid.trim())) {
      setError("NID must contain 10 to 17 digits.");
      return;
    }
    if (!license.trim() && !chassis.trim()) {
      setError("Add either a driving licence number or a bike chassis number.");
      return;
    }
    if (!file) {
      setError("Upload a driving licence, registration paper, or NID document image/PDF.");
      return;
    }
    let doc: File;
    try {
      doc = await prepareUpload(file, "document");
    } catch (err) {
      setError(err instanceof UploadRuleError ? err.message : "Could not read this file. Please try another photo.");
      return;
    }

    const supabase = createClient();
    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }

    setBusy(true);
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setBusy(false);
      router.replace("/login?next=/verification");
      return;
    }

    const { data: previous } = await supabase
      .from("verifications")
      .select("id,status")
      .eq("user_id", authData.user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (previous?.status === "pending") {
      setBusy(false);
      router.replace("/go");
      return;
    }
    if (previous?.status === "approved") {
      setBusy(false);
      router.replace("/go");
      return;
    }

    const ext = doc.type === "application/pdf" ? "pdf" : "jpg";
    const path = `${authData.user.id}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage.from("verifications").upload(path, doc, {
      contentType: doc.type,
      upsert: false,
    });
    if (uploadError) {
      setBusy(false);
      setError(uploadError.message);
      return;
    }

    const payload = {
      user_id: authData.user.id,
      document_type: "identity_review",
      document_url: path,
      status: "pending",
      nid_number: nid.trim(),
      driving_license_number: license.trim() || null,
      chassis_number: chassis.trim() || null,
      reviewed_at: null,
      reviewed_by: null,
      notes: null,
    };

    const result = previous?.status === "rejected"
      ? await supabase.from("verifications").update(payload).eq("id", previous.id)
      : await supabase.from("verifications").insert(payload);

    if (result.error) {
      await supabase.storage.from("verifications").remove([path]);
      setBusy(false);
      setError(result.error.message);
      return;
    }

    setBusy(false);
    router.replace("/go");
    router.refresh();
  }

  return (
    <PandaStandaloneFrame>
      <section className="w-full bg-surface-container-lowest rounded-xl shadow-premium p-8">
        <BackLink href="/login" label="Back to sign in" className="mb-4" />
        <Link href="/" className="inline-block mb-6" aria-label="SheRides home">
          <Logo variant="lockup" height={140} priority />
        </Link>
        <p className="font-label-lg text-accent-magenta mb-2">RIDER VERIFICATION</p>
        <h1 className="font-headline-xl text-headline-xl mb-2">Complete your registration</h1>
        <p className="font-body-sm text-secondary mb-6">NID is required. Also provide either your driving licence number or bike chassis number. Your documents stay in a private verification bucket.</p>
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <input required inputMode="numeric" pattern="[0-9]{10,17}" maxLength={17} value={nid} onChange={(e) => setNid(e.target.value.replace(/\D/g, ""))} placeholder="NID number (10–17 digits)" className="w-full bg-soft-off-white border border-surface-border rounded-lg px-4 py-3" />
          <input maxLength={50} value={license} onChange={(e) => setLicense(e.target.value)} placeholder="Driving licence number (or use chassis below)" className="w-full bg-soft-off-white border border-surface-border rounded-lg px-4 py-3" />
          <input maxLength={50} value={chassis} onChange={(e) => setChassis(e.target.value)} placeholder="Bike chassis number (or use licence above)" className="w-full bg-soft-off-white border border-surface-border rounded-lg px-4 py-3" />
          <div className="rounded-lg border border-dashed border-surface-border bg-soft-off-white p-4 flex flex-col gap-3">
            <span className="font-label-lg block">Verification document</span>
            <span className="font-body-sm text-secondary block">Driving licence, registration paper, or NID. JPEG/PNG/WebP/PDF, max 10 MB.</span>
            {file && <span className="font-body-sm text-green-700 truncate">✓ {file.name}</span>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setCameraOpen(true)} className="flex-1 h-12 rounded-full bg-accent-magenta text-white font-label-lg">
                {file ? "Retake photo" : "Take photo"}
              </button>
              <button type="button" onClick={() => uploadRef.current?.click()} className="flex-1 h-12 rounded-full border border-surface-border bg-surface font-label-lg">
                Upload file
              </button>
            </div>
            <input
              ref={uploadRef}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                e.currentTarget.value = "";
              }}
            />
          </div>
          <CameraCapture
            open={cameraOpen}
            facing="environment"
            guide="card"
            title="Verification document"
            onCapture={setFile}
            onClose={() => setCameraOpen(false)}
            onFallbackUpload={() => {
              setCameraOpen(false);
              uploadRef.current?.click();
            }}
          />
          {error && <p className="text-error font-body-sm" role="alert">{error}</p>}
          <button type="submit" disabled={busy} className="h-[56px] bg-accent-magenta text-white font-label-lg rounded-full shadow-magenta disabled:opacity-60">
            {busy ? "Submitting securely..." : "Submit for Admin Approval"}
          </button>
        </form>
      </section>
    </PandaStandaloneFrame>
  );
}
