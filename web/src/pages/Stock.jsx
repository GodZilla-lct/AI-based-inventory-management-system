import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { get, getData, patch, post, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import { IconPlus, IconSearch, IconX } from '../components/icons';
import { Badge, Drawer, Empty, ErrorBox, Field, Loading, Pager, RemoveButton, StateBadge, STOCK_STATE, Tabs, useToast } from '../components/ui';
import { asOf, dt, MOVE, time, day } from '../format';

export default function Stock() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'levels';
  const setTab = (t) => setParams((p) => { p.set('tab', t); return p; });
  const [toast, setToast] = useToast();
  const [receiving, setReceiving] = useState(false);
  const [transfer, setTransfer] = useState(null);
  const pendingTransfers = useQuery({ queryKey: ['transfers', 'requested'], queryFn: () => get('/stock/transfers', { status: 'requested', limit: 50 }) });
  const levelsMeta = useQuery({ queryKey: ['stock-counts'], queryFn: () => get('/stock', { limit: 1 }) });
  const c = levelsMeta.data?.meta?.counts;

  return (
    <>
      <TopBar title="Stock by location" sub={c ? `${levelsMeta.data.meta.locations.length === 1 ? levelsMeta.data.meta.locations[0].name : `${levelsMeta.data.meta.locations.length} locations`} · ${c.out + c.low} ${c.out + c.low === 1 ? 'variant needs' : 'variants need'} attention · ${asOf()}` : 'Loading'} />
      <div className="card-head">
        <Tabs label="Stock views" value={tab} onChange={setTab} tabs={[{ value: 'levels', label: 'Stock levels' }, { value: 'movements', label: 'Movements ledger' }, { value: 'transfers', label: 'Transfers', count: pendingTransfers.data?.meta?.total }, can('supplier:read') && { value: 'suppliers', label: 'Suppliers' }].filter(Boolean)} />
        <div style={{ flex: 1 }} />
        {can('transfer:request') && <button type="button" className="btn ghost" onClick={() => setTransfer({})}>{can('transfer:approve') ? 'New transfer' : 'Request transfer'}</button>}
        {can('stock:receive') && <button type="button" className="btn" onClick={() => setReceiving(true)}>Receive stock</button>}
      </div>
      {tab === 'levels' && <Levels onToast={setToast} onTransfer={setTransfer} />}
      {tab === 'movements' && <Movements />}
      {tab === 'transfers' && <Transfers onToast={setToast} />}
      {tab === 'suppliers' && <Suppliers onToast={setToast} />}
      {receiving && <Receive onClose={() => setReceiving(false)} onToast={setToast} />}
      {transfer && <TransferForm preset={transfer} onClose={() => setTransfer(null)} onToast={setToast} />}
      {toast}
    </>
  );
}

