import { useCallback } from 'react';

const FABRICS = ['var(--fab-1)', 'var(--fab-3)', 'var(--fab-2)', 'var(--fab-5)', 'var(--fab-4)', 'var(--fab-6)'];
// A fixed, hand-shuffled order so neighbouring folds rarely share a colour.
const ORDER = [0, 2, 1, 4, 3, 5, 1, 0, 4, 2, 5, 3, 2];
// Folded clothes never line up exactly: a small, repeatable sideways offset per fold.
const NUDGE = [0, 2, -1, 3, -2, 1, -3, 2, 0, -1, 3, -2];

/**
 * Stock on hand as a shelf of folded garments in 3D: one stack per location,
 * stack height in proportion to units. Folds drop in one by one on load and
 * the shelf turns a little with the pointer so the depth reads.
 */
export default function Shelf({ stacks, maxFolds = 12, big = false, label, showLegend = true }) {
  const top = Math.max(1, ...stacks.map((s) => s.units));
  const onPointerMove = useCallback((e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    e.currentTarget.style.setProperty('--sry', `${(-26 + x * 20).toFixed(1)}deg`);
    e.currentTarget.style.setProperty('--srx', `${(-16 - y * 10).toFixed(1)}deg`);
  }, []);
  const onPointerLeave = useCallback((e) => {
    e.currentTarget.style.removeProperty('--sry');
    e.currentTarget.style.removeProperty('--srx');
  }, []);

  return (
    <figure className={`shelf${big ? ' big' : ''}`} style={{ margin: 0 }} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
      <div className="shelf-scene" role="img" aria-label={label || stacks.map((s) => `${s.label}: ${s.units} units`).join(', ')}>
        <div className="shelf-board" />
        {stacks.map((s, si) => {
          const n = s.units > 0 ? Math.max(1, Math.round((s.units / top) * maxFolds)) : 0;
          return (
            <div className="stack" key={s.key || s.label} title={`${s.label}: ${s.units.toLocaleString()} units`}>
              {Array.from({ length: n }, (_, i) => (
                <div className="fold" key={i} style={{ '--i': i, '--s': si, '--c': FABRICS[ORDER[(i + si * 4) % ORDER.length]], '--dx': `${NUDGE[(i + si * 5) % NUDGE.length]}px` }}>
                  <i className="t" /><i className="s" /><i className="f" />
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {showLegend && (
        <figcaption className="shelf-legend">
          {stacks.map((s) => <div key={s.key || s.label}><b>{s.units.toLocaleString()}</b><span>{s.label}{s.sub ? ` · ${s.sub}` : ''}</span></div>)}
        </figcaption>
      )}
    </figure>
  );
}
