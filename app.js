'use strict';
/* Ledger: a private, offline budget tracker. All data lives in this browser's localStorage. */

const KEY = 'ledger:v1';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
const round2 = (n) => Math.round((+n || 0) * 100) / 100;
const fmtCAD0 = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 });
const fmtCAD2 = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n, cents = true) => { const v = round2(n); return (v < 0 ? '\u2212' : '') + (cents ? fmtCAD2 : fmtCAD0).format(Math.abs(v)); };

/* ---------- dates ---------- */
const pad = (n) => String(n).padStart(2, '0');
const fmtD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayStr = () => fmtD(new Date());
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return fmtD(d); };
const monthKey = (s) => s.slice(0, 7);
const monthLabel = (k) => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' }); };
const shiftMonth = (k, n) => { const [y, m] = k.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
function dayLabel(s) {
  const t = todayStr();
  if (s === t) return 'Today';
  if (s === addDays(t, -1)) return 'Yesterday';
  if (s === addDays(t, 1)) return 'Tomorrow';
  const d = parseD(s);
  const opts = { weekday: 'short', month: 'short', day: 'numeric' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-CA', opts);
}
const PER_MONTH = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
const CYCLES = { weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly', quarterly: 'Every 3 months', yearly: 'Yearly' };
const CYCLE_SHORT = { weekly: '/wk', biweekly: '/2 wks', monthly: '/mo', quarterly: '/3 mo', yearly: '/yr' };
const perMonth = (r) => (+r.amount || 0) * (PER_MONTH[r.cycle] || 1);
function addCycle(s, r) {
  if (r.cycle === 'weekly') return addDays(s, 7);
  if (r.cycle === 'biweekly') return addDays(s, 14);
  const months = r.cycle === 'quarterly' ? 3 : r.cycle === 'yearly' ? 12 : 1;
  const d = parseD(s);
  const day = r.day || d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return fmtD(t);
}

/* ---------- icons ---------- */
const ICON = {
  alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  logo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V11M12 19V5M19 19v-5"/></svg>',
};

/* ---------- data ---------- */
const DEFAULT_CATS = [
  ['Rent', 'expense'], ['Groceries', 'expense'], ['Eating out', 'expense'], ['Coffee & snacks', 'expense'],
  ['Car & transport', 'expense'], ['Bills & utilities', 'expense'], ['Subscriptions', 'expense'], ['Shopping', 'expense'],
  ['Health', 'expense'], ['Entertainment', 'expense'], ['Other', 'expense'],
  ['Pay', 'income'], ['Business income', 'income'], ['Other income', 'income'], ['Savings transfer', 'transfer'],
];
const GROUPS = ['Subscription', 'Bill', 'Business tool'];
function freshData() {
  return {
    version: 1,
    settings: { theme: 'auto' },
    accounts: ['Credit card', 'Chequing', 'Cash'],
    categories: DEFAULT_CATS.map(([name, kind]) => ({ id: uid(), name, kind, budget: 0 })),
    transactions: [],
    recurring: [],
  };
}
function normalize(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.categories) || !Array.isArray(d.transactions)) throw new Error('This file is not a Ledger data file.');
  d.version = 1;
  d.settings = Object.assign({ theme: 'auto' }, d.settings || {});
  d.accounts = Array.isArray(d.accounts) ? d.accounts.map(String) : [];
  d.categories = d.categories.map((c) => ({ id: String(c.id || uid()), name: String(c.name || 'Untitled'), kind: ['expense', 'income', 'transfer'].includes(c.kind) ? c.kind : 'expense', budget: round2(c.budget) }));
  d.transactions = d.transactions.filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date)).map((t) => ({
    id: String(t.id || uid()), date: t.date, amount: round2(t.amount), type: ['expense', 'income', 'transfer'].includes(t.type) ? t.type : 'expense',
    categoryId: t.categoryId ? String(t.categoryId) : '', account: String(t.account || ''), note: String(t.note || ''), created: +t.created || 0,
  }));
  d.recurring = (Array.isArray(d.recurring) ? d.recurring : []).map((r) => ({
    id: String(r.id || uid()), name: String(r.name || 'Untitled'), amount: round2(r.amount), prevAmount: r.prevAmount ? round2(r.prevAmount) : 0,
    cycle: CYCLES[r.cycle] ? r.cycle : 'monthly', type: r.type === 'income' ? 'income' : 'expense',
    group: GROUPS.includes(r.group) ? r.group : 'Subscription', status: ['active', 'review', 'cancelled'].includes(r.status) ? r.status : 'active',
    nextDate: /^\d{4}-\d{2}-\d{2}$/.test(r.nextDate || '') ? r.nextDate : '', day: +r.day || 0,
    categoryId: r.categoryId ? String(r.categoryId) : '', account: String(r.account || ''), note: String(r.note || ''),
  }));
  return d;
}
function load() { try { const raw = localStorage.getItem(KEY); return raw ? normalize(JSON.parse(raw)) : null; } catch { return null; } }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch { toast('Could not save. Storage may be full.'); }
}

let db = load();
const ui = { tab: 'home', month: monthKey(todayStr()), q: '', ftype: 'all', fcat: null, bills: 'active' };

const cat = (id) => db.categories.find((c) => c.id === id);
const catName = (id) => cat(id)?.name || 'Uncategorized';
const catsOf = (kind) => db.categories.filter((c) => c.kind === kind);

function monthStats(k) {
  const tx = db.transactions.filter((t) => t.date.startsWith(k));
  let income = 0, spent = 0;
  const byCat = {};
  for (const t of tx) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') { spent += t.amount; byCat[t.categoryId] = (byCat[t.categoryId] || 0) + t.amount; }
  }
  return { tx, income: round2(income), spent: round2(spent), byCat };
}
const budgetTotal = () => catsOf('expense').reduce((s, c) => s + (c.budget || 0), 0);
const expectedIncome = () => db.recurring.filter((r) => r.type === 'income' && r.status !== 'cancelled').reduce((s, r) => s + perMonth(r), 0);

