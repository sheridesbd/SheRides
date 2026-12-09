import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  applicationSavedPath,
  createSubmitLock,
  isValidChassis,
  normalizeChassis,
  runGoApplicationSubmit,
  validateGoApplication,
  type GoApplicationDraft,
  type GoApplicationPayload,
} from "./go-application";

const jpeg = new File([Uint8Array.from([1, 2, 3])], "synthetic.jpg", { type: "image/jpeg" });

function draft(overrides: Partial<GoApplicationDraft> = {}): GoApplicationDraft {
  return {
    role: "passenger",
    userId: "synthetic-user",
    fullName: "Test Rider",
    nid: "1234567890",
    emergencyName: "Sister",
    emergencyPhone: "01700000000",
    hasNidFront: true,
    hasNidBack: false,
    hasSelfie: true,
    licenseNo: "",
    hasLicenseFile: false,
    bikeBrand: "",
    bikeModel: "",
    bikePlate: "",
    bikeChassis: "",
    hasBikePapers: false,
    declared: true,
    ...overrides,
  };
}

test("required fields and consent block a save before any upload", () => {
  assert.equal(validateGoApplication(draft({ userId: null })), "Sign in to submit your application.");
  assert.match(validateGoApplication(draft({ fullName: "A" })) ?? "", /full name/);
  assert.match(validateGoApplication(draft({ nid: "12" })) ?? "", /10 to 17/);
  assert.equal(validateGoApplication(draft({ nid: "" })), null);
  assert.match(validateGoApplication(draft({ emergencyPhone: "123" })) ?? "", /mobile/);
  assert.match(validateGoApplication(draft({ hasSelfie: false })) ?? "", /selfie/);
  assert.match(validateGoApplication(draft({ declared: false })) ?? "", /declaration/);
  assert.match(
    validateGoApplication(draft({ role: "rider", licenseNo: "", hasLicenseFile: false })) ?? "",
    /licence/,
  );
});

test("a successful mock save is the only path that returns the confirmation route", async () => {
  const saved: GoApplicationPayload[] = [];
  const progress: string[] = [];
  const uploads: string[] = [];
  const result = await runGoApplicationSubmit({
    draft: draft(),
    files: { nidFront: jpeg, nidBack: null, selfie: jpeg, licenseFile: null, bikePapers: null },
    lock: createSubmitLock(),
    onProgress: (message) => progress.push(message),
    transport: {
      upload: async (slot) => {
        uploads.push(slot);
        return `synthetic-user/go/${slot}.jpg`;
      },
      save: async (payload) => {
        saved.push(payload);
      },
    },
  });

  assert.deepEqual(uploads, ["nid-front", "selfie"]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.p_declared_female, true);
  assert.equal(saved[0]?.p_nid_front_path, "synthetic-user/go/nid-front.jpg");
  assert.deepEqual(progress, ["Uploading NID…", "Uploading selfie…", "Sending for admin approval…"]);
  assert.deepEqual(result, { ok: true, href: applicationSavedPath("passenger") });
});

test("a failed mock save does not return a route, and a held lock blocks a second save", async () => {
  const lock = createSubmitLock();
  let saves = 0;
  const failed = await runGoApplicationSubmit({
    draft: draft({ role: "rider", licenseNo: "DH-1", hasLicenseFile: true, bikeBrand: "Yamaha", bikeModel: "Fascino", bikePlate: "HA-12-3456", bikeChassis: "ME1SE12AB34567", hasBikePapers: true }),
    files: { nidFront: jpeg, nidBack: null, selfie: jpeg, licenseFile: jpeg, bikePapers: jpeg },
    lock,
    onProgress: () => {},
    transport: {
      upload: async (slot) => `synthetic-user/go/${slot}.jpg`,
      save: async () => {
        saves += 1;
        throw new Error("network down");
      },
    },
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal("href" in failed, false);
    assert.equal(failed.duplicate, false);
    assert.match(failed.error ?? "", /network down/);
  }
  assert.equal(saves, 1);

  assert.equal(lock.tryBegin(), true);
  const blocked = await runGoApplicationSubmit({
    draft: draft(),
    files: { nidFront: jpeg, nidBack: null, selfie: jpeg, licenseFile: null, bikePapers: null },
    lock,
    onProgress: () => {},
    transport: {
      upload: async () => {
        throw new Error("should not upload");
      },
      save: async () => {
        saves += 1;
      },
    },
  });
  assert.deepEqual(blocked, { ok: false, duplicate: true, error: null });
  assert.equal(saves, 1);
});

test("rider applications need a brand and model, and an empty chassis is allowed", () => {
  const rider = { role: "rider" as const, licenseNo: "", hasLicenseFile: true, bikeBrand: "Yamaha", bikeModel: "Fascino", bikePlate: "", bikeChassis: "", hasBikePapers: true, declared: true, nid: "" };
  assert.equal(validateGoApplication(draft(rider)), null);
  assert.match(validateGoApplication(draft({ ...rider, bikeChassis: "12" })) ?? "", /Chassis/);
  assert.match(validateGoApplication(draft({ ...rider, bikeBrand: "" })) ?? "", /brand/);
  assert.match(validateGoApplication(draft({ ...rider, hasLicenseFile: false })) ?? "", /licence/);
  assert.equal(normalizeChassis(" me1-se12 ab34 "), "ME1-SE12AB34");
  assert.equal(isValidChassis("me1se12ab34567"), true);
});

test("optional id numbers stay out of the required checks and the columns stay", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261209043000_optional_rider_id_numbers.sql", import.meta.url), "utf8");
  assert.match(sql, /alter column nid_number drop not null/);
  assert.doesNotMatch(sql, /drop column/i);
  assert.match(sql, /chassis is not null and chassis !~/);
  const join = readFileSync(new URL("../app/api/join/route.ts", import.meta.url), "utf8");
  assert.match(join, /nid_number: nid \|\| null/);
  assert.match(join, /license_number: licenceNo \|\| null/);
  assert.match(join, /bike_plate: bikePlate \|\| null/);
  assert.match(join, /bike_chassis: chassis \|\| null/);
  const apply = readFileSync(new URL("../app/api/go/rider-apply/route.ts", import.meta.url), "utf8");
  assert.match(apply, /if \(nid && !/);
  assert.match(apply, /if \(chassis && !/);
  assert.doesNotMatch(apply, /Add licence number/);
  const admin = readFileSync(new URL("../components/admin/GoAdminBoard.tsx", import.meta.url), "utf8");
  assert.match(admin, /value \|\| "—"/);
});
