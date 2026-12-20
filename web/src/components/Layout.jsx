import { Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { useMood } from '../theme';
import { get, patch } from '../api/client';
import { initials, dt } from '../format';
import { Loading, severity } from './ui';
import Welcome from './Welcome';
import ChatPanel from './ChatPanel';
import { IconHome, IconProducts, IconStock, IconSales, IconInsights, IconSettings, IconAccount, IconMap, IconTruck, IconBell, IconLogout, IconSun, IconMoon, Logo } from './icons';

export default function Layout() {
  const { user, can, logout } = useAuth();
  const items = [
    can('dashboard:read') && { to: '/', label: 'Home', icon: <IconHome />, end: true },
    can('product:read') && !can('account:own') && { to: '/products', label: 'Products', icon: <IconProducts /> },
    can('stock:read') && { to: '/stock', label: 'Stock', icon: <IconStock /> },
    can('sale:read') && { to: '/sales', label: 'Sales', icon: <IconSales /> },
    can('dashboard:read') && { to: '/insights', label: 'Insights', icon: <IconInsights /> },
    can('dispatch:read') && { to: '/dispatch', label: 'Dispatch', icon: <IconTruck /> },
    can('location:read') && !can('account:own') && { to: '/map', label: 'Map', icon: <IconMap /> },
    can('account:own') && { to: '/account', label: 'Account', icon: <IconAccount /> },
  ].filter(Boolean);
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <nav className="rail" aria-label="Main">
        <div className="logo" title="StockSense"><Logo /></div>
        {items.map((i) => <NavLink key={i.to} to={i.to} end={i.end}>{i.icon}{i.label}</NavLink>)}
        <div className="spacer" style={{ flex: 1 }} />
        <MoodSwitch />
        {can('users:read') && <NavLink to="/settings"><IconSettings />Settings</NavLink>}
        <button type="button" className="rail-btn" onClick={logout}><IconLogout />Sign out</button>
      </nav>
      <Welcome />
      <main className="main" id="main" tabIndex={-1}><Suspense fallback={<Loading rows={6} />}><Outlet context={{ user }} /></Suspense></main>
      {can('chat:use') && <ChatPanel />}
    </div>
  );
}

const MOOD_LABEL = { auto: 'Auto', day: 'Day', night: 'Night' };

/** Day / night switch. The coin turns over in 3D; Auto follows the clock. */
export function MoodSwitch({ inline = false }) {
  const { mode, theme, cycle } = useMood();
  const next = { auto: 'day', day: 'night', night: 'auto' }[mode];
  return (
    <button type="button" className={inline ? 'btn sm ghost' : 'rail-btn mood'} onClick={cycle}
      aria-label={`Mood: ${MOOD_LABEL[mode]}${mode === 'auto' ? `, ${theme} now` : ''}. Switch to ${MOOD_LABEL[next]}`}>
      <span className="coin-wrap"><span className="coin"><span><IconSun /></span><span><IconMoon /></span></span></span>
      {MOOD_LABEL[mode]}
    </button>
  );
}

/** Shared page header: title, subtitle, optional controls, notifications and the signed-in user. */
export function TopBar({ title, sub, live = true, children }) {
  const { user } = useAuth();
  return (
    <header className="topbar">
      <div className="title">
        <h1>{title}</h1>
        {sub && <p className="sub">{live && <span className="live-dot" aria-hidden="true" />}{sub}</p>}
      </div>
      {children}
      <Notifications />
      <div className="pill-box" style={{ paddingLeft: 6 }}>
        <div className="avatar" aria-hidden="true">{initials(user?.name)}</div>
        <div style={{ lineHeight: 1.3 }}><div style={{ fontSize: 13, fontWeight: 500 }}>{user?.name}</div><div className="small muted">{user?.roleName}{user?.locations?.length ? ` · ${user.locations.map((l) => l.name).join(', ')}` : ''}</div></div>
      </div>
    </header>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => get('/notifications'), refetchInterval: 30000 });
  // Optimistic: marking an alert read is harmless and easy to undo, so the list updates at once and rolls back
  // if the server says no. (Sales, payments and stock never do this: those screens wait for the server.)
  const optimistic = (apply) => ({
    onMutate: async (arg) => {
      await qc.cancelQueries({ queryKey: ['notifications'] });
      const prev = qc.getQueryData(['notifications']);
      if (prev) {
        const data = prev.data.map((n) => (apply(n, arg) ? { ...n, read: true } : n));
        const newlyRead = prev.data.filter((n) => !n.read && apply(n, arg)).length;
        qc.setQueryData(['notifications'], { ...prev, data, meta: { ...prev.meta, unread: Math.max(0, (prev.meta?.unread || 0) - newlyRead) } });
      }
      return { prev };
    },
    onError: (_e, _arg, ctx) => { if (ctx?.prev) qc.setQueryData(['notifications'], ctx.prev); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const readAll = useMutation({ mutationFn: () => patch('/notifications/read-all'), ...optimistic(() => true) });
  const readOne = useMutation({ mutationFn: (id) => patch(`/notifications/${id}/read`), ...optimistic((n, id) => n._id === id) });
  const unread = q.data?.meta?.unread || 0;
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div style={{ position: 'relative' }} ref={box}>
      <button type="button" className="pill-box" style={{ border: 0, width: 44, justifyContent: 'center', padding: 0, cursor: 'pointer', position: 'relative' }}
        aria-label={`Notifications, ${unread} unread`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <IconBell />
        {unread > 0 && <span className="count-dot">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="card popover">
          <div className="card-head"><h2 style={{ fontSize: 15 }}>Notifications</h2><button type="button" className="btn sm ghost" onClick={() => readAll.mutate()} disabled={!unread}>Mark all read</button></div>
          {(q.data?.data || []).length === 0 && <div className="muted">Nothing new</div>}
          {(q.data?.data || []).map((n) => {
            const sv = severity(n.severity);
            return (
              <button type="button" key={n._id} className={`alert ${sv.cls}${n.read ? ' read' : ''}`} style={{ border: 0, textAlign: 'left', cursor: 'pointer' }}
                onClick={() => { if (!n.read) readOne.mutate(n._id); setOpen(false); if (n.link) nav(n.link); }}>
                <span className="mark" aria-hidden="true">{sv.mark}</span>
                <span style={{ flex: 1 }}><span className={n.read ? '' : 'strong'} style={{ display: 'block' }}>{!n.read && <span className="sr-only">Unread: </span>}{n.title}</span><span className="small muted">{n.message} · {dt(n.updatedAt)}</span></span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