/* ---------- theme ---------- */
function applyTheme() {
  const t = db?.settings?.theme || 'auto';
  document.documentElement.dataset.theme = t;
}

/* ---------- render ---------- */
const TITLES = { home: 'Home', activity: 'Activity', bills: 'Bills & subs', plan: 'Plan', settings: 'Settings' };
const VIEWS = { home: viewHome, activity: viewActivity, bills: viewBills, plan: viewPlan, settings: viewSettings };

function render() {
  applyTheme();
  if (!db) return renderWelcome();
  document.body.classList.remove('welcome');
  $('#title').textContent = TITLES[ui.tab];
  $$('.tab').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === ui.tab ? 'page' : 'false'));
  $('#view').innerHTML = VIEWS[ui.tab]();
}

/* ---------- locked site data ---------- */
let vaultCache;
async function getVault() {
  if (vaultCache !== undefined) return vaultCache;
  try {
    const res = await fetch('data.vault', { cache: 'no-store' });
    vaultCache = res.ok ? await res.json() : null;
  } catch { vaultCache = null; }
  return vaultCache;
}
const normPass = (p) => String(p).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function unlockVault(pass) {
  const v = await getVault();
  if (!v) throw new Error('No locked data on this site.');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(normPass(pass)), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(v.salt), iterations: v.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(v.iv) }, key, b64(v.ct)); }
  catch { throw new Error('That passphrase didn\'t work.'); }
  return normalize(JSON.parse(new TextDecoder().decode(plain)));
}
const unlockFields = () => `
    <label class="field"><span>Passphrase</span><input type="password" name="pass" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required></label>
    <p class="form-hint">Not case sensitive. Your device remembers your data after this, so you only do it once.</p>
    <button class="btn primary block" type="submit">Unlock my data</button>`;
const unlockForm = (id) => `<form class="unlock" data-form="${id}">${unlockFields()}</form>`;
const useUnlocked = (data) => { db = data; save(); closeSheet(); ui.tab = 'home'; ui.month = monthKey(todayStr()); render(); toast('Your data is loaded'); };
async function submitUnlock(form, after) {
  const btn = form.querySelector('[type=submit]');
  const pass = new FormData(form).get('pass');
  if (!pass) return;
  btn.disabled = true; btn.textContent = 'Unlocking\u2026';
  try {
    const data = await unlockVault(pass);
    form.reset();
    after(data);
  } catch (err) {
    toast(err.message);
    btn.disabled = false; btn.textContent = 'Unlock my data';
    form.querySelector('input').select();
  }
}

function renderWelcome() {
  document.body.classList.add('welcome');
  $('#title').textContent = 'Ledger';
  const draw = (hasVault) => {
    if (db) return;
    $('#view').innerHTML = `
    <section class="card welcome-card">
      <div class="logo-mark">${ICON.logo}</div>
      <h2>Your money, at a glance</h2>
      <p class="muted">${hasVault ? 'Enter your passphrase to load your data onto this device.' : 'Track spending, bills and income from your phone. Your data stays on this device and is never uploaded.'}</p>
      ${hasVault ? unlockForm('unlock') + '<div class="welcome-alt"><button class="link" data-action="import">Import a file</button><button class="link" data-action="start-fresh">Start fresh</button></div>'
        : '<button class="btn primary block" data-action="import">Import my data file</button><button class="btn block" data-action="start-fresh">Start fresh</button>'}
    </section>`;
  };
  draw(!!vaultCache);
  if (vaultCache === undefined) getVault().then((v) => draw(!!v));
}

function monthSwitch() {
  const now = monthKey(todayStr());
  return `<div class="month-switch">
    <button class="ms-btn" data-action="month" data-n="-1" aria-label="Previous month">${ICON.left}</button>
    <div class="ms-center"><span class="ms-label">${esc(monthLabel(ui.month))}</span>${ui.month !== now ? '<button class="ms-now" data-action="month-now">Back to this month</button>' : ''}</div>
    <button class="ms-btn" data-action="month" data-n="1" aria-label="Next month">${ICON.right}</button>
  </div>`;
}

function meterHTML(value, max, cls = '') {
  const p = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return `<div class="meter ${cls}" role="meter" aria-valuemin="0" aria-valuemax="${round2(max)}" aria-valuenow="${round2(value)}"><span style="width:${p.toFixed(1)}%"></span></div>`;
}

function txRow(t) {
  const c = cat(t.categoryId);
  const name = t.note || c?.name || 'Untitled';
  const isIn = t.type === 'income' || (t.type === 'expense' && t.amount < 0);
  const sign = t.type === 'transfer' ? '' : isIn ? '+' : '\u2212';
  const initial = (name.trim()[0] || '?').toUpperCase();
  return `<li><button class="row" data-action="edit-tx" data-id="${esc(t.id)}">
    <span class="avatar ${t.type}" aria-hidden="true">${esc(initial)}</span>
    <span class="row-main"><span class="row-title">${esc(name)}</span><span class="row-sub">${esc(c?.name || 'Uncategorized')}${t.account ? ' \u00b7 ' + esc(t.account) : ''}</span></span>
    <span class="amt ${isIn ? 'pos' : ''}">${sign}${money(Math.abs(t.amount))}</span>
  </button></li>`;
}

