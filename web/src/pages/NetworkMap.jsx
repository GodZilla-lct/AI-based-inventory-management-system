import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getData } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import { ErrorBox, Loading } from '../components/ui';
import { DeliveryFacts, DispatchBadge, duration, etaText } from '../components/dispatchUi';
import { day } from '../format';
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

/** Where a truck is along its lane, 0 to 1, from when it left and its ETA (no GPS; same rule as the server). */
const liveProgress = (d, now) => {
  if (d.status !== 'dispatched' || !d.dispatchedAt || !d.eta) return 0;
  const span = new Date(d.eta) - new Date(d.dispatchedAt);
  return span <= 0 ? 0.98 : Math.max(0, Math.min(0.98, (now - new Date(d.dispatchedAt)) / span));
};

/** Ticks every 15 s so trucks creep along their lanes between refreshes. */
function useNow(ms = 15000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/**
 * Network map: branches and retailers pinned by city, delivery lanes from the warehouse drawn from real
 * dispatch records, and every truck on the road placed along its lane by how far it is through its trip.
 */
export default function NetworkMap() {
  const { can } = useAuth();
  const canDispatch = can('dispatch:read');
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const rets = useQuery({ queryKey: ['retailers', 'map'], queryFn: () => getData('/retailers'), enabled: can('retailer:read') });
  const lanesQ = useQuery({ queryKey: ['lanes'], queryFn: () => getData('/dispatches/lanes'), enabled: canDispatch, refetchInterval: 60000 });
  const activeQ = useQuery({ queryKey: ['dispatches', 'active'], queryFn: () => getData('/dispatches', { active: 1, limit: 200 }), enabled: canDispatch, refetchInterval: 30000 });
  const [sel, setSel] = useState(null);
  const [truck, setTruck] = useState(null);
  const now = useNow();
  const histQ = useQuery({ queryKey: ['dispatches', 'retailer', sel], queryFn: () => getData('/dispatches', { retailerId: sel, limit: 8 }), enabled: canDispatch && Boolean(sel) && (rets.data || []).some((r) => r._id === sel) });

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

  const pinById = Object.fromEntries(pins.map((p) => [String(p.id), p]));
  const ctrl = (p) => {
    const mx = (hub.x + p.x) / 2; const my = (hub.y + p.y) / 2;
    const dx = p.x - hub.x; const dy = p.y - hub.y;
    return [mx - dy * 0.18, my + dx * 0.18];
  };
  const lane = (p) => { const [cx, cy] = ctrl(p); return `M${hub.x} ${hub.y} Q${cx} ${cy} ${p.x} ${p.y}`; };
  const along = (p, t) => {
    const [cx, cy] = ctrl(p); const u = 1 - t;
    return [u * u * hub.x + 2 * u * t * cx + t * t * p.x, u * u * hub.y + 2 * u * t * cy + t * t * p.y];
  };

  const lanes = lanesQ.data || [];
  const laneBy = Object.fromEntries(lanes.map((l) => [String(l.retailerId), l]));
  const active = activeQ.data || [];
  const onRoad = active.filter((d) => d.status === 'dispatched' && pinById[String(d.retailerId)]);
  const waiting = active.filter((d) => d.status !== 'dispatched');
  const liveFor = new Set(onRoad.map((d) => String(d.retailerId)));
  const selTruck = onRoad.find((d) => d._id === truck);
  const activePin = pins.find((p) => p.id === sel);
  const branches = pins.filter((p) => p.kind !== 'retailer');
  const retailers = pins.filter((p) => p.kind === 'retailer');
  const cities = new Set(pins.map((p) => p.city)).size;
  const pick = (id) => { setTruck(null); setSel(id === sel ? null : id); };
  const pickTruck = (d) => { if (truck === d._id) { setTruck(null); return; } setTruck(d._id); setSel(String(d.retailerId)); };
  const selLane = activePin && laneBy[String(activePin.id)];

  return (
    <>
      <TopBar title="Network map" sub={`${branches.length} branches${retailers.length ? ` · ${retailers.length} retailers` : ''} · ${cities} cities${canDispatch ? ` · ${onRoad.length} trucks on the road` : ''}`} live={canDispatch} />
      <ErrorBox error={locs.error || rets.error || lanesQ.error || activeQ.error} />
      <div className="row">
        <section className="card map-card" style={{ flex: '2 1 520px' }}>
          <div className="map-head">
            <h2>Deliveries</h2>
            <ul className="map-legend" aria-label="Legend">
              <li><i className="lg wh" />Warehouse</li><li><i className="lg shop" />Shop</li>{retailers.length > 0 && <><li><i className="lg ret" />Retailer</li><li><i className="lg lane" />Lane with deliveries</li></>}{canDispatch && <li><span className="mono" aria-hidden="true">▶</span>Truck on the road</li>}
            </ul>
          </div>
          {locs.isLoading ? <Loading rows={8} /> : (
            <svg className="map-svg" viewBox={`0 0 ${MAP.width} ${MAP.height}`} role="img" aria-label={`Map of Pakistan with ${branches.length} branches, ${retailers.length} retailers and ${onRoad.length} trucks on the road`}>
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
              {hub && retailers.filter((p) => laneBy[String(p.id)] || liveFor.has(String(p.id))).map((p) => <path key={`l-${p.id}`} d={lane(p)} className={`map-lane ${liveFor.has(String(p.id)) ? 'live' : 'used'}`} />)}
              {hub && activePin && activePin.kind === 'retailer' && <>
                <path d={lane(activePin)} className="map-lane-glow" filter="url(#map-glow)" />
                <path d={lane(activePin)} className="map-lane-on" />
              </>}
              {pins.map((p) => (
                <g key={p.id} className={`map-pin ${p.kind}${p.id === sel ? ' on' : ''}`} transform={`translate(${p.x} ${p.y})`}
                  tabIndex={0} role="button" aria-pressed={p.id === sel} aria-label={`${p.name}, ${p.city}`}
                  onClick={() => pick(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(p.id); } }}>
                  <circle r="14" className="hit" />
                  {p.kind === 'warehouse' ? <rect x="-7" y="-7" width="14" height="14" rx="3" /> : <circle r={p.kind === 'shop' ? 6 : 5.5} />}
                </g>
              ))}
              {hub && onRoad.map((d) => {
                const p = pinById[String(d.retailerId)];
                const t = liveProgress(d, now);
                const [x, y] = along(p, t);
                const [x2, y2] = along(p, Math.min(1, t + 0.02));
                const angle = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI;
                const late = now > new Date(d.eta);
                return (
                  <g key={d._id} className={`map-truck${late ? ' late' : ''}${d._id === truck ? ' on' : ''}`} transform={`translate(${x} ${y})`} tabIndex={0} role="button" aria-pressed={d._id === truck}
                    aria-label={`Truck ${d.vehicle?.plate} to ${d.retailerName}, ${Math.round(t * 100)}% of the way, ETA ${etaText(d.eta)}`}
                    onClick={() => pickTruck(d)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickTruck(d); } }}>
                    <circle r="13" className="halo" />
                    <g transform={`rotate(${angle})`}><path d="M-8 -5h11l5 5-5 5h-11z" className="body" /></g>
                  </g>
                );
              })}
              {branches.filter((p) => p.kind === 'warehouse').map((p) => <MapLabel key={`t-${p.id}`} x={p.x} y={p.y} title={p.name} sub={`${p.city} · hub${waiting.length ? ` · ${waiting.length} to load` : ''}`} />)}
              {activePin && activePin.kind !== 'warehouse' && !selTruck && <MapLabel x={activePin.x} y={activePin.y} title={activePin.name} sub={activePin.kind === 'retailer' ? `${activePin.city} · ${selLane ? `${selLane.route?.distanceKm} km · ${selLane.delivered} delivered` : 'no deliveries yet'}` : `${activePin.city} · shop`} />}
              {selTruck && hub && (() => { const [x, y] = along(pinById[String(selTruck.retailerId)], liveProgress(selTruck, now)); return <TruckChip x={x} y={y} d={selTruck} />; })()}
            </svg>
          )}
          <p className="small muted" style={{ margin: 0 }}>{canDispatch ? 'Truck positions are estimated along the lane from the time it left and its ETA; there is no GPS. Select a truck or a retailer for details.' : 'Select a pin or a name to highlight it.'}</p>
        </section>
        <section className="card" style={{ flex: '1 1 300px' }}>
          {selTruck ? <>
            <div className="card-head"><h2>{selTruck.vehicle?.plate} to {selTruck.retailerName}</h2><DispatchBadge d={{ ...selTruck, late: now > new Date(selTruck.eta) }} /></div>
            <div className="small muted"><span className="mono">{selTruck.number}</span> · {selTruck.saleNumber} · {selTruck.itemCount} pcs</div>
            <DeliveryFacts d={{ ...selTruck, progress: liveProgress(selTruck, now), late: now > new Date(selTruck.eta) }} />
            <button type="button" className="btn sm ghost" onClick={() => setTruck(null)} style={{ alignSelf: 'flex-start' }}>Back to the list</button>
          </> : activePin?.kind === 'retailer' && canDispatch ? <>
            <div className="card-head"><h2>{activePin.name}</h2><span className="small muted">{activePin.city}</span></div>
            {selLane ? (
              <div className="row" style={{ gap: 8 }}>
                <div className="stat-mini" style={{ flex: 1 }}><span className="small ink2">Lane</span><b>{selLane.route?.distanceKm} km</b></div>
                <div className="stat-mini" style={{ flex: 1 }}><span className="small ink2">Typical trip</span><b>{duration(selLane.avgDeliveryMinutes)}</b></div>
                <div className="stat-mini" style={{ flex: 1 }}><span className="small ink2">On time</span><b>{selLane.onTimeRate == null ? '—' : `${Math.round(selLane.onTimeRate * 100)}%`}</b></div>
              </div>
            ) : <div className="small muted">No deliveries to this retailer yet.</div>}
            <h3>Delivery history</h3>
            {!histQ.data ? <Loading rows={3} /> : histQ.data.length === 0 ? <div className="small muted">None yet</div> : histQ.data.map((d) => (
              <div key={d._id} className="list-row">
                <div style={{ flex: 1 }}>
                  <div className="strong small"><span className="mono">{d.number}</span> · {d.saleNumber}</div>
                  <div className="small muted">{d.driver?.name || 'No crew yet'}{d.deliveredAt ? ` · ${day(d.deliveredAt)} · ${duration(d.deliveryMinutes)}${d.onTime ? '' : ' · late'}` : d.eta ? ` · ETA ${etaText(d.eta)}` : ''}</div>
                </div>
                <DispatchBadge d={d} />
              </div>
            ))}
            <button type="button" className="btn sm ghost" onClick={() => setSel(null)} style={{ alignSelf: 'flex-start' }}>Back to the list</button>
          </> : <>
            {canDispatch && <>
              <h2>On the road</h2>
              {onRoad.length === 0 ? <div className="small muted">No trucks out right now.</div> : onRoad.map((d) => (
                <button key={d._id} type="button" className="list-row map-row" onClick={() => pickTruck(d)}>
                  <span className="mono" aria-hidden="true">▶</span>
                  <span style={{ flex: 1 }} className="small"><span className="strong">{d.retailerName}</span><br /><span className="muted">{d.driver?.name} · {d.vehicle?.plate}</span></span>
                  <span className="small muted tabular" style={{ textAlign: 'right' }}>{Math.round(liveProgress(d, now) * 100)}%<br />ETA {etaText(d.eta)}</span>
                </button>
              ))}
              {waiting.length > 0 && <p className="small muted" style={{ margin: 0 }}>{waiting.length} more at the warehouse waiting to be packed or loaded.</p>}
            </>}
            <h2>Branches</h2>
            <div>{branches.map((p) => <PinRow key={p.id} p={p} sel={sel} onSel={pick} />)}</div>
            {can('retailer:read') && <>
              <h2>Retailers</h2>
              <div>{retailers.map((p) => <PinRow key={p.id} p={p} sel={sel} onSel={pick} lane={laneBy[String(p.id)]} />)}</div>
            </>}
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

function TruckChip({ x, y, d }) {
  const w = 200;
  const left = Math.min(Math.max(8, x - w / 2), MAP.width - w - 8);
  const top = y - 56 < 4 ? y + 18 : y - 56;
  return (
    <g className="map-chip" transform={`translate(${left} ${top})`} pointerEvents="none">
      <rect width={w} height="38" rx="19" />
      <circle cx="18" cy="19" r="5" className="live" />
      <text x="32" y="16" className="t">{`${d.driver?.name || 'Driver'} · ${d.vehicle?.plate || ''}`}</text>
      <text x="32" y="30" className="s">{`ETA ${etaText(d.eta)}`}</text>
    </g>
  );
}

function PinRow({ p, sel, onSel, lane }) {
  return (
    <button type="button" className={`list-row map-row${p.id === sel ? ' on' : ''}`} aria-pressed={p.id === sel} onClick={() => onSel(p.id === sel ? null : p.id)}>
      <i className={`lg ${p.kind === 'warehouse' ? 'wh' : p.kind === 'shop' ? 'shop' : 'ret'}`} aria-hidden="true" />
      <span style={{ flex: 1 }} className="strong small">{p.name}</span>
      <span className="small muted">{p.city}{lane ? ` · ${lane.delivered} delivered` : ''}</span>
    </button>
  );
}
