// Truckin' Tasty app: client side. All data lives on the server (Postgres).
const state = { token: localStorage.getItem('tt_token') || '', user: null, view: 'clock', loginUsers: [], menu: [], recipes: [], day: null, dayDate: nairobiToday(), payroll: null, periodOffset: 0, staff: [], shifts: [], dashboard: null, openRecipe: null, editingShift: null };

function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function money(n) { return 'KSh ' + Number(n || 0).toLocaleString('en-KE'); }
function nairobiToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDaysStr(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function comingThursday() {
  const today = nairobiToday();
  const d = new Date(today + 'T12:00:00Z');
  const daysToThursday = (4 - d.getUTCDay() + 7) % 7;
  return addDaysStr(today, daysToThursday);
}
function periodForOffset(offset) {
  const end = addDaysStr(comingThursday(), offset * 14);
  return { start: addDaysStr(end, -13), end };
}
function nairobiTime(iso) {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}
function nairobiDate(iso) {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}
// Nairobi wall-clock value for a datetime-local style input (YYYY-MM-DDTHH:MM).
function nairobiWall(iso) {
  if (!iso) return '';
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const get = (t) => (p.find(x => x.type === t) || {}).value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}
function toast(msg, isErr) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (isErr ? ' err' : '');
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3200);
}