/* Home */
function viewHome() {
  const s = monthStats(ui.month);
  const left = s.income - s.spent;
  const bt = budgetTotal();
  const isNow = ui.month === monthKey(todayStr());
  const hero = `<section class="card hero">
    <div class="hero-label">${isNow ? 'Left this month' : 'Left over'}</div>
    <div class="hero-num ${left < 0 ? 'neg' : ''}">${money(left)}</div>
    <div class="hero-row">
      <div class="stat"><div class="stat-label"><span class="dot in"></span>Money in</div><div class="stat-num pos">${money(s.income)}</div></div>
      <div class="stat"><div class="stat-label"><span class="dot out"></span>Spent</div><div class="stat-num">${money(s.spent)}</div></div>
    </div>
    ${bt > 0 ? `<div class="meter-wrap">${meterHTML(s.spent, bt, s.spent > bt ? 'over' : '')}<div class="meter-label">${money(s.spent, false)} of your ${money(bt, false)} monthly budget${s.spent > bt ? ' (over)' : ''}</div></div>` : ''}
  </section>`;
  return monthSwitch() + hero + (isNow ? upcomingCard() : '') + budgetsCard(s) + recentCard(s);
}

function upcomingCard() {
  const lim = addDays(todayStr(), 10);
  const items = db.recurring.filter((r) => r.status !== 'cancelled' && r.nextDate && r.nextDate <= lim && r.amount > 0)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  if (!items.length) return '';
  const t = todayStr();
  return `<section class="card"><div class="card-head"><h2>Coming up</h2><span class="muted small">Next 10 days</span></div>
    <ul class="list">${items.map((r) => {
      const overdue = r.nextDate < t;
      return `<li class="row">
        <div class="row-main"><span class="row-title">${esc(r.name)}</span><span class="row-sub ${overdue ? 'overdue' : ''}">${overdue ? 'Was due ' : ''}${esc(dayLabel(r.nextDate))}${r.account ? ' \u00b7 ' + esc(r.account) : ''}</span></div>
        <div class="row-end"><span class="amt ${r.type === 'income' ? 'pos' : ''}">${r.type === 'income' ? '+' : ''}${money(r.amount)}</span>
          <div class="row-btns"><button class="chip-btn ghost" data-action="skip-rec" data-id="${esc(r.id)}">Skip</button><button class="chip-btn" data-action="log-rec" data-id="${esc(r.id)}">${r.type === 'income' ? 'Received' : 'Paid'}</button></div>
        </div></li>`;
    }).join('')}</ul></section>`;
}

function budgetsCard(s) {
  const rows = catsOf('expense').filter((c) => c.budget > 0 || s.byCat[c.id])
    .map((c) => ({ c, spent: s.byCat[c.id] || 0 }))
    .sort((a, b) => (b.c.budget > 0) - (a.c.budget > 0) || b.spent / (b.c.budget || 1e9) - a.spent / (a.c.budget || 1e9) || b.spent - a.spent);
  if (s.byCat['']) rows.push({ c: { id: '', name: 'Uncategorized', budget: 0 }, spent: s.byCat[''] });
  if (!rows.length) return `<section class="card"><div class="empty"><h3>No budgets yet</h3><p>Set a monthly amount for each category so you can see what's left.</p><button class="btn primary" data-action="tab" data-tab="plan">Set budgets</button></div></section>`;
  return `<section class="card"><div class="card-head"><h2>Budgets</h2><button class="link" data-action="tab" data-tab="plan">Edit</button></div>
    <ul class="budget-list">${rows.map(({ c, spent }) => {
      const rem = c.budget - spent;
      const over = c.budget > 0 && rem <= -1;
      const onBudget = c.budget > 0 && Math.abs(rem) < 1;
      return `<li><button class="budget-row" data-action="filter-cat" data-id="${esc(c.id)}">
        <div class="br-top"><span class="br-name">${esc(c.name)}</span><span class="br-amt">${money(spent, false)}${c.budget ? `<span class="muted"> / ${money(c.budget, false)}</span>` : ''}</span></div>
        ${c.budget ? meterHTML(spent, c.budget, over ? 'over' : '') + `<div class="br-sub ${over ? 'over-text' : ''}">${over ? ICON.alert + ' Over by ' + money(-rem, false) : onBudget ? 'Right on budget' : money(rem, false) + ' left'}</div>` : '<div class="br-sub">No budget set</div>'}
      </button></li>`;
    }).join('')}</ul></section>`;
}

function recentCard(s) {
  const tx = s.tx.slice().sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created).slice(0, 5);
  if (!tx.length) return `<section class="card"><div class="empty"><h3>Nothing logged ${ui.month === monthKey(todayStr()) ? 'yet this month' : 'this month'}</h3><p>Tap + to add a purchase or a payday.</p></div></section>`;
  return `<section class="card"><div class="card-head"><h2>Recent</h2><button class="link" data-action="tab" data-tab="activity">See all</button></div><ul class="list">${tx.map(txRow).join('')}</ul></section>`;
}

