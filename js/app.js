import * as core from './core.js';
import { toCSV, toXLSX } from './export.js';
import * as store from './store.js';

const $app = document.querySelector('#app');
const $dialog = document.querySelector('#dialog');
const $toast = document.querySelector('#toast');

let state = store.load();
const ui = { userId: null, view: '', week: null, sheetId: null, filter: {}, payTab: 'due' };
try { ui.userId = sessionStorage.getItem('crew-user'); } catch { /* session is optional */ }

const COLORS = ['blue', 'yellow', 'orange', 'green', 'purple', 'red'];
const MANAGER_TABS = [['approvals', 'Approvals'], ['report', 'Hours'], ['projects', 'Projects'], ['team', 'Team'], ['payments', 'Payments']];
const ENGINEER_TABS = [['week', 'My week'], ['history', 'Past weeks']];

// ---------- helpers
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const money = (cents) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const hrs = (n) => `${Number(n.toFixed(2))} h`;
const day = (iso, options) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', options);
const shortDate = (iso) => day(iso, { month: 'short', day: 'numeric' });
const weekLabel = (monday) => `${shortDate(monday)} to ${shortDate(core.addDays(monday, 6))}`;
const now = () => { const d = new Date(); return `${core.localISO(d)}T${d.toTimeString().slice(0, 5)}`; };
const stamp = (at) => `${shortDate(at.slice(0, 10))}, ${new Date(`${at}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
const me = () => state.users.find((u) => u.id === ui.userId && u.active);
const thisWeek = () => core.mondayOf(core.localISO());
const userName = (id) => state.users.find((u) => u.id === id)?.name ?? '';

const STATUS = { draft: 'Not sent', submitted: 'Waiting', returned: 'Sent back', approved: 'Approved', paid: 'Paid' };
const statusOf = (s) => (s.paidOn ? 'paid' : s.status);
const badge = (s) => `<span class="badge ${statusOf(s)}">${STATUS[statusOf(s)]}</span>`;

let toastTimer;
function toast(message) {
  $toast.textContent = message;
  $toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.remove('on'), 3500);
}
function commit(next, message) {
  state = next;
  const kept = store.save(state);
  render();
  if (message) toast(kept ? message : `${message} This browser is not saving data, so it lasts until you close the tab.`);
}
const putSheet = (sheet) => ({
  ...state,
  sheets: state.sheets.some((s) => s.id === sheet.id) ? state.sheets.map((s) => (s.id === sheet.id ? sheet : s)) : [...state.sheets, sheet],
});
function attempt(fn) {
  try { fn(); } catch (error) { toast(error.message); }
}
function sheetFor(userId, week) {
  return state.sheets.find((s) => s.userId === userId && s.week === week)
    ?? { id: `new-${week}`, userId, week, status: 'draft', entries: [], approvedRates: null, returnReason: null, paidOn: null, history: [] };
}

