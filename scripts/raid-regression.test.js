"use strict";
// node --test scripts/raid-regression.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { manage } = require("../src/raid-management");
const { archiveRows } = require("../src/raid-history");
const policy = require("../src/raid-policy");
const { conflict, timing, overlaps } = require("../src/raid-window");
const { classes, variantsFor } = require("../src/forever-specs");
test("record attendance only for confirmed seats after the configured end",()=>{
  const {due}=require("../src/raid-attendance");
  const start=Date.parse("2031-01-04T03:00:00Z");
  const raid={startsAt:new Date(start).toISOString(),settings:{duration:90}};
  const finish=start+90*60000;
  const row={confirmed:true,assignment:"primary"};
  const event={...raid,signups:[row]};
  assert.equal(due(event,finish-1),false);
  assert.equal(due(event,finish),true);
  assert.equal(due({...event,settings:{}},finish),false);
  assert.equal(due({...event,signups:[{...row,assignment:"flex"}]},finish),true);
  for(const key of ["cancelled","deleted","backfill"])
    assert.equal(due({...event,settings:{duration:90,[key]:true}},finish),false);
  for(const change of [{confirmed:false},{assignment:"bench"},{assignment:null},
    ...["Present","Late","Unmarked","Absent","Excused"].map(attended=>({attended}))])
    assert.equal(due({...event,signups:[{...row,...change}]},finish),false);
  assert.equal(due({...event,startsAt:"2026-12-30T03:30:00Z"},finish),false);
});
const warrior = {
  id: "w",
  actor: "account",
  characterClass: "Warrior",
  name: "Test Warrior",
  role: "Tank",
  spec: "Protection",
  flexRole: "DPS",
  flexSpec: "Fury",
  status: "Available",
  slot: 2,
  assignment: "primary",
  confirmed: true,
  ticket: "original",
  duty: "Main Tank",
};
const other = { ...warrior, id: "b", name: "Other", actor: "second", slot: 3, duty: "Off Tank" };
const start = Date.UTC(2090, 0, 4, 12);
const raid = (minutes = 0) => ({
  raidKey: "r",
  guild: { id: 1, roster: [] },
  startsAt: new Date(start + minutes * 60000).toISOString(),
  settings: { template: "barrow", duration: 180 },
});
async function run(
  input,
  { action = "compose", rows = [warrior], event = raid(), owners = [], runs = [] } = {},
) {
  const writes = [];
  event.signups = structuredClone(rows);
  const write = async ({ data }) => {
    writes.push(data);
    return { updatedAt: new Date(start) };
  };
  const result = await manage({
    action,
    input,
    event,
    signups: structuredClone(rows),
    save: write,
    matches: (ids) => ids,
    characters: { findMany: async () => owners },
    raids: { findMany: async () => runs, update: write },
  });
  assert.equal(writes.length, result.saved ? 1 : 0);
  return { ...result, data: writes[0] };
}
const assigned = { slot0: "1", choice0: "primary", duty0: "Main Tank" };
for (const duty of ["Main Tank", "Off Tank", ""]) {
  for (const seat of ["2", "5", "6", "10"])
    test("preserve confirmation and ticket for seat " + seat + " and duty " + (duty || "unset"), async () => {
      const { data } = await run({ ...assigned, slot0: seat, duty0: duty });
      assert.deepEqual(data.signups[0], { ...warrior, slot: +seat, group: Math.ceil(+seat / 5), duty });
    });
}
for (const [slot, choice, expected] of [
  ["bench", null, "bench"],
  ["0", null, null],
  ["6", "flex", "flex"],
]) {
  test("release or change assignment to " + expected, async () => {
    const { data } = await run({ slot0: slot, choice0: choice });
    const row = data.signups[0];
    assert.equal(row.assignment, expected);
    assert.equal(row.confirmed, false);
    assert.equal(row.duty, "");
    assert.equal(row.group, choice ? 2 : null);
    if (choice) {
      assert.ok(row.ticket);
      assert.notEqual(row.ticket, "original");
      assert.deepEqual(policy.seat(row), { spec: "Fury", role: "DPS" });
    } else assert.equal(row.ticket, null);
  });
}
test("bench promotion requests confirmation", async () => {
  const { data } = await run(assigned, {
    rows: [{ ...warrior, assignment: "bench", confirmed: false, ticket: null, slot: 0 }],
  });
  assert.ok(data.signups[0].ticket);
  assert.equal(data.signups[0].confirmed, false);
});
test("draft saves draft positions only", async () => {
  const { data } = await run({ slot0: "6", choice0: "flex" }, { action: "draft" });
  assert.equal(data.signups, undefined);
  assert.deepEqual(data.settings.draft, [{ id: "w", slot: 6, assignment: "flex", duty: "" }]);
});
for (const [label, input, rows] of [
  ["duplicate duty", { ...assigned, slot1: "5", choice1: "primary", duty1: "Main Tank" }, [warrior, other]],
  ["duplicate seat", { ...assigned, slot1: "1", choice1: "primary" }, [warrior, other]],
  ["invalid duty", { ...assigned, duty0: "DPS" }],
  ["tank duty on DPS", { ...assigned, choice0: "flex" }],
  ["absent", assigned, [{ ...warrior, status: "Absent" }]],
  ["tentative", assigned, [{ ...warrior, status: "Tentative" }]],
  ["missing alternate", { slot0: "1", choice0: "flex" }, [{ ...warrior, flexSpec: "", flexRole: "" }]],
  ["invented choice", { slot0: "1", choice0: "other" }],
  ...["-1", "11", "01", "1.5", "", null].map((n) => [
    "invalid seat " + JSON.stringify(n),
    { ...assigned, slot0: n },
  ]),
])
  test("no write for " + label, async () => assert.equal((await run(input, { rows })).saved, false));
