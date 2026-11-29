// Ride notification rules on a throwaway in-memory database. No real project is touched.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { as, buildDatabase, KNOWN_UNREPLAYABLE } from "./supabase-stub.mjs";

const ID = Object.fromEntries(["admin", "passenger", "riderA", "riderB", "pending"].map((name, i) => [name, `00000000-0000-4000-8000-00000000001${i}`]));
let db;

const rows = async (sql, params) => (await db.query(sql, params)).rows;
const notes = (user, ride) => rows("select kind, event_key, href, body, read, actor_id from public.notifications where user_id = $1 and event_key like '%' || $2 || '%' order by event_key", [user, ride]);
const book = async (hours = 3) => (await as(db, ID.passenger,
  "select public.go_request_ride('scheduled','House 7, Road 27, Dhanmondi',23.7561,90.3752,'Gulshan 1',23.7806,90.4167, now() + make_interval(hours => $1), null,'cash','call 01700000000','ev_bike') as id", [hours]))[0].id;
const age = (ride) => db.query("update public.go_rides set created_at = now() - interval '31 minutes' where id = $1", [ride]);
const alertNow = async () => {
  await db.exec("set role service_role");
  try { return (await rows("select public.go_alert_unassigned_rides() as n"))[0].n; } finally { await db.exec("reset role"); }
};
const service = async (sql, params) => {
  await db.exec("set role service_role");
  try { return await rows(sql, params); } finally { await db.exec("reset role"); }
};