async function api(path, opts) {
  const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json', 'x-token': state.token } }, opts || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

// ---- Theme --------------------------------------------------------------------
function applyTheme() {
  const theme = localStorage.getItem('tt_theme') || 'light';
  document.documentElement.setAttribute('data-theme', theme);
  const btn = document.getElementById('themeBtn');
  if (btn) btn.innerHTML = theme === 'dark' ? '&#9789;' : '&#9788;';
}
document.getElementById('themeBtn').addEventListener('click', () => {
  const next = (localStorage.getItem('tt_theme') || 'light') === 'dark' ? 'light' : 'dark';
  localStorage.setItem('tt_theme', next);
  applyTheme();
});
applyTheme();

// ---- Navigation -----------------------------------------------------------------
document.querySelectorAll('#bottomNav button').forEach(b => {
  b.addEventListener('click', () => show(b.dataset.view));
});
function show(view) {
  state.view = view;
  document.querySelectorAll('#bottomNav button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'clock') renderClock();
  if (view === 'daylog') renderDayLog();
  if (view === 'recipes') renderRecipes();
  if (view === 'payroll') renderPayroll();
  if (view === 'more') renderMore();
  window.scrollTo(0, 0);
}
function navVisible(v) { document.getElementById('bottomNav').classList.toggle('hidden', !v); }

// ---- Login ----------------------------------------------------------------------
let selectedUserId = null;
async function renderLogin() {
  navVisible(false);
  try {
    const data = await api('/api/login-users', { headers: { 'Content-Type': 'application/json' } });
    state.loginUsers = data.users;
  } catch (e) {
    document.getElementById('view').innerHTML = '<h1>Could not load the app</h1><p class="lede">Check your connection and refresh the page.</p>';
    return;
  }
  if (!state.loginUsers.length) {
    document.getElementById('view').innerHTML = '<h1>No staff yet</h1><p class="lede">Ask the admin to add staff first.</p>';
    return;
  }
  selectedUserId = state.loginUsers[0].id;
  document.getElementById('view').innerHTML = `
    <h1>Welcome back</h1>
    <p class="lede">Pick your name, then type your PIN.</p>
    <div class="card">
      ${state.loginUsers.map(u => `
        <button type="button" class="user-pick ${u.id === selectedUserId ? 'selected' : ''}" onclick="pickUser(${u.id})">
          <span class="avatar">${esc(u.name.charAt(0).toUpperCase())}</span>
          <span><strong>${esc(u.name)}</strong><small>${esc(u.jobTitle || u.role)}</small></span>
        </button>`).join('')}
      <label for="pinInput">PIN</label>
      <input id="pinInput" class="pin-input" type="password" inputmode="numeric" maxlength="6" placeholder="••••" autocomplete="off">
      <div style="height:14px"></div>
      <button class="pill pill-green pill-block" type="button" onclick="doLogin()">Log in</button>
      <p class="small muted" style="text-align:center;margin:12px 0 0">First time? The Owner admin PIN starts as 1234. Change it after you log in.</p>
    </div>`;
  document.getElementById('pinInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
  setTimeout(() => document.getElementById('pinInput').focus(), 50);
}
function pickUser(id) {
  selectedUserId = id;
  document.querySelectorAll('.user-pick').forEach(b => b.classList.remove('selected'));
  const btns = document.querySelectorAll('.user-pick');
  const idx = state.loginUsers.findIndex(u => u.id === id);
  if (btns[idx]) btns[idx].classList.add('selected');
  document.getElementById('pinInput').focus();
}
async function doLogin() {
  const pin = document.getElementById('pinInput').value.trim();
  if (!pin) return toast('Type your PIN first.', true);
  try {
    const data = await api('/api/login', { method: 'POST', body: JSON.stringify({ userId: selectedUserId, pin }) });
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('tt_token', data.token);
    navVisible(true);
    toast('Welcome, ' + data.user.name + '.');
    show('clock');
  } catch (e) { toast(e.message, true); }
}
async function logout() {
  try { await api('/api/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
  state.token = ''; state.user = null;
  localStorage.removeItem('tt_token');
  renderLogin();
}

// ---- Clock ----------------------------------------------------------------------
async function renderClock() {
  const view = document.getElementById('view');
  view.innerHTML = '<h1>Clock in / out</h1><p class="lede">Loading your shift...</p>';
  let me;
  try { me = await api('/api/me'); } catch (e) { return logout(); }
  state.user = me.user;
  const open = me.openShift;
  const myShifts = await api('/api/my-shifts?limit=7').catch(() => ({ shifts: [] }));
  view.innerHTML = `
    <h1>Hi, ${esc(me.user.name)}</h1>
    <p class="lede">${esc(me.user.jobTitle || me.user.role)} | Today is ${me.today} (Nairobi)</p>
    <div class="card" style="text-align:center">
      ${open
        ? `<span class="status-chip chip-green">CLOCKED IN</span>
           <p class="big-number" style="margin:12px 0 2px">${nairobiTime(open.clock_in)}</p>
           <p class="muted">Clocked in at ${nairobiTime(open.clock_in)} as a ${open.day_type === 'event' ? 'event day' : 'regular day'}</p>
           <button class="pill pill-amber pill-block" type="button" onclick="doClockOut()">Clock out</button>`
        : `<span class="status-chip chip-grey">NOT CLOCKED IN</span>
           <p class="lede" style="margin-top:12px">Pick the day type, then clock in.</p>
           <div class="seg" id="dayTypeSeg">
             <button type="button" class="active" data-t="regular" onclick="pickDayType('regular', this)">Regular day</button>
             <button type="button" data-t="event" onclick="pickDayType('event', this)">Event day</button>
           </div>
           <div style="height:14px"></div>
           <button class="pill pill-green pill-block" type="button" onclick="doClockIn()">Clock in</button>`}
    </div>
    <div class="card">
      <h2>Your recent shifts</h2>
      ${myShifts.shifts.length ? myShifts.shifts.map(s => `
        <div class="list-item row space-between">
          <span><strong>${esc(s.date)}</strong> <span class="muted small">${s.day_type === 'event' ? 'Event' : 'Regular'}</span></span>
          <span class="small">${nairobiTime(s.clock_in)} - ${s.clock_out ? nairobiTime(s.clock_out) : 'open'}</span>
        </div>`).join('') : '<p class="muted">No shifts yet.</p>'}
    </div>`;
}
let clockDayType = 'regular';
function pickDayType(t, btn) {
  clockDayType = t;
  document.querySelectorAll('#dayTypeSeg button').forEach(b => b.classList.toggle('active', b === btn));
}
async function doClockIn() {
  try {
    const data = await api('/api/clock-in', { method: 'POST', body: JSON.stringify({ dayType: clockDayType }) });
    toast(data.alreadyOpen ? 'You are already clocked in.' : 'Clocked in. Have a good shift.');
    renderClock();
  } catch (e) { toast(e.message, true); }
}
async function doClockOut() {
  try { await api('/api/clock-out', { method: 'POST' }); toast('Clocked out.'); renderClock(); }
  catch (e) { toast(e.message, true); }
}

// ---- Day Log ---------------------------------------------------------------------
async function loadDay() {
  state.day = await api('/api/day?date=' + state.dayDate);
  state.menu = (await api('/api/menu')).items;
}
function dayQty(menuItemId) {
  const line = (state.day.lines || []).find(l => l.menuItemId === menuItemId);
  return line ? line.qty : 0;
}
async function renderDayLog() {
  const view = document.getElementById('view');
  view.innerHTML = '<h1>Day Log</h1><p class="lede">Loading...</p>';
  try { await loadDay(); } catch (e) { return logout(); }
  const d = state.day;
  const food = state.menu.filter(i => i.category === 'food');
  const drinks = state.menu.filter(i => i.category === 'drink');
  const combos = state.menu.filter(i => i.category === 'combo');
  const groupHtml = (title, items) => items.length ? `<h3>${title}</h3>` + items.map(i => `
    <div class="qty-row">
      <span><span class="name">${esc(i.name)}</span><br><span class="price">${money(i.price)}</span></span>
      <span class="stepper">
        <button type="button" class="step-btn minus" onclick="bumpQty(${i.id}, -1)">-</button>
        <span class="qty-num" id="qty-${i.id}">${dayQty(i.id)}</span>
        <button type="button" class="step-btn" onclick="bumpQty(${i.id}, 1)">+</button>
      </span>
    </div>`).join('') : '';
  view.innerHTML = `
    <h1>Day Log</h1>
    <p class="lede">Sales, expenses and waste for one day.</p>
    <div class="card">
      <label for="dayDate">Date</label>
      <input id="dayDate" type="date" value="${state.dayDate}" onchange="changeDayDate(this.value)">
    </div>
    <div class="card">
      <h2>Sales</h2>
      ${groupHtml('Food', food)}${groupHtml('Drinks', drinks)}${groupHtml('Combos', combos)}
      <div class="field-grid">
        <div><label for="takings">Counted takings (KSh)</label><input id="takings" type="number" min="0" value="${d.takings}"></div>
        <div><label for="mpesaDeposit">M-Pesa deposit (KSh)</label><input id="mpesaDeposit" type="number" min="0" value="${d.mpesaDeposit}"></div>
      </div>
      <label for="dayNotes">Notes</label>
      <textarea id="dayNotes" placeholder="Anything to note about today">${esc(d.notes)}</textarea>
      <div style="height:12px"></div>
      <button class="pill pill-green pill-block" type="button" onclick="saveDaySales()">Save sales</button>
    </div>
    <div class="card">
      <h2>Expenses</h2>
      ${d.expenses.length ? d.expenses.map(x => `
        <div class="list-item row space-between">
          <span><strong>${esc(x.description)}</strong><br><span class="muted small">${esc(x.category || 'General')}${x.mpesaCode ? ' | M-Pesa ' + esc(x.mpesaCode) : ''}</span></span>
          <span class="row"><strong>${money(x.amount)}</strong><button class="pill pill-ghost pill-sm" type="button" onclick="deleteExpense(${x.id})">Delete</button></span>
        </div>`).join('') : '<p class="muted">No expenses yet today.</p>'}
      <hr class="hr">
      <div class="field-grid">
        <div><label for="expDesc">What was it</label><input id="expDesc" placeholder="e.g. Cooking oil"></div>
        <div><label for="expAmount">Amount (KSh)</label><input id="expAmount" type="number" min="0" placeholder="0"></div>
      </div>
      <div class="field-grid">
        <div><label for="expCat">Category</label><select id="expCat"><option value="">General</option><option>Food</option><option>Drinks</option><option>Transport</option><option>Gas</option><option>Packaging</option><option>Equipment</option><option>Other</option></select></div>
        <div><label for="expMpesa">M-Pesa code</label><input id="expMpesa" placeholder="e.g. QK7X2AB9CD" style="text-transform:uppercase"></div>
      </div>
      <div style="height:12px"></div>
      <button class="pill pill-amber pill-block" type="button" onclick="addExpense()">Add expense</button>
    </div>
    <div class="card">
      <h2>Waste</h2>
      ${d.waste.length ? d.waste.map(w => `
        <div class="list-item row space-between">
          <span><strong>${esc(w.item)}</strong> <span class="muted">x ${w.qty}</span></span>
          <button class="pill pill-ghost pill-sm" type="button" onclick="deleteWaste(${w.id})">Delete</button>
        </div>`).join('') : '<p class="muted">No waste recorded today.</p>'}
      <hr class="hr">
      <div class="field-grid">
        <div><label for="wasteItem">Item</label><input id="wasteItem" placeholder="e.g. Fries"></div>
        <div><label for="wasteQty">Quantity</label><input id="wasteQty" type="number" min="1" value="1"></div>
      </div>
      <div style="height:12px"></div>
      <button class="pill pill-amber pill-block" type="button" onclick="addWaste()">Add waste</button>
    </div>`;
}
function changeDayDate(v) { if (v) { state.dayDate = v; renderDayLog(); } }
function bumpQty(id, delta) {
  const line = state.day.lines.find(l => l.menuItemId === id);
  const next = Math.max(0, (line ? line.qty : 0) + delta);
  if (line) line.qty = next; else if (next > 0) state.day.lines.push({ menuItemId: id, qty: next });
  const el = document.getElementById('qty-' + id);
  if (el) el.textContent = next;
}
async function saveDaySales() {
  const lines = (state.day.lines || []).filter(l => l.qty > 0);
  try {
    await api('/api/day-sales', { method: 'POST', body: JSON.stringify({
      date: state.dayDate, lines,
      takings: document.getElementById('takings').value,
      mpesaDeposit: document.getElementById('mpesaDeposit').value,
      notes: document.getElementById('dayNotes').value,
    })});
    toast('Sales saved for ' + state.dayDate + '.');
  } catch (e) { toast(e.message, true); }
}
async function addExpense() {
  const description = document.getElementById('expDesc').value;
  const amount = document.getElementById('expAmount').value;
  const category = document.getElementById('expCat').value;
  const mpesaCode = document.getElementById('expMpesa').value;
  try {
    await api('/api/expenses', { method: 'POST', body: JSON.stringify({ date: state.dayDate, description, amount, category, mpesaCode }) });
    toast('Expense added.');
    renderDayLog();
  } catch (e) { toast(e.message, true); }
}
async function deleteExpense(id) {
  if (!confirm('Delete this expense?')) return;
  try { await api('/api/expenses/' + id, { method: 'DELETE' }); toast('Expense deleted.'); renderDayLog(); }
  catch (e) { toast(e.message, true); }
}
async function addWaste() {
  const item = document.getElementById('wasteItem').value;
  const qty = document.getElementById('wasteQty').value;
  try {
    await api('/api/waste', { method: 'POST', body: JSON.stringify({ date: state.dayDate, item, qty }) });
    toast('Waste added.');
    renderDayLog();
  } catch (e) { toast(e.message, true); }
}
async function deleteWaste(id) {
  if (!confirm('Delete this waste entry?')) return;
  try { await api('/api/waste/' + id, { method: 'DELETE' }); toast('Waste deleted.'); renderDayLog(); }
  catch (e) { toast(e.message, true); }
}

// ---- Recipes ----------------------------------------------------------------------
async function renderRecipes() {
  const view = document.getElementById('view');
  view.innerHTML = '<h1>Recipes</h1><p class="lede">Loading...</p>';
  try { state.recipes = (await api('/api/recipes')).recipes; } catch (e) { return logout(); }
  view.innerHTML = `
    <h1>Recipes</h1>
    <p class="lede">Tap a recipe to see ingredients and method.</p>
    ${state.recipes.map(r => `
      <div class="card recipe-card" onclick="toggleRecipe(${r.id})">
        <div class="row space-between"><h2 style="margin:0">${esc(r.name)}</h2><span class="muted">${state.openRecipe === r.id ? 'Hide' : 'Show'}</span></div>
        ${state.openRecipe === r.id ? `
          <h4>Ingredients</h4><div class="body">${esc(r.ingredients)}</div>
          <h4>Method</h4><div class="body">${esc(r.method)}</div>
          ${state.user && state.user.role === 'admin' ? `<div style="height:10px"></div><button class="pill pill-danger pill-sm" type="button" onclick="event.stopPropagation(); deleteRecipe(${r.id})">Delete recipe</button>` : ''}` : ''}
      </div>`).join('')}
    <div class="card">
      <h2>Add a recipe</h2>
      <label for="recName">Name</label><input id="recName" placeholder="Recipe name">
      <label for="recIng">Ingredients (one per line)</label><textarea id="recIng" placeholder="1 cup mayo"></textarea>
      <label for="recMethod">Method</label><textarea id="recMethod" placeholder="How to make it"></textarea>
      <div style="height:12px"></div>
      <button class="pill pill-green pill-block" type="button" onclick="addRecipe()">Save recipe</button>
    </div>`;
}
function toggleRecipe(id) { state.openRecipe = state.openRecipe === id ? null : id; renderRecipes(); }
async function addRecipe() {
  const name = document.getElementById('recName').value;
  const ingredients = document.getElementById('recIng').value;
  const method = document.getElementById('recMethod').value;
  try {
    await api('/api/recipes', { method: 'POST', body: JSON.stringify({ name, ingredients, method }) });
    toast('Recipe saved.');
    renderRecipes();
  } catch (e) { toast(e.message, true); }
}
async function deleteRecipe(id) {
  if (!confirm('Delete this recipe?')) return;
  try { await api('/api/recipes/' + id, { method: 'DELETE' }); toast('Recipe deleted.'); renderRecipes(); }
  catch (e) { toast(e.message, true); }
}

// ---- Payroll ------------------------------------------------------------------------
async function renderPayroll() {
  const view = document.getElementById('view');
  view.innerHTML = '<h1>Payroll</h1><p class="lede">Loading...</p>';
  const period = periodForOffset(state.periodOffset);
  try {
    state.payroll = await api(`/api/payroll?periodStart=${period.start}&periodEnd=${period.end}`);
    if (state.user.role === 'admin') {
      state.staff = (await api('/api/staff')).staff;
      state.shifts = (await api(`/api/shifts?start=${period.start}&end=${period.end}`)).shifts;
    }
  } catch (e) { return logout(); }
  const isAdmin = state.user.role === 'admin';
  const label = state.periodOffset === 0 ? 'This period' : state.periodOffset === -1 ? 'Last period' : `${period.start} to ${period.end}`;
  view.innerHTML = `
    <h1>Payroll</h1>
    <p class="lede">Two-week periods ending on payday Thursday. Regular day ${money(1000)}, event day ${money(1500)}.</p>
    <div class="card">
      <div class="row space-between">
        <button class="pill pill-ghost pill-sm" type="button" onclick="shiftPeriod(-1)">&lt; Older</button>
        <strong>${label}<br><span class="muted small">${period.start} to ${period.end}</span></strong>
        <button class="pill pill-ghost pill-sm" type="button" onclick="shiftPeriod(1)" ${state.periodOffset >= 0 ? 'disabled' : ''}>Newer &gt;</button>
      </div>
    </div>
    ${state.payroll.rows.map(r => `
      <div class="card">
        <div class="row space-between">
          <h2 style="margin:0">${esc(r.name)} <span class="muted small">${esc(r.jobTitle || '')}</span></h2>
          ${r.paid ? '<span class="status-chip chip-green">PAID</span>' : '<span class="status-chip chip-amber">UNPAID</span>'}
        </div>
        <table class="plain">
          <tr><th>Regular days</th><td>${r.regularDays} x ${money(r.dailyRate)}</td></tr>
          <tr><th>Event days</th><td>${r.eventDays} x ${money(r.eventRate)}</td></tr>
          <tr><th>Hours</th><td>${r.totalHours}</td></tr>
          <tr><th>Gross pay</th><td><strong>${money(r.gross)}</strong></td></tr>
          ${r.paid ? `<tr><th>Amount paid</th><td>${money(r.paidAmount)}</td></tr><tr><th>M-Pesa code</th><td>${esc(r.paidMpesaCode || 'Not recorded')}</td></tr>` : ''}
        </table>
        <div style="height:12px"></div>
        <div class="row">
          <a class="pill pill-green pill-sm" style="text-decoration:none" href="/api/payroll/stub?userId=${r.userId}&periodStart=${period.start}&periodEnd=${period.end}&token=${state.token}" target="_blank" rel="noopener">Download pay stub</a>
          ${isAdmin ? `<button class="pill pill-ghost pill-sm" type="button" onclick="toggleMarkPaid(${r.userId})">${r.paid ? 'Edit payment' : 'Mark paid'}</button>` : ''}
        </div>
        <div id="markpaid-${r.userId}" class="hidden">
          <div class="field-grid">
            <div><label>Amount paid (KSh)</label><input id="paid-amt-${r.userId}" type="number" min="0" value="${r.paid ? r.paidAmount : r.gross}"></div>
            <div><label>M-Pesa code</label><input id="paid-mpesa-${r.userId}" placeholder="e.g. QK7X2AB9CD" style="text-transform:uppercase" value="${esc(r.paidMpesaCode || '')}"></div>
          </div>
          <div style="height:10px"></div>
          <div class="row">
            <button class="pill pill-amber pill-sm" type="button" onclick="doMarkPaid(${r.userId})">Save payment</button>
            ${r.paid ? `<button class="pill pill-ghost pill-sm" type="button" onclick="doUnmarkPaid(${r.userId})">Remove paid mark</button>` : ''}
          </div>
        </div>
      </div>`).join('')}
    ${isAdmin ? `
    <div class="card">
      <h2>Staff hours</h2>
      <p class="lede">Add, edit or delete hours for anyone, on any date, including past dates. Pay updates right away.</p>
      <div id="shiftForm"></div>
      ${state.shifts.length ? state.shifts.map(s => `
        <div class="list-item row space-between">
          <span><strong>${esc(s.name)}</strong> <span class="muted small">${esc(s.date)} | ${s.day_type === 'event' ? 'Event' : 'Regular'}</span><br>
          <span class="small">${nairobiTime(s.clock_in)} - ${s.clock_out ? nairobiTime(s.clock_out) : 'open'}</span></span>
          <span class="row">
            <button class="pill pill-ghost pill-sm" type="button" onclick="editShift(${s.id})">Edit</button>
            <button class="pill pill-ghost pill-sm" type="button" onclick="deleteShift(${s.id})">Delete</button>
          </span>
        </div>`).join('') : '<p class="muted">No shifts in this period.</p>'}
    </div>` : ''}`;
  if (isAdmin) renderShiftForm();
}
function shiftPeriod(d) { state.periodOffset += d; renderPayroll(); }
function toggleMarkPaid(userId) {
  document.getElementById('markpaid-' + userId).classList.toggle('hidden');
}
async function doMarkPaid(userId) {
  const period = periodForOffset(state.periodOffset);
  const amount = document.getElementById('paid-amt-' + userId).value;
  const mpesaCode = document.getElementById('paid-mpesa-' + userId).value;
  try {
    await api('/api/mark-paid', { method: 'POST', body: JSON.stringify({ userId, periodStart: period.start, periodEnd: period.end, amount, mpesaCode }) });
    toast('Marked as paid.');
    renderPayroll();
  } catch (e) { toast(e.message, true); }
}
async function doUnmarkPaid(userId) {
  const period = periodForOffset(state.periodOffset);
  if (!confirm('Remove the paid mark for this period?')) return;
  try {
    await api('/api/unmark-paid', { method: 'POST', body: JSON.stringify({ userId, periodStart: period.start, periodEnd: period.end }) });
    toast('Paid mark removed.');
    renderPayroll();
  } catch (e) { toast(e.message, true); }
}
function renderShiftForm() {
  const s = state.editingShift;
  const staffOpts = state.staff.filter(x => x.role === 'staff' || x.role === 'admin').map(x =>
    `<option value="${x.id}" ${s && s.user_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  document.getElementById('shiftForm').innerHTML = `
    <h3>${s ? 'Edit shift' : 'Add hours'}</h3>
    <label>Person</label><select id="sfUser">${staffOpts}</select>
    <div class="field-grid">
      <div><label>Date</label><input id="sfDate" type="date" value="${s ? s.date.slice(0, 10) : nairobiToday()}"></div>
      <div><label>Day type</label><select id="sfType"><option value="regular" ${s && s.day_type === 'regular' ? 'selected' : ''}>Regular day</option><option value="event" ${s && s.day_type === 'event' ? 'selected' : ''}>Event day</option></select></div>
    </div>
    <div class="field-grid">
      <div><label>Clock in (Nairobi time)</label><input id="sfIn" type="datetime-local" value="${s ? nairobiWall(s.clock_in) : ''}"></div>
      <div><label>Clock out (leave blank if still open)</label><input id="sfOut" type="datetime-local" value="${s && s.clock_out ? nairobiWall(s.clock_out) : ''}"></div>
    </div>
    <div style="height:12px"></div>
    <div class="row">
      <button class="pill pill-green pill-sm" type="button" onclick="saveShift(${s ? s.id : 'null'})">${s ? 'Save changes' : 'Add shift'}</button>
      ${s ? '<button class="pill pill-ghost pill-sm" type="button" onclick="cancelShiftEdit()">Cancel</button>' : ''}
    </div>
    <hr class="hr">`;
}
function toNairobiIso(wallValue) {
  if (!wallValue) return null;
  return wallValue + ':00+03:00';
}
async function saveShift(id) {
  const body = {
    userId: parseInt(document.getElementById('sfUser').value, 10),
    date: document.getElementById('sfDate').value,
    dayType: document.getElementById('sfType').value,
    clockIn: toNairobiIso(document.getElementById('sfIn').value),
    clockOut: toNairobiIso(document.getElementById('sfOut').value) || '',
  };
  try {
    if (id) await api('/api/shifts/' + id, { method: 'PUT', body: JSON.stringify(body) });
    else await api('/api/shifts', { method: 'POST', body: JSON.stringify(body) });
    state.editingShift = null;
    toast(id ? 'Shift updated.' : 'Shift added.');
    renderPayroll();
  } catch (e) { toast(e.message, true); }
}
function editShift(id) {
  state.editingShift = state.shifts.find(s => s.id === id) || null;
  renderShiftForm();
  document.getElementById('shiftForm').scrollIntoView({ behavior: 'smooth' });
}
function cancelShiftEdit() { state.editingShift = null; renderShiftForm(); }
async function deleteShift(id) {
  if (!confirm('Delete this shift? Pay will recalculate.')) return;
  try { await api('/api/shifts/' + id, { method: 'DELETE' }); toast('Shift deleted.'); renderPayroll(); }
  catch (e) { toast(e.message, true); }
}

// ---- More -------------------------------------------------------------------------
async function renderMore() {
  const view = document.getElementById('view');
  view.innerHTML = '<h1>More</h1><p class="lede">Loading...</p>';
  const isAdmin = state.user.role === 'admin';
  let staffHtml = '';
  let menuHtml = '';
  if (isAdmin) {
    try {
      state.staff = (await api('/api/staff')).staff;
      state.menu = (await api('/api/menu?includeInactive=true')).items;
    } catch (e) { return logout(); }
    staffHtml = `
    <div class="card">
      <h2>Staff</h2>
      ${state.staff.map(s => `
        <div class="list-item">
          <div class="row space-between"><strong>${esc(s.name)}</strong><span class="status-chip ${s.active ? 'chip-green' : 'chip-grey'}">${s.active ? 'Active' : 'Inactive'}</span></div>
          <div class="small muted">${esc(s.jobTitle || s.role)} | ${money(s.dailyRate)}/day, ${money(s.eventRate)} event</div>
          <div class="field-grid">
            <div><label>Daily rate</label><input id="rate-d-${s.id}" type="number" value="${s.dailyRate}"></div>
            <div><label>Event rate</label><input id="rate-e-${s.id}" type="number" value="${s.eventRate}"></div>
          </div>
          <div class="row" style="margin-top:8px">
            <button class="pill pill-ghost pill-sm" type="button" onclick="saveRates(${s.id})">Save rates</button>
            <button class="pill pill-ghost pill-sm" type="button" onclick="togglePinForm(${s.id})">Set PIN</button>
            <button class="pill pill-ghost pill-sm" type="button" onclick="toggleActive(${s.id}, ${s.active ? 'false' : 'true'})">${s.active ? 'Deactivate' : 'Activate'}</button>
          </div>
          <div id="pinform-${s.id}" class="hidden">
            <label>New PIN (4 to 6 digits)</label>
            <div class="row"><input id="newpin-${s.id}" type="password" inputmode="numeric" maxlength="6" style="flex:1"><button class="pill pill-amber pill-sm" type="button" onclick="setPin(${s.id})">Save PIN</button></div>
          </div>
        </div>`).join('')}
      <hr class="hr">
      <h3>Add staff</h3>
      <label>Name</label><input id="nsName" placeholder="Full name">
      <div class="field-grid">
        <div><label>Job title</label><select id="nsJob"><option value="Cashier">Cashier</option><option value="Cook">Cook</option></select></div>
        <div><label>PIN (4 to 6 digits)</label><input id="nsPin" type="password" inputmode="numeric" maxlength="6" placeholder="e.g. 2468"></div>
      </div>
      <div class="field-grid">
        <div><label>Daily rate (KSh)</label><input id="nsDaily" type="number" value="1000"></div>
        <div><label>Event rate (KSh)</label><input id="nsEvent" type="number" value="1500"></div>
      </div>
      <div style="height:12px"></div>
      <button class="pill pill-green pill-block" type="button" onclick="addStaff()">Add staff member</button>
    </div>`;
    menuHtml = `
    <div class="card">
      <h2>Menu</h2>
      ${state.menu.map(m => `
        <div class="list-item">
          <div class="row space-between"><strong>${esc(m.name)}</strong><span class="status-chip ${m.active ? 'chip-green' : 'chip-grey'}">${m.active ? 'On menu' : 'Hidden'}</span></div>
          <div class="field-grid">
            <div><label>Price (KSh)</label><input id="menu-price-${m.id}" type="number" value="${m.price}"></div>
            <div><label>Category</label><select id="menu-cat-${m.id}"><option value="food" ${m.category === 'food' ? 'selected' : ''}>Food</option><option value="drink" ${m.category === 'drink' ? 'selected' : ''}>Drink</option><option value="combo" ${m.category === 'combo' ? 'selected' : ''}>Combo</option></select></div>
          </div>
          <div class="row" style="margin-top:8px">
            <button class="pill pill-ghost pill-sm" type="button" onclick="saveMenuItem(${m.id})">Save</button>
            <button class="pill pill-ghost pill-sm" type="button" onclick="toggleMenuActive(${m.id}, ${m.active ? 'false' : 'true'})">${m.active ? 'Hide' : 'Show'}</button>
          </div>
        </div>`).join('')}
      <hr class="hr">
      <h3>Add menu item</h3>
      <label>Name</label><input id="nmName" placeholder="e.g. Samosa">
      <div class="field-grid">
        <div><label>Price (KSh)</label><input id="nmPrice" type="number" placeholder="0"></div>
        <div><label>Category</label><select id="nmCat"><option value="food">Food</option><option value="drink">Drink</option><option value="combo">Combo</option></select></div>
      </div>
      <div style="height:12px"></div>
      <button class="pill pill-green pill-block" type="button" onclick="addMenuItem()">Add menu item</button>
    </div>`;
  }
  view.innerHTML = `
    <h1>More</h1>
    <div class="card">
      <h2>Your account</h2>
      <p><strong>${esc(state.user.name)}</strong><br><span class="muted">${esc(state.user.jobTitle || state.user.role)} | ${money(state.user.dailyRate)}/day</span></p>
      <hr class="hr">
      <h3>Change your PIN</h3>
      <label>Current PIN</label><input id="cpCurrent" type="password" inputmode="numeric" maxlength="6">
      <label>New PIN (4 to 6 digits)</label><input id="cpNew" type="password" inputmode="numeric" maxlength="6">
      <div style="height:12px"></div>
      <button class="pill pill-amber pill-block" type="button" onclick="changePin()">Change PIN</button>
      <div style="height:12px"></div>
      <button class="pill pill-ghost pill-block" type="button" onclick="toggleTheme()">Switch light / dark mode</button>
    </div>
    ${staffHtml}${menuHtml}
    <button class="pill pill-danger pill-block" type="button" onclick="logout()">Log out</button>`;
}
function toggleTheme() {
  document.getElementById('themeBtn').click();
}
async function changePin() {
  const currentPin = document.getElementById('cpCurrent').value;
  const newPin = document.getElementById('cpNew').value;
  try {
    await api('/api/change-pin', { method: 'POST', body: JSON.stringify({ currentPin, newPin }) });
    toast('PIN changed.');
    document.getElementById('cpCurrent').value = '';
    document.getElementById('cpNew').value = '';
  } catch (e) { toast(e.message, true); }
}
async function addStaff() {
  const body = {
    name: document.getElementById('nsName').value,
    jobTitle: document.getElementById('nsJob').value,
    pin: document.getElementById('nsPin').value,
    dailyRate: document.getElementById('nsDaily').value,
    eventRate: document.getElementById('nsEvent').value,
  };
  try {
    await api('/api/staff', { method: 'POST', body: JSON.stringify(body) });
    toast('Staff member added. They can log in with their name and PIN.');
    renderMore();
  } catch (e) { toast(e.message, true); }
}
async function saveRates(id) {
  const dailyRate = document.getElementById('rate-d-' + id).value;
  const eventRate = document.getElementById('rate-e-' + id).value;
  try {
    await api('/api/staff/' + id, { method: 'PUT', body: JSON.stringify({ dailyRate, eventRate }) });
    toast('Rates saved.');
  } catch (e) { toast(e.message, true); }
}
function togglePinForm(id) { document.getElementById('pinform-' + id).classList.toggle('hidden'); }
async function setPin(id) {
  const pin = document.getElementById('newpin-' + id).value;
  try {
    await api('/api/staff/' + id + '/set-pin', { method: 'POST', body: JSON.stringify({ pin }) });
    toast('PIN updated.');
    renderMore();
  } catch (e) { toast(e.message, true); }
}
async function toggleActive(id, active) {
  try {
    await api('/api/staff/' + id, { method: 'PUT', body: JSON.stringify({ active: active === 'true' }) });
    toast(active === 'true' ? 'Staff member activated.' : 'Staff member deactivated.');
    renderMore();
  } catch (e) { toast(e.message, true); }
}
async function saveMenuItem(id) {
  const price = document.getElementById('menu-price-' + id).value;
  const category = document.getElementById('menu-cat-' + id).value;
  const name = state.menu.find(m => m.id === id).name;
  try {
    await api('/api/menu', { method: 'POST', body: JSON.stringify({ id, name, price, category }) });
    toast('Menu item saved.');
  } catch (e) { toast(e.message, true); }
}
async function toggleMenuActive(id, active) {
  try {
    await api('/api/menu/' + id + '/active', { method: 'POST', body: JSON.stringify({ active: active === 'true' }) });
    toast(active === 'true' ? 'Menu item is back on the menu.' : 'Menu item hidden.');
    renderMore();
  } catch (e) { toast(e.message, true); }
}
async function addMenuItem() {
  const name = document.getElementById('nmName').value;
  const price = document.getElementById('nmPrice').value;
  const category = document.getElementById('nmCat').value;
  try {
    await api('/api/menu', { method: 'POST', body: JSON.stringify({ name, price, category }) });
    toast('Menu item added.');
    renderMore();
  } catch (e) { toast(e.message, true); }
}

// ---- Start ------------------------------------------------------------------------
(async function init() {
  if (!state.token) return renderLogin();
  try {
    const me = await api('/api/me');
    state.user = me.user;
    navVisible(true);
    show('clock');
  } catch (e) {
    state.token = '';
    localStorage.removeItem('tt_token');
    renderLogin();
  }
})();
