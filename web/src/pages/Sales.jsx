import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { get, getData, post, errorMessage, newKey } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import { Badge, Drawer, Empty, ErrorBox, Field, Loading, MoneyInput, Pager, PAY_STATE, PAYMENT_STATUS, RemoveButton, StateBadge, Tabs, useToast } from '../components/ui';
import { IconMinus, IconPlus } from '../components/icons';
import DispatchTracker from '../components/DispatchTracker';
import { DeliveryHistory, DispatchControls } from '../components/dispatchUi';
import { VariantPicker } from './Stock';
import { asOf, day, dt, METHOD, pkr, rs, toPaisa } from '../format';

const DISPATCH = { none: '—', confirmed: 'Confirmed', packed: 'Packed', dispatched: 'Dispatched', delivered: 'Delivered', returned: 'Returned' };

export default function Sales() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs = [
    { value: 'shop', label: 'Shop sales' },
    can('retailer:read') && { value: 'retailer', label: 'Retailer orders' },
    can('receipt:read') && { value: 'receipts', label: 'Receipts' },
    can('retailer:read') && { value: 'retailers', label: 'Retailers' },
  ].filter(Boolean);
  const tab = params.get('tab') || 'shop';
  const setTab = (t) => setParams({ tab: t });
  const [toast, setToast] = useToast();
  const [newOrder, setNewOrder] = useState(false);
  const [newSale, setNewSale] = useState(false);
  return (
    <>
      <TopBar title={tab === 'shop' ? 'Shop sales' : 'Retailer orders and payments'} sub={`Staff-entered sales · partial payments and credit · ${asOf()}`} />
      <div className="card-head">
        <Tabs label="Sales views" value={tab} onChange={setTab} tabs={tabs} />
        <div style={{ flex: 1 }} />
        {can('sale:create') && <button type="button" className={`btn ${can('order:create') ? 'ghost' : 'accent'}`} onClick={() => setNewSale(true)}><IconPlus />New shop sale</button>}
        {can('order:create') && <button type="button" className="btn accent" onClick={() => setNewOrder(true)}><IconPlus />New retailer order</button>}
      </div>
      {tab === 'shop' && <SalesList channel="shop" onToast={setToast} />}
      {tab === 'retailer' && <SalesList channel="retailer" onToast={setToast} />}
      {tab === 'receipts' && <ReceiptsList />}
      {tab === 'retailers' && <Retailers onToast={setToast} />}
      {newOrder && <NewRetailerOrder onClose={() => setNewOrder(false)} onDone={(s) => { setNewOrder(false); setParams({ tab: 'retailer', sale: s._id }); setToast(`${s.number} saved`); }} />}
      {newSale && <NewShopSale onClose={() => setNewSale(false)} />}
      {toast}
    </>
  );
}