test("expired deadline blocks new confirmations but permits seat moves", async () => {
  const event = { ...raid(), startsAt: "2020-01-01T00:00:00Z" };
  assert.equal((await run({ slot0: "3", choice0: "flex" }, { event })).reason, "expired");
  assert.ok((await run(assigned, { event })).saved);
});
const invite = {
  slot0: "1",
  choice0: "primary",
  additions: JSON.stringify([{ id: "w", role: "Tank", spec: "Protection", name: "Wrong", actor: "wrong" }]),
};
const owner = {
  blizzardId: "w",
  account: { id: 2, accountKey: "correct" },
  identity: { account: { id: 2 } },
};
const guild = { id: 1, roster: [{ id: "w", name: "Verified", characterClass: "Warrior" }] };
for (const [label, owners] of [
  ["missing", []],
  ["ambiguous", [owner, owner]],
  ["blocked", [{ ...owner, account: { ...owner.account, blocked: true } }]],
  ["mismatched", [{ ...owner, identity: { account: { id: 3 } } }]],
])
  test("reject " + label + " invited owner", async () =>
    assert.equal((await run(invite, { event: { ...raid(), guild }, rows: [], owners })).reason, "unlinked"),
  );
test("server supplies guild member name and owner", async () => {
  const { data } = await run(invite, { event: { ...raid(), guild }, rows: [], owners: [owner] });
  assert.equal(data.signups[0].name, "Verified");
  assert.equal(data.signups[0].actor, "correct");
});
test("manual PUG with unknown spec has no account confirmation", async () => {
  const { data } = await run(
    { name: " Visitor ", characterClass: "Mage", role: "DPS", spec: "", guest: "on" },
    { action: "manual", rows: [] },
  );
  const row = data.signups[0];
  assert.equal(row.spec, "Unspecified");
  assert.equal(row.guest, true);
  const published = await run({ slot0: "1", choice0: "primary" }, { rows: [row] });
  assert.equal(published.data.signups[0].ticket, null);
  assert.equal(policy.placements(published.data)[0].placement, "Placed");
});
test("manual PUG cannot duplicate a signup with changed spacing or case", async () => {
  const result = await run(
    { name: " TEST   warrior ", characterClass: "Mage", role: "DPS", spec: "" },
    { action: "manual" },
  );
  assert.equal(result.reason, "alreadySigned");
});
for (const cls of classes)
  for (const v of variantsFor(cls))
    test("signup and placement preserve " + cls + " " + v.label, () => {
      const input = { role: v.role, spec: v.spec },
        character = { characterClass: cls, blizzardId: "123", firstName: "Example", offSpec: "ignored" };
      const row = policy.signup(input, character, false);
      assert.equal(row.flexSpec, "");
      assert.deepEqual(policy.seat({ ...row, assignment: "primary" }), input);
      assert.equal(policy.signup({ ...input, flexSpec: v.spec, flexRole: v.role }, character, false), null);
    });