/* Activity */
function viewActivity() {
  const fc = ui.fcat !== null ? `<button class="filter-chip" data-action="clear-cat">${esc(ui.fcat ? catName(ui.fcat) : 'Uncategorized')} ${ICON.close}<span class="skip">Clear filter</span></button>` : '';
  return monthSwitch() + `<div class="toolbar">
      <label class="search">${ICON.search}<input id="q" type="search" placeholder="Search all transactions" value="${esc(ui.q)}" autocomplete="off" aria-label="Search all transactions"></label>
      <div class="seg" role="group" aria-label="Show">
        ${[['all', 'All'], ['expense', 'Spent'], ['income', 'Money in']].map(([v, l]) => `<button data-action="ftype" data-v="${v}" aria-pressed="${ui.ftype === v}">${l}</button>`).join('')}
      </div>
      ${fc}
    </div><div id="act-list">${activityList()}</div>`;
}
function activityList() {
  let tx = ui.q ? db.transactions.slice() : db.transactions.filter((t) => t.date.startsWith(ui.month));
  if (ui.ftype !== 'all') tx = tx.filter((t) => t.type === ui.ftype);
  if (ui.fcat !== null) tx = tx.filter((t) => (t.categoryId || '') === ui.fcat);
  if (ui.q) {
    const q = ui.q.toLowerCase();
    tx = tx.filter((t) => `${t.note} ${catName(t.categoryId)} ${t.account} ${t.amount}`.toLowerCase().includes(q));
  }
  tx.sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  if (!tx.length) return `<section class="card" style="margin-top:14px"><div class="empty"><h3>No transactions</h3><p>${ui.q ? 'Nothing matches that search.' : 'Nothing logged for this month and filter.'}</p></div></section>`;
  const out = tx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const inn = tx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const groups = new Map();
  for (const t of tx) { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); }
  let html = `<div class="summary-line" style="margin-top:14px"><span>${tx.length} transaction${tx.length === 1 ? '' : 's'}${ui.q ? ', all months' : ''}</span><span>${inn ? '+' + money(inn, false) + ' in \u00b7 ' : ''}${money(out, false)} spent</span></div>`;
  for (const [date, list] of groups) {
    const dayOut = list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    html += `<div class="day-head"><span>${esc(dayLabel(date))}</span><span>${dayOut ? money(dayOut) : ''}</span></div><section class="card day-group"><ul class="list">${list.map(txRow).join('')}</ul></section>`;
  }
  return html;
}

/* Bills & subscriptions */
function viewBills() {
  const exp = db.recurring.filter((r) => r.type === 'expense');
  const live = exp.filter((r) => r.status !== 'cancelled');
  const mo = live.reduce((s, r) => s + perMonth(r), 0);
  const cut = exp.filter((r) => r.status === 'cancelled').reduce((s, r) => s + perMonth(r), 0)
    + live.filter((r) => r.prevAmount > r.amount).reduce((s, r) => s + (r.prevAmount - r.amount) * (PER_MONTH[r.cycle] || 1), 0);
  const byGroup = GROUPS.map((g, i) => ({ g, v: live.filter((r) => r.group === g).reduce((s, r) => s + perMonth(r), 0), color: `var(--s${i + 1})` }));
  const counts = { active: exp.filter((r) => r.status === 'active').length, review: exp.filter((r) => r.status === 'review').length, cancelled: exp.filter((r) => r.status === 'cancelled').length };
  const hero = `<section class="card bills-hero">
    <div class="hero-label">Bills and subscriptions</div>
    <div class="hero-num">${money(mo)}<span class="muted" style="font-size:17px;font-weight:550"> a month</span></div>
    <div class="hero-row">
      <div class="stat"><div class="stat-label">Per year</div><div class="stat-num">${money(mo * 12, false)}</div></div>
      <div class="stat"><div class="stat-label">You've cut</div><div class="stat-num pos">${money(cut, false)}/mo</div></div>
    </div>
    ${mo > 0 ? `<div class="share-bar" role="img" aria-label="Split by type: ${byGroup.map((b) => `${b.g} ${money(b.v, false)}`).join(', ')}">${byGroup.filter((b) => b.v > 0).map((b) => `<span title="${esc(b.g)}: ${money(b.v)} a month" style="flex:${b.v.toFixed(2)};background:${b.color}"></span>`).join('')}</div>
    <ul class="legend">${byGroup.map((b) => `<li><span class="sw" style="background:${b.color}"></span>${esc(b.g)}s<span class="lv">${money(b.v)}</span></li>`).join('')}</ul>` : ''}
  </section>`;
  const tabs = `<div class="seg" role="group" aria-label="Show">${[['active', 'Active'], ['review', 'To review'], ['cancelled', 'Cancelled']].map(([v, l]) => `<button data-action="bills-filter" data-v="${v}" aria-pressed="${ui.bills === v}">${l} <span class="muted">${counts[v]}</span></button>`).join('')}</div>`;
  const items = exp.filter((r) => r.status === ui.bills);
  let list = '';
  if (!items.length) {
    list = `<section class="card"><div class="empty"><h3>${ui.bills === 'cancelled' ? 'Nothing cancelled yet' : ui.bills === 'review' ? 'Nothing to review' : 'No bills or subscriptions'}</h3><p>${ui.bills === 'active' ? 'Add rent, phone, streaming and anything else that repeats.' : 'Mark an item as "To review" or "Cancelled" from its details.'}</p></div></section>`;
  } else {
    for (const g of GROUPS) {
      const gi = items.filter((r) => r.group === g).sort((a, b) => perMonth(b) - perMonth(a));
      if (!gi.length) continue;
      const total = gi.reduce((s, r) => s + perMonth(r), 0);
      list += `<div class="section-label split"><span>${esc(g)}s</span><span class="sl-amt">${money(total)}/mo</span></div><section class="card day-group"><ul class="list">${gi.map(billRow).join('')}</ul></section>`;
    }
  }
  return hero + tabs + list + `<button class="btn block" style="margin-top:16px" data-action="add-rec" data-type="expense">${ICON.plus} Add a bill or subscription</button>`;
}
function billRow(r) {
  const cancelled = r.status === 'cancelled';
  const sub = [CYCLES[r.cycle]];
  if (!cancelled && r.nextDate) sub.push('next ' + dayLabel(r.nextDate));
  if (r.account) sub.push(r.account);
  const saved = r.prevAmount > r.amount && !cancelled ? `<span class="pill saved">was ${money(r.prevAmount, false)}</span>` : '';
  return `<li><button class="row" data-action="edit-rec" data-id="${esc(r.id)}">
    <span class="row-main"><span class="row-title ${cancelled ? 'strike' : ''}">${esc(r.name)} ${r.group === 'Business tool' && !cancelled ? '<span class="pill biz">Business</span>' : ''} ${saved}</span><span class="row-sub">${esc(sub.join(' \u00b7 '))}</span></span>
    <span class="row-end"><span class="amt ${cancelled ? 'strike' : ''}">${money(perMonth(r))}<span class="per">/mo</span></span>${r.cycle !== 'monthly' ? `<span class="amt-sub">${money(r.amount)} ${CYCLE_SHORT[r.cycle]}</span>` : ''}</span>
  </button></li>`;
}