// ---------- the week, drawn as cable runs
function weekBoard(sheet, projects, editable) {
  const today = core.localISO();
  const longest = Math.max(12, ...core.weekDays(sheet.week).map((d) => sheet.entries.filter((e) => e.date === d).reduce((t, e) => t + e.hours + e.overtime, 0)));
  const rows = core.weekDays(sheet.week).map((date) => {
    const entries = sheet.entries.filter((e) => e.date === date);
    const total = entries.reduce((t, e) => t + e.hours + e.overtime, 0);
    const runs = entries.map((e) => {
      const p = projects.find((x) => x.id === e.projectId);
      return `<i class="run ${p?.color}" style="width:${(e.hours / longest) * 100}%"></i>${e.overtime ? `<i class="run extra ${p?.color}" style="width:${(e.overtime / longest) * 100}%"></i>` : ''}`;
    }).join('');
    const lines = entries.map((e) => {
      const p = projects.find((x) => x.id === e.projectId);
      const inner = `<span class="dot ${p?.color}"></span><span class="what"><b>${esc(p?.name)}</b>${e.note ? `<small>${esc(e.note)}</small>` : ''}</span><span class="amount">${e.hours ? hrs(e.hours) : ''}${e.overtime ? `<em>${e.hours ? '+ ' : ''}${hrs(e.overtime)} overtime</em>` : ''}</span>`;
      return `<li>${editable ? `<button class="line" data-act="edit-entry" data-id="${e.id}" data-sheet="${sheet.id}" aria-label="Edit ${esc(p?.name)}, ${day(date, { weekday: 'long' })}">${inner}</button>` : `<div class="line">${inner}</div>`}</li>`;
    }).join('');
    const weekend = [5, 6].includes(core.weekDays(sheet.week).indexOf(date));
    return `<section class="day ${entries.length ? '' : 'empty'} ${date === today ? 'today' : ''}">
      <h3>${day(date, { weekday: 'short' })} <span>${day(date, { day: 'numeric' })}</span></h3>
      <div class="day-body">
        <div class="track" aria-hidden="true">${runs}</div>
        ${lines ? `<ul>${lines}</ul>` : `<p class="none">${weekend ? 'Off' : 'No hours'}</p>`}
      </div>
      <div class="day-side">${total ? `<strong>${hrs(total)}</strong>` : ''}${editable ? `<button class="add" data-act="add-entry" data-date="${date}" data-sheet="${sheet.id}" aria-label="Add hours on ${day(date, { weekday: 'long' })}">Add</button>` : ''}</div>
    </section>`;
  }).join('');
  return `<div class="board">${rows}</div>`;
}
function historyList(sheet) {
  if (!sheet.history.length) return '';
  return `<details class="log"><summary>History of this week</summary><ol>${[...sheet.history].reverse().map((h) => `<li><b>${esc(h.action)}</b> by ${esc(h.by)}, ${stamp(h.at)}${h.note ? `<q>${esc(h.note)}</q>` : ''}</li>`).join('')}</ol></details>`;
}

// ---------- screens
function loginScreen() {
  const people = state.users.filter((u) => u.active);
  const boss = people.filter((u) => u.role === 'manager');
  const crew = people.filter((u) => u.role === 'engineer');
  const item = (u, hint) => `<li><button data-act="login" data-id="${u.id}"><b>${esc(u.name)}</b><span>${hint}</span></button></li>`;
  return `<main class="login">
    <div class="intro">
      <div class="cables" aria-hidden="true"><i class="run blue"></i><i class="run yellow"></i><i class="run orange"></i><i class="run green"></i></div>
      <h1>Hours in from the site. Approved by Monday.</h1>
      <p>A demo portal for field crews. Everyone logs hours on the phone, the office approves the week, sees what each project costs and exports the payroll to Excel.</p>
      <p class="fine">Fenwick Lane Cabling is a fictional company. This demo has no server: what you change stays in this browser, and you can reset it at any time.</p>
    </div>
    <div class="pick">
      <h2>Who is signing in?</h2>
      <h3>Office</h3><ul>${boss.map((u) => item(u, 'Approves weeks, sees costs')).join('')}</ul>
      <h3>Crew</h3><ul>${crew.map((u) => item(u, 'Logs own hours')).join('')}</ul>
      <button class="link" data-act="reset">Reset demo data</button>
    </div>
  </main>`;
}