function Levels({ onToast, onTransfer }) {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [status, setStatus] = useState(params.get('status') || '');
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState(params.get('variant') || null);
  useEffect(() => { setPage(1); }, [q, status]);
  // Opening another alert while already here only changes the URL, so follow it and drop filters that could hide the item.
  const variant = params.get('variant');
  useEffect(() => { if (variant) { setSel(variant); setQ(''); setStatus(''); setPage(1); } }, [variant]);
  const list = useQuery({ queryKey: ['stock', q, status, page, params.get('variant')], queryFn: () => get('/stock', { q: q || undefined, status: status || undefined, page, limit: 20, variantId: params.get('variant') || undefined }), placeholderData: keepPreviousData });
  const locs = list.data?.meta?.locations || [];
  const rows = list.data?.data || [];
  const selected = rows.find((r) => r.variantId === sel) || null;
  return (
    <div className="row">
      <section className="card" style={{ flex: '3 1 600px' }}>
        <div className="card-head" style={{ gap: 8 }}>
          <div className="pill-box" style={{ background: 'var(--raised)', border: 0, flex: '1 1 220px' }}>
            <IconSearch /><label htmlFor="s-q" className="sr-only">Search stock</label>
            <input id="s-q" placeholder="Product, SKU or colour" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {[['', 'All'], ['attention', 'Only low or out'], ['out', 'Out', '■'], ['low', 'Low', '▲']].map(([v, l, mk]) => <button key={v} type="button" className="chip" aria-pressed={status === v} onClick={() => setStatus(v)}>{mk && <span className="mono" aria-hidden="true">{mk}</span>}{l}</button>)}
          {params.get('variant') && <button type="button" className="chip" onClick={() => setParams({})}>Clear filter <IconX /></button>}
        </div>
        <ErrorBox error={list.error} onRetry={list.refetch} />
        {!list.data ? <Loading rows={8} /> : rows.length === 0 ? <Empty>No variants match</Empty> : (
          <div className="table-wrap">
            <table className="t" style={{ minWidth: 680 }}>
              <thead><tr><th scope="col">Variant</th>{locs.map((l) => <th key={l._id} scope="col" className="num">{l.name.replace(' shop', '')}</th>)}<th scope="col" className="num">Min</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const outAt = locs.filter((l) => list.data.meta.focusLocationIds.includes(l._id) && r.quantities[l._id] === 0);
                  return (
                    <tr key={r.variantId} className={`clickable ${sel === r.variantId ? 'selected' : ''}`} onClick={() => setSel(r.variantId)}>
                      <th scope="row"><div className="strong">{r.label}</div><div className="sku">{r.sku}</div></th>
                      {locs.map((l) => { const n = r.quantities[l._id]; return <td key={l._id} className={`num ${n === 0 ? 'neg strong' : n < r.minStock ? 'warn-t strong' : ''}`}>{n}</td>; })}
                      <td className="num muted">{r.minStock}</td>
                      <td><StateBadge map={STOCK_STATE} value={r.state}>{r.state === 'out' ? (outAt.length === 1 ? `Out at ${outAt[0].name.replace(' shop', '')}` : `Out (${outAt.length} locations)`) : undefined}</StateBadge></td>
                      <td><button type="button" className="btn sm ghost" onClick={(e) => { e.stopPropagation(); setSel(r.variantId); }}>{can('stock:adjust') ? 'Adjust' : 'View'}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager meta={list.data?.meta} page={page} setPage={setPage} />
        <p className="small muted" style={{ margin: 0 }}>Stock is tracked per variant per location. Numbers come from the movements ledger and cannot be typed over.</p>
      </section>
      {selected && <AdjustPanel row={selected} locations={locs} onToast={onToast} onTransfer={onTransfer} />}
    </div>
  );
}

const REASONS = ['Stock count correction', 'Damaged', 'Returned by customer', 'Lost or stolen', 'Found in count', 'Other'];

function AdjustPanel({ row, locations, onToast, onTransfer }) {
  const { can, user, allLocations } = useAuth();
  const qc = useQueryClient();
  const myLocs = allLocations ? locations : locations.filter((l) => user.locations.some((m) => m._id === l._id));
  const [locationId, setLocationId] = useState(myLocs[0]?._id || '');
  const [direction, setDirection] = useState('add');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const now = row.quantities[locationId] ?? 0;
  const n = Number(quantity) || 0;
  const next = direction === 'add' ? now + n : now - n;
  const history = useQuery({ queryKey: ['moves', row.variantId, locationId], queryFn: () => getData('/stock/movements', { variantId: row.variantId, locationId, limit: 6 }), enabled: Boolean(locationId) });
  const m = useMutation({
    mutationFn: () => post('/stock/adjustments', { variantId: row.variantId, locationId, direction, quantity: n, reason, note: note || undefined }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['stock'] }); qc.invalidateQueries({ queryKey: ['moves'] }); qc.invalidateQueries({ queryKey: ['stock-counts'] }); setQuantity(''); setReason(''); setNote(''); onToast(`Saved. ${r.label} is now ${r.balanceAfter}.`); },
    onError: (e) => setErr(errorMessage(e)),
  });
  const submit = (e) => {
    e.preventDefault();
    if (!n) return setErr('Enter how many units.');
    if (!reason) return setErr('Pick a reason so the audit log explains this change.');
    if (next < 0) return setErr(`You can remove at most ${now}.`);
    setErr(''); return m.mutate();
  };
  return (
    <section className="card panel" aria-label="Adjust stock">
      <h2>{can('stock:adjust') ? 'Adjust stock' : 'Stock detail'}</h2>
      <div className="small muted">{row.label} · {row.sku}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{locations.map((l) => <Badge key={l._id} tone={row.quantities[l._id] === 0 ? 'crit' : row.quantities[l._id] < row.minStock ? 'warn' : 'neutral'}>{l.name}: {row.quantities[l._id]}</Badge>)}</div>
      {can('stock:adjust') && (
        <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="Location" id="ad-loc"><select id="ad-loc" className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>{myLocs.map((l) => <option key={l._id} value={l._id}>{l.name} (now {row.quantities[l._id]})</option>)}</select></Field>
          <div className="seg" role="group" aria-label="Direction" style={{ alignSelf: 'flex-start' }}>
            <button type="button" aria-pressed={direction === 'add'} onClick={() => setDirection('add')}>Add</button>
            <button type="button" aria-pressed={direction === 'remove'} onClick={() => setDirection('remove')}>Remove</button>
          </div>
          <Field label="Quantity" id="ad-q" hint={n ? `New level will be ${next}` : `Currently ${now}`}><input id="ad-q" className="input" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="Reason *" id="ad-r"><select id="ad-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={err.includes('reason')}><option value="">Choose a reason</option>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
          <Field label="Note (optional)" id="ad-n"><input id="ad-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></Field>
          {err && <div className="err" role="alert">{err}</div>}
          <button className="btn accent" type="submit" disabled={m.isPending}>{m.isPending ? 'Saving…' : 'Save adjustment'}</button>
        </form>
      )}
      {can('transfer:request') && <button type="button" className="btn ghost" onClick={() => onTransfer({ variantId: row.variantId, label: row.label })}>{can('transfer:approve') ? 'Transfer this item' : 'Request transfer'}</button>}
      <h3>Recent movements{locationId ? ` · ${locations.find((l) => l._id === locationId)?.name}` : ''}</h3>
      {!history.data ? <Loading rows={3} /> : history.data.length === 0 ? <div className="muted small">No movements yet</div> : history.data.map((mv) => (
        <div key={mv._id} className="list-row">
          <span className={`mono strong ${mv.quantity < 0 ? 'neg' : 'pos'}`} style={{ width: 44 }}>{mv.quantity > 0 ? '+' : '−'}{Math.abs(mv.quantity)}</span>
          <div style={{ flex: 1 }}><div className="small strong">{MOVE[mv.type]}{mv.reference?.number ? ` ${mv.reference.number}` : ''}{mv.reason && mv.type.startsWith('adj') ? `: ${mv.reason}` : ''}</div><div className="small muted">{mv.user || 'System'} · balance {mv.balanceAfter}</div></div>
          <span className="small muted">{new Date(mv.createdAt).toDateString() === new Date().toDateString() ? time(mv.createdAt) : day(mv.createdAt)}</span>
        </div>
      ))}
      <p className="small muted" style={{ margin: 0 }}>The ledger is append-only. Mistakes are fixed with a new adjustment, never by editing a row.</p>
    </section>
  );
}

function Movements() {
  const [type, setType] = useState('');
  const [locationId, setLocationId] = useState('');
  const [page, setPage] = useState(1);
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const list = useQuery({ queryKey: ['movements', type, locationId, page], queryFn: () => get('/stock/movements', { type: type || undefined, locationId: locationId || undefined, page, limit: 25 }), placeholderData: keepPreviousData });
  return (
    <section className="card">
      <div className="card-head" style={{ gap: 8 }}>
        <h2>Movements ledger</h2>
        <label><span className="sr-only">Type</span><select className="input" style={{ width: 'auto' }} value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}><option value="">All types</option>{Object.entries(MOVE).map(([k, v]) => <option key={k} value={k}>{v}{k.startsWith('adjustment') ? (k.endsWith('in') ? ' (+)' : ' (−)') : ''}</option>)}</select></label>
        <label><span className="sr-only">Location</span><select className="input" style={{ width: 'auto' }} value={locationId} onChange={(e) => { setLocationId(e.target.value); setPage(1); }}><option value="">All locations</option>{(locs.data || []).map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}</select></label>
      </div>
      <ErrorBox error={list.error} />
      {!list.data ? <Loading rows={8} /> : (
        <div className="table-wrap">
          <table className="t" style={{ minWidth: 760 }}>
            <thead><tr><th scope="col">When</th><th scope="col">Variant</th><th scope="col">Location</th><th scope="col">Type</th><th scope="col" className="num">Change</th><th scope="col" className="num">Balance after</th><th scope="col">Reference</th><th scope="col">By</th></tr></thead>
            <tbody>{list.data.data.map((m) => (
              <tr key={m._id}><td className="small">{dt(m.createdAt)}</td><td><div className="strong">{m.label}</div><div className="sku">{m.sku}</div></td><td>{m.location}</td><td>{MOVE[m.type]}</td>
                <td className={`num strong ${m.quantity < 0 ? 'neg' : 'pos'}`}>{m.quantity > 0 ? '+' : '−'}{Math.abs(m.quantity)}</td><td className="num">{m.balanceAfter}</td>
                <td className="small">{m.reference?.number || m.reason || '—'}</td><td className="small">{m.user || 'System'}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <Pager meta={list.data?.meta} page={page} setPage={setPage} />
    </section>
  );
}

function Transfers({ onToast }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ['transfers', status, page], queryFn: () => get('/stock/transfers', { status: status || undefined, page, limit: 20 }), placeholderData: keepPreviousData });
  const decide = useMutation({
    mutationFn: ({ id, d }) => post(`/stock/transfers/${id}/${d}`),
    onSuccess: (t) => { qc.invalidateQueries(); onToast(`${t.number} ${t.status}`); },
    onError: (e) => onToast(errorMessage(e)),
  });
  const S = { requested: ['warn', '◆', 'Requested'], completed: ['ok', '●', 'Completed'], rejected: ['crit', '■', 'Rejected'], cancelled: ['neutral', '◌', 'Cancelled'] };
  return (
    <section className="card">
      <div className="card-head" style={{ gap: 8 }}><h2>Transfers</h2>{[['', 'All'], ['requested', 'Requested'], ['completed', 'Completed'], ['rejected', 'Rejected']].map(([v, l]) => <button key={v} type="button" className="chip" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}>{l}</button>)}</div>
      {!list.data ? <Loading /> : list.data.data.length === 0 ? <Empty>No transfers</Empty> : (
        <div className="table-wrap">
          <table className="t" style={{ minWidth: 760 }}>
            <thead><tr><th scope="col">Transfer</th><th scope="col">Variant</th><th scope="col">From → To</th><th scope="col" className="num">Qty</th><th scope="col">Status</th><th scope="col">Requested by</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{list.data.data.map((t) => (
              <tr key={t._id}><th scope="row"><div className="strong">{t.number}</div><div className="sku">{dt(t.createdAt)}</div></th><td><div>{t.label}</div><div className="sku">{t.sku}{t.note ? ` · “${t.note}”` : ''}</div></td>
                <td>{t.from} → {t.to}</td><td className="num">{t.quantity}</td><td><Badge tone={S[t.status][0]} icon={S[t.status][1]}>{S[t.status][2]}</Badge></td><td className="small">{t.requestedBy}</td>
                <td>{t.status === 'requested' && can('transfer:approve') && <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: t._id, d: 'approve' })}>Approve and move</button>
                  <button type="button" className="btn sm ghost" disabled={decide.isPending} onClick={() => decide.mutate({ id: t._id, d: 'reject' })}>Reject</button></div>}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <Pager meta={list.data?.meta} page={page} setPage={setPage} />
    </section>
  );
}

/** Variant picker used by receive, transfer and retailer orders. */
export function VariantPicker({ onPick, locationId, label = 'Find a variant' }) {
  const [q, setQ] = useState('');
  const res = useQuery({ queryKey: ['vsearch', q, locationId], queryFn: () => getData('/variants/search', { q, locationId, limit: 6 }), enabled: q.length >= 2 });
  return (
    <div className="field">
      <label htmlFor="vp">{label}</label>
      <input id="vp" className="input" placeholder="Type a product name or SKU" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {q.length >= 2 && (
        <div style={{ boxShadow: 'inset 0 0 0 1px var(--line-2)', borderRadius: 'var(--r-ctl)', maxHeight: 280, overflowY: 'auto', animation: 'pop var(--t-menu) var(--ease) both' }}>
          {!res.data ? <div style={{ padding: 12 }}><Loading rows={2} /></div> : res.data.length === 0 ? <div className="muted" style={{ padding: 12 }}>No match</div> : res.data.map((g) => (
            <div key={g.productId} style={{ padding: 12, borderBottom: '1px solid var(--line)' }}>
              <div className="strong small">{g.name} <span className="sku">{g.code}</span></div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {g.variants.map((v) => <button key={v._id} type="button" className="chip" style={{ height: 32 }} onClick={() => { onPick({ ...v, productName: g.name, label: `${g.name} · ${v.size} / ${v.color}` }); setQ(''); }}>{v.size}/{v.color}{locationId ? ` · ${v.available}` : ''}</button>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Receive({ onClose, onToast }) {
  const qc = useQueryClient();
  const { user, allLocations } = useAuth();
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const options = (locs.data || []).filter((l) => allLocations || user.locations.some((m) => m._id === l._id));
  const [locationId, setLocationId] = useState('');
  const [reference, setReference] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const { can } = useAuth();
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => getData('/suppliers', { status: 'active' }), enabled: can('supplier:read') });
  const [items, setItems] = useState([]);
  const loc = locationId || options.find((l) => l.type === 'warehouse')?._id || options[0]?._id;
  const m = useMutation({
    mutationFn: () => post('/stock/receive', { locationId: loc, reference: reference || undefined, supplierId: supplierId || undefined, items: items.map((i) => ({ variantId: i._id, quantity: Number(i.qty) })) }),
    onSuccess: () => { qc.invalidateQueries(); onToast(`Received ${items.reduce((s, i) => s + Number(i.qty), 0)} units`); onClose(); },
  });
  return (
    <Drawer title="Receive stock" onClose={onClose}>
      <div className="form-grid">
        <Field label="Into location" id="rc-l"><select id="rc-l" className="input" value={loc || ''} onChange={(e) => setLocationId(e.target.value)}>{options.map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}</select></Field>
        <Field label="Delivery reference" id="rc-r" hint="e.g. factory GRN or invoice number"><input id="rc-r" className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        {can('supplier:read') && <Field label="Supplier" id="rc-s"><select id="rc-s" className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Not recorded</option>{(sups.data || []).map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</select></Field>}
      </div>
      <VariantPicker onPick={(v) => setItems((it) => (it.some((x) => x._id === v._id) ? it : [...it, { ...v, qty: '10' }]))} />
      {items.map((i) => (
        <div key={i._id} className="list-row">
          <div style={{ flex: 1 }}><div className="strong">{i.label}</div><div className="sku">{i.sku}</div></div>
          <label className="sr-only" htmlFor={`q-${i._id}`}>Quantity</label>
          <input id={`q-${i._id}`} className="input" style={{ width: 90 }} inputMode="numeric" value={i.qty} onChange={(e) => setItems(items.map((x) => (x._id === i._id ? { ...x, qty: e.target.value.replace(/\D/g, '') } : x)))} />
          <RemoveButton label={`Remove ${i.label}`} onClick={() => setItems(items.filter((x) => x._id !== i._id))} />
        </div>
      ))}
      {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
      <button type="button" className="btn accent" disabled={!items.length || items.some((i) => !Number(i.qty)) || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Saving…' : `Receive ${items.reduce((s, i) => s + (Number(i.qty) || 0), 0)} units`}</button>
    </Drawer>
  );
}

function TransferForm({ preset, onClose, onToast }) {
  const qc = useQueryClient();
  const { can, user, allLocations } = useAuth();
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const all = locs.data || [];
  const approve = can('transfer:approve');
  const [variant, setVariant] = useState(preset.variantId ? { _id: preset.variantId, label: preset.label } : null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(allLocations ? '' : user.locations[0]?._id || '');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const stock = useQuery({ queryKey: ['vstock', variant?._id], queryFn: () => getData(`/stock/variant/${variant._id}`), enabled: Boolean(variant) });
  const avail = (id) => stock.data?.find((s) => String(s.locationId) === id)?.quantity;
  const m = useMutation({
    mutationFn: () => post('/stock/transfers', { variantId: variant._id, fromLocationId: from, toLocationId: to, quantity: Number(qty), note: note || undefined, complete: approve }),
    onSuccess: (t) => { qc.invalidateQueries(); onToast(t.status === 'completed' ? `${t.number}: ${t.quantity} moved` : `${t.number} requested. The inventory team has been notified.`); onClose(); },
  });
  return (
    <Drawer title={approve ? 'Transfer stock' : 'Request a transfer'} onClose={onClose}>
      {variant ? <div className="list-row"><div style={{ flex: 1 }} className="strong">{variant.label}</div><button type="button" className="btn sm ghost" onClick={() => setVariant(null)}>Change</button></div> : <VariantPicker onPick={setVariant} />}
      {stock.data && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{stock.data.map((s) => <Badge key={s.locationId} tone="neutral">{s.name}: {s.quantity}</Badge>)}</div>}
      <div className="form-grid">
        <Field label="From" id="tf-f"><select id="tf-f" className="input" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Choose</option>{all.map((l) => <option key={l._id} value={l._id}>{l.name}{avail(l._id) !== undefined ? ` (${avail(l._id)})` : ''}</option>)}</select></Field>
        <Field label="To" id="tf-t"><select id="tf-t" className="input" value={to} onChange={(e) => setTo(e.target.value)} disabled={!allLocations && !approve}><option value="">Choose</option>{all.map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}</select></Field>
        <Field label="Quantity" id="tf-q" hint={from && avail(from) !== undefined ? `${avail(from)} available` : undefined}><input id="tf-q" className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      <Field label="Note (optional)" id="tf-n"><input id="tf-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></Field>
      {!approve && <div className="banner info">Your request goes to the inventory team. Stock moves when they approve it.</div>}
      {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
      <button type="button" className="btn accent" disabled={!variant || !from || !to || !Number(qty) || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Saving…' : approve ? 'Move stock now' : 'Send request'}</button>
    </Drawer>
  );
}

function Suppliers({ onToast }) {
  const { can } = useAuth();
  const [editing, setEditing] = useState(null);
  const list = useQuery({ queryKey: ['suppliers', 'all'], queryFn: () => getData('/suppliers') });
  return (
    <section className="card">
      <div className="card-head"><h2>Suppliers</h2><span className="small muted">Factories and mills the brand buys from. Pick one when receiving stock.</span><div style={{ flex: 1 }} />{can('supplier:write') && <button type="button" className="btn" onClick={() => setEditing({})}><IconPlus />New supplier</button>}</div>
      {!list.data ? <Loading rows={5} /> : list.data.length === 0 ? <Empty>No suppliers yet</Empty> : (
        <div className="table-wrap"><table className="t" style={{ minWidth: 720 }}>
          <thead><tr><th scope="col">Supplier</th><th scope="col">Supplies</th><th scope="col">Contact</th><th scope="col">Terms</th><th scope="col" className="num">Received (90 days)</th><th scope="col">Last delivery</th><th scope="col"><span className="sr-only">Edit</span></th></tr></thead>
          <tbody>{list.data.map((x) => (
            <tr key={x._id}><th scope="row"><div className="strong">{x.name}</div><div className="sku">{x.code} · {x.city}{x.status !== 'active' ? ' · inactive' : ''}</div></th>
              <td className="small">{(x.supplies || []).join(', ') || '—'}</td><td className="small">{x.contactPerson}<br />{x.phone}</td><td>{x.paymentTermsDays} days</td>
              <td className="num">{x.received90d ? `${x.received90d} pcs` : '—'}</td><td className="small">{x.lastReceivedAt ? day(x.lastReceivedAt) : '—'}</td>
              <td>{can('supplier:write') && <button type="button" className="btn sm ghost" onClick={() => setEditing(x)}>Edit</button>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {editing && <SupplierForm s={editing} onClose={() => setEditing(null)} onDone={(x) => { setEditing(null); onToast(`${x.name} saved`); }} />}
    </section>
  );
}

function SupplierForm({ s, onClose, onDone }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: s.name || '', city: s.city || '', contactPerson: s.contactPerson || '', phone: s.phone || '', supplies: (s.supplies || []).join(', '), paymentTermsDays: String(s.paymentTermsDays ?? 30), status: s.status || 'active' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, supplies: f.supplies.split(',').map((x) => x.trim()).filter(Boolean), paymentTermsDays: Number(f.paymentTermsDays) || 0 };
      return s._id ? patch(`/suppliers/${s._id}`, body) : post('/suppliers', body);
    },
    onSuccess: (x) => { qc.invalidateQueries({ queryKey: ['suppliers'] }); onDone(x); },
  });
  return (
    <Drawer title={s._id ? `Edit ${s.name}` : 'New supplier'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="form-grid">
          <Field label="Name *" id="sf-n"><input id="sf-n" className="input" required value={f.name} onChange={set('name')} /></Field>
          <Field label="City" id="sf-c"><input id="sf-c" className="input" value={f.city} onChange={set('city')} /></Field>
          <Field label="Contact person" id="sf-p"><input id="sf-p" className="input" value={f.contactPerson} onChange={set('contactPerson')} /></Field>
          <Field label="Phone" id="sf-ph"><input id="sf-ph" className="input" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Payment terms (days)" id="sf-t"><input id="sf-t" className="input" inputMode="numeric" value={f.paymentTermsDays} onChange={(e) => setF({ ...f, paymentTermsDays: e.target.value.replace(/\D/g, '') })} /></Field>
          {s._id && <Field label="Status" id="sf-s"><select id="sf-s" className="input" value={f.status} onChange={set('status')}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>}
        </div>
        <Field label="Supplies" id="sf-sp" hint="Comma separated, e.g. Denim, Knitwear"><input id="sf-sp" className="input" value={f.supplies} onChange={set('supplies')} /></Field>
        {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
        <button type="submit" className="btn accent" disabled={m.isPending || f.name.trim().length < 2}>{m.isPending ? 'Saving…' : 'Save supplier'}</button>
      </form>
    </Drawer>
  );
}
