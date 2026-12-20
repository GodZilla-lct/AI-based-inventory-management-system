import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getData } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import { ErrorBox, Loading } from '../components/ui';
import { MAP, NEIGHBOURS, PAKISTAN, project } from './pakistanMap';

// Where the cities are (lon, lat). Branches and retailers are pinned by their city field.
const CITIES = {
  Karachi: [67.01, 24.86], Lahore: [74.36, 31.52], Islamabad: [73.05, 33.68], Rawalpindi: [73.02, 33.57], Faisalabad: [73.14, 31.45],
  Multan: [71.52, 30.16], Peshawar: [71.52, 34.02], Quetta: [66.98, 30.18], Hyderabad: [68.36, 25.4], Gujranwala: [74.19, 32.19],
  Sialkot: [74.52, 32.49], Gujrat: [74.08, 32.57], Sahiwal: [73.11, 30.67], Bahawalpur: [71.69, 29.35], Sargodha: [72.67, 32.08],
  Sukkur: [68.86, 27.7], Larkana: [68.21, 27.56], 'Rahim Yar Khan': [70.3, 28.42], 'Dera Ghazi Khan': [70.63, 30.05], Jhelum: [73.73, 32.93],
  Abbottabad: [73.21, 34.15], Mardan: [72.04, 34.2], Swat: [72.36, 34.77], Mingora: [72.36, 34.77], Gilgit: [74.31, 35.92], Skardu: [75.63, 35.3],
  Muzaffarabad: [73.47, 34.37], Gwadar: [62.33, 25.13], Turbat: [63.05, 26.0], Kasur: [74.45, 31.12], Okara: [73.45, 30.81], Sheikhupura: [73.98, 31.71],
  'Mirpur Khas': [69.01, 25.53], Nawabshah: [68.41, 26.24], Chiniot: [72.98, 31.72], Kohat: [71.44, 33.58], 'Dera Ismail Khan': [70.9, 31.83],
};
const cityKey = (c) => Object.keys(CITIES).find((k) => k.toLowerCase() === String(c || '').trim().toLowerCase());
const LABELS = [['AFGHANISTAN', 150, 90], ['IRAN', 40, 330], ['INDIA', 560, 360], ['ARABIAN SEA', 120, 545], ['CHINA', 560, 40]];

/**
 * Network map, a placeholder for the final 70%: branches and retailers pinned on a map of Pakistan,
 * with dotted delivery lanes from the warehouse. No live truck positions yet; the pins come from
 * the real locations and retailers, so new ones show up by city.
 */