/* Plan */
function viewPlan() {
  const inc = expectedIncome();
  const bt = budgetTotal();
  const left = inc - bt;
  const incomes = db.recurring.filter((r) => r.type === 'income').sort((a, b) => perMonth(b) - perMonth(a));
  const plan = `<section class="card"><div class="card-head"><h2>Monthly plan</h2></div>
    <div class="plan-rows">
      <div class="plan-row"><span>Expected income</span><span class="num">${money(inc)}</span></div>
      <div class="plan-row"><span>Budgeted spending</span><span class="num">\u2212${money(bt)}</span></div>
      <div class="plan-row total"><span>${left >= 0 ? 'Left to save' : 'Short each month'}</span><span class="num ${left >= 0 ? 'pos' : 'neg'}">${money(Math.abs(left))}</span></div>
    </div></section>`;
  const income = `<section class="card"><div class="card-head"><h2>Income</h2><span class="muted small">Monthly equivalent</span></div>
    ${incomes.length ? `<ul class="list">${incomes.map((r) => `<li><button class="row" data-action="edit-rec" data-id="${esc(r.id)}">
      <span class="row-main"><span class="row-title ${r.status === 'cancelled' ? 'strike' : ''}">${esc(r.name)} ${r.status === 'review' ? '<span class="pill review">Not counted yet</span>' : ''}</span><span class="row-sub">${esc(money(r.amount) + ' ' + CYCLES[r.cycle].toLowerCase())}${r.nextDate && r.status !== 'cancelled' ? ' \u00b7 next ' + esc(dayLabel(r.nextDate)) : ''}</span></span>
      <span class="amt pos ${r.status !== 'active' ? 'strike' : ''}">${money(perMonth(r))}</span></button></li>`).join('')}</ul>` : '<p class="muted">Add your paycheque and any other money that comes in regularly.</p>'}
    <button class="add-row" data-action="add-rec" data-type="income">${ICON.plus} Add income</button></section>`;
  const exp = catsOf('expense');
  const recByCat = {};
  for (const r of db.recurring) if (r.type === 'expense' && r.status !== 'cancelled') recByCat[r.categoryId] = (recByCat[r.categoryId] || 0) + perMonth(r);
  const budgets = `<section class="card"><div class="card-head"><h2>Budgets</h2><span class="muted small">Per month</span></div>
    ${exp.map((c) => `<div class="budget-edit">
      <button class="be-name" data-action="edit-cat" data-id="${esc(c.id)}">${esc(c.name)}${recByCat[c.id] ? `<span class="be-hint">${money(recByCat[c.id], false)} in bills</span>` : ''}</button>
      <label class="money-input"><span>$</span><input type="text" inputmode="decimal" data-budget="${esc(c.id)}" value="${c.budget ? round2(c.budget) : ''}" placeholder="0" aria-label="Budget for ${esc(c.name)}"></label>
    </div>`).join('')}
    <button class="add-row" data-action="add-cat">${ICON.plus} Add category</button></section>`;
  const other = [...catsOf('income'), ...catsOf('transfer')];
  const otherCats = `<section class="card"><div class="card-head"><h2>Income and transfer categories</h2></div><ul class="list">${other.map((c) => `<li><button class="row" data-action="edit-cat" data-id="${esc(c.id)}"><span class="row-main"><span class="row-title">${esc(c.name)}</span><span class="row-sub">${c.kind === 'income' ? 'Income' : 'Transfer, not counted as income or spending'}</span></span></button></li>`).join('')}</ul>
    <button class="add-row" data-action="add-cat" data-kind="income">${ICON.plus} Add category</button></section>`;
  return plan + income + budgets + otherCats;
}

