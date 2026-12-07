// Truckin' Tasty Food Truck Web App
// Node.js + Express + Postgres (Neon free tier in production, local Postgres for dev).
// Data is stored in Postgres, so every staff phone sees the same live records.
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.json({ limit: '1mb' }));

// ---- Database ---------------------------------------------------------------
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in, or set DATABASE_URL.');
  process.exit(1);
}
const needsSsl = DATABASE_URL.includes('neon.tech') || DATABASE_URL.includes('sslmode=require');
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: needsSsl ? { rejectUnauthorized: false } : false,
});

// Nairobi date helpers. All business dates use Africa/Nairobi.
function nairobiDateString(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Two-week pay periods end on payday Thursday. "This period" ends on the coming Thursday.
function currentPeriod() {
  const today = nairobiDateString();
  const d = new Date(today + 'T12:00:00Z');
  const dow = d.getUTCDay(); // 0 Sun .. 4 Thu
  const daysToThursday = (4 - dow + 7) % 7;
  const end = addDays(today, daysToThursday);
  const start = addDays(end, -13);
  return { start, end };
}
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function money(n) {
  return 'KSh ' + Number(n || 0).toLocaleString('en-KE');
}

// ---- Schema and seed ---------------------------------------------------------
async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      job_title TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'staff',
      pin_hash TEXT NOT NULL,
      daily_rate INT NOT NULL DEFAULT 1000,
      event_rate INT NOT NULL DEFAULT 1500,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS menu_items (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      price INT NOT NULL,
      category TEXT NOT NULL DEFAULT 'food',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order INT NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS recipes (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      ingredients TEXT NOT NULL DEFAULT '',
      method TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS shifts (
      id SERIAL PRIMARY KEY,
      user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      day_type TEXT NOT NULL DEFAULT 'regular',
      clock_in TIMESTAMPTZ NOT NULL,
      clock_out TIMESTAMPTZ,
      created_by INT REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS day_sales (
      date DATE PRIMARY KEY,
      takings INT NOT NULL DEFAULT 0,
      mpesa_deposit INT NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      recorded_by INT REFERENCES users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sale_lines (
      id SERIAL PRIMARY KEY,
      date DATE NOT NULL,
      menu_item_id INT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
      qty INT NOT NULL DEFAULT 0,
      UNIQUE(date, menu_item_id)
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id SERIAL PRIMARY KEY,
      date DATE NOT NULL,
      description TEXT NOT NULL,
      amount INT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      mpesa_code TEXT NOT NULL DEFAULT '',
      recorded_by INT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS waste (
      id SERIAL PRIMARY KEY,
      date DATE NOT NULL,
      item TEXT NOT NULL,
      qty INT NOT NULL DEFAULT 1,
      recorded_by INT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS payroll_marks (
      id SERIAL PRIMARY KEY,
      user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period_start DATE NOT NULL,
      period_end DATE NOT NULL,
      amount INT NOT NULL,
      mpesa_code TEXT NOT NULL DEFAULT '',
      paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE(user_id, period_start, period_end)
    );
  `);

  // Seed the Owner admin only when the users table is empty. No staff are seeded.
  const { rows: userRows } = await pool.query('SELECT COUNT(*)::int AS c FROM users');
  if (userRows[0].c === 0) {
    const pinHash = bcrypt.hashSync('1234', 10);
    await pool.query(
      "INSERT INTO users (name, job_title, role, pin_hash, daily_rate, event_rate) VALUES ('Owner', 'Owner', 'admin', $1, 0, 0)",
      [pinHash]
    );
  }

  const { rows: menuRows } = await pool.query('SELECT COUNT(*)::int AS c FROM menu_items');
  if (menuRows[0].c === 0) {
    const items = [
      ['Smocha', 80, 'food', 1], ['Fries', 100, 'food', 2], ['Hot dog', 150, 'food', 3],
      ['Corn dog', 150, 'food', 4], ['Loaded fries', 300, 'food', 5], ['Smokie', 40, 'food', 6],
      ['Sausage', 50, 'food', 7], ['Chapati', 30, 'food', 8], ['Soda 330ml', 50, 'drink', 9],
      ['Soda 500ml', 70, 'drink', 10], ['Water', 50, 'drink', 11], ['Energy drink', 50, 'drink', 12],
      ['Masala fries', 150, 'food', 13], ['Beef tacos', 200, 'food', 14],
      ['Top Dog', 250, 'combo', 15], ['Stack Attack', 300, 'combo', 16],
    ];
    for (const [name, price, category, sort] of items) {
      await pool.query('INSERT INTO menu_items (name, price, category, sort_order) VALUES ($1, $2, $3, $4)', [name, price, category, sort]);
    }
  }

  const { rows: recipeRows } = await pool.query('SELECT COUNT(*)::int AS c FROM recipes');
  if (recipeRows[0].c === 0) {
    const recipes = [
      ['Spicy Mayo',
        '1 cup mayo\n2 tbsp paprika\n1/4 cup chilli sauce\n2 tbsp cayenne\n1 tbsp lemon juice\nPinch of salt to taste\n1 clove very finely minced garlic',
        'Mix the mayo, paprika, chilli sauce, cayenne and lemon juice together. Add the finely minced garlic and a pinch of salt. Taste and adjust the salt. Used on corn dogs and loaded fries.'],
      ['Corn Dog',
        '1 cup all-purpose flour\n2 tsp sugar\nSalt to taste\n1 tsp nutmeg\n1/2 tsp baking powder\nEgg and milk, a little at a time\nSmokies, 2 per order\nSpicy mayo and a little ketchup to serve',
        'Mix the flour, sugar, salt, nutmeg and baking powder. Add egg and milk a little at a time until you have a thick paste. Coat the smokies in flour, dip on a skewer, then deep fry until golden. Serve 2 per order in a container with spicy mayo and a little ketchup on top.'],
      ['Fries Seasoning',
        'Parsley\nPaprika\nOnion garlic powder\nSalt\nBlack pepper\nCayenne',
        'Mix all the seasonings together. Sprinkle over hot fries straight out of the fryer and toss to coat.'],
      ['Caramelised Onions',
        'Onions, sliced\nA little soy sauce\nCooking oil',
        'Cook the onions slowly until they are crunchy and brown in colour. Use only a little soy sauce and do not burn them. When adding to the hot dog, be a little generous in portion size.'],
      ['Masala Fries',
        'Fries\nFresh tomatoes\nOnions\nGarlic and ginger\nTomato masala spices\nFresh coriander to serve',
        'Make a spicy tomato masala sauce from fresh tomatoes, not puree. Cook the sauce down, toss the hot fries through it, and serve with fresh coriander.'],
    ];
    for (const [name, ingredients, method] of recipes) {
      await pool.query('INSERT INTO recipes (name, ingredients, method) VALUES ($1, $2, $3)', [name, ingredients, method]);
    }
  }
}

// ---- Auth helpers ------------------------------------------------------------
function publicUser(u) {
  return { id: u.id, name: u.name, jobTitle: u.job_title, role: u.role, dailyRate: u.daily_rate, eventRate: u.event_rate, active: u.active };
}
async function auth(req, res, next) {
  const token = req.headers['x-token'] || req.query.token;
  if (!token) return res.status(401).json({ error: 'Please log in first.' });
  const { rows } = await pool.query(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND u.active = TRUE',
    [token]
  );
  if (!rows.length) return res.status(401).json({ error: 'Session expired. Please log in again.' });
  req.user = rows[0];
  req.token = token;
  next();
}
function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only.' });
  next();
}
function validPin(pin) {
  return typeof pin === 'string' && /^\d{4,6}$/.test(pin);
}

// ---- Public endpoints ---------------------------------------------------------
app.get('/api/health', (req, res) => res.json({ ok: true, today: nairobiDateString() }));

app.get('/api/login-users', async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id, name, job_title AS \"jobTitle\", role FROM users WHERE active = TRUE ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, name"
    );
    res.json({ users: rows });
  } catch (e) { res.status(500).json({ error: 'Could not load staff list.' }); }
});

app.post('/api/login', async (req, res) => {
  try {
    const { userId, pin } = req.body || {};
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1 AND active = TRUE', [userId]);
    if (!rows.length || !bcrypt.compareSync(String(pin || ''), rows[0].pin_hash)) {
      return res.status(401).json({ error: 'Wrong PIN. Try again.' });
    }
    const token = crypto.randomBytes(24).toString('hex');
    await pool.query('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, rows[0].id]);
    res.json({ token, user: publicUser(rows[0]) });
  } catch (e) { res.status(500).json({ error: 'Login failed. Try again.' }); }
});

// ---- Logged in endpoints -------------------------------------------------------
app.use('/api', auth);

app.post('/api/logout', async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE token = $1', [req.token]);
  res.json({ ok: true });
});

app.get('/api/me', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM shifts WHERE user_id = $1 AND clock_out IS NULL ORDER BY clock_in DESC LIMIT 1',
    [req.user.id]
  );
  res.json({ user: publicUser(req.user), openShift: rows[0] || null, today: nairobiDateString() });
});

app.post('/api/change-pin', async (req, res) => {
  const { currentPin, newPin } = req.body || {};
  if (!bcrypt.compareSync(String(currentPin || ''), req.user.pin_hash)) {
    return res.status(400).json({ error: 'Current PIN is wrong.' });
  }
  if (!validPin(newPin)) return res.status(400).json({ error: 'New PIN must be 4 to 6 digits.' });
  await pool.query('UPDATE users SET pin_hash = $1 WHERE id = $2', [bcrypt.hashSync(newPin, 10), req.user.id]);
  res.json({ ok: true });
});

app.post('/api/clock-in', async (req, res) => {
  try {
    const dayType = req.body && req.body.dayType === 'event' ? 'event' : 'regular';
    const open = await pool.query(
      'SELECT * FROM shifts WHERE user_id = $1 AND clock_out IS NULL ORDER BY clock_in DESC LIMIT 1', [req.user.id]
    );
    if (open.rows.length) return res.json({ shift: open.rows[0], alreadyOpen: true });
    const today = nairobiDateString();
    const { rows } = await pool.query(
      'INSERT INTO shifts (user_id, date, day_type, clock_in, created_by) VALUES ($1, $2, $3, now(), $1) RETURNING *',
      [req.user.id, today, dayType]
    );
    res.json({ shift: rows[0] });
  } catch (e) { res.status(500).json({ error: 'Clock in failed. Try again.' }); }
});

app.post('/api/clock-out', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'UPDATE shifts SET clock_out = now() WHERE id = (SELECT id FROM shifts WHERE user_id = $1 AND clock_out IS NULL ORDER BY clock_in DESC LIMIT 1) RETURNING *',
      [req.user.id]
    );
    if (!rows.length) return res.status(400).json({ error: 'No open shift to clock out of.' });
    res.json({ shift: rows[0] });
  } catch (e) { res.status(500).json({ error: 'Clock out failed. Try again.' }); }
});

app.get('/api/my-shifts', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '20', 10) || 20, 60);
  const { rows } = await pool.query(
    'SELECT * FROM shifts WHERE user_id = $1 ORDER BY date DESC, clock_in DESC LIMIT $2',
    [req.user.id, limit]
  );
  res.json({ shifts: rows });
});

app.get('/api/menu', async (req, res) => {
  const { rows } = await pool.query(
    "SELECT id, name, price, category, active FROM menu_items WHERE active = TRUE OR $1 = TRUE ORDER BY sort_order, name",
    [req.query.includeInactive === 'true']
  );
  res.json({ items: rows });
});

app.get('/api/recipes', async (req, res) => {
  const { rows } = await pool.query('SELECT id, name, ingredients, method FROM recipes ORDER BY name');
  res.json({ recipes: rows });
});

app.post('/api/recipes', async (req, res) => {
  const { id, name, ingredients, method } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Recipe needs a name.' });
  try {
    if (id) {
      await pool.query('UPDATE recipes SET name = $1, ingredients = $2, method = $3 WHERE id = $4',
        [name, ingredients || '', method || '', id]);
      res.json({ ok: true, id });
    } else {
      const { rows } = await pool.query(
        'INSERT INTO recipes (name, ingredients, method) VALUES ($1, $2, $3) RETURNING id',
        [name, ingredients || '', method || '']);
      res.json({ ok: true, id: rows[0].id });
    }
  } catch (e) { res.status(500).json({ error: 'Could not save the recipe.' }); }
});

app.delete('/api/recipes/:id', requireAdmin, async (req, res) => {
  await pool.query('DELETE FROM recipes WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---- Day log -------------------------------------------------------------------
app.get('/api/day', async (req, res) => {
  try {
    const date = req.query.date || nairobiDateString();
    const sales = await pool.query(
      `SELECT sl.menu_item_id AS "menuItemId", mi.name, mi.price, sl.qty
       FROM sale_lines sl JOIN menu_items mi ON mi.id = sl.menu_item_id
       WHERE sl.date = $1 ORDER BY mi.sort_order`, [date]);
    const summary = await pool.query('SELECT * FROM day_sales WHERE date = $1', [date]);
    const expenses = await pool.query(
      'SELECT * FROM expenses WHERE date = $1 ORDER BY created_at', [date]);
    const waste = await pool.query('SELECT * FROM waste WHERE date = $1 ORDER BY created_at', [date]);
    res.json({
      date,
      lines: sales.rows,
      takings: summary.rows[0] ? summary.rows[0].takings : 0,
      mpesaDeposit: summary.rows[0] ? summary.rows[0].mpesa_deposit : 0,
      notes: summary.rows[0] ? summary.rows[0].notes : '',
      expenses: expenses.rows.map(e => ({ id: e.id, description: e.description, amount: e.amount, category: e.category, mpesaCode: e.mpesa_code })),
      waste: waste.rows,
    });
  } catch (e) { res.status(500).json({ error: 'Could not load the day.' }); }
});

app.post('/api/day-sales', async (req, res) => {
  try {
    const { date, lines, takings, mpesaDeposit, notes } = req.body || {};
    const d = date || nairobiDateString();
    await pool.query(
      `INSERT INTO day_sales (date, takings, mpesa_deposit, notes, recorded_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (date) DO UPDATE SET takings = EXCLUDED.takings, mpesa_deposit = EXCLUDED.mpesa_deposit, notes = EXCLUDED.notes, recorded_by = EXCLUDED.recorded_by, updated_at = now()`,
      [d, parseInt(takings, 10) || 0, parseInt(mpesaDeposit, 10) || 0, notes || '', req.user.id]
    );
    await pool.query('DELETE FROM sale_lines WHERE date = $1', [d]);
    for (const line of (lines || [])) {
      const qty = parseInt(line.qty, 10) || 0;
      if (qty > 0) {
        await pool.query('INSERT INTO sale_lines (date, menu_item_id, qty) VALUES ($1, $2, $3)', [d, line.menuItemId, qty]);
      }
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: 'Could not save sales. Try again.' }); }
});

app.post('/api/expenses', async (req, res) => {
  try {
    const { date, description, amount, category, mpesaCode } = req.body || {};
    if (!description || !String(description).trim()) return res.status(400).json({ error: 'Expense needs a description.' });
    const amt = parseInt(amount, 10);
    if (!amt || amt <= 0) return res.status(400).json({ error: 'Enter an amount above zero.' });
    const { rows } = await pool.query(
      'INSERT INTO expenses (date, description, amount, category, mpesa_code, recorded_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [date || nairobiDateString(), description.trim(), amt, category || '', String(mpesaCode || '').trim().toUpperCase(), req.user.id]
    );
    res.json({ ok: true, id: rows[0].id });
  } catch (e) { res.status(500).json({ error: 'Could not save the expense.' }); }
});

app.delete('/api/expenses/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM expenses WHERE id = $1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Expense not found.' });
  if (req.user.role !== 'admin' && rows[0].recorded_by !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own expenses.' });
  }
  await pool.query('DELETE FROM expenses WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

app.post('/api/waste', async (req, res) => {
  try {
    const { date, item, qty } = req.body || {};
    if (!item || !String(item).trim()) return res.status(400).json({ error: 'Waste needs an item name.' });
    const { rows } = await pool.query(
      'INSERT INTO waste (date, item, qty, recorded_by) VALUES ($1, $2, $3, $4) RETURNING id',
      [date || nairobiDateString(), item.trim(), parseInt(qty, 10) || 1, req.user.id]
    );
    res.json({ ok: true, id: rows[0].id });
  } catch (e) { res.status(500).json({ error: 'Could not save the waste entry.' }); }
});

app.delete('/api/waste/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM waste WHERE id = $1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Waste entry not found.' });
  if (req.user.role !== 'admin' && rows[0].recorded_by !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own waste entries.' });
  }
  await pool.query('DELETE FROM waste WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

app.get('/api/days', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '14', 10) || 14, 60);
  const { rows } = await pool.query(
    `SELECT ds.date, ds.takings, ds.mpesa_deposit AS "mpesaDeposit",
            COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.date = ds.date), 0)::int AS "expenseTotal",
            COALESCE((SELECT SUM(qty) FROM waste w WHERE w.date = ds.date), 0)::int AS "wasteQty",
            COALESCE((SELECT SUM(qty) FROM sale_lines sl WHERE sl.date = ds.date), 0)::int AS "itemsSold"
     FROM day_sales ds ORDER BY ds.date DESC LIMIT $1`, [limit]);
  res.json({ days: rows });
});

app.get('/api/dashboard', async (req, res) => {
  const today = nairobiDateString();
  const sales = await pool.query('SELECT takings, mpesa_deposit FROM day_sales WHERE date = $1', [today]);
  const exp = await pool.query('SELECT COALESCE(SUM(amount),0)::int AS total FROM expenses WHERE date = $1', [today]);
  const waste = await pool.query('SELECT COALESCE(SUM(qty),0)::int AS total FROM waste WHERE date = $1', [today]);
  const onShift = await pool.query(
    `SELECT u.name, u.job_title AS "jobTitle", s.day_type AS "dayType", s.clock_in AS "clockIn"
     FROM shifts s JOIN users u ON u.id = s.user_id WHERE s.clock_out IS NULL ORDER BY s.clock_in`);
  const lastDays = await pool.query(
    `SELECT ds.date, ds.takings FROM day_sales ds ORDER BY ds.date DESC LIMIT 7`);
  res.json({
    today: {
      sales: sales.rows[0] ? sales.rows[0].takings : 0,
      mpesaDeposit: sales.rows[0] ? sales.rows[0].mpesa_deposit : 0,
      expenses: exp.rows[0].total,
      waste: waste.rows[0].total,
      net: (sales.rows[0] ? sales.rows[0].takings : 0) - exp.rows[0].total,
    },
    onShift: onShift.rows,
    lastDays: lastDays.rows,
  });
});

// ---- Payroll -------------------------------------------------------------------
async function computePayroll(periodStart, periodEnd, onlyUserId) {
  const usersQ = onlyUserId
    ? await pool.query('SELECT * FROM users WHERE id = $1 AND active = TRUE', [onlyUserId])
    : await pool.query('SELECT * FROM users WHERE active = TRUE ORDER BY name');
  const rows = [];
  for (const u of usersQ.rows) {
    const shifts = await pool.query(
      'SELECT * FROM shifts WHERE user_id = $1 AND date >= $2 AND date <= $3 ORDER BY date',
      [u.id, periodStart, periodEnd]
    );
    const regularDays = shifts.rows.filter(s => s.day_type === 'regular').length;
    const eventDays = shifts.rows.filter(s => s.day_type === 'event').length;
    const gross = regularDays * (u.daily_rate || 0) + eventDays * (u.event_rate || 0);
    const totalHours = shifts.rows.reduce((sum, s) => {
      if (!s.clock_out) return sum;
      return sum + (new Date(s.clock_out) - new Date(s.clock_in)) / 3600000;
    }, 0);
    const mark = await pool.query(
      'SELECT * FROM payroll_marks WHERE user_id = $1 AND period_start = $2 AND period_end = $3',
      [u.id, periodStart, periodEnd]
    );
    rows.push({
      userId: u.id, name: u.name, jobTitle: u.job_title,
      dailyRate: u.daily_rate, eventRate: u.event_rate,
      regularDays, eventDays, gross,
      totalHours: Math.round(totalHours * 100) / 100,
      paid: mark.rows.length > 0,
      paidAmount: mark.rows[0] ? mark.rows[0].amount : null,
      paidMpesaCode: mark.rows[0] ? mark.rows[0].mpesa_code : '',
      paidAt: mark.rows[0] ? mark.rows[0].paid_at : null,
      shifts: shifts.rows.map(s => ({
        id: s.id, date: s.date, dayType: s.day_type,
        clockIn: s.clock_in, clockOut: s.clock_out,
      })),
    });
  }
  return rows;
}

app.get('/api/payroll', async (req, res) => {
  try {
    const period = currentPeriod();
    const periodStart = req.query.periodStart || period.start;
    const periodEnd = req.query.periodEnd || period.end;
    const onlyUserId = req.user.role === 'admin' ? (req.query.userId ? parseInt(req.query.userId, 10) : null) : req.user.id;
    const rows = await computePayroll(periodStart, periodEnd, onlyUserId);
    res.json({ periodStart, periodEnd, rows, totalGross: rows.reduce((s, r) => s + r.gross, 0) });
  } catch (e) { res.status(500).json({ error: 'Could not load payroll.' }); }
});

app.post('/api/mark-paid', requireAdmin, async (req, res) => {
  try {
    const { userId, periodStart, periodEnd, amount, mpesaCode } = req.body || {};
    if (!userId || !periodStart || !periodEnd) return res.status(400).json({ error: 'Missing pay details.' });
    const amt = parseInt(amount, 10);
    if (!amt || amt < 0) return res.status(400).json({ error: 'Enter a valid amount.' });
    await pool.query(
      `INSERT INTO payroll_marks (user_id, period_start, period_end, amount, mpesa_code)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, period_start, period_end)
       DO UPDATE SET amount = EXCLUDED.amount, mpesa_code = EXCLUDED.mpesa_code, paid_at = now()`,
      [userId, periodStart, periodEnd, amt, String(mpesaCode || '').trim().toUpperCase()]
    );
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: 'Could not mark as paid.' }); }
});

app.post('/api/unmark-paid', requireAdmin, async (req, res) => {
  const { userId, periodStart, periodEnd } = req.body || {};
  await pool.query(
    'DELETE FROM payroll_marks WHERE user_id = $1 AND period_start = $2 AND period_end = $3',
    [userId, periodStart, periodEnd]
  );
  res.json({ ok: true });
});

// Pay stub: a formatted, printable document the employee can download.
app.get('/api/payroll/stub', async (req, res) => {
  try {
    const period = currentPeriod();
    const periodStart = req.query.periodStart || period.start;
    const periodEnd = req.query.periodEnd || period.end;
    const userId = parseInt(req.query.userId, 10);
    if (!userId) return res.status(400).json({ error: 'Missing employee.' });
    if (req.user.role !== 'admin' && userId !== req.user.id) {
      return res.status(403).json({ error: 'You can only download your own pay stub.' });
    }
    const rows = await computePayroll(periodStart, periodEnd, userId);
    if (!rows.length) return res.status(404).json({ error: 'Employee not found.' });
    const r = rows[0];
    const shiftRows = r.shifts.map(s => {
      const hours = s.clockOut ? ((new Date(s.clockOut) - new Date(s.clockIn)) / 3600000).toFixed(1) : 'Open';
      const rate = s.dayType === 'event' ? r.eventRate : r.dailyRate;
      return `<tr><td>${escapeHtml(s.date)}</td><td>${s.dayType === 'event' ? 'Event day' : 'Regular day'}</td><td>${hours}</td><td>${money(rate)}</td></tr>`;
    }).join('') || '<tr><td colspan="4">No shifts in this period.</td></tr>';
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Pay Stub ${escapeHtml(r.name)} ${periodEnd}</title>
<style>body{font-family:Arial,sans-serif;color:#222;max-width:640px;margin:32px auto;padding:0 16px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:24px 0 8px}.head{border-bottom:3px solid #2e7d32;padding-bottom:12px}.meta{margin:12px 0;color:#555}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:8px;text-align:left}th{background:#e8ede4}.tot{font-weight:bold}.foot{margin-top:24px;color:#555;font-size:13px}@media print{body{margin:0}}</style></head><body>
<div class="head"><h1>Truckin' Tasty</h1><div>Pay Stub</div></div>
<div class="meta"><div><strong>Employee:</strong> ${escapeHtml(r.name)} (${escapeHtml(r.jobTitle)})</div>
<div><strong>Pay period:</strong> ${periodStart} to ${periodEnd} (payday Thursday)</div>
<div><strong>Issued:</strong> ${nairobiDateString()}</div></div>
<h2>Shifts</h2><table><tr><th>Date</th><th>Day type</th><th>Hours</th><th>Rate</th></tr>${shiftRows}</table>
<h2>Pay</h2><table>
<tr><td>Regular days (${r.regularDays} x ${money(r.dailyRate)})</td><td>${money(r.regularDays * r.dailyRate)}</td></tr>
<tr><td>Event days (${r.eventDays} x ${money(r.eventRate)})</td><td>${money(r.eventDays * r.eventRate)}</td></tr>
<tr class="tot"><td>Gross pay</td><td>${money(r.gross)}</td></tr>
<tr><td>Status</td><td>${r.paid ? 'PAID' : 'Unpaid'}</td></tr>
${r.paid ? `<tr><td>Amount paid</td><td>${money(r.paidAmount)}</td></tr><tr><td>M-Pesa code</td><td>${escapeHtml(r.paidMpesaCode || 'Not recorded')}</td></tr>` : ''}
</table><div class="foot">Truckin' Tasty, Agora, Millimani, Nakuru. Keep this stub for your records.</div>
</body></html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="pay-stub-${r.name.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${periodEnd}.html"`);
    res.send(html);
  } catch (e) { res.status(500).json({ error: 'Could not build the pay stub.' }); }
});

// ---- Admin: staff and shifts ------------------------------------------------------
app.get('/api/staff', requireAdmin, async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, name, job_title AS "jobTitle", role, daily_rate AS "dailyRate", event_rate AS "eventRate", active FROM users ORDER BY name');
  res.json({ staff: rows });
});