function weekScreen(user, view) {
  const week = ui.week ?? thisWeek();
  const sheet = view.sheets.find((s) => s.week === week) ?? sheetFor(user.id, week);
  const editable = core.canEdit(sheet, user);
  const t = core.totals(sheet);
  const back = view.sheets.filter((s) => s.status === 'returned' && s.week !== week);
  return `<div class="narrow">
    ${back.map((s) => `<button class="notice" data-act="go-week" data-week="${s.week}"><b>${weekLabel(s.week)} was sent back.</b> ${esc(s.returnReason)} <u>Fix it</u></button>`).join('')}
    <header class="week-head">
      <button class="step" data-act="go-week" data-week="${core.addDays(week, -7)}" aria-label="Previous week">&#8249;</button>
      <div><h1>${week === thisWeek() ? 'This week' : weekLabel(week)}</h1><p>${week === thisWeek() ? weekLabel(week) : ''} ${badge(sheet)}</p></div>
      <button class="step" data-act="go-week" data-week="${core.addDays(week, 7)}" aria-label="Next week" ${week >= thisWeek() ? 'disabled' : ''}>&#8250;</button>
    </header>
    ${sheet.status === 'returned' ? `<p class="reason"><b>Sent back:</b> ${esc(sheet.returnReason)}</p>` : ''}
    ${weekBoard(sheet, view.projects, editable)}
    <footer class="week-foot">
      <p><strong>${hrs(t.hours)}</strong> regular${t.overtime ? `<br><strong>${hrs(t.overtime)}</strong> overtime` : ''}</p>
      ${editable ? `<button class="primary" data-act="submit" data-id="${sheet.id}" ${sheet.entries.length ? '' : 'disabled'}>Send for approval</button>` : `<p class="muted">${sheet.status === 'submitted' ? 'Waiting for the office.' : sheet.paidOn ? `Paid on ${shortDate(sheet.paidOn)}.` : 'Approved. Payment is next.'}</p>`}
    </footer>
    ${historyList(sheet)}
  </div>`;
}
function historyScreen(user, view) {
  const list = view.sheets.filter((s) => s.entries.length).sort((a, b) => b.week.localeCompare(a.week));
  return `<div class="narrow"><h1>Past weeks</h1>
    ${list.length ? `<ul class="weeks">${list.map((s) => { const t = core.totals(s); return `<li><button data-act="go-week" data-week="${s.week}"><b>${weekLabel(s.week)}</b><span>${hrs(t.hours + t.overtime)}</span>${badge(s)}</button></li>`; }).join('')}</ul>` : '<p class="blank">No weeks yet. Log your first day in My week.</p>'}
  </div>`;
}

function approvalsScreen(user) {
  const waiting = state.sheets.filter((s) => s.status === 'submitted').sort((a, b) => a.week.localeCompare(b.week) || userName(a.userId).localeCompare(userName(b.userId)));
  const open = state.sheets.find((s) => s.id === ui.sheetId) ?? waiting[0];
  if (!open) return '<h1>Approvals</h1><p class="blank">Nothing is waiting. When someone sends a week, it shows up here.</p>';
  const t = core.totals(open);
  const rates = core.ratesFor(open, state.users);
  const list = waiting.map((s) => { const x = core.totals(s); return `<li><button data-act="open-sheet" data-id="${s.id}" ${s.id === open.id ? 'aria-current="true"' : ''}><b>${esc(userName(s.userId))}</b><span>${weekLabel(s.week)}</span><em>${hrs(x.hours + x.overtime)}</em></button></li>`; }).join('');
  return `<h1>Approvals</h1>
  <div class="split">
    <aside><h2>${waiting.length ? `${waiting.length} waiting` : 'All done'}</h2>${list ? `<ul class="queue">${list}</ul>` : '<p class="muted">Nothing else is waiting.</p>'}</aside>
    <article class="sheet">
      <header><div><h2>${esc(userName(open.userId))}</h2><p>${weekLabel(open.week)} ${badge(open)}</p></div>
        <p class="pay"><strong>${money(core.sheetCost(open, state.users))}</strong><span>${hrs(t.hours)} at ${money(rates.rate)}${t.overtime ? `, ${hrs(t.overtime)} at ${money(rates.overtimeRate)}` : ''}</span></p></header>
      ${open.status === 'returned' ? `<p class="reason"><b>Sent back:</b> ${esc(open.returnReason)}</p>` : ''}
      ${weekBoard(open, state.projects, core.canEdit(open, user))}
      <footer class="actions">
        ${open.status === 'submitted' ? `<button class="primary" data-act="approve" data-id="${open.id}">Approve week</button><button data-act="return" data-id="${open.id}">Send back</button>` : ''}
        ${open.status === 'approved' && !open.paidOn ? `<button data-act="reopen" data-id="${open.id}">Reopen week</button>` : ''}
      </footer>
      ${historyList(open)}
    </article>
  </div>`;
}

