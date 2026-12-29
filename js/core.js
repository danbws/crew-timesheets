// Pure rules of the portal. No DOM, no storage: everything here is covered by tests.
// Money is kept in cents. Hours move in quarter-hour steps.

export const MAX_DAY_HOURS = 16;

const pad = (n) => String(n).padStart(2, '0');
const toUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fromUTC = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export function localISO(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function addDays(iso, days) {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUTC(d);
}
export function mondayOf(iso) {
  return addDays(iso, -((toUTC(iso).getUTCDay() + 6) % 7));
}
export function weekDays(monday) {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}
export function isISODate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || '') && fromUTC(toUTC(value)) === value;
}

export function totals(sheet) {
  return sheet.entries.reduce(
    (t, e) => ({ hours: t.hours + e.hours, overtime: t.overtime + e.overtime }),
    { hours: 0, overtime: 0 },
  );
}

// An approved sheet carries the rates of the day it was approved, so a later raise never rewrites the past.
export function ratesFor(sheet, users) {
  if (sheet.approvedRates) return sheet.approvedRates;
  const user = users.find((u) => u.id === sheet.userId);
  return { rate: user?.rate ?? 0, overtimeRate: user?.overtimeRate ?? 0 };
}
export function entryCost(entry, rates) {
  return Math.round(entry.hours * rates.rate + entry.overtime * rates.overtimeRate);
}
export function sheetCost(sheet, users) {
  const rates = ratesFor(sheet, users);
  return sheet.entries.reduce((sum, e) => sum + entryCost(e, rates), 0);
}

const isQuarter = (n) => Number.isFinite(n) && n >= 0 && Number.isInteger(n * 4);

// Returns a map of field -> message. Empty map means the entry can be saved.
export function validateEntry(entry, sheet, projects) {
  const errors = {};
  if (!weekDays(sheet.week).includes(entry.date)) errors.date = 'Pick a day in this week.';
  const project = projects.find((p) => p.id === entry.projectId);
  const already = sheet.entries.find((e) => e.id === entry.id);
  if (!project) errors.projectId = 'Choose the project you worked on.';
  else if (!project.active && already?.projectId !== project.id) errors.projectId = 'This project is closed.';
  if (!isQuarter(entry.hours)) errors.hours = 'Use steps of 0.25 hours.';
  if (!isQuarter(entry.overtime)) errors.overtime = 'Use steps of 0.25 hours.';
  if (!errors.hours && !errors.overtime) {
    if (entry.hours + entry.overtime === 0) errors.hours = 'Enter the hours you worked.';
    else {
      const others = sheet.entries
        .filter((e) => e.date === entry.date && e.id !== entry.id)
        .reduce((s, e) => s + e.hours + e.overtime, 0);
      if (others + entry.hours + entry.overtime > MAX_DAY_HOURS) {
        errors.hours = `That puts the day over ${MAX_DAY_HOURS} hours.`;
      }
    }
  }
  if ((entry.note || '').length > 200) errors.note = 'Keep the note under 200 characters.';
  return errors;
}

export function validatePerson(person, users) {
  const errors = {};
  const name = (person.name || '').trim();
  if (!name) errors.name = 'Enter a name.';
  else if (users.some((u) => u.id !== person.id && u.name.toLowerCase() === name.toLowerCase())) {
    errors.name = 'Someone on the team already has this name.';
  }
  if (!(person.rate > 0)) errors.rate = 'Enter an hourly rate above zero.';
  if (!(person.overtimeRate > 0)) errors.overtimeRate = 'Enter an overtime rate above zero.';
  else if (person.rate > 0 && person.overtimeRate < person.rate) {
    errors.overtimeRate = 'Overtime cannot pay less than the hourly rate.';
  }
  return errors;
}

export function validateProject(project, projects) {
  const errors = {};
  const name = (project.name || '').trim();
  if (!name) errors.name = 'Enter a project name.';
  else if (projects.some((p) => p.id !== project.id && p.name.toLowerCase() === name.toLowerCase())) {
    errors.name = 'There is already a project with this name.';
  }
  return errors;
}

export function canEdit(sheet, user) {
  if (user.role === 'manager') return sheet.status === 'submitted';
  return sheet.userId === user.id && (sheet.status === 'draft' || sheet.status === 'returned');
}

const log = (sheet, by, action, at, note) => [...sheet.history, { by: by.name, action, at, ...(note ? { note } : {}) }];
const managerOnly = (user) => { if (user.role !== 'manager') throw new Error('Only a manager can do this.'); };