before(async () => {
  const built = await buildDatabase();
  db = built.db;
  assert.deepEqual(built.failed.map((f) => f.file), KNOWN_UNREPLAYABLE, JSON.stringify(built.failed, null, 2));
  for (const [name, id] of Object.entries(ID)) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${name}@example.test`]);
  }
  await db.exec("set session_replication_role = replica");
  await db.query("update public.profiles set verified = true, role = case when id = $1 then 'admin' else role end", [ID.admin]);
  await db.exec("set session_replication_role = origin");
  for (const rider of [ID.riderA, ID.riderB, ID.pending]) {
    const doc = (n) => `${rider}/go/${n}.jpg`;
    for (const n of ["nid", "selfie", "lic", "papers"]) await as(db, rider, "insert into storage.objects (bucket_id, name) values ('verifications', $1)", [doc(n)]);
    await as(db, rider, "select public.go_submit_application('rider','Test Rider','1234567890',null,null,$1,null,$2,'DL-1',$3,'Fascino','DHA-1',$4,true,'Yamaha','CHASSIS123')", [doc("nid"), doc("selfie"), doc("lic"), doc("papers")]);
  }
  for (const rider of [ID.riderA, ID.riderB]) {
    await as(db, ID.admin, "select public.go_admin_review((select id from public.go_applications where user_id = $1), 'approved', '')", [rider]);
  }
});
after(() => db?.close());

test("a new booking alerts only approved riders, once each, without private details", async () => {
  const ride = await book(3);
  for (const rider of [ID.riderA, ID.riderB]) {
    const [note, ...extra] = await notes(rider, ride);
    assert.equal(extra.length, 0);
    assert.equal(note.href, `/?flow=partner&ride=${ride}`);
    assert.equal(note.actor_id, null);
    assert.doesNotMatch(note.body, /Dhanmondi|Gulshan|017/);
  }
  assert.equal((await notes(ID.pending, ride)).length, 0);
  assert.equal((await notes(ID.passenger, ride)).length, 0);
  // The older shared-link rows are no longer written.
  assert.equal((await rows("select 1 from public.notifications where kind in ('go_request','go_accepted') and event_key is null")).length, 0);

  const second = await book(8);
  assert.equal((await notes(ID.riderA, second)).length, 1, "a second booking is its own alert");
  await as(db, ID.passenger, "select public.go_cancel_ride($1,'test')", [second]);
  assert.equal((await notes(ID.riderA, second))[0].read, true, "a cancelled request is no longer unread");
});

test("rider accepts: passenger is told once; a ride accepted within 30 minutes never alerts the admin", async () => {
  const ride = await book(13);
  await as(db, ID.riderA, "select public.go_accept_ride($1)", [ride]);
  const mine = await notes(ID.passenger, ride);
  assert.deepEqual(mine.map((n) => n.event_key), [`confirmed:${ride}:${ID.riderA}`]);
  assert.equal(mine[0].href, `/?flow=ride&trip=${ride}`);
  assert.equal((await notes(ID.riderA, ride)).filter((n) => n.kind === "go_accepted").length, 0, "she accepted it herself");
  assert.equal((await notes(ID.riderB, ride))[0].read, true);
  // Retrying the same update adds nothing.
  await db.query("update public.go_rides set status = 'accepted', rider_id = rider_id where id = $1", [ride]);
  assert.equal((await notes(ID.passenger, ride)).length, 1);
  await age(ride);
  await alertNow();
  assert.equal((await notes(ID.admin, ride)).length, 0);
});

test("nobody accepts: the admin is alerted after 30 minutes, once, then assigns", async () => {
  const ride = await book(18);
  await alertNow();
  assert.equal((await notes(ID.admin, ride)).length, 0, "not before 30 minutes");
  await age(ride);
  assert.equal(await alertNow(), 1);
  assert.equal(await alertNow(), 0, "a repeated run does not alert again");
  const [alert] = await notes(ID.admin, ride);
  assert.equal(alert.href, `/admin/go?ride=${ride}`);
  const listed = await as(db, ID.admin, "select kind from public.list_inbox_notifications(50)");
  assert.ok(listed.some((n) => n.kind === "go_unassigned"));

  await as(db, ID.admin, "select public.go_admin_assign_ride($1,$2)", [ride, ID.riderB]);
  assert.deepEqual((await notes(ID.passenger, ride)).map((n) => n.event_key), [`confirmed:${ride}:${ID.riderB}`]);
  assert.ok((await notes(ID.riderB, ride)).some((n) => n.event_key === `assigned:${ride}:${ID.riderB}`));
  assert.equal((await notes(ID.admin, ride))[0].read, true);
});

test("each device is enabled separately and each push is claimed once", async () => {
  const keys = ["p".repeat(80), "a".repeat(22)];
  const save = (user, endpoint) => as(db, user, "select public.go_save_push_subscription($1,$2,$3,'test')", [endpoint, ...keys]);
  await assert.rejects(save(ID.riderA, "https://attacker.example/steal"), /not supported/);
  await assert.rejects(save(ID.riderA, "http://fcm.googleapis.com/x"), /not supported/);
  await save(ID.riderA, "https://fcm.googleapis.com/fcm/send/phone");
  await save(ID.riderA, "https://fcm.googleapis.com/fcm/send/laptop");
  assert.equal((await as(db, ID.riderA, "select 1 from public.push_subscriptions")).length, 2);
  assert.equal((await as(db, ID.riderB, "select 1 from public.push_subscriptions")).length, 0, "other members cannot see them");
  await assert.rejects(as(db, ID.riderA, "select * from public.go_claim_push_jobs(10)"), /permission denied/);

  const ride = await book(23);
  const claim = () => service("select * from public.go_claim_push_jobs(100)");
  const jobs = await claim();
  const forRide = jobs.filter((j) => j.kind === "go_request");
  assert.equal(forRide.length, 2, "phone and laptop, once each; nothing older than the device");
  assert.equal((await claim()).length, 0, "a concurrent or repeated sender gets nothing");

  // One send succeeds, one fails: only the failed one is retried, later.
  await service("select public.go_finish_push_job($1,$2,true,false)", [forRide[0].notification_id, forRide[0].subscription_id]);
  await db.exec("update public.push_deliveries set claimed_at = now() - interval '3 minutes'");
  assert.deepEqual((await claim()).map((j) => j.subscription_id), [forRide[1].subscription_id]);
  // A subscription the push service reports as gone is removed.
  await service("select public.go_finish_push_job($1,$2,false,true)", [forRide[1].notification_id, forRide[1].subscription_id]);
  assert.equal((await as(db, ID.riderA, "select 1 from public.push_subscriptions")).length, 1);

  // Send-time check: a request accepted before the sender runs is not pushed.
  await as(db, ID.riderB, "select public.go_accept_ride($1)", [ride]);
  const taken = await book(28);
  await as(db, ID.riderB, "select public.go_accept_ride($1)", [taken]);
  await db.query("update public.notifications set read = false where event_key = $1", [`request:${taken}`]);
  assert.equal((await claim()).filter((j) => j.kind === "go_request").length, 0);

  // Signing out removes this browser.
  await as(db, ID.riderA, "select public.go_remove_push_subscription(endpoint) from public.push_subscriptions");
  assert.equal((await as(db, ID.riderA, "select 1 from public.push_subscriptions")).length, 0);
});