/* Settings */
function viewSettings() {
  const t = db.settings.theme;
  return `<section class="card"><div class="card-head"><h2>Appearance</h2></div>
      <div class="setting-row"><span>Theme</span><div class="seg" role="group" aria-label="Theme">${[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-action="theme" data-v="${v}" aria-pressed="${t === v}">${l}</button>`).join('')}</div></div>
    </section>
    <section class="card"><div class="card-head"><h2>Accounts and cards</h2></div>
      <ul class="list">${db.accounts.map((a, i) => `<li class="setting-row"><span>${esc(a)}</span><button class="remove-btn" data-action="del-account" data-i="${i}" aria-label="Remove ${esc(a)}">${ICON.trash}</button></li>`).join('')}</ul>
      <form class="inline-form" data-form="account"><input name="name" placeholder="Add an account or card" autocomplete="off" required><button class="btn primary" type="submit">Add</button></form>
    </section>
    <section class="card"><div class="card-head"><h2>Your data</h2></div>
      <p class="note" style="margin-top:0">Everything is saved in this browser on this device only. Nothing is sent anywhere. Export a backup now and then, and use it to move your data to another phone or computer.</p>
      <div class="sheet-actions">
        <button class="btn" data-action="export">Export backup</button>
        <button class="btn" data-action="import">Import a file</button>
        ${vaultCache ? '<button class="btn" data-action="reload-vault">Reload my locked data from the site</button>' : ''}
        <button class="btn danger" data-action="reset">Erase all data on this device</button>
      </div>
      <p class="note">${db.transactions.length} transactions, ${db.recurring.length} bills and income items, ${db.categories.length} categories.</p>
    </section>`;
}

/* ---------- sheets ---------- */
let sheetCleanup = null;
function openSheet(title, body, onSubmit, onMount) {
  closeSheet();
  const root = $('#sheet-root');
  root.innerHTML = `<div class="backdrop" data-action="sheet-close"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="grabber" aria-hidden="true"></div>
      <div class="sheet-head"><h2 id="sheet-title">${esc(title)}</h2><button class="icon-btn" data-action="sheet-close" aria-label="Close">${ICON.close}</button></div>
      <form id="sheet-form" novalidate>${body}</form>
    </div>`;
  const form = $('#sheet-form');
  form.addEventListener('submit', (e) => { e.preventDefault(); if (onSubmit(new FormData(form), form) !== false) closeSheet(); });
  const onKey = (e) => { if (e.key === 'Escape') closeSheet(); };
  document.addEventListener('keydown', onKey);
  const prevFocus = document.activeElement;
  sheetCleanup = () => { document.removeEventListener('keydown', onKey); prevFocus?.focus?.({ preventScroll: true }); };
  document.body.style.overflow = 'hidden';
  if (onMount) onMount(form);
  const first = form.querySelector('[autofocus]') || $('.sheet-head .icon-btn');
  first?.focus({ preventScroll: true });
}
function closeSheet() {
  const root = $('#sheet-root');
  if (!root.innerHTML) return;
  root.innerHTML = '';
  document.body.style.overflow = '';
  sheetCleanup?.(); sheetCleanup = null;
}
const options = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
const accountOptions = (sel) => options([['', 'None'], ...db.accounts.map((a) => [a, a]), ...(sel && !db.accounts.includes(sel) ? [[sel, sel]] : [])], sel || '');
const parseAmount = (v) => { const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? round2(n) : NaN; };

function catChips(kind, sel) {
  const list = catsOf(kind);
  if (!list.length) return '<p class="muted small">No categories of this kind yet. Add one on the Plan tab.</p>';
  return list.map((c) => `<label><input type="radio" name="categoryId" value="${esc(c.id)}" ${c.id === sel ? 'checked' : ''}><span>${esc(c.name)}</span></label>`).join('');
}

function txSheet(t) {
  const isNew = !t;
  t = t || { type: 'expense', amount: '', date: todayStr(), account: db.settings.lastAccount || '', note: '', categoryId: '' };
  const body = `
    <div class="seg" role="radiogroup" aria-label="Type" style="margin-bottom:6px">
      ${[['expense', 'Spent'], ['income', 'Money in'], ['transfer', 'Transfer']].map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
    </div>
    <div class="amount-field"><span>$</span><input name="amount" inputmode="decimal" placeholder="0.00" value="${t.amount !== '' ? Math.abs(t.amount) : ''}" aria-label="Amount" autocomplete="off" ${isNew ? 'autofocus' : ''}></div>
    <label class="field"><span>What was it?</span><input name="note" value="${esc(t.note)}" placeholder="e.g. Walmart, Tim Hortons" autocomplete="off" maxlength="80"></label>
    <div class="field"><span class="field-label">Category</span><div class="chips" id="cat-chips">${catChips(t.type, t.categoryId)}</div></div>
    <div class="field-row">
      <label class="field"><span>Date</span><input type="date" name="date" value="${esc(t.date)}" required></label>
      <label class="field"><span>Account</span><select name="account">${accountOptions(t.account)}</select></label>
    </div>
    ${t.type === 'expense' && t.amount < 0 ? '<p class="form-hint">This is a refund. It reduces your spending.</p>' : ''}
    <div class="sheet-actions"><button class="btn primary block" type="submit">${isNew ? 'Add' : 'Save'}</button>${isNew ? '' : `<button class="btn danger block" type="button" data-action="del-tx" data-id="${esc(t.id)}">${ICON.trash} Delete</button>`}</div>`;
  openSheet(isNew ? 'Add transaction' : 'Edit transaction', body, (fd) => {
    let amount = parseAmount(fd.get('amount'));
    if (!amount || Number.isNaN(amount)) { toast('Enter an amount.'); $('[name=amount]').focus(); return false; }
    if (!isNew && t.type === 'expense' && t.amount < 0 && fd.get('type') === 'expense') amount = -Math.abs(amount);
    else amount = Math.abs(amount);
    const rec = { type: fd.get('type'), amount, note: String(fd.get('note') || '').trim(), categoryId: fd.get('categoryId') || '', date: fd.get('date') || todayStr(), account: fd.get('account') || '' };
    if (isNew) db.transactions.push({ id: uid(), created: Date.now(), ...rec });
    else Object.assign(db.transactions.find((x) => x.id === t.id), rec);
    if (rec.account) db.settings.lastAccount = rec.account;
    save();
    if (isNew && monthKey(rec.date) !== ui.month) ui.month = monthKey(rec.date);
    render();
    toast(isNew ? 'Added' : 'Saved');
  }, (form) => {
    form.addEventListener('change', (e) => {
      if (e.target.name === 'type') $('#cat-chips').innerHTML = catChips(e.target.value, '');
    });
  });
}

function recSheet(r, type) {
  const isNew = !r;
  r = r || { name: '', amount: '', cycle: 'monthly', type: type || 'expense', group: 'Subscription', status: 'active', nextDate: '', categoryId: '', account: '', note: '' };
  const isIncome = r.type === 'income';
  const body = `
    <label class="field"><span>Name</span><input name="name" value="${esc(r.name)}" placeholder="${isIncome ? 'e.g. Paycheque' : 'e.g. Netflix, phone bill'}" required maxlength="60" ${isNew ? 'autofocus' : ''}></label>
    <div class="field-row">
      <label class="field"><span>Amount</span><input name="amount" inputmode="decimal" value="${r.amount !== '' ? r.amount : ''}" placeholder="0.00" required></label>
      <label class="field"><span>How often</span><select name="cycle">${options(Object.entries(CYCLES), r.cycle)}</select></label>
    </div>
    ${isIncome ? '' : `<div class="field"><span class="field-label">Type</span><div class="seg" role="radiogroup" aria-label="Type">${GROUPS.map((g) => `<label><input type="radio" name="group" value="${g}" ${r.group === g ? 'checked' : ''}><span>${g === 'Business tool' ? 'Business' : g}</span></label>`).join('')}</div></div>`}
    <div class="field"><span class="field-label">Status</span><div class="seg" role="radiogroup" aria-label="Status">
      ${[['active', isIncome ? 'Counting' : 'Active'], ['review', isIncome ? 'Not yet' : 'Review'], ['cancelled', isIncome ? 'Ended' : 'Cancelled']].map(([v, l]) => `<label><input type="radio" name="status" value="${v}" ${r.status === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
    </div></div>
    ${isIncome ? '<p class="form-hint">Only items set to Counting go into your expected income.</p>' : ''}
    <div class="field-row">
      <label class="field"><span>Next date</span><input type="date" name="nextDate" value="${esc(r.nextDate)}"></label>
      <label class="field"><span>Account</span><select name="account">${accountOptions(r.account)}</select></label>
    </div>
    <label class="field"><span>Category</span><select name="categoryId">${options([['', 'None'], ...catsOf(r.type).map((c) => [c.id, c.name])], r.categoryId)}</select></label>
    <label class="field"><span>Notes</span><input name="note" value="${esc(r.note)}" placeholder="Optional" maxlength="120"></label>
    ${r.prevAmount > 0 ? `<p class="form-hint">Was ${money(r.prevAmount)} before you reduced it.</p>` : ''}
    <div class="sheet-actions"><button class="btn primary block" type="submit">${isNew ? 'Add' : 'Save'}</button>${isNew ? '' : `<button class="btn danger block" type="button" data-action="del-rec" data-id="${esc(r.id)}">${ICON.trash} Delete</button>`}</div>`;
  openSheet(isNew ? (isIncome ? 'Add income' : 'Add bill or subscription') : r.name, body, (fd) => {
    const amount = parseAmount(fd.get('amount'));
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast('Give it a name.'); return false; }
    if (Number.isNaN(amount) || amount < 0) { toast('Enter an amount.'); return false; }
    const rec = {
      name, amount, cycle: fd.get('cycle'), type: r.type, group: isIncome ? 'Subscription' : fd.get('group') || 'Subscription',
      status: fd.get('status') || 'active', nextDate: fd.get('nextDate') || '', account: fd.get('account') || '',
      categoryId: fd.get('categoryId') || '', note: String(fd.get('note') || '').trim(),
    };
    if (rec.nextDate) rec.day = parseD(rec.nextDate).getDate();
    if (isNew) db.recurring.push({ id: uid(), prevAmount: 0, ...rec });
    else {
      const cur = db.recurring.find((x) => x.id === r.id);
      if (!cur.prevAmount && rec.amount < cur.amount && rec.type === 'expense') rec.prevAmount = cur.amount;
      if (cur.prevAmount && rec.amount >= cur.prevAmount) rec.prevAmount = 0;
      Object.assign(cur, rec);
    }
    save(); render(); toast(isNew ? 'Added' : 'Saved');
  });
}

function catSheet(c, kind) {
  const isNew = !c;
  c = c || { name: '', kind: kind || 'expense', budget: 0 };
  const used = isNew ? 0 : db.transactions.filter((t) => t.categoryId === c.id).length;
  const body = `
    <label class="field"><span>Name</span><input name="name" value="${esc(c.name)}" required maxlength="40" ${isNew ? 'autofocus' : ''}></label>
    <div class="field"><span class="field-label">Kind</span><div class="seg" role="radiogroup" aria-label="Kind">
      ${[['expense', 'Spending'], ['income', 'Income'], ['transfer', 'Transfer']].map(([v, l]) => `<label><input type="radio" name="kind" value="${v}" ${c.kind === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
    </div></div>
    <label class="field"><span>Monthly budget (spending only)</span><input name="budget" inputmode="decimal" value="${c.budget || ''}" placeholder="0"></label>
    ${used ? `<p class="form-hint">${used} transaction${used === 1 ? '' : 's'} use this category. Deleting it leaves them uncategorized.</p>` : ''}
    <div class="sheet-actions"><button class="btn primary block" type="submit">${isNew ? 'Add' : 'Save'}</button>${isNew ? '' : `<button class="btn danger block" type="button" data-action="del-cat" data-id="${esc(c.id)}">${ICON.trash} Delete category</button>`}</div>`;
  openSheet(isNew ? 'Add category' : 'Edit category', body, (fd) => {
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast('Give it a name.'); return false; }
    const b = parseAmount(fd.get('budget'));
    const rec = { name, kind: fd.get('kind') || 'expense', budget: Number.isNaN(b) ? 0 : Math.max(0, b) };
    if (rec.kind !== 'expense') rec.budget = 0;
    if (isNew) db.categories.push({ id: uid(), ...rec });
    else Object.assign(db.categories.find((x) => x.id === c.id), rec);
    save(); render(); toast('Saved');
  });
}

/* ---------- undo + toast ---------- */
let toastTimer = null;
let undoFn = null;
function toast(msg, undo) {
  const el = $('#toast');
  undoFn = undo || null;
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-action="undo">Undo</button>' : ''}`;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); undoFn = null; }, undo ? 5000 : 1800);
}
function removeWithUndo(listName, id, label) {
  const list = db[listName];
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [item] = list.splice(i, 1);
  save(); closeSheet(); render();
  toast(`${label} deleted`, () => { db[listName].splice(i, 0, item); save(); render(); });
}