function SalesList({ channel, onToast }) {
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [pay, setPay] = useState('');
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['sales', channel, page, pay, q], queryFn: () => get('/sales', { channel, page, limit: 15, paymentStatus: pay || undefined, q: q || undefined }), placeholderData: keepPreviousData });
  const sel = params.get('sale') || list.data?.data?.[0]?._id;
  const select = (id) => setParams((p) => { p.set('sale', id); return p; });
  return (
    <div className="row">
      <section className="card" style={{ flex: '3 1 560px' }}>
        <div className="card-head" style={{ gap: 8 }}>
          <label className="sr-only" htmlFor="sq">Search by number</label>
          <input id="sq" className="input" style={{ width: 200 }} placeholder={channel === 'shop' ? 'S-10477' : 'RO-2207'} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          {channel === 'retailer' && [['', 'All'], ['unpaid,partial', 'Balance due'], ['paid', 'Paid'], ['refunded', 'Refunded']].map(([v, l]) => <button key={v} type="button" className="chip" aria-pressed={pay === v} onClick={() => { setPay(v); setPage(1); }}>{l}</button>)}
        </div>
        <ErrorBox error={list.error} />
        {!list.data ? <Loading rows={8} /> : list.data.data.length === 0 ? <Empty>No sales found</Empty> : (
          <div className="table-wrap">
            <table className="t" style={{ minWidth: 620 }}>
              <thead><tr><th scope="col">{channel === 'shop' ? 'Sale' : 'Order'}</th><th scope="col">{channel === 'shop' ? 'Shop' : 'Retailer'}</th><th scope="col" className="num">Total</th>{channel === 'retailer' && <th scope="col" className="num">Balance</th>}<th scope="col">Payment</th>{channel === 'retailer' ? <th scope="col">Dispatch</th> : <th scope="col">By</th>}</tr></thead>
              <tbody>{list.data.data.map((s) => (
                <tr key={s._id} className={`clickable ${sel === s._id ? 'selected' : ''}`} onClick={() => select(s._id)}>
                  <th scope="row"><button type="button" className="row-btn" onClick={() => select(s._id)}><div className="strong">{s.number}</div><div className="sku">{dt(s.createdAt)}</div></button></th>
                  <td>{channel === 'shop' ? s.location : `${s.retailer?.name}, ${s.retailer?.city}`}</td>
                  <td className="num">{rs(s.total)}</td>
                  {channel === 'retailer' && <td className="num strong">{rs(s.balanceDue)}</td>}
                  <td>{s.status === 'cancelled' ? <Badge tone="neutral" icon="↺">{s.paymentStatus === 'refunded' ? 'Refunded' : 'Cancelled'}</Badge> : s.amountPending > 0 && s.paymentStatus !== 'paid' ? <Badge tone="warn" icon="◆">{s.methods.includes('cod') ? 'COD pending' : 'Pending'}</Badge> : <StateBadge map={PAY_STATE} value={s.paymentStatus}>{channel === 'shop' && s.paymentStatus === 'paid' ? s.methods.map((m) => METHOD[m]).join(', ') : undefined}</StateBadge>}</td>
                  {channel === 'retailer' ? <td>{DISPATCH[s.dispatchStatus]}</td> : <td className="small">{s.createdBy}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <Pager meta={list.data?.meta} page={page} setPage={setPage} />
        <p className="small muted" style={{ margin: 0 }}>Amounts in PKR.{channel === 'retailer' ? ' Dispatch shows the delivery step; open an order for the driver, ETA and history.' : ''}</p>
      </section>
      {sel && <SaleDetail id={sel} onToast={onToast} />}
    </div>
  );
}

function SaleDetail({ id, onToast }) {
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['sale', id], queryFn: () => getData(`/sales/${id}`) });
  const [cancelling, setCancelling] = useState(false);
  const [returning, setReturning] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['sale', id] }); qc.invalidateQueries({ queryKey: ['sales'] }); qc.invalidateQueries({ queryKey: ['retailers'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); };
  const confirm = useMutation({ mutationFn: ({ pid, outcome }) => post(`/payments/${pid}/confirm`, { outcome }), onSuccess: (r) => { refresh(); onToast(r.receipt ? `Confirmed. Receipt ${r.receipt.number} issued.` : 'Payment marked failed.'); }, onError: (e) => onToast(errorMessage(e)) });
  const refund = useMutation({ mutationFn: ({ pid }) => post(`/payments/${pid}/refund`, { reason: 'Refund requested by customer' }), onSuccess: (r) => { refresh(); onToast(`Refunded. Credit note ${r.creditNote.number}.`); }, onError: (e) => onToast(errorMessage(e)) });
  const s = q.data;
  const dq = useQuery({ queryKey: ['dispatch', 'sale', id], queryFn: () => getData('/dispatches', { saleId: id }).then((r) => r[0] || null), enabled: can('dispatch:read') && s?.channel === 'retailer' });
  const d = dq.data;
  if (!s) return <section className="card panel"><Loading rows={8} /></section>;
  const net = s.total - (s.returnedAmount || 0); // after returns
  const paidPct = net ? Math.round((s.amountPaid / net) * 100) : 100;
  const returnable = s.status === 'completed' && s.lineItems.some((l) => (l.returnableQty ?? l.quantity) > 0);
  const open = s.status === 'completed' && s.balanceDue - s.amountPending > 0;
  return (
    <section className="card panel" aria-label={`${s.number} details`}>
      <div><h2>{s.number}{s.retailer ? ` · ${s.retailer.name}` : ` · ${s.location?.name}`}</h2>
        <div className="small muted">{s.itemCount} pcs · {s.lineItems.length} variants · entered by {s.createdByName} · {dt(s.createdAt)}</div></div>
      {s.channel === 'retailer' && s.dispatchStatus !== 'none' && <DispatchTracker status={s.dispatchStatus} dispatch={d} items={s.itemCount} to={s.retailer?.name} />}
      {d && s.status === 'completed' && can('dispatch:manage') && <DispatchControls key={d._id} d={d} onToast={(m) => { refresh(); onToast(m); }} />}
      {d && <details><summary className="strong" style={{ cursor: 'pointer' }}>Delivery {d.number} · history ({d.history.length})</summary><div style={{ marginTop: 12 }}><DeliveryHistory history={d.history} /></div></details>}
      {s.status === 'cancelled' && <div className="banner error">Cancelled {dt(s.cancelledAt)}: {s.cancelReason}. Stock was restored.</div>}
      <div>
        <div className="tabular" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}><span>Paid {rs(s.amountPaid)} of {rs(net)}{s.returnedAmount ? ` (after ${rs(s.returnedAmount)} returned)` : ''}</span><span className="strong">{paidPct}%</span></div>
        <div className="progress" style={{ marginTop: 8 }}><div style={{ width: `${paidPct}%` }} /></div>
        {s.amountPending > 0 && <div className="small warn-t" style={{ marginTop: 8 }}><span className="mono" aria-hidden="true">◆</span> {pkr(s.amountPending)} pending confirmation</div>}
      </div>
      {s.channel === 'retailer' && s.status === 'completed' && <div className="stat-mini"><span className="small ink2">Balance due</span><b style={{ fontSize: 24 }}>{pkr(s.balanceDue)}</b>{s.dueDate && <span className="small muted">Due {day(s.dueDate)}</span>}</div>}
      <details><summary className="strong" style={{ cursor: 'pointer' }}>Items ({s.lineItems.length})</summary>
        {s.lineItems.map((l) => <div key={l.variantId} className="list-row small"><span style={{ flex: 1 }}>{l.name} <span className="sku">{l.sku}</span></span><span>{l.quantity} × {rs(l.unitPrice)}{l.returnedQty ? <span className="muted"> · {l.returnedQty} returned</span> : ''}</span><span className="strong tabular" style={{ width: 80, textAlign: 'right' }}>{rs(l.lineTotal)}</span></div>)}
      </details>
      <h3>Payments</h3>
      {s.payments.length === 0 && <div className="muted small">No payments yet</div>}
      {s.payments.map((p) => (
        <div key={p._id} className="list-row">
          <div style={{ flex: 1 }}>
            <div className="strong small">{p.kind === 'refund' ? <><span className="mono" aria-hidden="true">↺</span> Refund · </> : ''}{METHOD[p.method]}{p.provider ? ` (${p.provider})` : ''}{p.receiptNumber ? <> · <Link to={`/receipts/${p.receiptNumber}`}>{p.receiptNumber}</Link></> : ''}</div>
            <div className="small muted">{day(p.createdAt)} · {p.recordedByName}{p.reference ? ` · ref ${p.reference}` : ''}</div>
          </div>
          <div style={{ textAlign: 'right' }}><div className="strong">{p.kind === 'refund' ? '−' : ''}{rs(p.amount)}</div><StateBadge map={PAYMENT_STATUS} value={p.status} /></div>
          {p.status === 'pending' && can('payment:confirm') && <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button type="button" className="btn sm" disabled={confirm.isPending} onClick={() => confirm.mutate({ pid: p._id, outcome: 'completed' })}>{p.method === 'cod' ? 'Delivered, paid' : 'Confirm received'}</button>
            <button type="button" className="btn sm ghost" disabled={confirm.isPending} onClick={() => confirm.mutate({ pid: p._id, outcome: 'failed' })}>Mark failed</button></div>}
          {p.status === 'completed' && p.kind !== 'refund' && !s.returnedAmount && s.status === 'completed' && can('payment:refund') && s.channel === 'retailer' && <button type="button" className="btn sm ghost" onClick={() => { if (window.confirm(`Refund ${pkr(p.amount)}? A credit note will be issued.`)) refund.mutate({ pid: p._id }); }}>Refund</button>}
        </div>
      ))}
      {s.receipts.filter((r) => r.type === 'credit_note').map((r) => <div key={r._id} className="small"><span className="mono" aria-hidden="true">↺</span> Credit note <Link to={`/receipts/${r.number}`}>{r.number}</Link> for {pkr(r.amount)} (original {r.originalReceiptNumber})</div>)}
      {s.returns?.length > 0 && <>
        <h3>Returns</h3>
        {s.returns.map((r) => (
          <div key={r._id} className="list-row">
            <div style={{ flex: 1 }}>
              <div className="strong small">{r.number} · {r.lines.reduce((n, l) => n + l.quantity, 0)} pcs{r.creditNoteNumber ? <> · <Link to={`/receipts/${r.creditNoteNumber}`}>{r.creditNoteNumber}</Link></> : ''}</div>
              <div className="small muted">{r.lines.map((l) => `${l.quantity} × ${l.sku}${l.condition === 'damaged' ? ' (damaged)' : ''}`).join(', ')}</div>
              <div className="small muted">{dt(r.createdAt)} · {r.createdByName}</div>
            </div>
            <div style={{ textAlign: 'right' }}><div className="strong">{rs(r.totalValue)}</div><div className="small muted">{r.refundAmount ? `refunded ${rs(r.refundAmount)}` : ''}{r.refundAmount && r.balanceReduced ? ' · ' : ''}{r.balanceReduced ? `balance −${rs(r.balanceReduced)}` : ''}</div></div>
          </div>
        ))}
      </>}
      {open && can('payment:record') && <RecordPayment sale={s} onDone={(r) => { refresh(); onToast(r.receipt ? `Recorded. Receipt ${r.receipt.number} issued.` : 'Recorded as pending until confirmed.'); }} />}
      {s.retailer && s.status === 'completed' && (
        <div className="banner info"><span className="mono" aria-hidden="true">◆</span> Credit limit {pkr(s.retailer.creditLimit)} · used {pkr(s.retailer.balance)} ({s.retailer.creditLimit ? Math.round((s.retailer.balance / s.retailer.creditLimit) * 100) : 0}%). New orders over the limit need an admin.</div>
      )}
      {returnable && can('sale:return') && <button type="button" className="btn" onClick={() => setReturning(true)}>Return items</button>}
      {s.status === 'completed' && !s.returnedAmount && can('sale:cancel') && (user.dataScope === 'all' || s.channel === 'shop') && <button type="button" className="btn ghost" onClick={() => setCancelling(true)}>Cancel {s.channel === 'shop' ? 'sale' : 'order'} and restore stock</button>}
      {s.receipts[0] && s.channel === 'shop' && <Link className="btn" to={`/receipts/${s.receipts[0].number}`}>View receipt {s.receipts[0].number}</Link>}
      {returning && <ReturnItems sale={s} onClose={() => setReturning(false)} onDone={(r) => { setReturning(false); refresh(); qc.invalidateQueries({ queryKey: ['stock'] }); onToast(`${r.saleReturn.number} saved.${r.creditNote ? ` Refund ${pkr(r.saleReturn.refundAmount)}, credit note ${r.creditNote.number}.` : ` Balance reduced by ${pkr(r.saleReturn.balanceReduced)}.`}`); }} />}
      {cancelling && <CancelSale sale={s} onClose={() => setCancelling(false)} onDone={() => { setCancelling(false); refresh(); onToast(`${s.number} cancelled. Stock restored.`); }} />}
    </section>
  );
}

function RecordPayment({ sale, onDone }) {
  const max = sale.balanceDue - sale.amountPending;
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState(String(Math.round(max / 100)));
  const [reference, setReference] = useState('');
  // One key per payment attempt: a double-click or network retry reuses it, but a new instalment
  // (after success) or a retry after a declined payment gets a fresh key.
  const [key, setKey] = useState(newKey);
  const paisa = toPaisa(amount || 0);
  const m = useMutation({
    mutationFn: () => post(`/sales/${sale._id}/payments`, { method, amount: paisa, reference: reference || undefined, wallet: method === 'digital' ? 'jazzcash' : undefined, idempotencyKey: `${key}-${paisa}-${method}` }),
    onSuccess: (...args) => { setKey(newKey()); onDone(...args); },
    onError: (e) => { if (e?.response?.data?.error?.code === 'PAYMENT_FAILED') setKey(newKey()); },
  });
  const err = paisa > max ? `Max ${rs(max)}.` : '';
  return (
    <form className="inset" onSubmit={(e) => { e.preventDefault(); if (!err && paisa > 0) m.mutate(); }}>
      <h3>Record a payment</h3>
      <div className="seg" role="group" aria-label="Payment method">
        {['cash', 'bank_transfer', 'digital', 'cod'].map((mth) => <button key={mth} type="button" aria-pressed={method === mth} onClick={() => setMethod(mth)}>{METHOD[mth]}</button>)}
      </div>
      <Field label="Amount (PKR)" id="rp-a" error={err} hint={`Max ${rs(max)}. ${method === 'cash' || method === 'digital' ? 'A signed receipt with QR is issued when the payment completes.' : 'Stays pending until you confirm the money arrived.'}`}>
        <MoneyInput id="rp-a" value={amount} onChange={setAmount} aria-invalid={Boolean(err)} />
      </Field>
      {(method === 'bank_transfer' || method === 'digital') && <Field label="Reference (optional)" id="rp-r"><input id="rp-r" className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={method === 'bank_transfer' ? 'IBFT reference' : 'Wallet transaction id'} /></Field>}
      {m.error && <div className="err" role="alert">{errorMessage(m.error)}</div>}
      <button type="submit" className="btn accent" disabled={m.isPending || !paisa || Boolean(err)}>{m.isPending ? 'Recording…' : `Record PKR ${rs(paisa)}`}</button>
    </form>
  );
}

function ReturnItems({ sale, onClose, onDone }) {
  const [rows, setRows] = useState(() => sale.lineItems.map((l, i) => ({ lineIndex: i, max: l.returnableQty ?? l.quantity, qty: '0', condition: 'restockable' })));
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [key] = useState(newKey);
  const net = (l) => Math.floor((l.lineTotal - (sale.subtotal ? Math.floor((l.lineTotal * (sale.discount || 0)) / sale.subtotal) : 0)) / l.quantity);
  const picked = rows.filter((r) => Number(r.qty) > 0);
  const value = picked.reduce((sum, r) => sum + net(sale.lineItems[r.lineIndex]) * Number(r.qty), 0);
  const owed = Math.max(0, sale.balanceDue - sale.amountPending);
  const refund = Math.max(0, value - owed);
  const tooMany = rows.some((r) => Number(r.qty) > r.max);
  const set = (i, k, v) => setRows(rows.map((r) => (r.lineIndex === i ? { ...r, [k]: v } : r)));
  const m = useMutation({
    mutationFn: () => post(`/sales/${sale._id}/returns`, { lines: picked.map((r) => ({ lineIndex: r.lineIndex, quantity: Number(r.qty), condition: r.condition, reason: reason || undefined })), refundMethod: refund ? refundMethod : undefined, idempotencyKey: key }),
    onSuccess: onDone,
  });
  return (
    <Drawer title={`Return items from ${sale.number}`} onClose={onClose}>
      <p className="small" style={{ margin: 0 }}>Restockable items go back into stock at {sale.location?.name}. Damaged items are written off. The original receipt never changes; any refund gets its own credit note.</p>
      {sale.lineItems.map((l, i) => {
        const r = rows[i];
        return (
          <div key={l.variantId} className="list-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div style={{ flex: 1, minWidth: 180 }}><div className="strong small">{l.name}</div><div className="sku">{l.sku} · {r.max} of {l.quantity} can be returned · {rs(net(l))} each</div></div>
            <label className="sr-only" htmlFor={`rq-${i}`}>Quantity to return for {l.name}</label>
            <input id={`rq-${i}`} className="input" style={{ width: 70 }} inputMode="numeric" disabled={!r.max} value={r.qty} aria-invalid={Number(r.qty) > r.max} onChange={(e) => set(i, 'qty', e.target.value.replace(/\D/g, ''))} />
            <label className="sr-only" htmlFor={`rc-${i}`}>Condition</label>
            <select id={`rc-${i}`} className="input" style={{ width: 140 }} disabled={!r.max} value={r.condition} onChange={(e) => set(i, 'condition', e.target.value)}><option value="restockable">Back to stock</option><option value="damaged">Damaged</option></select>
          </div>
        );
      })}
      {tooMany && <div className="err" role="alert">You can't return more than is left on a line.</div>}
      <Field label="Reason" id="rt-r"><input id="rt-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Wrong size" /></Field>
      {value > 0 && <div className="banner info">Return value {pkr(value)}.{owed > 0 ? ` ${pkr(Math.min(owed, value))} comes off the balance still owed.` : ''}{refund > 0 ? ` ${pkr(refund)} is paid back.` : ''}</div>}
      {refund > 0 && <div className="seg" role="group" aria-label="Refund method">{['cash', 'bank_transfer', 'digital'].map((mth) => <button key={mth} type="button" aria-pressed={refundMethod === mth} onClick={() => setRefundMethod(mth)}>{METHOD[mth]}</button>)}</div>}
      {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
      <div style={{ display: 'flex', gap: 12 }}><button type="button" className="btn accent" disabled={!picked.length || tooMany || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Saving…' : (() => { const n = picked.reduce((c, r) => c + Number(r.qty), 0); return `Return ${n} ${n === 1 ? 'item' : 'items'}`; })()}</button><button type="button" className="btn ghost" onClick={onClose}>Close</button></div>
    </Drawer>
  );
}

function CancelSale({ sale, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => post(`/sales/${sale._id}/cancel`, { reason }), onSuccess: onDone });
  return (
    <Drawer title={`Cancel ${sale.number}?`} onClose={onClose}>
      <p style={{ margin: 0 }}>This puts all {sale.itemCount} items back into stock at {sale.location?.name}, refunds {pkr(sale.amountPaid)} with credit notes, and voids any pending payment. Receipts already issued stay unchanged.</p>
      <Field label="Reason *" id="cr"><input id="cr" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer returned the items" /></Field>
      {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
      <div style={{ display: 'flex', gap: 12 }}><button type="button" className="btn danger" disabled={reason.trim().length < 3 || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Cancelling…' : 'Cancel and restore stock'}</button><button type="button" className="btn ghost" onClick={onClose}>Keep it</button></div>
    </Drawer>
  );
}

function NewRetailerOrder({ onClose, onDone }) {
  const retailers = useQuery({ queryKey: ['retailers'], queryFn: () => getData('/retailers', { status: 'active' }) });
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const [retailerId, setRetailerId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [items, setItems] = useState([]);
  const [payMethod, setPayMethod] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [note, setNote] = useState('');
  const [key] = useState(newKey);
  const wh = locationId || locs.data?.find((l) => l.type === 'warehouse')?._id;
  const r = retailers.data?.find((x) => x._id === retailerId);
  const total = items.reduce((s, i) => s + i.wholesalePrice * (Number(i.qty) || 0), 0);
  const upfront = payMethod ? toPaisa(payAmount || 0) : 0;
  const willOwe = r ? r.balance + total - (['cash', 'digital'].includes(payMethod) ? upfront : 0) : 0;
  const m = useMutation({
    mutationFn: () => post('/sales/retailer-orders', {
      retailerId, locationId: wh, note: note || undefined, idempotencyKey: key,
      items: items.map((i) => ({ variantId: i._id, quantity: Number(i.qty) })),
      payment: payMethod && upfront > 0 ? { method: payMethod, amount: upfront, wallet: payMethod === 'digital' ? 'easypaisa' : undefined } : undefined,
    }),
    onSuccess: onDone,
  });
  return (
    <Drawer title="New retailer order" onClose={onClose} width="min(720px, 100%)">
      <div className="form-grid">
        <Field label="Retailer *" id="ro-r"><select id="ro-r" className="input" value={retailerId} onChange={(e) => setRetailerId(e.target.value)}><option value="">Choose a retailer</option>{(retailers.data || []).map((x) => <option key={x._id} value={x._id}>{x.name}, {x.city}</option>)}</select></Field>
        <Field label="Ship from" id="ro-l"><select id="ro-l" className="input" value={wh || ''} onChange={(e) => setLocationId(e.target.value)}>{(locs.data || []).map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}</select></Field>
      </div>
      {r && <div className="banner info">Balance {pkr(r.balance)} of {pkr(r.creditLimit)} limit · {r.creditTermsDays}-day terms{r.overdue?.amount ? ` · ${pkr(r.overdue.amount)} overdue` : ''}</div>}
      <VariantPicker locationId={wh} label="Add items (wholesale price)" onPick={(v) => setItems((it) => (it.some((x) => x._id === v._id) ? it : [...it, { ...v, qty: '12' }]))} />
      {items.map((i) => (
        <div key={i._id} className="list-row">
          <div style={{ flex: 1 }}><div className="strong">{i.label}</div><div className="sku">{i.sku} · {i.available} in stock · PKR {rs(i.wholesalePrice)} each</div></div>
          <label className="sr-only" htmlFor={`ri-${i._id}`}>Quantity</label>
          <input id={`ri-${i._id}`} className="input" style={{ width: 80 }} inputMode="numeric" value={i.qty} aria-invalid={Number(i.qty) > i.available} onChange={(e) => setItems(items.map((x) => (x._id === i._id ? { ...x, qty: e.target.value.replace(/\D/g, '') } : x)))} />
          <span className="strong tabular" style={{ width: 88, textAlign: 'right' }}>{rs(i.wholesalePrice * (Number(i.qty) || 0))}</span>
          <RemoveButton label={`Remove ${i.label}`} onClick={() => setItems(items.filter((x) => x._id !== i._id))} />
        </div>
      ))}
      {items.some((i) => Number(i.qty) > i.available) && <div className="err">Some quantities are more than the stock at this location.</div>}
      <div className="tabular" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 18 }}><span>Total</span><span className="strong">{pkr(total)}</span></div>
      <h3>Upfront payment (optional)</h3>
      <div className="seg" role="group" aria-label="Upfront payment method">
        {['', 'cash', 'bank_transfer', 'digital', 'cod'].map((mth) => <button key={mth || 'none'} type="button" aria-pressed={payMethod === mth} onClick={() => setPayMethod(mth)}>{mth ? METHOD[mth] : 'None (credit)'}</button>)}
      </div>
      {payMethod && <Field label="Amount (PKR)" id="ro-a" error={upfront > total ? 'More than the total.' : ''}><MoneyInput id="ro-a" value={payAmount} onChange={setPayAmount} /></Field>}
      {r && willOwe > r.creditLimit && <div className="banner error"><span className="mono" aria-hidden="true">■</span> This takes {r.name} to {pkr(willOwe)}, over the {pkr(r.creditLimit)} limit. Only a user with credit override can place it.</div>}
      <Field label="Note" id="ro-n"><input id="ro-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
      <button type="button" className="btn accent" disabled={!retailerId || !items.length || items.some((i) => !Number(i.qty) || Number(i.qty) > i.available) || upfront > total || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Saving…' : `Place order · ${pkr(total)}`}</button>
    </Drawer>
  );
}

function NewShopSale({ onClose }) {
  const { user, allLocations } = useAuth();
  const nav = useNavigate();
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const shops = (locs.data || []).filter((l) => l.type === 'shop' && (allLocations || user.locations.some((m) => m._id === l._id)));
  const [locationId, setLocationId] = useState('');
  const loc = locationId || shops[0]?._id;
  const [cart, setCart] = useState([]);
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState('');
  const [key] = useState(newKey);
  const total = cart.reduce((s, i) => s + i.sellingPrice * i.qty, 0);
  const m = useMutation({
    mutationFn: () => post('/sales', { locationId: loc, idempotencyKey: key, items: cart.map((i) => ({ variantId: i._id, quantity: i.qty })), payment: { method, tendered: method === 'cash' ? (tendered ? toPaisa(tendered) : total) : undefined, wallet: method === 'digital' ? 'jazzcash' : undefined } }),
    onSuccess: (s) => nav(`/receipts/${s.receipts[0].number}`),
  });
  const change = tendered ? toPaisa(tendered) - total : 0;
  return (
    <Drawer title="New shop sale" onClose={onClose}>
      <Field label="Shop" id="ns-l"><select id="ns-l" className="input" value={loc || ''} onChange={(e) => { setLocationId(e.target.value); setCart([]); }}>{shops.map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}</select></Field>
      <VariantPicker locationId={loc} label="Add item (number = in stock here)" onPick={(v) => { if (v.available < 1) return; setCart((c) => (c.some((x) => x._id === v._id) ? c.map((x) => (x._id === v._id ? { ...x, qty: Math.min(x.qty + 1, x.available) } : x)) : [...c, { ...v, qty: 1 }])); }} />
      {cart.map((i) => (
        <div key={i._id} className="list-row">
          <div style={{ flex: 1 }}><div className="strong">{i.label}</div><div className="sku">PKR {rs(i.sellingPrice)} · {i.available} here</div></div>
          <button type="button" className="btn sm ghost icon" aria-label="One less" onClick={() => setCart(cart.map((x) => (x._id === i._id ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))}><IconMinus /></button>
          <span className="strong tabular" style={{ minWidth: 24, textAlign: 'center' }} aria-live="polite">{i.qty}</span>
          <button type="button" className="btn sm ghost icon" aria-label="One more" disabled={i.qty >= i.available} onClick={() => setCart(cart.map((x) => (x._id === i._id ? { ...x, qty: x.qty + 1 } : x)))}><IconPlus /></button>
          <RemoveButton label={`Remove ${i.label}`} onClick={() => setCart(cart.filter((x) => x._id !== i._id))} />
        </div>
      ))}
      <div className="tabular" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 20 }}><span>Total</span><span className="strong">{pkr(total)}</span></div>
      <div className="seg" role="group" aria-label="Payment method"><button type="button" aria-pressed={method === 'cash'} onClick={() => setMethod('cash')}>Cash</button><button type="button" aria-pressed={method === 'digital'} onClick={() => setMethod('digital')}>JazzCash / Easypaisa</button></div>
      {method === 'cash' && <Field label="Cash received (PKR)" id="ns-t" hint={tendered && change >= 0 ? `Change: PKR ${rs(change)}` : 'Leave empty for exact cash'} error={tendered && change < 0 ? 'Less than the total.' : ''}><MoneyInput id="ns-t" value={tendered} onChange={setTendered} /></Field>}
      {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
      <button type="button" className="btn accent" style={{ height: 48 }} disabled={!cart.length || m.isPending || (method === 'cash' && tendered && change < 0)} onClick={() => m.mutate()}>{m.isPending ? 'Taking payment…' : `Take payment · ${pkr(total)}`}</button>
    </Drawer>
  );
}

function ReceiptsList() {
  const [page, setPage] = useState(1);
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['receipts', page, type, q], queryFn: () => get('/receipts', { page, limit: 20, type: type || undefined, q: q || undefined }), placeholderData: keepPreviousData });
  return (
    <section className="card">
      <div className="card-head" style={{ gap: 8 }}>
        <h2>Receipts</h2>
        <label className="sr-only" htmlFor="rq">Receipt or sale number</label>
        <input id="rq" className="input" style={{ width: 200 }} placeholder="R-00921 or S-10477" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        {[['', 'All'], ['receipt', 'Receipts'], ['credit_note', 'Credit notes']].map(([v, l]) => <button key={v} type="button" className="chip" aria-pressed={type === v} onClick={() => { setType(v); setPage(1); }}>{l}</button>)}
      </div>
      {!list.data ? <Loading rows={8} /> : list.data.data.length === 0 ? <Empty>No receipts found</Empty> : (
        <div className="table-wrap"><table className="t" style={{ minWidth: 700 }}>
          <thead><tr><th scope="col">Number</th><th scope="col">Sale</th><th scope="col">Customer</th><th scope="col">Method</th><th scope="col" className="num">Amount</th><th scope="col">Issued</th><th scope="col">Stamp</th></tr></thead>
          <tbody>{list.data.data.map((r) => (
            <tr key={r._id}><th scope="row"><Link to={`/receipts/${r.number}`} className="strong mono" style={{ fontSize: 13 }}>{r.number}</Link>{r.type === 'credit_note' && <div className="sku">credit note for {r.originalReceiptNumber}</div>}</th><td>{r.saleNumber}</td><td>{r.customerName}</td><td>{METHOD[r.method]}</td><td className="num">{r.type === 'credit_note' ? '−' : ''}{rs(r.amount)}</td><td className="small">{dt(r.issuedAt)} · {r.issuedByName}</td><td className="mono">{r.verifyCode}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <Pager meta={list.data?.meta} page={page} setPage={setPage} />
      <p className="small muted" style={{ margin: 0 }}>Receipts cannot be edited. Refunds create a separate credit note.</p>
    </section>
  );
}

function Retailers({ onToast }) {
  const { can } = useAuth();
  const [editing, setEditing] = useState(null);
  const list = useQuery({ queryKey: ['retailers'], queryFn: () => getData('/retailers') });
  return (
    <section className="card">
      <div className="card-head"><h2>Retailers</h2>{can('retailer:write') && <button type="button" className="btn" onClick={() => setEditing({})}><IconPlus />New retailer</button>}</div>
      {!list.data ? <Loading rows={8} /> : (
        <div className="table-wrap"><table className="t" style={{ minWidth: 760 }}>
          <thead><tr><th scope="col">Retailer</th><th scope="col">Contact</th><th scope="col" className="num">Balance due</th><th scope="col" className="num">Credit limit</th><th scope="col">Used</th><th scope="col" className="num">Overdue</th><th scope="col">Terms</th><th scope="col"><span className="sr-only">Edit</span></th></tr></thead>
          <tbody>{list.data.map((r) => {
            const used = r.creditLimit ? Math.round((r.balance / r.creditLimit) * 100) : 0;
            return (
              <tr key={r._id}><th scope="row"><div className="strong">{r.name}</div><div className="sku">{r.city}{r.status !== 'active' ? ' · inactive' : ''}</div></th><td className="small">{r.contactName}<br />{r.phone}</td>
                <td className="num strong">{rs(r.balance)}</td><td className="num">{rs(r.creditLimit)}</td>
                <td style={{ minWidth: 120 }}><div className="progress"><div style={{ width: `${Math.min(100, used)}%`, background: used > 100 ? 'var(--neg)' : used > 80 ? 'var(--accent)' : 'var(--ink)' }} /></div><span className={`small tabular ${used > 100 ? 'neg' : 'muted'}`}>{used > 100 ? <><span className="mono" aria-hidden="true">■</span> Over limit · </> : ''}{used}%</span></td>
                <td className="num">{r.overdue.amount ? <Badge tone="crit" icon="■">{rs(r.overdue.amount)}</Badge> : '—'}</td><td>{r.creditTermsDays} days</td>
                <td>{can('retailer:write') && <button type="button" className="btn sm ghost" onClick={() => setEditing(r)}>Edit</button>}</td></tr>
            );
          })}</tbody>
        </table></div>
      )}
      {editing && <RetailerForm r={editing} onClose={() => setEditing(null)} onDone={(x) => { setEditing(null); onToast(`${x.name} saved`); }} />}
    </section>
  );
}

function RetailerForm({ r, onClose, onDone }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: r.name || '', contactName: r.contactName || '', phone: r.phone || '', city: r.city || '', address: r.address || '', creditLimit: r.creditLimit ? String(r.creditLimit / 100) : '200000', creditTermsDays: String(r.creditTermsDays ?? 30), status: r.status || 'active' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const m = useMutation({
    mutationFn: () => { const body = { ...f, creditLimit: toPaisa(f.creditLimit), creditTermsDays: Number(f.creditTermsDays) }; return r._id ? patch(`/retailers/${r._id}`, body) : post('/retailers', body); },
    onSuccess: (x) => { qc.invalidateQueries({ queryKey: ['retailers'] }); onDone(x); },
  });
  return (
    <Drawer title={r._id ? `Edit ${r.name}` : 'New retailer'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="form-grid">
          <Field label="Business name *" id="rf-n"><input id="rf-n" className="input" required value={f.name} onChange={set('name')} /></Field>
          <Field label="City" id="rf-c"><input id="rf-c" className="input" value={f.city} onChange={set('city')} /></Field>
          <Field label="Contact person" id="rf-p"><input id="rf-p" className="input" value={f.contactName} onChange={set('contactName')} /></Field>
          <Field label="Phone" id="rf-ph"><input id="rf-ph" className="input" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Credit limit (PKR)" id="rf-l"><MoneyInput id="rf-l" value={f.creditLimit} onChange={(x) => setF({ ...f, creditLimit: x })} /></Field>
          <Field label="Payment terms (days)" id="rf-t"><MoneyInput id="rf-t" value={f.creditTermsDays} onChange={(x) => setF({ ...f, creditTermsDays: x })} /></Field>
        </div>
        <Field label="Address" id="rf-a"><input id="rf-a" className="input" value={f.address} onChange={set('address')} /></Field>
        {r._id && <Field label="Status" id="rf-s"><select id="rf-s" className="input" value={f.status} onChange={set('status')}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>}
        {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
        <button type="submit" className="btn accent" disabled={m.isPending || f.name.length < 2}>{m.isPending ? 'Saving…' : 'Save retailer'}</button>
      </form>
    </Drawer>
  );
}
