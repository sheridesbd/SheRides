import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { as, buildDatabase, KNOWN_UNREPLAYABLE } from "./supabase-stub.mjs";

const ID = {
  admin: "00000000-0000-4000-8000-000000000001",
  passenger: "00000000-0000-4000-8000-000000000002",
  riderA: "00000000-0000-4000-8000-000000000003",
  riderB: "00000000-0000-4000-8000-000000000004",
  outsider: "00000000-0000-4000-8000-000000000005",
};
let db;

before(async () => {
  const built = await buildDatabase();
  db = built.db;
  assert.deepEqual(built.failed.map((f) => f.file), KNOWN_UNREPLAYABLE, JSON.stringify(built.failed, null, 2));
  for (const [name, id] of Object.entries(ID)) {
    await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, `${name}@example.test`, { full_name: `Test ${name}` }]);
  }
  // Seeding the first admin is a manual database step, so bypass the self-promotion triggers here only.
  await db.exec("set session_replication_role = replica");
  await db.query("update public.profiles set role = 'admin', verified = true where id = $1", [ID.admin]);
  await db.exec("set session_replication_role = origin");
});
after(() => db?.close());

const one = async (user, sql, params) => (await as(db, user, sql, params))[0];
const rideRow = async (id) => (await db.query("select * from public.go_rides where id = $1", [id])).rows[0];
const notes = async (user) => (await db.query("select kind, body, href from public.notifications where user_id = $1 order by created_at", [user])).rows;

async function book(hoursAhead = 3) {
  const row = await one(
    ID.passenger,
    `select public.go_request_ride('scheduled','Dhanmondi 27',23.7561,90.3752,'Gulshan 1',23.7806,90.4167,
       now() + make_interval(mins => $1), null,'cash',null,'ev_bike') as id`,
    [Math.round(hoursAhead * 60)]
  );
  return row.id;
}
const accept = (rider, ride) => as(db, rider, "select public.go_accept_ride($1)", [ride]);
const cancel = (user, ride, why = "test") => as(db, user, "select public.go_cancel_ride($1,$2)", [ride, why]);

async function applyAsRider(rider) {
  const path = (doc) => `${rider}/go/${doc}-sample.jpg`;
  for (const doc of ["nid-front", "selfie", "licence", "bike-papers"]) {
    await as(db, rider, "insert into storage.objects (bucket_id, name) values ('verifications', $1)", [path(doc)]);
  }
  const row = await one(
    rider,
    `select public.go_submit_application('rider','Test Rider','1234567890',null,null,$1,null,$2,'DL-1',$3,'Fascino','DHA-1',$4,true,'Yamaha','CHASSIS123') as id`,
    [path("nid-front"), path("selfie"), path("licence"), path("bike-papers")]
  );
  return row.id;
}

test("members wait for approval and cannot approve themselves", async () => {
  await assert.rejects(book(), /verification must be approved/);
  await assert.rejects(as(db, ID.passenger, "update public.profiles set verified = true where id = $1", [ID.passenger]));
  await as(db, ID.passenger, "update public.profiles set role = 'admin' where id = $1", [ID.passenger]).catch(() => {});
  assert.equal((await db.query("select role from public.profiles where id = $1", [ID.passenger])).rows[0].role, "rider");
  for (const id of [ID.passenger, ID.riderA, ID.riderB, ID.outsider]) {
    await as(db, ID.admin, "update public.profiles set verified = true where id = $1", [id]);
  }
});

test("rider applies with sample documents, is asked to resubmit, then approved", async () => {
  const appA = await applyAsRider(ID.riderA);
  await assert.rejects(as(db, ID.riderA, "select public.go_set_online(true, 23.75, 90.37)"), /Waiting for admin approval/);
  await assert.rejects(as(db, ID.admin, "select public.go_admin_review($1,'rejected','')", [appA]), /reason/i);
  await as(db, ID.admin, "select public.go_admin_review($1,'rejected','Selfie is blurred')", [appA]);
  assert.equal((await one(ID.riderA, "select admin_notes from public.go_applications where user_id = $1", [ID.riderA])).admin_notes, "Selfie is blurred");
  await applyAsRider(ID.riderA);
  await as(db, ID.admin, "select public.go_admin_review($1,'approved','')", [appA]);
  const appB = await applyAsRider(ID.riderB);
  await as(db, ID.admin, "select public.go_admin_review($1,'approved','')", [appB]);
});

