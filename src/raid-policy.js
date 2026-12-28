'use strict';

const templates = {
  hyjal: { name: 'Hyjal Summit', size: 20, tanks: 2, healers: 4 },
  onyxia: { name: "Onyxia’s Lair", size: 40, tanks: 2, healers: 4 },
  barrow: { name: 'Barrow Deeps', size: 10, tanks: 2, healers: 2 },
};
const visibility = ['Guild-only', 'Public', 'Invite-only', 'PUG-friendly'];
const statuses = ['Available', 'Tentative', 'Absent', 'Late'];
const roles = ['Tank', 'Healer', 'DPS'];
// Forever talent trees, https://wowfdb.com/talents/ (2026-12-27).
// A tree can cover more than one role, so filter by class only.
const specs = new Map([
  ['Warrior', ['Arms', 'Fury', 'Protection']],
  ['Paladin', ['Holy', 'Protection', 'Retribution']],
  ['Hunter', ['Beast Mastery', 'Marksmanship', 'Survival']],
  ['Rogue', ['Assassination', 'Combat', 'Subtlety']],
  ['Priest', ['Discipline', 'Holy', 'Shadow Magic']],
  ['Shaman', ['Elemental Combat', 'Enhancement', 'Restoration']],
  ['Mage', ['Arcane', 'Fire', 'Frost']],
  ['Warlock', ['Affliction', 'Demonology', 'Destruction']],
  ['Druid', ['Balance', 'Feral Combat', 'Restoration']],
]);
const specsFor = character => specs.get(character.characterClass) || [];
const present = status => ['Available', 'Late'].includes(status);
const nameOf = c => [c.firstName, c.lastName].filter(Boolean).join(' ');
const normalize = name => name.trim().replace(/\s+/g, ' ').toLowerCase();

function settings(input) {
  const { template, visibility: mode = 'Guild-only',
    deadline = '60', invites = '' } = input;
  if (!Object.hasOwn(templates, template) || !visibility.includes(mode) ||
      !/^\d{1,5}$/.test(deadline) || +deadline > 10080 || typeof invites !== 'string') return null;
  const guests = mode === 'Invite-only' ? [...new Set(invites.split(/[,\n]/).map(normalize).filter(Boolean))] : [];
  if (mode === 'Invite-only' && !guests.length) return null;
  return { template, visibility: mode, attendance: true, minutes: +deadline, guests };
}

function eligibility(config, chars, ids, explicit) {
  return chars.filter(c => {
    if (!c.blizzardId) return false;
    if (config.visibility === 'Invite-only') return config.guests.includes(normalize(nameOf(c)));
    if (ids.has(c.blizzardId)) return true;
    if (config.visibility === 'Guild-only') return explicit;
    return c.faction === 'Alliance' && c.ruleset === 'PvP';
  });
}

function signup(input, character, guest) {
  const { status = 'Available', role, spec, flexRole = '', flexSpec = '' } = input;
  if (!statuses.includes(status)) return null;
  const row = { id: character.blizzardId, name: nameOf(character), characterClass: character.characterClass,
    status, guest };
  if (status === 'Absent') return row;
  const valid = (r,s) => roles.includes(r) && specsFor(character).includes(s);
  if (!valid(role,spec) || typeof flexSpec !== 'string' ||
      ((flexRole || flexSpec.trim()) && !valid(flexRole, flexSpec))) return null;
  Object.assign(row, { role, spec: spec.trim(), flexRole, flexSpec: flexSpec.trim() });
  return row;
}

function seat(row) {
  if (!['primary','flex'].includes(row.assignment)) return null;
  const flex = row.assignment === 'flex';
  return { role: flex ? row.flexRole : row.role, spec: flex ? row.flexSpec : row.spec };
}
function fits(template, rows) {
  if (!template) return false;
  const seats = rows.map(seat).filter(Boolean);
  if (seats.some(s => !roles.includes(s.role) || !s.spec)) return false;
  const tanks = seats.filter(s => s.role === 'Tank').length;
  const heals = seats.filter(s => s.role === 'Healer').length;
  return tanks <= template.tanks && heals <= template.healers &&
    seats.length - tanks - heals <= template.size - template.tanks - template.healers;
}
function placements(event) {
  return event.signups.map(row => {
    const assigned = seat(row);
    const placement = assigned && row.manual ? 'Placed' : assigned ? (row.confirmed ? 'Confirmed' : 'Awaiting confirmation')
      : row.assignment === 'bench' ? 'Bench' : present(row.status) ? 'Unplaced' : row.status;
    return { ...row, assigned, placement };
  });
}
// Blizzard Forever NA weekly reset, news article 24320506. Use Pacific civil time.
const pacific = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Los_Angeles', dateStyle: 'short', timeStyle: 'short',
});
function week(startsAt) {
  const [date, clock] = pacific.format(new Date(startsAt)).split(' ');
  const day = new Date(date + 'T00:00:00Z');
  if (clock < '07:00') day.setUTCDate(day.getUTCDate() - 1);
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 5) % 7);
  return day.toISOString().slice(0, 10);
}
function samePool(event, other) {
  return !event.settings?.cancelled && !other.settings?.cancelled && event.raidKey !== other.raidKey && event.guild.id === other.guild.id &&
    event.settings?.template === other.settings?.template && week(event.startsAt) === week(other.startsAt);
}
function holds(row, event) {
  return Boolean(row.assignment && (row.assignment !== 'bench' || Date.parse(event.startsAt) > Date.now()));
}
module.exports = { specsFor, week, samePool, holds, templates, visibility, statuses, roles, settings, eligibility, signup, placements, nameOf, present, seat, fits };
