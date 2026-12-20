import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { patch, post, errorMessage } from '../api/client';
import { Badge, Field } from './ui';
import { dt, time } from '../format';

/** Delivery status as a tag: a shape and a word. */
export const DISPATCH_STATE = {
  confirmed: { tone: 'info', icon: '◆', word: 'Confirmed' },
  packed: { tone: 'accent', icon: '◐', word: 'Packed' },
  dispatched: { tone: 'warn', icon: '▶', word: 'On route' },
  delivered: { tone: 'ok', icon: '●', word: 'Delivered' },
  returned: { tone: 'neutral', icon: '↺', word: 'Returned' },
};
export const DispatchBadge = ({ d }) => {
  const s = DISPATCH_STATE[d.status] || { tone: 'neutral', word: d.status };
  return <Badge tone={d.late ? 'crit' : s.tone} icon={d.late ? '■' : s.icon}>{d.late ? 'Running late' : s.word}</Badge>;
};

/** "3 h 20 min" */
export const duration = (min) => {
  if (min == null) return '—';
  const h = Math.floor(min / 60); const m = Math.round(min % 60);
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
};

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
/** ETA as a time today, or a date and time otherwise. */
export const etaText = (eta) => (eta ? (sameDay(eta, Date.now()) ? `today ${time(eta)}` : dt(eta)) : '—');

/** Driver, vehicle, lane and timing for one delivery, with a progress bar while on the road. */
export function DeliveryFacts({ d, showPhone = true }) {
  const rows = [
    ['Lane', `${d.route?.from?.city || d.originName} → ${d.route?.to?.city || '—'} · ${d.route?.distanceKm ?? '—'} km · about ${duration(d.route?.durationMin)}`],
    ['Driver', d.driver?.name ? `${d.driver.name}${showPhone && d.driver.phone ? ` · ${d.driver.phone}` : ''}` : 'Not assigned yet'],
    ['Vehicle', d.vehicle?.plate ? `${d.vehicle.plate}${d.vehicle.type ? ` · ${d.vehicle.type}` : ''}` : 'Not assigned yet'],
    d.dispatchedAt && ['Left warehouse', dt(d.dispatchedAt)],
    d.status === 'dispatched' && ['ETA', `${etaText(d.eta)}${d.late ? ' (passed)' : ''}`],
    d.deliveredAt && ['Delivered', `${dt(d.deliveredAt)} · ${duration(d.deliveryMinutes)} on the road · ${d.onTime ? 'on time' : 'late'}`],
  ].filter(Boolean);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt className="small muted">{k}</dt><dd className="small">{v}</dd></div>)}</dl>
      {d.status === 'dispatched' && (
        <div>
          <div className="small ink2 tabular" style={{ display: 'flex', justifyContent: 'space-between' }}><span>{Math.round(d.progress * 100)}% of the way (estimated from ETA)</span><span>{Math.round((d.route?.distanceKm || 0) * (1 - d.progress))} km to go</span></div>
          <div className="progress" style={{ marginTop: 6 }}><div style={{ width: `${Math.round(d.progress * 100)}%`, background: d.late ? 'var(--neg)' : undefined }} /></div>
        </div>
      )}
    </div>
  );
}

/** Status history, oldest first, with who and when. */
export function DeliveryHistory({ history = [] }) {
  return (
    <ol className="hist" aria-label="Status history">
      {history.map((h, i) => (
        <li key={`${h.status}-${i}`}>
          <span className="strong small">{DISPATCH_STATE[h.status]?.word || h.status}</span>
          <span className="small muted">{dt(h.at)}{h.byName ? ` · ${h.byName}` : ''}{h.note ? ` · ${h.note}` : ''}</span>
        </li>
      ))}
    </ol>
  );
}

const NEXT = { confirmed: ['packed', 'Mark packed'], packed: ['dispatched', 'Send the truck'], dispatched: ['delivered', 'Mark delivered'] };

/** Assign the crew and move the delivery one step on. Server enforces the order of steps. */
export function DispatchControls({ d, onToast = () => {} }) {
  const qc = useQueryClient();
  const [driver, setDriver] = useState(d.driver?.name || '');
  const [phone, setPhone] = useState(d.driver?.phone || '');
  const [plate, setPlate] = useState(d.vehicle?.plate || '');
  const [vtype, setVtype] = useState(d.vehicle?.type || '');
  const [err, setErr] = useState(null);
  const refresh = () => ['dispatches', 'dispatch', 'sale', 'sales', 'lanes'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const assign = useMutation({
    mutationFn: () => patch(`/dispatches/${d._id}`, { driver: { name: driver, phone: phone || undefined }, vehicle: { plate, type: vtype || undefined } }),
    onSuccess: () => { setErr(null); refresh(); onToast('Crew saved'); }, onError: (e) => setErr(errorMessage(e)),
  });
  const move = useMutation({
    mutationFn: (status) => post(`/dispatches/${d._id}/status`, { status }),
    onSuccess: (r) => { setErr(null); refresh(); onToast(`${r.number}: ${DISPATCH_STATE[r.status].word}${r.status === 'dispatched' ? `, ETA ${etaText(r.eta)}` : ''}`); }, onError: (e) => setErr(errorMessage(e)),
  });
  if (!NEXT[d.status]) return null;
  const crewChanged = driver !== (d.driver?.name || '') || plate !== (d.vehicle?.plate || '') || phone !== (d.driver?.phone || '') || vtype !== (d.vehicle?.type || '');
  const [next, nextLabel] = NEXT[d.status];
  const needsCrew = next === 'dispatched' && (!d.driver?.name || !d.vehicle?.plate);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {d.status !== 'dispatched' && (
        <form className="crew" onSubmit={(e) => { e.preventDefault(); assign.mutate(); }}>
          <Field label="Driver" id={`dn-${d._id}`}><input id={`dn-${d._id}`} className="input" value={driver} onChange={(e) => setDriver(e.target.value)} placeholder="Imran Khan" required /></Field>
          <Field label="Phone" id={`dp-${d._id}`}><input id={`dp-${d._id}`} className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300-1234567" /></Field>
          <Field label="Vehicle plate" id={`vp-${d._id}`}><input id={`vp-${d._id}`} className="input mono" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder="LEA-4521" required /></Field>
          <Field label="Vehicle" id={`vt-${d._id}`}><input id={`vt-${d._id}`} className="input" value={vtype} onChange={(e) => setVtype(e.target.value)} placeholder="Shehzore" /></Field>
          <button type="submit" className="btn sm ghost" disabled={!crewChanged || !driver || !plate || assign.isPending}>Save crew</button>
        </form>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn sm accent" disabled={move.isPending || needsCrew || crewChanged} onClick={() => move.mutate(next)}>{nextLabel}</button>
        {d.status === 'confirmed' && <button type="button" className="btn sm ghost" disabled={move.isPending || needsCrew || crewChanged || !d.driver?.name} onClick={() => move.mutate('dispatched')}>Load and send now</button>}
        {d.status === 'dispatched' && <button type="button" className="btn sm ghost" disabled={move.isPending} onClick={() => { if (window.confirm('Mark this delivery as returned to the warehouse?')) move.mutate('returned'); }}>Returned undelivered</button>}
      </div>
      {needsCrew && <div className="small muted">Save a driver and a vehicle before the truck leaves.</div>}
      {err && <div className="small" role="alert" style={{ color: 'var(--neg)' }}>{err}</div>}
    </div>
  );
}