test("allow Bear and Cat on one signup", () => {
  const row = policy.signup(
    { role: "Tank", spec: "Feral Combat", flexRole: "DPS", flexSpec: "Feral Combat" },
    { characterClass: "Druid" },
    false,
  );
  assert.equal(policy.seat({ ...row, assignment: "flex" }).role, "DPS");
});
for (const [minutes, expected] of [
  [-181, false],
  [-180, false],
  [-179, true],
  [0, true],
  [179, true],
  [180, false],
  [181, false],
])
  test("three hour overlap at " + minutes + " minutes", () =>
    assert.equal(overlaps(raid(), raid(minutes)), expected),
  );
for (const [label, person, minutes, guildId, expected] of [
  ["same character weekly", warrior, 240, 1, "assigned"],
  ["alt back to back", { ...other, actor: warrior.actor }, 180, 1, null],
  ["alt across guilds", { ...other, actor: warrior.actor }, 179, 2, "overlap"],
  ["different accounts", other, 0, 2, null],
  ["bench", { ...warrior, assignment: "bench" }, 0, 1, null],
  ["unplaced", { ...warrior, assignment: null }, 0, 1, null],
])
  test("lockout " + label, async () => {
    const run = { ...raid(minutes), raidKey: "other", guild: { id: guildId }, signups: [person] };
    assert.equal(await conflict({ findMany: async () => [run] }, raid(), [warrior]), expected);
  });
for (const template of Object.keys(policy.templates)) {
  const { size } = policy.templates[template];
  const archive = (items) =>
    archiveRows({ settings: { template }, signups: [warrior], guild }, JSON.stringify(items), (ids) => ids);
  const edit = {
    source: "existing",
    index: 0,
    name: "Wrong",
    characterClass: "Druid",
    slot: size,
    role: "Off Tank",
    spec: "Protection",
    mark: "Present",
  };
  for (const mark of ["Present", "Late", "Absent", "Excused", "Unmarked"])
    test(template + " archive identity and " + mark, () => {
      const [row] = archive([{ ...edit, mark }]);
      assert.equal(row.name, warrior.name);
      assert.equal(row.characterClass, "Warrior");
      assert.equal(row.group, size / 5);
      assert.equal(row.attended, mark);
    });
  for (const [key, value] of [
    ["slot", size + 1],
    ["slot", -1],
    ["slot", 1.2],
    ["index", 1],
    ["mark", "Confirmed"],
    ["source", "other"],
    ["spec", "Off-tank"],
  ])
    test(template + " rejects " + key + " " + value, () =>
      assert.equal(archive([{ ...edit, [key]: value }]), null),
    );
  test(template + " allows unseated guests with unknown specs", () => {
    const guest = { ...edit, source: "manual", name: "Guest", slot: 0, spec: "", role: "DPS" };
    const [a, b] = archive([{ ...edit, slot: 0 }, guest]);
    assert.equal(a.group, null);
    assert.equal(b.manual, true);
    assert.equal(b.guest, true);
    assert.equal(archive([edit, { ...guest, slot: size }]), null);
  });
}
for (const input of [{ duration: 0 }, { duration: 1441 }, { confirmMinutes: -1 }, { confirmMinutes: 10081 }])
  test("reject invalid timing " + JSON.stringify(input), () => assert.equal(timing(input), null));