app.post('/api/staff', requireAdmin, async (req, res) => {
  try {
    const { name, jobTitle, pin, dailyRate, eventRate } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Staff member needs a name.' });
    if (!validPin(pin)) return res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
    const { rows } = await pool.query(
      'INSERT INTO users (name, job_title, role, pin_hash, daily_rate, event_rate) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [name.trim(), jobTitle || '', 'staff', bcrypt.hashSync(pin, 10), parseInt(dailyRate, 10) || 1000, parseInt(eventRate, 10) || 1500]
    );
    res.json({ ok: true, id: rows[0].id });
  } catch (e) { res.status(500).json({ error: 'Could not add staff.' }); }
});

app.put('/api/staff/:id', requireAdmin, async (req, res) => {
  const { name, jobTitle, dailyRate, eventRate, active } = req.body || {};
  await pool.query(
    'UPDATE users SET name = COALESCE($1, name), job_title = COALESCE($2, job_title), daily_rate = COALESCE($3, daily_rate), event_rate = COALESCE($4, event_rate), active = COALESCE($5, active) WHERE id = $6',
    [name || null, jobTitle != null ? jobTitle : null, dailyRate != null ? parseInt(dailyRate, 10) : null, eventRate != null ? parseInt(eventRate, 10) : null, active != null ? !!active : null, req.params.id]
  );
  res.json({ ok: true });
});

