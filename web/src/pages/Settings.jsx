import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, getData, patch, post, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import { Badge, Drawer, Field, Loading, Tabs, useToast } from '../components/ui';
import { IconPlus } from '../components/icons';
import { dt } from '../format';

export default function Settings() {
  const [tab, setTab] = useState('users');
  const [toast, setToast] = useToast();
  return (
    <>
      <TopBar title="Settings" sub="Users, roles and permissions" live={false} />
      <Tabs label="Settings" value={tab} onChange={setTab} tabs={[{ value: 'users', label: 'Users' }, { value: 'roles', label: 'Roles and permissions' }]} />
      {tab === 'users' ? <Users onToast={setToast} /> : <Roles onToast={setToast} />}
      {toast}
    </>
  );
}

function Users({ onToast }) {
  const { can, user: me } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(null);
  const users = useQuery({ queryKey: ['users'], queryFn: () => getData('/users') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => get('/roles') });
  const toggle = useMutation({ mutationFn: (u) => patch(`/users/${u._id}`, { status: u.status === 'active' ? 'inactive' : 'active' }), onSuccess: (u) => { qc.invalidateQueries({ queryKey: ['users'] }); onToast(`${u.name} is now ${u.status}`); }, onError: (e) => onToast(errorMessage(e)) });
  const roleName = (k) => roles.data?.data.find((r) => r.key === k)?.name || k;
  return (
    <section className="card">
      <div className="card-head"><h2>Users</h2>{can('users:manage') && <button type="button" className="btn accent" onClick={() => setEditing({})}><IconPlus />New user</button>}</div>
      {!users.data ? <Loading rows={6} /> : (
        <div className="table-wrap"><table className="t" style={{ minWidth: 720 }}>
          <thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Works at</th><th scope="col">Status</th><th scope="col">Last sign-in</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{users.data.map((u) => (
            <tr key={u._id}><th scope="row"><div className="strong">{u.name}</div><div className="sku">{u.email}</div></th><td>{roleName(u.roleKey)}</td><td className="small">{u.retailerName || u.locations.join(', ') || 'All locations'}</td>
              <td>{u.status === 'active' ? <Badge tone="ok" icon="●">Active</Badge> : <Badge tone="neutral" icon="◌">Inactive</Badge>}</td><td className="small">{u.lastLoginAt ? dt(u.lastLoginAt) : 'Never'}</td>
              <td>{can('users:manage') && <div style={{ display: 'flex', gap: 8 }}><button type="button" className="btn sm ghost" onClick={() => setEditing(u)}>Edit</button>{u._id !== me._id && <button type="button" className="btn sm ghost" onClick={() => toggle.mutate(u)}>{u.status === 'active' ? 'Deactivate' : 'Activate'}</button>}</div>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {editing && <UserForm u={editing} roles={roles.data?.data || []} onClose={() => setEditing(null)} onDone={(x) => { setEditing(null); onToast(`${x.name} saved`); }} />}
    </section>
  );
}

// The users list returns linked shops and retailers as { _id, name }; the form and API work with plain ids.
const idOf = (x) => String(x?._id ?? x ?? '');

function UserForm({ u, roles, onClose, onDone }) {
  const qc = useQueryClient();
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const rets = useQuery({ queryKey: ['retailers'], queryFn: () => getData('/retailers') });
  const [f, setF] = useState({ name: u.name || '', email: u.email || '', roleKey: u.roleKey || 'salesperson', locationIds: (u.locationIds || []).map(idOf), retailerId: idOf(u.retailerId), password: '' });
  const role = roles.find((r) => r.key === f.roleKey);
  const m = useMutation({
    mutationFn: () => {
      const body = { name: f.name, roleKey: f.roleKey, locationIds: role?.dataScope === 'assigned_locations' ? f.locationIds : [], ...(role?.dataScope === 'own_retailer' ? { retailerId: f.retailerId } : {}), ...(f.password ? { password: f.password } : {}) };
      return u._id ? patch(`/users/${u._id}`, body) : post('/users', { ...body, email: f.email });
    },
    onSuccess: (x) => { qc.invalidateQueries({ queryKey: ['users'] }); onDone(x); },
  });
  return (
    <Drawer title={u._id ? `Edit ${u.name}` : 'New user'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Field label="Full name *" id="uf-n"><input id="uf-n" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Work email *" id="uf-e"><input id="uf-e" className="input" type="email" disabled={Boolean(u._id)} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Role" id="uf-r"><select id="uf-r" className="input" value={f.roleKey} onChange={(e) => setF({ ...f, roleKey: e.target.value })}>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>
        {role?.dataScope === 'assigned_locations' && (
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="label">Works at *</legend>
            {(locs.data || []).map((l) => <label key={l._id} style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 36 }}><input type="checkbox" checked={f.locationIds.includes(l._id)} onChange={(e) => setF({ ...f, locationIds: e.target.checked ? [...f.locationIds, l._id] : f.locationIds.filter((x) => x !== l._id) })} />{l.name}</label>)}
            <div className="hint">This role only sees and sells stock at these locations.</div>
          </fieldset>
        )}
        {role?.dataScope === 'own_retailer' && <Field label="Retailer *" id="uf-rt"><select id="uf-rt" className="input" value={f.retailerId} onChange={(e) => setF({ ...f, retailerId: e.target.value })}><option value="">Choose</option>{(rets.data || []).map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}</select></Field>}
        <Field label={u._id ? 'Reset password (optional)' : 'Temporary password *'} id="uf-p" hint="At least 8 characters. Share it privately; they can be asked to change it."><input id="uf-p" className="input" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
        <button className="btn accent" type="submit" disabled={m.isPending}>{m.isPending ? 'Saving…' : 'Save user'}</button>
      </form>
    </Drawer>
  );
}

function Roles({ onToast }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['roles'], queryFn: () => get('/roles') });
  const m = useMutation({ mutationFn: ({ key, permissions }) => patch(`/roles/${key}`, { permissions }), onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['roles'] }); onToast(`${r.name} permissions saved`); }, onError: (e) => onToast(errorMessage(e)) });
  if (!q.data) return <section className="card"><Loading rows={8} /></section>;
  const roles = q.data.data;
  const perms = Object.entries(q.data.meta.permissions);
  const toggle = (r, p) => m.mutate({ key: r.key, permissions: r.permissions.includes(p) ? r.permissions.filter((x) => x !== p) : [...r.permissions, p] });
  return (
    <section className="card">
      <h2>Roles and permissions</h2>
      <p className="small muted" style={{ margin: 0 }}>Roles are stored as data. Each API endpoint checks one permission. Changes apply within seconds and are written to the audit log.</p>
      <div className="table-wrap"><table className="t" style={{ minWidth: 820 }}>
        <thead><tr><th scope="col">Permission</th>{roles.map((r) => <th key={r.key} scope="col" style={{ textAlign: 'center' }}>{r.name}<div className="sku">{r.dataScope.replace('_', ' ')}</div></th>)}</tr></thead>
        <tbody>{perms.map(([p, desc]) => (
          <tr key={p}><th scope="row"><code>{p}</code><div className="sku">{desc}</div></th>
            {roles.map((r) => <td key={r.key} style={{ textAlign: 'center' }}><input type="checkbox" style={{ width: 18, height: 18, accentColor: 'var(--accent)' }} aria-label={`${r.name}: ${desc}`} checked={r.permissions.includes(p)} disabled={!can('users:manage') || m.isPending || (r.key === 'admin' && p === 'users:manage')} onChange={() => toggle(r, p)} /></td>)}
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}
