import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { getData } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Badge, Empty, Loading } from './ui';
import { day } from '../format';

const TREND = { up: { tone: 'ok', label: 'Up vs last year' }, down: { tone: 'warn', label: 'Down vs last year' }, flat: { tone: 'neutral', label: 'Flat vs last year' } };
const pct = (v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${v}%`);

function ShopSelect({ value, onChange }) {
  const { user } = useAuth();
  const own = (user?.locations || []).map((l) => l.code).filter((c) => c === 'GLB' || c === 'GRT');
  const options = own.length ? own : ['GLB', 'GRT'];
  return (
    <select aria-label="Shop" className="input" style={{ width: 'auto', height: 36 }} value={value} onChange={(e) => onChange(e.target.value)}>
      {!own.length && <option value="">Both shops</option>}
      {options.map((c) => <option key={c} value={c}>{c === 'GLB' ? 'Gulberg shop' : 'Gujrat shop'}</option>)}
    </select>
  );
}

const DaysSelect = ({ value, onChange }) => (
  <select aria-label="Days ahead" className="input" style={{ width: 'auto', height: 36 }} value={value} onChange={(e) => onChange(Number(e.target.value))}>
    {[14, 28, 56, 84].map((d) => <option key={d} value={d}>Next {d / 7} weeks</option>)}
  </select>
);

/** Weekly expected units: one series, so one colour and no legend; hover shows the value. */
function WeeklyBars({ weeks }) {
  const [hover, setHover] = useState(null);
  if (!weeks?.length) return null;
  const W = 520; const H = 150; const pad = { t: 18, b: 22, l: 4, r: 4 };
  const max = Math.max(...weeks.map((w) => w.units), 1);
  const slot = (W - pad.l - pad.r) / weeks.length;
  const bw = Math.min(24, slot - 2);
  const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const peak = weeks.reduce((a, w, i) => (w.units > weeks[a].units ? i : a), 0);
  return (
    <figure style={{ margin: 0, position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Expected units per week" onMouseLeave={() => setHover(null)}>
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--line-2)" />
        {weeks.map((w, i) => {
          const x = pad.l + i * slot + (slot - bw) / 2; const top = y(w.units); const h = H - pad.b - top;
          return (
            <g key={w.week_ending} onMouseEnter={() => setHover(i)}>
              <rect x={pad.l + i * slot} y={pad.t} width={slot} height={H - pad.t - pad.b} fill="transparent" />
              <path d={`M${x},${H - pad.b} V${top + Math.min(4, h)} q0,-4 4,-4 H${x + bw - 4} q4,0 4,4 V${H - pad.b} Z`} fill="var(--accent)" opacity={hover == null || hover === i ? 1 : 0.55} />
              {(i === peak || i === hover) && <text x={x + bw / 2} y={top - 5} textAnchor="middle" fontSize="11" fill="var(--ink)">{Math.round(w.units)}</text>}
              {(weeks.length <= 6 || i % 2 === 0) && <text x={x + bw / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">{day(w.week_ending)}</text>}
            </g>
          );
        })}
      </svg>
      {hover != null && <div className="small" style={{ position: 'absolute', top: 0, right: 0 }}>Week ending {day(weeks[hover].week_ending)}: <b>{Math.round(weeks[hover].units)}</b> units</div>}
      <figcaption className="sr-only">
        <table><thead><tr><th>Week ending</th><th>Expected units</th></tr></thead>
          <tbody>{weeks.map((w) => <tr key={w.week_ending}><td>{w.week_ending}</td><td>{Math.round(w.units)}</td></tr>)}</tbody></table>
      </figcaption>
    </figure>
  );
}

export function ForecastCard() {
  const [product, setProduct] = useState('');
  const [location, setLocation] = useState('');
  const [days, setDays] = useState(28);
  const products = useQuery({ queryKey: ['products-all'], queryFn: () => getData('/products', { limit: 100 }), staleTime: 300000 });
  const q = useQuery({ queryKey: ['forecast', product, location, days], queryFn: () => getData('/insights/forecast', { product: product || undefined, location: location || undefined, days }), placeholderData: keepPreviousData, retry: false });
  const d = q.data;
  const f = d?.data;
  return (
    <section className="card" style={{ flex: '3 1 560px' }}>
      <div className="card-head" style={{ gap: 8 }}>
        <h2>Sales forecast</h2>
        <select aria-label="Product" className="input" style={{ width: 'auto', height: 36, maxWidth: 220 }} value={product} onChange={(e) => setProduct(e.target.value)}>
          <option value="">All products: rising and falling</option>
          {(products.data || []).filter((p) => p.status === 'active').map((p) => <option key={p._id} value={p.code}>{p.name}</option>)}
        </select>
        <ShopSelect value={location} onChange={setLocation} />
        <DaysSelect value={days} onChange={setDays} />
      </div>
      {q.isLoading ? <Loading rows={4} /> : q.isError ? <Empty>Could not load the forecast.</Empty> : !d?.available ? <Empty>{d?.summary}</Empty> : d.outcome !== 'ok' ? <Empty>{d.summary}</Empty> : f.product ? (
        <>
          <div className="grid-kpi">
            <div className="stat-mini" style={{ boxShadow: 'inset 2px 0 0 var(--accent)' }}><span className="small ink2">Expected units, next {f.days} days</span><b style={{ fontSize: 22 }}>{f.expected_units.toLocaleString()}</b><span className="small muted">{day(f.start_date)} to {day(f.end_date)}</span></div>
            <div className="stat-mini"><span className="small ink2">Sold, last 28 days</span><b style={{ fontSize: 22 }}>{f.sold_last_28_days.toLocaleString()}</b></div>
            <div className="stat-mini"><span className="small ink2">Change in daily rate</span><b style={{ fontSize: 22 }}>{pct(f.growth_vs_last_28_days_pct)}</b><span className="small muted">vs the last 28 days</span></div>
            <div className="stat-mini"><span className="small ink2">Same dates last year</span><b style={{ fontSize: 22 }}>{pct(f.change_vs_same_dates_last_year_pct)}</b><Badge tone={TREND[f.trend].tone}>{TREND[f.trend].label}</Badge></div>
          </div>
          <WeeklyBars weeks={f.weekly_expected_units} />
        </>
      ) : (
        <div className="row" style={{ gap: 16 }}>
          {[['Rising most', f.rising], ['Falling most', f.falling]].map(([title, rows]) => (
            <div key={title} style={{ flex: '1 1 240px' }}>
              <h3 className="small ink2" style={{ margin: '0 0 8px' }}>{title}</h3>
              <table className="t"><thead><tr><th scope="col">Product</th><th scope="col" className="num">Expected</th><th scope="col" className="num">Change</th></tr></thead>
                <tbody>{rows.map((r) => <tr key={r.code}><th scope="row"><button type="button" className="linkish" onClick={() => setProduct(r.code)}>{r.product}</button></th><td className="num">{r.expected_units}</td><td className="num">{pct(r.growth_vs_last_28_days_pct)}</td></tr>)}</tbody></table>
            </div>
          ))}
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>Random forest trained on the Kaggle store-item sales benchmark. It gives the seasonal shape; expected units scale it to what each shop actually sold in the last 28 days.</p>
    </section>
  );
}

export function ReorderCard() {
  const [location, setLocation] = useState('');
  const [days, setDays] = useState(28);
  const q = useQuery({ queryKey: ['reorder', location, days], queryFn: () => getData('/insights/reorder', { location: location || undefined, days }), placeholderData: keepPreviousData, retry: false });
  const d = q.data;
  const rows = d?.data?.suggestions || [];
  return (
    <section className="card" style={{ flex: '2 1 420px' }}>
      <div className="card-head" style={{ gap: 8 }}>
        <h2>Reorder suggestions</h2><Badge tone="neutral">AI</Badge>
        <ShopSelect value={location} onChange={setLocation} />
        <DaysSelect value={days} onChange={setDays} />
      </div>
      {q.isLoading ? <Loading rows={5} /> : q.isError ? <Empty>Could not load suggestions.</Empty> : !d?.available ? <Empty>{d?.summary}</Empty> : rows.length === 0 ? <Empty>{d.summary}</Empty> : (
        <>
          <div className="table-wrap" style={{ maxHeight: 340 }}>
            <table className="t">
              <thead><tr><th scope="col">Variant</th><th scope="col" className="num">In stock</th><th scope="col" className="num">Expected demand</th><th scope="col" className="num">Minimum</th><th scope="col" className="num">Order</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.sku}><th scope="row">{r.product} <span className="sku">{r.sku}</span></th><td className="num">{r.in_stock}</td><td className="num">{r.expected_demand}</td><td className="num">{r.minimum_stock}</td><td className="num"><b>{r.suggested_order}</b></td></tr>)}</tbody>
            </table>
          </div>
          <p className="small muted" style={{ margin: 0 }}>{d.data.count} variants at {d.data.where} need stock. Order = expected demand + minimum stock − stock in the shop. Expected demand splits the product forecast by each variant's share of sales.</p>
        </>
      )}
    </section>
  );
}