const override = {
  slot0: "1",
  choice0: "primary",
  override0: JSON.stringify({ spec: "Arms", role: "DPS", accepted: true }),
};
test("draft, publish, audit, republish and archive preserve the original offer and assigned override", async () => {
  const draft = await run(override, { action: "draft" });
  assert.deepEqual(draft.data.settings.draft[0].override, { role: "DPS", spec: "Arms" });
  const { data } = await run(override);
  const row = data.signups[0];
  assert.equal(row.spec, "Protection");
  assert.equal(row.flexSpec, "Fury");
  assert.equal(row.confirmed, false);
  assert.ok(row.ticket);
  assert.notEqual(row.ticket, warrior.ticket);
  assert.deepEqual(policy.seat(row), { role: "DPS", spec: "Arms" });
  const log = require("../src/raid-audit").record(
    { ...raid(), signups: [warrior] },
    data,
    "compose",
    "Officer",
    "account",
  );
  assert.match(JSON.stringify(log.audit), /Arms/);
  assert.ok(!JSON.stringify(log.audit).includes(row.ticket));
  const again = await run({ ...override, slot0: "3" }, { rows: [{ ...row, confirmed: true }] });
  assert.equal(again.data.signups[0].ticket, row.ticket);
  assert.ok(again.data.signups[0].confirmed);
  const revert = await run(assigned, { rows: [{ ...row, confirmed: true }] });
  assert.equal(revert.data.signups[0].confirmed, false);
  assert.equal(revert.data.signups[0].override, undefined);
  const archive = archiveRows(
    { ...raid(), signups: [row] },
    JSON.stringify([{ source: "existing", index: 0, slot: 3, role: "DPS", spec: "Arms", mark: "Present" }]),
    () => new Set(),
  );
  assert.equal(archive[0].historySpec, "Arms");
});
for (const choice of [
  null,
  {},
  { spec: "Arms", role: "DPS" },
  { spec: "Fury", role: "DPS", accepted: true },
  { spec: "Frost", role: "DPS", accepted: true },
  { spec: "Arms", role: "Healer", accepted: true },
]) {
  test("reject invalid override " + JSON.stringify(choice), async () =>
    assert.equal((await run({ ...override, override0: JSON.stringify(choice) })).saved, false),
  );
}
test("deadline applies to overrides even when assignment stays primary", async () => {
  const event = { ...raid(), startsAt: "2001-01-01T00:00:00Z" };
  assert.equal((await run(override, { event })).reason, "expired");
});
const guest = {
  id: "1337",
  name: "Guest",
  characterClass: "Priest",
  role: "Healer",
  spec: "Holy",
  manual: true,
  lookup: "1337",
};
const guestInput = {
  slot0: "1",
  choice0: "primary",
  additions: JSON.stringify([guest]),
  verifiedAdditions: JSON.stringify([guest]),
};
const linkedOwner = { ...owner, blizzardId: "1337" };
for (const [visibility, owners, linked] of [
  ["Guild-only", [linkedOwner], false],
  ["Public", [linkedOwner], true],
  ["PUG-friendly", [linkedOwner], true],
  ["Invite-only", [linkedOwner], false],
  ["Public", [], false],
  ["Public", [linkedOwner, linkedOwner], false],
]) {
  test("verified PUG " + visibility + " matching accounts " + owners.length, async () => {
    const event = raid();
    Object.assign(event.settings, { visibility, guests: [] });
    const { data } = await run(guestInput, { event, rows: [], owners });
    const row = data.signups[0];
    assert.equal(row.id, "1337");
    assert.equal(row.manual, !linked);
    assert.equal(!!row.ticket, linked);
    assert.equal(row.actor === "correct", linked);
  });
}
test("guest lookup confirmation scoped to exact invite", async () => {
  const event = raid();
  Object.assign(event.settings, { visibility: "Invite-only", guests: ["guest"] });
  const { data } = await run(guestInput, { event, rows: [], owners: [linkedOwner] });
  assert.ok(data.signups[0].ticket);
});
test("unverified guest IDs do not become linked", async () => {
  assert.equal(
    (await run({ ...guestInput, verifiedAdditions: "[]" }, { rows: [], owners: [linkedOwner] })).saved,
    false,
  );
});
test("draft guest never receives a ticket before publication", async () => {
  const { data } = await run(guestInput, { action: "draft", rows: [], owners: [linkedOwner] });
  assert.equal(data.settings.draft[0].lookup, guest.id);
  assert.equal(data.settings.draft[0].ticket, undefined);
});
test("historical guest requires matching verified character", () => {
  const raw = JSON.stringify([{ ...guest, source: "manual", slot: 1, mark: "Present" }]);
  const event = { ...raid(), signups: [] };
  assert.equal(
    archiveRows(event, raw, () => new Set()),
    null,
  );
  assert.equal(archiveRows(event, raw, () => new Set(), [guest])[0].id, guest.id);
});