app.post('/api/staff/:id/set-pin', requireAdmin, async (req, res) => {
  const { pin } = req.body || {};
  if (!validPin(pin)) return res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
  await pool.query('UPDATE users SET pin_hash = $1 WHERE id = $2', [bcrypt.hashSync(pin, 10), req.params.id]);
  res.json({ ok: true });
});

app.get('/api/shifts', requireAdmin, async (req, res) => {
  const { userId, start, end } = req.query;
  const period = currentPeriod();
  const { rows } = await pool.query(
    `SELECT s.*, u.name FROM shifts s JOIN users u ON u.id = s.user_id
     WHERE ($1::int IS NULL OR s.user_id = $1::int) AND s.date >= $2 AND s.date <= $3
     ORDER BY s.date DESC, s.clock_in DESC`,
    [userId ? parseInt(userId, 10) : null, start || period.start, end || period.end]
  );
  res.json({ shifts: rows });
});

app.post('/api/shifts', requireAdmin, async (req, res) => {
  try {
    const { userId, date, clockIn, clockOut, dayType } = req.body || {};
    if (!userId || !date || !clockIn) return res.status(400).json({ error: 'Shift needs a person, a date and a clock in time.' });
    const { rows } = await pool.query(
      'INSERT INTO shifts (user_id, date, day_type, clock_in, clock_out, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [userId, date, dayType === 'event' ? 'event' : 'regular', clockIn, clockOut || null, req.user.id]
    );
    res.json({ ok: true, shift: rows[0] });
  } catch (e) { res.status(500).json({ error: 'Could not add the shift.' }); }
});