/* ---------- actions ---------- */
function download(name, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const actions = {
  tab: (el) => { ui.tab = el.dataset.tab; if (ui.tab !== 'activity') ui.fcat = null; render(); window.scrollTo({ top: 0 }); },
  month: (el) => { ui.month = shiftMonth(ui.month, +el.dataset.n); render(); },
  'month-now': () => { ui.month = monthKey(todayStr()); render(); },
  'add-tx': () => txSheet(null),
  'edit-tx': (el) => txSheet(db.transactions.find((t) => t.id === el.dataset.id)),
  'del-tx': (el) => removeWithUndo('transactions', el.dataset.id, 'Transaction'),
  'filter-cat': (el) => { ui.fcat = el.dataset.id; ui.ftype = 'all'; ui.q = ''; ui.tab = 'activity'; render(); window.scrollTo({ top: 0 }); },
  'clear-cat': () => { ui.fcat = null; render(); },
  ftype: (el) => { ui.ftype = el.dataset.v; render(); },
  'bills-filter': (el) => { ui.bills = el.dataset.v; render(); },
  'add-rec': (el) => recSheet(null, el.dataset.type),
  'edit-rec': (el) => recSheet(db.recurring.find((r) => r.id === el.dataset.id)),
  'del-rec': (el) => removeWithUndo('recurring', el.dataset.id, 'Item'),
  'log-rec': (el) => {
    const r = db.recurring.find((x) => x.id === el.dataset.id);
    const date = r.nextDate <= todayStr() ? r.nextDate : todayStr();
    const t = { id: uid(), created: Date.now(), type: r.type, amount: r.amount, note: r.name, categoryId: r.categoryId, account: r.account, date };
    db.transactions.push(t);
    const prevNext = r.nextDate;
    r.nextDate = addCycle(r.nextDate, r);
    save(); render();
    toast(`Logged ${r.name}`, () => { db.transactions = db.transactions.filter((x) => x.id !== t.id); r.nextDate = prevNext; save(); render(); });
  },
  'skip-rec': (el) => {
    const r = db.recurring.find((x) => x.id === el.dataset.id);
    const prevNext = r.nextDate;
    r.nextDate = addCycle(r.nextDate, r);
    save(); render();
    toast(`Skipped to ${dayLabel(r.nextDate)}`, () => { r.nextDate = prevNext; save(); render(); });
  },
  'add-cat': (el) => catSheet(null, el.dataset.kind),
  'edit-cat': (el) => catSheet(db.categories.find((c) => c.id === el.dataset.id)),
  'del-cat': (el) => {
    const id = el.dataset.id;
    const i = db.categories.findIndex((c) => c.id === id);
    const [c] = db.categories.splice(i, 1);
    const touched = db.transactions.filter((t) => t.categoryId === id);
    const touchedR = db.recurring.filter((r) => r.categoryId === id);
    touched.forEach((t) => { t.categoryId = ''; });
    touchedR.forEach((r) => { r.categoryId = ''; });
    save(); closeSheet(); render();
    toast('Category deleted', () => { db.categories.splice(i, 0, c); touched.forEach((t) => { t.categoryId = id; }); touchedR.forEach((r) => { r.categoryId = id; }); save(); render(); });
  },
  theme: (el) => { db.settings.theme = el.dataset.v; save(); render(); },
  'del-account': (el) => { const i = +el.dataset.i; const [a] = db.accounts.splice(i, 1); save(); render(); toast(`${a} removed`, () => { db.accounts.splice(i, 0, a); save(); render(); }); },
  export: () => { download(`ledger-backup-${todayStr()}.json`, JSON.stringify(db, null, 1)); toast('Backup exported'); },
  import: () => $('#import-file').click(),
  reset: () => {
    if (!confirm('Erase every transaction, bill and setting on this device? Export a backup first if you might want them back.')) return;
    localStorage.removeItem(KEY); db = null; ui.tab = 'home'; render();
  },
  'reload-vault': () => {
    openSheet('Reload locked data', `<p class="note" style="margin-top:0">This replaces everything on this device with the locked copy on the site. Export a backup first if you've added anything you want to keep.</p>` + unlockFields(), (fd, form) => {
      submitUnlock(form, (data) => { if (confirm('Replace the data on this device with the locked copy?')) useUnlocked(data); });
      return false;
    }, (form) => form.querySelector('input').focus());
  },
  'start-fresh': () => { db = freshData(); save(); ui.tab = 'plan'; render(); toast('Set your budgets to get started'); },
  'sheet-close': () => closeSheet(),
  undo: () => { const f = undoFn; undoFn = null; $('#toast').classList.remove('show'); f?.(); },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el); }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { ui.q = e.target.value.trim(); $('#act-list').innerHTML = activityList(); }
});

