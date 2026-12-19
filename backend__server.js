require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');

const app = express();
app.use(cors());
app.use(express.json());

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'insureflow',
  waitForConnections: true,
  connectionLimit: 10,
});
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

// ---------- helpers ----------
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}
const requireRole = (role) => (req, res, next) =>
  req.user.role === role ? next() : res.status(403).json({ error: `${role} role required` });

// ---------- auth ----------
app.post('/api/auth/register', wrap(async (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password || password.length < 6)
    return res.status(400).json({ error: 'name, email and password (min 6 chars) are required' });
  const safeRole = role === 'adjuster' ? 'adjuster' : 'customer';
  const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  if (existing.length) return res.status(409).json({ error: 'Email already registered' });
  const hash = await bcrypt.hash(password, 10);
  const [r] = await pool.query(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)',
    [name, email, hash, safeRole]
  );
  res.status(201).json({ id: r.insertId, name, email, role: safeRole });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password || '', user.password_hash)))
    return res.status(401).json({ error: 'Invalid credentials' });
  const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET, { expiresIn: '8h' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
}));

// ---------- policies ----------
app.get('/api/policies', auth, wrap(async (req, res) => {
  const [rows] = req.user.role === 'adjuster'
    ? await pool.query('SELECT * FROM policies ORDER BY id DESC')
    : await pool.query('SELECT * FROM policies WHERE user_id = ? ORDER BY id DESC', [req.user.id]);
  res.json(rows);
}));

app.post('/api/policies', auth, requireRole('customer'), wrap(async (req, res) => {
  const { policy_type, coverage_amount, premium, start_date, end_date } = req.body;
  if (!['auto', 'home', 'health', 'travel'].includes(policy_type))
    return res.status(400).json({ error: 'policy_type must be auto, home, health or travel' });
  if (!(coverage_amount > 0) || !(premium > 0) || !start_date || !end_date || end_date <= start_date)
    return res.status(400).json({ error: 'Invalid coverage, premium or dates' });
  const [r] = await pool.query(
    'INSERT INTO policies (user_id, policy_type, coverage_amount, premium, start_date, end_date) VALUES (?,?,?,?,?,?)',
    [req.user.id, policy_type, coverage_amount, premium, start_date, end_date]
  );
  res.status(201).json({ id: r.insertId });
}));

// ---------- claims ----------
app.post('/api/claims', auth, requireRole('customer'), wrap(async (req, res) => {
  const { policy_id, description, amount } = req.body;
  if (!policy_id || !description || !(amount > 0))
    return res.status(400).json({ error: 'policy_id, description and a positive amount are required' });
  const [pol] = await pool.query('SELECT * FROM policies WHERE id = ? AND user_id = ?', [policy_id, req.user.id]);
  const policy = pol[0];
  if (!policy) return res.status(404).json({ error: 'Policy not found' });
  const today = new Date().toISOString().slice(0, 10);
  const endDate = new Date(policy.end_date).toISOString().slice(0, 10);
  if (policy.status !== 'active' || endDate < today)
    return res.status(400).json({ error: 'Policy is not active' });
  if (Number(amount) > Number(policy.coverage_amount))
    return res.status(400).json({ error: 'Claim amount exceeds coverage amount' });
  const [r] = await pool.query(
    'INSERT INTO claims (policy_id, user_id, description, amount) VALUES (?,?,?,?)',
    [policy_id, req.user.id, description, amount]
  );
  res.status(201).json({ id: r.insertId, status: 'submitted' });
}));

app.get('/api/claims', auth, wrap(async (req, res) => {
  const sql = `SELECT c.*, p.policy_type, u.name AS customer_name
               FROM claims c JOIN policies p ON p.id = c.policy_id JOIN users u ON u.id = c.user_id`;
  const [rows] = req.user.role === 'adjuster'
    ? await pool.query(`${sql} ORDER BY c.id DESC`)
    : await pool.query(`${sql} WHERE c.user_id = ? ORDER BY c.id DESC`, [req.user.id]);
  res.json(rows);
}));

app.patch('/api/claims/:id/status', auth, requireRole('adjuster'), wrap(async (req, res) => {
  const { status } = req.body;
  if (!['under_review', 'approved', 'rejected'].includes(status))
    return res.status(400).json({ error: 'status must be under_review, approved or rejected' });
  const [r] = await pool.query('UPDATE claims SET status = ? WHERE id = ?', [status, req.params.id]);
  if (!r.affectedRows) return res.status(404).json({ error: 'Claim not found' });
  res.json({ id: Number(req.params.id), status });
}));

// AI claim summary for adjusters (Gemini REST API)
async function summarizeWithGemini(claim) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const prompt =
    `You assist an insurance claims adjuster. Summarize this claim in 3 short bullet points and list any ` +
    `red flags to verify. Policy type: ${claim.policy_type}. Claimed amount: ${claim.amount}. ` +
    `Coverage amount: ${claim.coverage_amount}. Description: ${claim.description}`;
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }) }
  );
  if (!r.ok) throw new Error(`Gemini API error ${r.status}`);
  const data = await r.json();
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || null;
}

app.post('/api/claims/:id/summary', auth, requireRole('adjuster'), wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT c.*, p.policy_type, p.coverage_amount FROM claims c
     JOIN policies p ON p.id = c.policy_id WHERE c.id = ?`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Claim not found' });
  const summary = await summarizeWithGemini(rows[0]);
  if (!summary) return res.status(503).json({ error: 'AI summary unavailable: set GEMINI_API_KEY in backend/.env' });
  await pool.query('UPDATE claims SET ai_summary = ? WHERE id = ?', [summary, req.params.id]);
  res.json({ id: Number(req.params.id), ai_summary: summary });
}));

app.get('/api/health', (req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 5000;
if (require.main === module) app.listen(PORT, () => console.log(`InsureFlow API on port ${PORT}`));
module.exports = app;
