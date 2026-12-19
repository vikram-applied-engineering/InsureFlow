import { useEffect, useState } from 'react';
import { api } from './api.js';

function AuthForm({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'customer' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      if (mode === 'register') await api('/auth/register', { method: 'POST', body: form });
      const data = await api('/auth/login', { method: 'POST', body: { email: form.email, password: form.password } });
      onLogin(data);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form className="card auth" onSubmit={submit}>
      <h2>{mode === 'login' ? 'Sign in' : 'Create account'}</h2>
      {mode === 'register' && <input placeholder="Full name" value={form.name} onChange={set('name')} required />}
      <input type="email" placeholder="Email" value={form.email} onChange={set('email')} required />
      <input type="password" placeholder="Password (min 6)" value={form.password} onChange={set('password')} required />
      {mode === 'register' && (
        <select value={form.role} onChange={set('role')}>
          <option value="customer">Customer</option>
          <option value="adjuster">Claims adjuster</option>
        </select>
      )}
      {error && <p className="error">{error}</p>}
      <button type="submit">{mode === 'login' ? 'Sign in' : 'Register'}</button>
      <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
        {mode === 'login' ? 'Need an account? Register' : 'Have an account? Sign in'}
      </button>
    </form>
  );
}

function Policies({ token, role, policies, reload }) {
  const [form, setForm] = useState({ policy_type: 'auto', coverage_amount: '', premium: '', start_date: '', end_date: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function create(e) {
    e.preventDefault();
    setError('');
    try {
      await api('/policies', { method: 'POST', token, body: { ...form, coverage_amount: Number(form.coverage_amount), premium: Number(form.premium) } });
      reload();
    } catch (err) { setError(err.message); }
  }

  return (
    <section className="card">
      <h2>Policies</h2>
      {role === 'customer' && (
        <form className="row" onSubmit={create}>
          <select value={form.policy_type} onChange={set('policy_type')}>
            {['auto', 'home', 'health', 'travel'].map((t) => <option key={t}>{t}</option>)}
          </select>
          <input type="number" placeholder="Coverage" value={form.coverage_amount} onChange={set('coverage_amount')} required />
          <input type="number" placeholder="Premium" value={form.premium} onChange={set('premium')} required />
          <input type="date" value={form.start_date} onChange={set('start_date')} required />
          <input type="date" value={form.end_date} onChange={set('end_date')} required />
          <button type="submit">Add policy</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Type</th><th>Coverage</th><th>Premium</th><th>Period</th><th>Status</th></tr></thead>
          <tbody>
            {policies.map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td><td>{p.policy_type}</td><td>{p.coverage_amount}</td><td>{p.premium}</td>
                <td>{String(p.start_date).slice(0, 10)} to {String(p.end_date).slice(0, 10)}</td><td>{p.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Claims({ token, role, policies, claims, reload }) {
  const [form, setForm] = useState({ policy_id: '', description: '', amount: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function file(e) {
    e.preventDefault();
    setError('');
    try {
      await api('/claims', { method: 'POST', token, body: { ...form, policy_id: Number(form.policy_id), amount: Number(form.amount) } });
      setForm({ policy_id: '', description: '', amount: '' });
      reload();
    } catch (err) { setError(err.message); }
  }
  async function setStatus(id, status) {
    try { await api(`/claims/${id}/status`, { method: 'PATCH', token, body: { status } }); reload(); }
    catch (err) { setError(err.message); }
  }
  async function summarize(id) {
    try { await api(`/claims/${id}/summary`, { method: 'POST', token }); reload(); }
    catch (err) { setError(err.message); }
  }

  return (
    <section className="card">
      <h2>Claims</h2>
      {role === 'customer' && (
        <form className="row" onSubmit={file}>
          <select value={form.policy_id} onChange={set('policy_id')} required>
            <option value="">Select policy</option>
            {policies.map((p) => <option key={p.id} value={p.id}>#{p.id} {p.policy_type}</option>)}
          </select>
          <input placeholder="Describe the incident" value={form.description} onChange={set('description')} required />
          <input type="number" placeholder="Amount" value={form.amount} onChange={set('amount')} required />
          <button type="submit">File claim</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
      {claims.map((c) => (
        <article key={c.id} className="claim">
          <div className="claim-head">
            <strong>Claim #{c.id}</strong> <span className={`badge ${c.status}`}>{c.status.replace('_', ' ')}</span>
            <span className="muted"> {c.policy_type} | {c.customer_name} | {c.amount}</span>
          </div>
          <p>{c.description}</p>
          {c.ai_summary && <pre className="summary">{c.ai_summary}</pre>}
          {role === 'adjuster' && (
            <div className="row">
              <button onClick={() => setStatus(c.id, 'under_review')}>Review</button>
              <button onClick={() => setStatus(c.id, 'approved')}>Approve</button>
              <button onClick={() => setStatus(c.id, 'rejected')}>Reject</button>
              <button onClick={() => summarize(c.id)}>AI summary</button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [policies, setPolicies] = useState([]);
  const [claims, setClaims] = useState([]);

  async function reload(s = session) {
    if (!s) return;
    setPolicies(await api('/policies', { token: s.token }));
    setClaims(await api('/claims', { token: s.token }));
  }
  useEffect(() => { reload(); }, [session]);

  if (!session) return <main><h1>InsureFlow</h1><AuthForm onLogin={setSession} /></main>;
  const { token, user } = session;
  return (
    <main>
      <header className="bar">
        <h1>InsureFlow</h1>
        <span>{user.name} ({user.role}) <button onClick={() => setSession(null)}>Log out</button></span>
      </header>
      <Policies token={token} role={user.role} policies={policies} reload={() => reload()} />
      <Claims token={token} role={user.role} policies={policies} claims={claims} reload={() => reload()} />
    </main>
  );
}