test("identity documents and applications are private", async () => {
  for (const user of [ID.passenger, ID.riderB, null]) {
    assert.equal((await as(db, user, "select 1 from storage.objects where name like $1", [`${ID.riderA}/%`])).length, 0);
    assert.equal((await as(db, user, "select 1 from public.go_applications where user_id = $1", [ID.riderA])).length, 0);
  }
  assert.ok((await as(db, ID.admin, "select 1 from storage.objects where name like $1", [`${ID.riderA}/%`])).length >= 4);
});

test("non-admins are refused admin functions", async () => {
  const ride = await book();
  for (const user of [ID.passenger, ID.riderA]) {
    await assert.rejects(as(db, user, "select public.go_admin_assign_ride($1,$2)", [ride, ID.riderA]), /Administrator/);
    await assert.rejects(as(db, user, "select public.go_admin_set_fare($1, 1)", [ride]), /Administrator/);
    await assert.rejects(
      as(db, user, "select public.go_admin_review((select id from public.go_applications limit 1),'approved','')"),
      /Administrator/
    );
  }
  await assert.rejects(as(db, ID.passenger, "update public.go_rides set fare = 1 where id = $1 returning id", [ride]).then((rows) => {
    if (!rows.length) throw new Error("no rows updated");
  }));
  await assert.rejects(cancel(ID.outsider, ride), /not found/);
  await cancel(ID.passenger, ride);
});

test("pre-bookings need two hours' notice and cost at least 100 taka", async () => {
  await assert.rejects(book(1.9), /2 hours/);
  const short = await one(
    ID.passenger,
    "select public.go_request_ride('scheduled','A place',23.75,90.375,'Next door',23.7501,90.3751, now() + interval '3 hours', null,'cash',null,'ev_bike') as id"
  );
  assert.equal((await rideRow(short.id)).fare, 100);
  await cancel(ID.passenger, short.id);
});

test("one full trip: request, accept, duplicate refused, start with PIN, complete", async () => {
  const ride = await book(2.5);
  assert.equal((await rideRow(ride)).status, "requested");
  await accept(ID.riderA, ride);
  await assert.rejects(accept(ID.riderB, ride), /already taken/);
  assert.equal((await rideRow(ride)).rider_id, ID.riderA);
  assert.equal((await one(ID.passenger, "select * from public.go_rider_card($1)", [ride])).bike_plate, "DHA-1");

  // Pickup is more than an hour away: nothing is shared yet.
  await as(db, ID.riderA, "select public.go_set_online(null, 23.75, 90.37)");
  assert.equal((await rideRow(ride)).rider_lat, null);

  const { pin, share_token } = await one(ID.passenger, "select pin, share_token from public.go_ride_secrets where ride_id = $1", [ride]);
  assert.equal((await as(db, ID.riderA, "select pin from public.go_ride_secrets where ride_id = $1", [ride])).length, 0);
  await assert.rejects(as(db, ID.riderA, "select public.go_start_ride($1,$2)", [ride, pin === "0000" ? "1111" : "0000"]), /Wrong PIN/);
  await as(db, ID.riderA, "select public.go_start_ride($1,$2)", [ride, pin]);
  await as(db, ID.riderA, "select public.go_set_online(null, 23.76, 90.38)");
  assert.equal((await rideRow(ride)).rider_lat, 23.76);
  await assert.rejects(cancel(ID.passenger, ride), /cannot be cancelled/);

  await as(db, ID.riderA, "select public.go_complete_ride($1)", [ride]);
  const done = await rideRow(ride);
  assert.equal(done.status, "completed");
  assert.equal(done.rider_lat, null);
  await as(db, ID.riderA, "select public.go_set_online(null, 23.9, 90.4)");
  assert.equal((await one(null, "select rider_lat from public.go_shared_trip($1)", [share_token])).rider_lat, null);
  for (const kind of ["go_accepted", "go_started", "go_completed"]) {
    assert.ok((await notes(ID.passenger)).some((n) => n.kind === kind), kind);
  }
});