app.put('/api/shifts/:id', requireAdmin, async (req, res) => {
  const { date, clockIn, clockOut, dayType } = req.body || {};
  const { rows } = await pool.query(
    `UPDATE shifts SET date = COALESCE($1, date), clock_in = COALESCE($2, clock_in),
     clock_out = $3, day_type = COALESCE($4, day_type) WHERE id = $5 RETURNING *`,
    [date || null, clockIn || null, clockOut === '' ? null : (clockOut || null), dayType || null, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Shift not found.' });
  res.json({ ok: true, shift: rows[0] });
});

app.delete('/api/shifts/:id', requireAdmin, async (req, res) => {
  await pool.query('DELETE FROM shifts WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---- Admin: menu -------------------------------------------------------------------
app.post('/api/menu', requireAdmin, async (req, res) => {
  try {
    const { id, name, price, category } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Menu item needs a name.' });
    const p = parseInt(price, 10);
    if (!p || p <= 0) return res.status(400).json({ error: 'Enter a price above zero.' });
    if (id) {
      await pool.query('UPDATE menu_items SET name = $1, price = $2, category = $3 WHERE id = $4',
        [name.trim(), p, category || 'food', id]);
      res.json({ ok: true, id });
    } else {
      const { rows } = await pool.query(
        "INSERT INTO menu_items (name, price, category, sort_order) VALUES ($1, $2, $3, (SELECT COALESCE(MAX(sort_order),0)+1 FROM menu_items)) RETURNING id",
        [name.trim(), p, category || 'food']);
      res.json({ ok: true, id: rows[0].id });
    }
  } catch (e) { res.status(500).json({ error: 'Could not save the menu item.' }); }
});

app.post('/api/menu/:id/active', requireAdmin, async (req, res) => {
  await pool.query('UPDATE menu_items SET active = $1 WHERE id = $2', [req.body.active !== false, req.params.id]);
  res.json({ ok: true });
});

// ---- Static app and start -----------------------------------------------------------
app.use(express.static(path.join(__dirname, 'public')));
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
  next();
});

initDb().then(() => {
  app.listen(PORT, () => console.log(`Truckin' Tasty app running on port ${PORT}`));
}).catch((e) => {
  console.error('Database setup failed:', e.message);
  process.exit(1);
});