function reportScreen() {
  const f = ui.filter;
  const wrong = f.from && f.to && f.from > f.to;
  const rows = wrong ? [] : core.reportRows(state, f);
  const sum = core.sumRows(rows);
  const opts = (list, value) => list.map((x) => `<option value="${x.id}" ${x.id === value ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  return `<div class="title"><h1>Hours</h1><div class="tools"><button data-act="csv" ${rows.length ? '' : 'disabled'}>Download CSV</button><button class="primary" data-act="xlsx" ${rows.length ? '' : 'disabled'}>Download Excel</button></div></div>
  <form class="filters" data-form="filter">
    <label>Person<select name="userId"><option value="">Everyone</option>${opts(state.users.filter((u) => u.role === 'engineer'), f.userId)}</select></label>
    <label>Project<select name="projectId"><option value="">All projects</option>${opts(state.projects, f.projectId)}</select></label>
    <label>From<input type="date" name="from" value="${f.from ?? ''}"></label>
    <label>To<input type="date" name="to" value="${f.to ?? ''}"></label>
    <button type="button" data-act="clear-filter" ${Object.values(f).some(Boolean) ? '' : 'disabled'}>Clear</button>
  </form>
  ${wrong ? '<p class="reason">The start date is after the end date.</p>' : ''}
  <p class="sum"><span><strong>${hrs(sum.hours)}</strong> regular</span><span><strong>${hrs(sum.overtime)}</strong> overtime</span><span><strong>${money(sum.cost)}</strong> labor cost</span></p>
  ${rows.length ? `<div class="scroll" tabindex="0" role="region" aria-label="Hours table"><table><thead><tr><th>Date</th><th>Person</th><th>Project</th><th class="n">Hours</th><th class="n">Overtime</th><th class="n">Cost</th><th>Status</th></tr></thead><tbody>
    ${[...rows].reverse().map((r) => `<tr><td>${shortDate(r.date)}</td><td>${esc(r.person)}</td><td>${esc(r.project)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</td><td class="n" data-l="Hours">${r.hours}</td><td class="n"${r.overtime ? ' data-l="Overtime"' : ''}>${r.overtime || ''}</td><td class="n">${money(r.cost)}</td><td><span class="badge ${{ Paid: 'paid', Approved: 'approved', Waiting: 'submitted' }[r.status]}">${r.status}</span></td></tr>`).join('')}
  </tbody></table></div>` : (wrong ? '' : '<p class="blank">No hours match these filters.</p>')}`;
}

function projectsScreen() {
  const lines = core.projectCosts(state).sort((a, b) => Number(b.project.active) - Number(a.project.active) || (b.approved + b.waiting) - (a.approved + a.waiting));
  const top = Math.max(1, ...lines.map((l) => l.approved + l.waiting));
  return `<div class="title"><h1>Projects</h1><div class="tools"><button class="primary" data-act="new-project">New project</button></div></div>
  <ul class="projects">${lines.map(({ project: p, hours, approved, waiting }) => `<li class="${p.active ? '' : 'off'}">
    <div class="p-name"><b>${esc(p.name)}</b><small>${esc(p.client)}${p.active ? '' : `${p.client ? ', ' : ''}closed`}</small></div>
    <div class="p-cost"><strong>${money(approved + waiting)}</strong><small>${hrs(hours)}${waiting ? `, ${money(waiting)} still waiting` : ''}</small></div>
    <div class="track" aria-hidden="true"><i class="run ${p.color}" style="width:${(approved / top) * 100}%"></i><i class="run extra ${p.color}" style="width:${(waiting / top) * 100}%"></i></div>
    <button data-act="edit-project" data-id="${p.id}" aria-label="Edit ${esc(p.name)}">Edit</button></li>`).join('')}</ul>
  <p class="muted">Solid is approved labor cost. Striped is waiting for approval.</p>`;
}
function teamScreen() {
  const crew = state.users.filter((u) => u.role === 'engineer').sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  return `<div class="title"><h1>Team</h1><div class="tools"><button class="primary" data-act="new-person">Add person</button></div></div>
  <div class="scroll" tabindex="0" role="region" aria-label="Team table"><table><thead><tr><th>Name</th><th class="n">Hourly</th><th>Access</th><th class="n">Overtime</th><th></th></tr></thead><tbody>
  ${crew.map((u) => `<tr class="${u.active ? '' : 'off'}"><td><b>${esc(u.name)}</b></td><td class="n" data-l="Hourly">${money(u.rate)}</td><td data-l="Access:">${u.active ? 'Active' : 'Turned off'}</td><td class="n" data-l="Overtime">${money(u.overtimeRate)}</td><td class="n wide"><button data-act="edit-person" data-id="${u.id}" aria-label="Edit ${esc(u.name)}">Edit</button></td></tr>`).join('')}
  </tbody></table></div><p class="muted">Rates are never shown to the crew. A new rate only applies to weeks approved from now on.</p>`;
}
function paymentsScreen() {
  const approved = state.sheets.filter((s) => s.status === 'approved');
  const due = approved.filter((s) => !s.paidOn); const paid = approved.filter((s) => s.paidOn);
  const list = (ui.payTab === 'due' ? due : paid).sort((a, b) => b.week.localeCompare(a.week) || userName(a.userId).localeCompare(userName(b.userId)));
  const total = (l) => l.reduce((t, s) => t + core.sheetCost(s, state.users), 0);
  return `<h1>Payments</h1>
  <div class="tabs2" role="group" aria-label="Show"><button data-act="pay-tab" data-tab="due" aria-pressed="${ui.payTab === 'due'}">To pay <b>${money(total(due))}</b></button><button data-act="pay-tab" data-tab="paid" aria-pressed="${ui.payTab === 'paid'}">Paid <b>${money(total(paid))}</b></button></div>
  ${list.length ? `<div class="scroll" tabindex="0" role="region" aria-label="Payments table"><table><thead><tr><th>Week</th><th>Person</th><th class="n">Hours</th><th class="n">Amount</th><th>${ui.payTab === 'due' ? '' : 'Paid on'}</th><th></th></tr></thead><tbody>
  ${list.map((s) => { const t = core.totals(s); return `<tr><td>${weekLabel(s.week)}</td><td>${esc(userName(s.userId))}</td><td class="n">${hrs(t.hours + t.overtime)}</td><td class="n"><b>${money(core.sheetCost(s, state.users))}</b></td><td${s.paidOn ? ' data-l="Paid on"' : ''}>${s.paidOn ? shortDate(s.paidOn) : `<button class="link" data-act="view-sheet" data-id="${s.id}">See week</button>`}</td><td class="n wide"><button data-act="${s.paidOn ? 'unpay' : 'pay'}" data-id="${s.id}" aria-label="${s.paidOn ? 'Undo payment' : 'Mark as paid'}: ${esc(userName(s.userId))}, ${weekLabel(s.week)}">${s.paidOn ? 'Undo' : 'Mark as paid'}</button></td></tr>`; }).join('')}
  </tbody></table></div>` : `<p class="blank">${ui.payTab === 'due' ? 'Nothing to pay. Approved weeks show up here.' : 'No payments yet.'}</p>`}`;
}

// ---------- frame
function render() {
  const user = me();
  if (!user) { ui.userId = null; $app.innerHTML = loginScreen(); return; }
  const tabs = user.role === 'manager' ? MANAGER_TABS : ENGINEER_TABS;
  if (!tabs.some(([id]) => id === ui.view)) ui.view = tabs[0][0];
  const waiting = state.sheets.filter((s) => s.status === 'submitted').length;
  const view = core.viewFor(state, user);
  const screens = { approvals: approvalsScreen, report: reportScreen, projects: projectsScreen, team: teamScreen, payments: paymentsScreen, week: weekScreen, history: historyScreen };
  $app.innerHTML = `<header class="bar"><div class="bar-in">
      <span class="brand"><img src="icon.svg" alt="" width="26" height="26">Fenwick Lane <small>demo</small></span>
      <nav aria-label="Main">${tabs.map(([id, label]) => `<button data-act="tab" data-tab="${id}" ${id === ui.view ? 'aria-current="page"' : ''}>${label}${id === 'approvals' && waiting ? ` <b>${waiting}</b>` : ''}</button>`).join('')}</nav>
      <span class="who"><span>${esc(user.name)}</span> <button class="link" data-act="logout">Sign out</button></span>
    </div></header>
    <main class="page">${screens[ui.view](user, view)}</main>`;
}

// ---------- dialogs
function openDialog(title, body, submitLabel, onSubmit, extra = '') {
  $dialog.innerHTML = `<form method="dialog" novalidate><h2 id="dialog-title">${title}</h2>${body}<div class="actions"><button type="submit" class="primary">${submitLabel}</button><button type="button" data-close>Cancel</button>${extra}</div></form>`;
  const form = $dialog.querySelector('form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const errors = onSubmit(Object.fromEntries(new FormData(form)));
    if (!errors || !Object.keys(errors).length) { $dialog.close(); return; }
    form.querySelectorAll('.err').forEach((n) => n.remove());
    form.querySelectorAll('[aria-invalid]').forEach((n) => { n.removeAttribute('aria-invalid'); n.removeAttribute('aria-describedby'); });
    let first;
    for (const [name, message] of Object.entries(errors)) {
      const field = form.elements[name];
      if (!field) continue;
      field.setAttribute('aria-invalid', 'true'); field.setAttribute('aria-describedby', `err-${name}`);
      field.closest('label').insertAdjacentHTML('beforeend', `<span class="err" id="err-${name}">${esc(message)}</span>`);
      first ??= field;
    }
    first?.focus();
  });
  form.querySelector('[data-close]').addEventListener('click', () => $dialog.close());
  $dialog.showModal();
}
const toNumber = (v) => (String(v).trim() === '' ? 0 : Number(String(v).replace(',', '.')));
const toCents = (v) => Math.round(toNumber(v) * 100);

function entryDialog(sheet, entry) {
  const user = me();
  const mine = [...state.sheets].filter((s) => s.userId === sheet.userId).sort((a, b) => a.week.localeCompare(b.week)).flatMap((s) => s.entries);
  const last = mine.at(-1)?.projectId;
  const isNew = !entry.id;
  const chosen = entry.projectId ?? (state.projects.find((p) => p.id === last)?.active ? last : '');
  const list = state.projects.filter((p) => p.active || p.id === entry.projectId);
  openDialog(`${isNew ? 'Add' : 'Edit'} hours, ${day(entry.date, { weekday: 'long', month: 'short', day: 'numeric' })}`, `
    <label>Project<select name="projectId"><option value="">Choose a project</option>${list.map((p) => `<option value="${p.id}" ${p.id === chosen ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    <div class="pair"><label>Hours<input name="hours" inputmode="decimal" autocomplete="off" value="${entry.hours ?? 8}"></label>
    <label>Overtime<input name="overtime" inputmode="decimal" autocomplete="off" value="${entry.overtime || ''}" placeholder="0"></label></div>
    <label>Note <i>optional</i><textarea name="note" rows="2" maxlength="200">${esc(entry.note ?? '')}</textarea></label>`,
  isNew ? 'Add hours' : 'Save changes', (data) => {
    const next = { id: entry.id ?? store.newId('e'), date: entry.date, projectId: data.projectId, hours: toNumber(data.hours), overtime: toNumber(data.overtime), note: data.note.trim() };
    const errors = core.validateEntry(next, sheet, state.projects);
    if (Object.keys(errors).length) return errors;
    const saved = { ...sheet, id: sheet.id.startsWith('new-') ? store.newId('s') : sheet.id };
    saved.entries = isNew ? [...sheet.entries, next] : sheet.entries.map((e) => (e.id === next.id ? next : e));
    if (user.role === 'manager') saved.history = [...sheet.history, { by: user.name, action: 'Hours edited', at: now(), note: `${day(next.date, { weekday: 'long' })}: ${hrs(next.hours)}${next.overtime ? ` + ${hrs(next.overtime)} overtime` : ''}` }];
    commit(putSheet(saved), isNew ? 'Hours added.' : 'Changes saved.');
    return null;
  }, isNew ? '' : `<button type="button" class="danger" data-act="delete-entry" data-id="${entry.id}" data-sheet="${sheet.id}">Delete</button>`);
}
function personDialog(person = {}) {
  const isNew = !person.id;
  openDialog(isNew ? 'Add person' : `Edit ${esc(person.name)}`, `
    <label>Name<input name="name" autocomplete="off" maxlength="60" value="${esc(person.name ?? '')}"></label>
    <div class="pair"><label>Hourly rate, $<input name="rate" inputmode="decimal" autocomplete="off" value="${person.rate ? (person.rate / 100).toFixed(2) : ''}"></label>
    <label>Overtime rate, $<input name="overtimeRate" inputmode="decimal" autocomplete="off" value="${person.overtimeRate ? (person.overtimeRate / 100).toFixed(2) : ''}"></label></div>
    ${isNew ? '' : `<label class="check"><input type="checkbox" name="active" ${person.active ? 'checked' : ''}> Can sign in</label>`}`,
  isNew ? 'Add person' : 'Save changes', (data) => {
    const next = { ...person, id: person.id ?? store.newId('u'), role: 'engineer', name: data.name.trim(), rate: toCents(data.rate), overtimeRate: toCents(data.overtimeRate), active: isNew || data.active === 'on' };
    const errors = core.validatePerson(next, state.users);
    if (Object.keys(errors).length) return errors;
    commit({ ...state, users: isNew ? [...state.users, next] : state.users.map((u) => (u.id === next.id ? next : u)) }, isNew ? `${next.name} can sign in now.` : 'Changes saved.');
    return null;
  });
}
function projectDialog(project = {}) {
  const isNew = !project.id;
  const color = project.color ?? COLORS.find((c) => !state.projects.some((p) => p.color === c)) ?? COLORS[state.projects.length % COLORS.length];
  openDialog(isNew ? 'New project' : 'Edit project', `
    <label>Name<input name="name" autocomplete="off" maxlength="60" value="${esc(project.name ?? '')}"></label>
    <label>Client <i>optional</i><input name="client" autocomplete="off" maxlength="60" value="${esc(project.client ?? '')}"></label>
    <fieldset><legend>Cable color</legend>${COLORS.map((c) => `<label class="swatch ${c}"><input type="radio" name="color" value="${c}" ${c === color ? 'checked' : ''}><span>${c}</span></label>`).join('')}</fieldset>
    ${isNew ? '' : `<label class="check"><input type="checkbox" name="active" ${project.active ? 'checked' : ''}> Open for new hours</label>`}`,
  isNew ? 'Create project' : 'Save changes', (data) => {
    const next = { id: project.id ?? store.newId('p'), name: data.name.trim(), client: data.client.trim(), color: data.color, active: isNew || data.active === 'on' };
    const errors = core.validateProject(next, state.projects);
    if (Object.keys(errors).length) return errors;
    commit({ ...state, projects: isNew ? [...state.projects, next] : state.projects.map((p) => (p.id === next.id ? next : p)) }, isNew ? 'Project created.' : 'Changes saved.');
    return null;
  });
}
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- actions
const find = (id) => state.sheets.find((s) => s.id === id) ?? sheetFor(ui.userId, ui.week ?? thisWeek());
const show = (view) => { ui.view = view; render(); window.scrollTo(0, 0); };
const actions = {
  login: ({ id }) => { ui.userId = id; ui.view = ''; ui.week = null; ui.sheetId = null; ui.filter = {}; ui.payTab = 'due'; try { sessionStorage.setItem('crew-user', id); } catch { /* optional */ } render(); window.scrollTo(0, 0); },
  logout: () => { ui.userId = null; try { sessionStorage.removeItem('crew-user'); } catch { /* optional */ } render(); },
  reset: () => { state = store.reset(); ui.userId = null; render(); toast('Demo data is back to the start.'); },
  tab: ({ tab }) => { if (tab === 'week') ui.week = null; ui.sheetId = null; show(tab); },
  'go-week': ({ week }) => { ui.week = week; show('week'); },
  'open-sheet': ({ id }) => { ui.sheetId = id; render(); if (window.innerWidth < 860) document.querySelector('.sheet')?.scrollIntoView(); },
  'view-sheet': ({ id }) => { ui.sheetId = id; show('approvals'); },
  'add-entry': ({ sheet, date }) => entryDialog(find(sheet), { date }),
  'edit-entry': ({ sheet, id }) => { const s = find(sheet); entryDialog(s, s.entries.find((e) => e.id === id)); },
  'delete-entry': ({ sheet, id }) => {
    const s = find(sheet); const user = me(); const gone = s.entries.find((e) => e.id === id);
    const history = user.role === 'manager' ? [...s.history, { by: user.name, action: 'Hours deleted', at: now(), note: `${day(gone.date, { weekday: 'long' })}: ${hrs(gone.hours + gone.overtime)}` }] : s.history;
    $dialog.close(); commit(putSheet({ ...s, entries: s.entries.filter((e) => e.id !== id), history }), 'Hours deleted.');
  },
  submit: ({ id }) => commit(putSheet(core.submitSheet(find(id), me(), now())), 'Sent for approval.'),
  approve: ({ id }) => { const s = find(id); if (!s.entries.length) throw new Error('This week has no hours. Send it back instead.'); ui.sheetId = null; commit(putSheet(core.approveSheet(s, me(), state.users, now())), `${userName(s.userId)}, ${weekLabel(s.week)}: approved.`); },
  return: ({ id }) => openDialog('Send back', '<label>What needs to be fixed?<textarea name="reason" rows="3" maxlength="200"></textarea></label>', 'Send back', ({ reason }) => {
    if (!reason.trim()) return { reason: 'Say what needs to be fixed.' };
    const s = find(id); ui.sheetId = null; commit(putSheet(core.returnSheet(s, me(), reason, now())), `Sent back to ${userName(s.userId)}.`); return null;
  }),
  reopen: ({ id }) => commit(putSheet(core.reopenSheet(find(id), me(), now())), 'Week reopened.'),
  pay: ({ id }) => commit(putSheet(core.setPaid(find(id), me(), true, now())), 'Marked as paid.'),
  unpay: ({ id }) => commit(putSheet(core.setPaid(find(id), me(), false, now())), 'Payment undone.'),
  'pay-tab': ({ tab }) => { ui.payTab = tab; render(); },
  'new-person': () => personDialog(), 'edit-person': ({ id }) => personDialog(state.users.find((u) => u.id === id)),
  'new-project': () => projectDialog(), 'edit-project': ({ id }) => projectDialog(state.projects.find((p) => p.id === id)),
  'clear-filter': () => { ui.filter = {}; render(); },
  csv: () => { download(`timesheets-${core.localISO()}.csv`, toCSV(core.reportRows(state, ui.filter)), 'text/csv;charset=utf-8'); toast('CSV downloaded.'); },
  xlsx: () => { download(`timesheets-${core.localISO()}.xlsx`, toXLSX(core.reportRows(state, ui.filter)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); toast('Excel file downloaded.'); },
};
document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-act]');
  if (el && !el.disabled) attempt(() => actions[el.dataset.act](el.dataset));
});
document.addEventListener('change', (event) => {
  const form = event.target.closest('[data-form="filter"]');
  if (!form) return;
  const name = event.target.name;
  ui.filter = Object.fromEntries(new FormData(form)); render();
  document.querySelector(`[data-form="filter"] [name="${name}"]`)?.focus();
});
render();
