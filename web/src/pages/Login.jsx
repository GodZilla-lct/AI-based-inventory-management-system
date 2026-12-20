import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { errorMessage } from '../api/client';
import { Logo } from '../components/icons';
import { MoodSwitch } from '../components/Layout';
import Shelf from '../components/Shelf';
import { WELCOME_FLAG } from '../components/Welcome';

const DEMO = [
  ['Admin', 'admin@stocksense.test'], ['Inventory manager', 'inventory@stocksense.test'], ['Shop manager', 'gulberg.manager@stocksense.test'],
  ['Salesperson', 'gulberg.sales@stocksense.test'], ['Retailer', 'alnoor@retailer.test'],
];
// Decorative shelf on the sign-in page: three stacks of folded stock, no data behind it.
const ART = [{ label: 'a', units: 14 }, { label: 'b', units: 20 }, { label: 'c', units: 9 }, { label: 'd', units: 16 }];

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
      sessionStorage.setItem(WELCOME_FLAG, '1');
      const u = await login(email.trim(), password);
      nav(loc.state?.from?.pathname || (u.permissions.includes('account:own') ? '/account' : '/'), { replace: true });
    } catch (err) { sessionStorage.removeItem(WELCOME_FLAG); setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <div className="login">
      <section className="login-art">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ color: 'var(--accent)' }}><Logo size={32} /></span>
          <span style={{ fontSize: 18, fontWeight: 600 }}>StockSense</span>
          <span style={{ flex: 1 }} />
          <MoodSwitch inline />
        </div>
        <Shelf big stacks={ART} maxFolds={20} showLegend={false} label="Folded stock on a shelf" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h1>Stock, sales, retailer credit and signed receipts for your clothing brand</h1>
          <p className="ink2" style={{ margin: 0, fontSize: 16, maxWidth: '36rem' }}>Every shop, the warehouse and every retailer account, in one place.</p>
        </div>
      </section>
      <form className="login-form" onSubmit={submit} noValidate>
        <h2 style={{ fontSize: 24 }}>Sign in</h2>
        <div className="field">
          <label htmlFor="email">Work email</label>
          <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? 'login-error' : undefined} required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? 'login-error' : undefined} required />
        </div>
        {error && <div className="banner error" role="alert" id="login-error">{error}</div>}
        <button className="btn accent" type="submit" disabled={busy} style={{ height: 48, fontSize: 15 }}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="small muted" style={{ margin: 0 }}>Forgot your password? Ask your admin to reset it.</p>
        <div className="demo" style={{ marginTop: 24 }}>
          <div className="label" style={{ marginBottom: 4 }}>Demo accounts <span className="muted mono" style={{ fontWeight: 400 }}>Password@123</span></div>
          {DEMO.map(([r, e]) => (
            <button key={e} type="button" onClick={() => { setEmail(e); setPassword('Password@123'); }}>{r}<span>{e}</span></button>
          ))}
        </div>
        <nav className="legal-links" aria-label="Legal" style={{ marginTop: 'auto', paddingTop: 16 }}>
          <Link to="/privacy">Privacy policy</Link><Link to="/terms">Terms of use</Link>
          <span className="muted">For staff and retailers of the business only.</span>
        </nav>
      </form>
    </div>
  );
}
