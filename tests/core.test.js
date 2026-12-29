import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../js/core.js';
import { demoState } from '../js/demo-data.js';
import { toCSV, toXLSX, crc32 } from '../js/export.js';

const boss = { id: 'm', name: 'Boss', role: 'manager', active: true, rate: 0, overtimeRate: 0 };
const ann = { id: 'a', name: 'Ann', role: 'engineer', active: true, rate: 4000, overtimeRate: 6000 };
const bob = { id: 'b', name: 'Bob', role: 'engineer', active: true, rate: 3000, overtimeRate: 4500 };
const users = [boss, ann, bob];
const projects = [{ id: 'p', name: 'Site', client: '', color: 'blue', active: true }, { id: 'q', name: 'Old', client: '', color: 'green', active: false }];
const entry = (o = {}) => ({ id: 'e1', date: '2026-12-28', projectId: 'p', hours: 8, overtime: 1, note: '', ...o });
const sheet = (o = {}) => ({ id: 's', userId: 'a', week: '2026-12-28', status: 'draft', entries: [entry()], approvedRates: null, returnReason: null, paidOn: null, history: [], ...o });
const T = '2027-01-04T09:00';

test('weeks start on Monday, also across a year change', () => {
  assert.equal(c.mondayOf('2027-01-03'), '2026-12-28');
  assert.equal(c.mondayOf('2026-12-28'), '2026-12-28');
  assert.deepEqual(c.weekDays('2026-12-28').at(-1), '2027-01-03');
  assert.equal(c.isISODate('2026-02-30'), false);
});
test('cost uses both rates and rounds to the cent', () => {
  assert.equal(c.sheetCost(sheet(), users), 8 * 4000 + 6000);
  assert.equal(c.entryCost({ hours: 0.25, overtime: 0 }, { rate: 3333, overtimeRate: 0 }), 833);
});
test('entry validation', () => {
  const s = sheet();
  assert.deepEqual(c.validateEntry(entry({ id: 'n', date: '2026-12-29' }), s, projects), {});
  assert.ok(c.validateEntry(entry({ id: 'n', date: '2027-01-04' }), s, projects).date);
  assert.ok(c.validateEntry(entry({ id: 'n', projectId: '' }), s, projects).projectId);
  assert.ok(c.validateEntry(entry({ id: 'n', projectId: 'q' }), s, projects).projectId);
  assert.ok(c.validateEntry(entry({ hours: 0, overtime: 0 }), s, projects).hours);
  assert.ok(c.validateEntry(entry({ hours: 1.1 }), s, projects).hours);
  assert.ok(c.validateEntry(entry({ hours: NaN }), s, projects).hours);
  assert.ok(c.validateEntry(entry({ hours: -1 }), s, projects).hours);
  assert.ok(c.validateEntry(entry({ id: 'n', hours: 8 }), s, projects).hours, 'two entries cannot pass 16 h on one day');
  assert.deepEqual(c.validateEntry(entry({ hours: 9 }), s, projects), {}, 'editing does not count the entry twice');
});
test('an entry on a project that closed later can still be edited', () => {
  const s = sheet({ entries: [entry({ projectId: 'q' })] });
  assert.deepEqual(c.validateEntry(entry({ projectId: 'q', hours: 7 }), s, projects), {});
});
test('person and project validation', () => {
  assert.ok(c.validatePerson({ name: ' ann ', rate: 1, overtimeRate: 1 }, users).name);
  assert.ok(c.validatePerson({ name: 'Zed', rate: 100, overtimeRate: 50 }, users).overtimeRate);
  assert.deepEqual(c.validatePerson({ id: 'a', name: 'Ann', rate: 100, overtimeRate: 100 }, users), {});
  assert.ok(c.validateProject({ name: 'site' }, projects).name);
});
test('full path: submit, send back, submit again, approve, pay', () => {
  let s = c.submitSheet(sheet(), ann, T);
  assert.equal(c.canEdit(s, ann), false);
  assert.equal(c.canEdit(s, boss), true);
  assert.throws(() => c.returnSheet(s, boss, '  ', T), /fixed/);
  s = c.returnSheet(s, boss, 'Wrong project', T);
  assert.equal(c.canEdit(s, ann), true);
  assert.equal(s.returnReason, 'Wrong project');
  s = c.submitSheet(s, ann, T);
  assert.equal(s.returnReason, null);
  assert.throws(() => c.setPaid(s, boss, true, T), /Approve/);
  s = c.setPaid(c.approveSheet(s, boss, users, T), boss, true, T);
  assert.equal(s.paidOn, '2027-01-04');
  assert.throws(() => c.reopenSheet(s, boss, T), /paid/);
  assert.deepEqual(s.history.map((h) => h.action), ['Submitted', 'Sent back', 'Submitted', 'Approved', 'Marked as paid']);
});
test('people cannot act outside their role', () => {
  assert.throws(() => c.submitSheet(sheet(), bob, T), /own week/);
  assert.throws(() => c.submitSheet(sheet({ entries: [] }), ann, T), /at least one/);
  assert.throws(() => c.approveSheet(sheet({ status: 'submitted' }), ann, users, T), /manager/);
  assert.throws(() => c.approveSheet(sheet(), boss, users, T), /submitted/);
  assert.equal(c.canEdit(sheet(), bob), false);
});
test('a raise does not change weeks that were already approved', () => {
  const approved = c.approveSheet(sheet({ status: 'submitted' }), boss, users, T);
  const after = users.map((u) => (u.id === 'a' ? { ...u, rate: 9900, overtimeRate: 9900 } : u));
  assert.equal(c.sheetCost(approved, after), 38000);
  assert.equal(c.sheetCost(c.reopenSheet(approved, boss, T), after), 9 * 9900);
});
test('an engineer never receives rates or other people', () => {
  const state = { users, projects, sheets: [c.approveSheet(sheet({ status: 'submitted' }), boss, users, T), sheet({ id: 's2', userId: 'b' })] };
  const mine = c.viewFor(state, ann);
  assert.doesNotMatch(JSON.stringify(mine), /rate|Bob/i);
  assert.equal(mine.sheets.length, 1);
});
test('report filters and totals agree with project costs', () => {
  const state = demoState('2026-12-29');
  const rows = c.reportRows(state);
  const byProject = c.projectCosts(state).reduce((s, l) => s + l.approved + l.waiting, 0);
  assert.equal(c.sumRows(rows).cost, byProject);
  const one = c.reportRows(state, { userId: 'u1', from: '2026-12-21', to: '2026-12-22' });
  assert.equal(one.length, 2);
  assert.ok(one.every((r) => r.person === 'Marcus Bell'));
  assert.ok(!rows.some((r) => r.date >= '2026-12-28'), 'drafts stay out of the report');
});
test('demo data is valid on any weekday', () => {
  for (let i = 0; i < 7; i += 1) {
    const state = demoState(c.addDays('2026-12-28', i));
    for (const s of state.sheets) {
      for (const e of s.entries) {
        const errors = c.validateEntry(e, s, state.projects);
        assert.deepEqual(errors, {});
      }
    }
  }
});
test('csv is quoted and formulas are neutralised', () => {
  const csv = toCSV([{ date: '2026-12-28', person: '=HYPERLINK("x")', project: 'A, B', hours: 8, overtime: 0, cost: 32050, status: 'Paid', note: '-1' }]);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")","A, B",8,0,320.50,Paid,'-1`));
});
test('xlsx is a zip with the right checksum function', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const bytes = toXLSX(c.reportRows(demoState('2026-12-29')));
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 3, 4]);
});