export default function NetworkMap() {
  const { can } = useAuth();
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const rets = useQuery({ queryKey: ['retailers', 'map'], queryFn: () => getData('/retailers'), enabled: can('retailer:read') });
  const [sel, setSel] = useState(null);

  const { pins, unplaced, hub } = useMemo(() => {
    const all = [
      ...(locs.data || []).filter((l) => l.status !== 'inactive').map((l) => ({ id: l._id, kind: l.type, name: l.name, city: l.city })),
      ...(rets.data || []).filter((r) => r.status !== 'inactive').map((r) => ({ id: r._id, kind: 'retailer', name: r.name, city: r.city })),
    ];
    const perCity = {};
    const placed = []; const missing = [];
    all.forEach((p) => {
      const key = cityKey(p.city);
      if (!key) { missing.push(p); return; }
      const n = (perCity[key] = (perCity[key] || 0) + 1) - 1;
      const [x, y] = project(...CITIES[key]);
      // Spread pins that share a city around it so each stays clickable
      const a = n * 2.4; const r = n ? 9 + n * 1.5 : 0;
      placed.push({ ...p, city: key, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r });
    });
    return { pins: placed, unplaced: missing, hub: placed.find((p) => p.kind === 'warehouse') };
  }, [locs.data, rets.data]);

  const active = pins.find((p) => p.id === sel);
  const lane = (p) => {
    const mx = (hub.x + p.x) / 2; const my = (hub.y + p.y) / 2;
    const dx = p.x - hub.x; const dy = p.y - hub.y;
    return `M${hub.x} ${hub.y} Q${mx - dy * 0.18} ${my + dx * 0.18} ${p.x} ${p.y}`;
  };
  const branches = pins.filter((p) => p.kind !== 'retailer');
  const retailers = pins.filter((p) => p.kind === 'retailer');
  const cities = new Set(pins.map((p) => p.city)).size;

  return (
    <>
      <TopBar title="Network map" sub={`${branches.length} branches · ${retailers.length} retailers · ${cities} cities`} live={false} />
      <ErrorBox error={locs.error || rets.error} />
      <div className="banner info"><span className="mono" aria-hidden="true">◆</span> Placeholder for the final 70%. Pins come from your branches and retailers by city. Live truck positions and routes will plug in here later.</div>
      <div className="row">
        <section className="card map-card" style={{ flex: '2 1 520px' }}>
          <div className="map-head">
            <h2>Coverage</h2>
            <ul className="map-legend" aria-label="Legend">
              <li><i className="lg wh" />Warehouse</li><li><i className="lg shop" />Shop</li><li><i className="lg ret" />Retailer</li><li><i className="lg lane" />Delivery lane</li>
            </ul>
          </div>
          {locs.isLoading ? <Loading rows={8} /> : (
            <svg className="map-svg" viewBox={`0 0 ${MAP.width} ${MAP.height}`} role="img" aria-label={`Map of Pakistan with ${branches.length} branches and ${retailers.length} retailers`}>
              <defs>
                <pattern id="map-dots" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.1" className="map-dot" /></pattern>
                <clipPath id="map-pk"><path d={PAKISTAN} /></clipPath>
                <filter id="map-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" /></filter>
              </defs>
              {NEIGHBOURS.map(([n, d]) => <path key={n} d={d} className="map-nb" />)}
              {LABELS.map(([t, x, y]) => <text key={t} x={x} y={y} className="map-region">{t}</text>)}
              <path d={PAKISTAN} className="map-pk" />
              <rect width={MAP.width} height={MAP.height} fill="url(#map-dots)" clipPath="url(#map-pk)" />
              <path d={PAKISTAN} className="map-pk-edge" />
              {hub && pins.filter((p) => p.kind === 'retailer').map((p) => <path key={`l-${p.id}`} d={lane(p)} className="map-lane" />)}
              {hub && active && active.kind === 'retailer' && <>
                <path d={lane(active)} className="map-lane-glow" filter="url(#map-glow)" />
                <path d={lane(active)} className="map-lane-on" />
              </>}
              {pins.map((p) => (
                <g key={p.id} className={`map-pin ${p.kind}${p.id === sel ? ' on' : ''}`} transform={`translate(${p.x} ${p.y})`}
                  tabIndex={0} role="button" aria-pressed={p.id === sel} aria-label={`${p.name}, ${p.city}`}
                  onClick={() => setSel(p.id === sel ? null : p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(p.id === sel ? null : p.id); } }}>
                  <circle r="14" className="hit" />
                  {p.kind === 'warehouse' ? <rect x="-7" y="-7" width="14" height="14" rx="3" /> : <circle r={p.kind === 'shop' ? 6 : 5.5} />}
                </g>
              ))}
              {branches.filter((p) => p.kind === 'warehouse').map((p) => <MapLabel key={`t-${p.id}`} x={p.x} y={p.y} title={p.name} sub={`${p.city} · hub`} />)}
              {active && active.kind !== 'warehouse' && <MapLabel x={active.x} y={active.y} title={active.name} sub={active.kind === 'retailer' ? `${active.city} · ${hub ? `${Math.round(Math.hypot(active.x - hub.x, active.y - hub.y) * 2.6)} km lane` : 'retailer'}` : `${active.city} · shop`} />}
              {active && active.kind === 'retailer' && hub && <TrackingChip x={(hub.x + active.x) / 2} y={(hub.y + active.y) / 2} />}
            </svg>
          )}
          <p className="small muted" style={{ margin: 0 }}>Select a pin or a name to highlight its lane. Lane lengths are straight-line estimates.</p>
        </section>
        <section className="card" style={{ flex: '1 1 300px' }}>
          <h2>Branches</h2>
          <div>{branches.map((p) => <PinRow key={p.id} p={p} sel={sel} onSel={setSel} />)}</div>
          {can('retailer:read') && <>
            <h2>Retailers</h2>
            <div>{retailers.map((p) => <PinRow key={p.id} p={p} sel={sel} onSel={setSel} />)}</div>
          </>}
          {unplaced.length > 0 && <p className="small muted" style={{ margin: 0 }}>Not on the map yet (city not recognised): {unplaced.map((p) => `${p.name}${p.city ? ` (${p.city})` : ''}`).join(', ')}.</p>}
        </section>
      </div>
    </>
  );
}

function MapLabel({ x, y, title, sub }) {
  const w = Math.max(title.length, sub.length) * 6.4 + 20;
  const left = x + 14 + w > MAP.width;
  return (
    <g className="map-label" transform={`translate(${left ? x - 14 - w : x + 14} ${y - 20})`} pointerEvents="none">
      <rect width={w} height="38" rx="8" />
      <text x="10" y="16" className="t">{title}</text>
      <text x="10" y="30" className="s">{sub}</text>
    </g>
  );
}

function TrackingChip({ x, y }) {
  return (
    <g className="map-chip" transform={`translate(${x - 92} ${y - 52})`} pointerEvents="none">
      <rect width="184" height="34" rx="17" />
      <circle cx="17" cy="17" r="5" className="live" />
      <text x="30" y="14" className="t">Truck tracking</text>
      <text x="30" y="27" className="s">coming in the final 70%</text>
    </g>
  );
}

function PinRow({ p, sel, onSel }) {
  return (
    <button type="button" className={`list-row map-row${p.id === sel ? ' on' : ''}`} aria-pressed={p.id === sel} onClick={() => onSel(p.id === sel ? null : p.id)}>
      <i className={`lg ${p.kind === 'warehouse' ? 'wh' : p.kind === 'shop' ? 'shop' : 'ret'}`} aria-hidden="true" />
      <span style={{ flex: 1 }} className="strong small">{p.name}</span>
      <span className="small muted">{p.city}</span>
    </button>
  );
}