export function submitSheet(sheet, user, at) {
  if (sheet.userId !== user.id) throw new Error('You can only submit your own week.');
  if (!canEdit(sheet, user)) throw new Error('This week was already submitted.');
  if (!sheet.entries.length) throw new Error('Add at least one day before you submit.');
  return { ...sheet, status: 'submitted', returnReason: null, history: log(sheet, user, 'Submitted', at) };
}
export function approveSheet(sheet, user, users, at) {
  managerOnly(user);
  if (sheet.status !== 'submitted') throw new Error('Only a submitted week can be approved.');
  const { rate, overtimeRate } = ratesFor({ ...sheet, approvedRates: null }, users);
  return { ...sheet, status: 'approved', approvedRates: { rate, overtimeRate }, history: log(sheet, user, 'Approved', at) };
}
export function returnSheet(sheet, user, reason, at) {
  managerOnly(user);
  if (sheet.status !== 'submitted') throw new Error('Only a submitted week can be sent back.');
  const text = (reason || '').trim();
  if (!text) throw new Error('Say what needs to be fixed.');
  return { ...sheet, status: 'returned', returnReason: text, history: log(sheet, user, 'Sent back', at, text) };
}
export function reopenSheet(sheet, user, at) {
  managerOnly(user);
  if (sheet.status !== 'approved') throw new Error('Only an approved week can be reopened.');
  if (sheet.paidOn) throw new Error('This week was already paid.');
  return { ...sheet, status: 'submitted', approvedRates: null, history: log(sheet, user, 'Reopened', at) };
}
export function setPaid(sheet, user, paid, at) {
  managerOnly(user);
  if (sheet.status !== 'approved') throw new Error('Approve the week before paying it.');
  if (Boolean(sheet.paidOn) === paid) return sheet;
  return { ...sheet, paidOn: paid ? at.slice(0, 10) : null, history: log(sheet, user, paid ? 'Marked as paid' : 'Payment undone', at) };
}

// What a signed-in person is allowed to receive. The screens only ever read from this.
export function viewFor(state, user) {
  if (user.role === 'manager') return state;
  const me = state.users.find((u) => u.id === user.id);
  const { rate, overtimeRate, ...safeMe } = me;
  return {
    users: [safeMe],
    projects: state.projects.map(({ id, name, client, color, active }) => ({ id, name, client, color, active })),
    sheets: state.sheets.filter((s) => s.userId === user.id).map(({ approvedRates, ...s }) => s),
  };
}

export function reportRows(state, filter = {}) {
  const rows = [];
  for (const sheet of state.sheets) {
    if (sheet.status === 'draft' || sheet.status === 'returned') continue;
    if (filter.userId && sheet.userId !== filter.userId) continue;
    if (filter.status && sheet.status !== filter.status) continue;
    const rates = ratesFor(sheet, state.users);
    for (const e of sheet.entries) {
      if (filter.projectId && e.projectId !== filter.projectId) continue;
      if (filter.from && e.date < filter.from) continue;
      if (filter.to && e.date > filter.to) continue;
      rows.push({
        date: e.date,
        person: state.users.find((u) => u.id === sheet.userId)?.name ?? '',
        project: state.projects.find((p) => p.id === e.projectId)?.name ?? '',
        hours: e.hours, overtime: e.overtime, cost: entryCost(e, rates),
        status: sheet.paidOn ? 'Paid' : sheet.status === 'approved' ? 'Approved' : 'Waiting', note: e.note || '',
      });
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.person.localeCompare(b.person) || a.project.localeCompare(b.project));
}
export function sumRows(rows) {
  return rows.reduce((t, r) => ({ hours: t.hours + r.hours, overtime: t.overtime + r.overtime, cost: t.cost + r.cost }), { hours: 0, overtime: 0, cost: 0 });
}
export function projectCosts(state) {
  return state.projects.map((project) => {
    const line = { project, hours: 0, approved: 0, waiting: 0 };
    for (const sheet of state.sheets) {
      if (sheet.status !== 'approved' && sheet.status !== 'submitted') continue;
      const rates = ratesFor(sheet, state.users);
      for (const e of sheet.entries) {
        if (e.projectId !== project.id) continue;
        line.hours += e.hours + e.overtime;
        line[sheet.status === 'approved' ? 'approved' : 'waiting'] += entryCost(e, rates);
      }
    }
    return line;
  });
}