document.addEventListener('change', (e) => {
  const id = e.target.dataset?.budget;
  if (id) {
    const c = cat(id);
    const v = parseAmount(e.target.value);
    c.budget = Number.isNaN(v) ? 0 : Math.max(0, v);
    save();
    const y = window.scrollY;
    render();
    window.scrollTo({ top: y });
    toast(`${c.name}: ${money(c.budget, false)} a month`);
  }
});

document.addEventListener('submit', (e) => {
  const f = e.target.dataset?.form;
  if (f === 'unlock') {
    e.preventDefault();
    submitUnlock(e.target, useUnlocked);
    return;
  }
  if (f === 'account') {
    e.preventDefault();
    const name = String(new FormData(e.target).get('name') || '').trim();
    if (name && !db.accounts.includes(name)) { db.accounts.push(name); save(); render(); toast('Added'); }
  }
});

$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = normalize(JSON.parse(await file.text()));
    if (db && !confirm(`Replace the data on this device with "${file.name}"? It has ${data.transactions.length} transactions and ${data.recurring.length} bills and income items.`)) return;
    db = data; save(); ui.tab = 'home'; ui.month = monthKey(todayStr()); render();
    toast('Imported');
  } catch (err) {
    toast(err.message.startsWith('This file') ? err.message : 'That file could not be read.');
  }
});

render();
getVault().then(() => { if (db && ui.tab === 'settings') render(); });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
