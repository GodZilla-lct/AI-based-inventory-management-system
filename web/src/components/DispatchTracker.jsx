import { lazy, Suspense } from 'react';

// Three.js is loaded only when a tracker is on screen, so other pages stay light.
const DispatchTruck3D = lazy(() => import('./DispatchTruck3D'));

const STEPS = [['confirmed', 'Order placed'], ['packed', 'Packed'], ['dispatched', 'On route'], ['delivered', 'Delivered']];
const CAPTION = {
  confirmed: (n, to) => `${n} pallets for ${to} staged at the dock`,
  packed: (n) => `${n} pallets loaded on the truck`,
  dispatched: (n, to) => `On route to ${to}`,
  delivered: (n, to) => `${n} pallets delivered to ${to}`,
  returned: () => 'Order returned to the warehouse',
};

/** One pallet for every three pieces, between 6 and 16, so the trailer reads at a glance. */
export const palletCount = (items) => Math.min(16, Math.max(6, Math.ceil((items || 0) / 3)));

/** Order tracking: the 3D truck "load twin" with a stage tag, and a four-node timeline under it. */
export default function DispatchTracker({ status, items = 18, to = 'the retailer', height = 220 }) {
  if (!CAPTION[status]) return null;
  const n = palletCount(items);
  const step = STEPS.findIndex(([s]) => s === status);
  const caption = CAPTION[status](n, to);
  return (
    <div className="tracker">
      <Suspense fallback={<div className="truck3d" style={{ height }} />}>
        <DispatchTruck3D status={status} count={n} to={to} height={height} label={`Delivery truck: ${caption}`} />
      </Suspense>
      {status === 'returned' ? <div className="small ink2"><span className="mono" aria-hidden="true">↺</span> {caption}</div> : (
        <ol className="tl" aria-label="Order progress">
          {STEPS.map(([s, l], i) => <li key={s} className={`${i <= step ? 'done' : ''}${i === step ? ' now' : ''}`} aria-current={i === step ? 'step' : undefined}><i className="dot" aria-hidden="true" /><span>{l}</span></li>)}
        </ol>
      )}
    </div>
  );
}
