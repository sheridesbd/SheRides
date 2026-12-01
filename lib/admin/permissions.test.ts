import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ALL_PERMISSIONS, loadPermissions } from "./permissions";

const fakeDb = (result: { data: unknown; error: unknown }) =>
  ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => result }) }) }) }) as unknown as SupabaseClient;

test("admins always have every permission", async () => {
  assert.deepEqual(await loadPermissions(fakeDb({ data: null, error: null }), "u", "admin"), ALL_PERMISSIONS);
});

test("moderator with no saved row keeps full moderator access", async () => {
  assert.deepEqual(await loadPermissions(fakeDb({ data: null, error: null }), "u", "moderator"), ALL_PERMISSIONS);
});

test("moderator with table missing falls back to default access", async () => {
  assert.deepEqual(await loadPermissions(fakeDb({ data: null, error: { message: "relation does not exist" } }), "u", "moderator"), ALL_PERMISSIONS);
});

test("moderator permissions are read from the saved row", async () => {
  const db = fakeDb({ data: { can_review: true, can_rides: false, can_places: false }, error: null });
  assert.deepEqual(await loadPermissions(db, "u", "moderator"), { review: true, rides: false, places: false });
});
