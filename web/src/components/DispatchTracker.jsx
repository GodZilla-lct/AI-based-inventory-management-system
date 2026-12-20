import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { DeliveryFacts } from './dispatchUi';
import { dt } from '../format';

// Three.js (about 140 kB gzipped) is downloaded only when a tracker comes near the screen, so pages
// with a tracker further down, and every other page, stay light.
const DispatchTruck3D = lazy(() => import('./DispatchTruck3D'));

function useNearScreen(margin = '200px') {
  const ref = useRef(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near || !ref.current) return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near, margin]);
  return [ref, near];
}

const STEPS = [['confirmed', 'Order placed'], ['packed', 'Packed'], ['dispatched', 'On route'], ['delivered', 'Delivered']];
const CAPTION = {
  confirmed: (n, to) => `${n} pallets for ${to} staged at the dock`,
  packed: (n) => `${n} pallets loaded on the truck`,
  dispatched: (n, to, d) => (d?.driver?.name ? `On route to ${to} with ${d.driver.name}` : `On route to ${to}`),
  delivered: (n, to) => `${n} pallets delivered to ${to}`,
  returned: () => 'Order returned to the warehouse',
};

/** One pallet for every three pieces, between 6 and 16, so the trailer reads at a glance. */
export const palletCount = (items) => Math.min(16, Math.max(6, Math.ceil((items || 0) / 3)));

const STAMP = { confirmed: 'createdAt', packed: 'packedAt', dispatched: 'dispatchedAt', delivered: 'deliveredAt' };

/**
 * Order tracking: the 3D truck "load twin" with a stage tag, and a four-node timeline under it.
 * With a dispatch record it follows that record (status, step times, driver, ETA); without one, the order's status.
 */
export default function DispatchTracker({ status: orderStatus, dispatch, items = 18, to = 'the retailer', height = 220, showPhone = true }) {
  const status = dispatch?.status || orderStatus;
  const [spot, near] = useNearScreen();
  if (!CAPTION[status]) return null;
  const n = palletCount(dispatch?.itemCount ?? items);
  const step = STEPS.findIndex(([s]) => s === status);
  const caption = CAPTION[status](n, to, dispatch);
  const when = (s) => {
    const at = dispatch && (s === 'confirmed' ? dispatch.history?.[0]?.at : dispatch[STAMP[s]]);
    if (at) return dt(at);
    if (s === 'delivered' && dispatch?.eta && status === 'dispatched') return `ETA ${dt(dispatch.eta)}`;
    return null;
  };
  return (
    <div className="tracker">
      {near ? (
        <Suspense fallback={<div className="truck3d" style={{ height }} />}>
          <DispatchTruck3D status={status} count={n} to={to} height={height} label={`Delivery truck: ${caption}`} />
        </Suspense>
      ) : <div ref={spot} className="truck3d" style={{ height }} role="img" aria-label={`Delivery truck: ${caption}`} />}
      {status === 'returned' ? <div className="small ink2"><span className="mono" aria-hidden="true">↺</span> {caption}</div> : (
        <ol className="tl" aria-label="Order progress">
          {STEPS.map(([s, l], i) => <li key={s} className={`${i <= step ? 'done' : ''}${i === step ? ' now' : ''}`} aria-current={i === step ? 'step' : undefined}><i className="dot" aria-hidden="true" /><span>{l}</span>{when(s) && <span className="small muted tabular">{when(s)}</span>}</li>)}
        </ol>
      )}
      {dispatch && status !== 'returned' && <DeliveryFacts d={dispatch} showPhone={showPhone} />}
    </div>
  );
}