test("a captain release and a passenger cancellation are recorded and notified", async () => {
  const ride = await book();
  await accept(ID.riderA, ride);
  await cancel(ID.riderA, ride, "Bike broke down");
  assert.equal((await rideRow(ride)).status, "requested");
  assert.ok((await notes(ID.passenger)).some((n) => n.kind === "go_rider_cancelled" && n.href.endsWith(ride)));
  assert.ok((await notes(ID.admin)).some((n) => n.href === "/admin/go#unassigned"));

  await accept(ID.riderB, ride);
  await cancel(ID.passenger, ride, "Plans changed");
  assert.equal((await rideRow(ride)).cancelled_by, ID.passenger);
  assert.ok((await notes(ID.riderB)).some((n) => n.kind === "go_cancelled" && n.href.endsWith(ride)));
  const events = await as(db, ID.passenger, "select actor_role, event from public.go_ride_events where ride_id = $1 order by created_at", [ride]);
  assert.deepEqual(events.map((e) => `${e.actor_role}:${e.event}`), ["rider:rider_released", "passenger:cancelled"]);
  assert.equal((await as(db, ID.outsider, "select 1 from public.go_ride_events where ride_id = $1", [ride])).length, 0);
  await assert.rejects(as(db, ID.outsider, "insert into public.go_ride_events (ride_id, actor_role, event) values ($1,'staff','cancelled')", [ride]), /permission denied/);
});

test("a staff cancellation notifies both sides", async () => {
  const ride = await book();
  await accept(ID.riderA, ride);
  await cancel(ID.admin, ride, "Cancelled by SheRides admin");
  for (const user of [ID.passenger, ID.riderA]) {
    assert.ok((await notes(user)).some((n) => n.kind === "go_cancelled" && n.href.endsWith(ride)));
  }
  assert.equal((await one(ID.admin, "select actor_role from public.go_ride_events where ride_id = $1", [ride])).actor_role, "staff");
});

test("a captain cannot accept after the pickup time; staff can still assign", async () => {
  const ride = await book();
  await db.query("update public.go_rides set scheduled_at = now() - interval '5 minutes' where id = $1", [ride]);
  await assert.rejects(accept(ID.riderA, ride), /pickup time/);
  assert.equal((await rideRow(ride)).status, "requested");
  await as(db, ID.admin, "select public.go_admin_assign_ride($1,$2)", [ride, ID.riderA]);
  assert.equal((await rideRow(ride)).status, "accepted");
});

// Age a request instead of waiting 30 real minutes.
const age = (ride, minutes) => db.query("update public.go_rides set created_at = now() - make_interval(mins => $2) where id = $1", [ride, minutes]);

test("path 1: a rider accepts within 30 minutes", async () => {
  const ride = await book(8);
  await age(ride, 29);
  await accept(ID.riderB, ride);
  await assert.rejects(accept(ID.riderA, ride), /already taken/);
  assert.equal((await rideRow(ride)).status, "accepted");
  assert.equal((await one(ID.passenger, "select * from public.go_rider_card($1)", [ride])).bike_plate, "DHA-1");
});

test("path 2: after 30 minutes riders cannot accept and the admin assigns an available rider", async () => {
  const ride = await book(12);
  await age(ride, 31);
  await assert.rejects(accept(ID.riderA, ride), /30-minute acceptance time has ended/);
  assert.equal((await rideRow(ride)).status, "requested");
  await as(db, ID.admin, "select public.go_admin_assign_ride($1,$2)", [ride, ID.riderA]);
  assert.equal((await rideRow(ride)).rider_id, ID.riderA);
  assert.ok((await notes(ID.passenger)).some((n) => n.kind === "go_accepted" && n.href.endsWith(ride)));

  const clash = await book(12.5);
  await age(clash, 31);
  await assert.rejects(as(db, ID.admin, "select public.go_admin_assign_ride($1,$2)", [clash, ID.riderA]), /already has a ride near/);
  await as(db, ID.admin, "select public.go_admin_assign_ride($1,$2)", [clash, ID.riderB]);
});

test("the pilot migrations can be applied twice", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of ["20261129090000_scheduled_pilot_booking_rules.sql", "20261129120000_accept_window_and_admin_assign.sql"]) {
    await db.exec(readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8"));
  }
});
