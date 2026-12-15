import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { errorMessage } from '../api/client';
import { Logo } from '../components/icons';

const DEMO = [
  ['Admin', 'admin@stocksense.test'], ['Inventory manager', 'inventory@stocksense.test'], ['Shop manager', 'gulberg.manager@stocksense.test'],
  ['Salesperson', 'gulberg.sales@stocksense.test'], ['Retailer', 'alnoor@retailer.test'],
];

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email || !password) { setError('Enter your work email and password.'); return; }
    setBusy(true);
    try {
      const u = await login(email.trim(), password);
      nav(loc.state?.from?.pathname || (u.permissions.includes('account:own') ? '/account' : '/'), { replace: true });
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, maxWidth: 960, width: '100%' }}>
        <section style={{ flex: '1 1 340px', background: '#141414', color: '#fff', borderRadius: 24, padding: 36, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="logo" style={{ width: 56, height: 56, borderRadius: 16, background: '#FF5A1F', display: 'grid', placeItems: 'center' }}><Logo /></div>
          <h1 style={{ fontSize: 40 }}>StockSense</h1>
          <p style={{ color: '#D4D4D0', fontSize: 16, margin: 0 }}>Stock, sales, retailer credit and signed receipts for your clothing brand, in one place.</p>
          <div style={{ marginTop: 'auto', fontSize: 13, color: '#BDBDB8' }}>
            <div className="strong" style={{ color: '#fff', marginBottom: 6 }}>Demo accounts (password: Password@123)</div>
            {DEMO.map(([r, e]) => (
              <button key={e} type="button" onClick={() => { setEmail(e); setPassword('Password@123'); }} style={{ display: 'block', background: 'none', border: 0, color: '#FFD2BF', padding: '4px 0', cursor: 'pointer', textAlign: 'left' }}>
                {r}: {e}
              </button>
            ))}
          </div>
        </section>
        <form onSubmit={submit} noValidate style={{ flex: '1 1 340px', background: '#fff', borderRadius: 24, padding: 36, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 style={{ fontSize: 26 }}>Sign in to StockSense</h2>
          <div className="field">
            <label htmlFor="email">Work email</label>
            <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={Boolean(error)} />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(error)} />
          </div>
          {error && <div className="banner error" role="alert">{error}</div>}
          <button className="btn accent" type="submit" disabled={busy} style={{ height: 52, fontSize: 16 }}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p className="small muted" style={{ margin: 0 }}>Forgot your password? Ask your admin to reset it.</p>
        </form>
      </div>
    </div>
  );
}
