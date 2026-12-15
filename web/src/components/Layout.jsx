import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { get, patch } from '../api/client';
import { initials, dt } from '../format';
import { IconHome, IconProducts, IconStock, IconSales, IconInsights, IconSettings, IconAccount, IconBell, IconLogout, Logo } from './icons';

export default function Layout() {
  const { user, can, logout } = useAuth();
  const items = [
    can('dashboard:read') && { to: '/', label: 'Home', icon: <IconHome />, end: true },
    can('product:read') && !can('account:own') && { to: '/products', label: 'Products', icon: <IconProducts /> },
    can('stock:read') && { to: '/stock', label: 'Stock', icon: <IconStock /> },
    can('sale:read') && { to: '/sales', label: 'Sales', icon: <IconSales /> },
    can('dashboard:read') && { to: '/insights', label: 'Insights', icon: <IconInsights /> },
    can('account:own') && { to: '/account', label: 'Account', icon: <IconAccount /> },
  ].filter(Boolean);
  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <div className="logo" title="StockSense"><Logo /></div>
        {items.map((i) => <NavLink key={i.to} to={i.to} end={i.end}>{i.icon}{i.label}</NavLink>)}
        <div className="spacer" style={{ flex: 1 }} />
        {can('users:read') && <NavLink to="/settings"><IconSettings />Settings</NavLink>}
        <a href="#logout" onClick={(e) => { e.preventDefault(); logout(); }}><IconLogout />Sign out</a>
      </nav>
      <main className="main" id="main"><Outlet context={{ user }} /></main>
    </div>
  );
}

/** Shared page header: title, subtitle, optional search, notifications and the signed-in user. */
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
        <div style={{ lineHeight: 1.2 }}><div style={{ fontSize: 13, fontWeight: 600 }}>{user?.name}</div><div className="small muted">{user?.roleName}{user?.locations?.length ? ` · ${user.locations.map((l) => l.name).join(', ')}` : ''}</div></div>
      </div>
    </header>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => get('/notifications'), refetchInterval: 30000 });
  const readAll = useMutation({ mutationFn: () => patch('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const unread = q.data?.meta?.unread || 0;
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className="pill-box" style={{ border: 0, width: 48, justifyContent: 'center', padding: 0, cursor: 'pointer', position: 'relative' }}
        aria-label={`Notifications, ${unread} unread`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <IconBell />
        {unread > 0 && <span style={{ position: 'absolute', top: 6, right: 4, background: '#C43C00', color: '#fff', fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '1px 6px' }}>{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="card" style={{ position: 'absolute', right: 0, top: 56, width: 360, zIndex: 40, boxShadow: '0 12px 40px rgba(0,0,0,.18)', maxHeight: 460, overflowY: 'auto' }}>
          <div className="card-head"><h2 style={{ fontSize: 16 }}>Notifications</h2><button type="button" className="btn sm ghost" onClick={() => readAll.mutate()}>Mark all read</button></div>
          {(q.data?.data || []).length === 0 && <div className="muted">Nothing new.</div>}
          {(q.data?.data || []).map((n) => (
            <button type="button" key={n._id} className={`alert ${n.severity === 'critical' ? 'crit' : n.severity === 'warning' ? 'warn' : 'info'}`} style={{ border: 0, textAlign: 'left', cursor: 'pointer', opacity: n.read ? 0.7 : 1 }}
              onClick={() => { setOpen(false); if (n.link) nav(n.link); }}>
              <span aria-hidden="true" style={{ fontWeight: 700 }}>{n.severity === 'critical' ? '■' : n.severity === 'warning' ? '▲' : '◆'}</span>
              <span style={{ flex: 1 }}><span className="strong" style={{ display: 'block' }}>{n.title}</span><span className="small muted">{n.message} · {dt(n.updatedAt)}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
