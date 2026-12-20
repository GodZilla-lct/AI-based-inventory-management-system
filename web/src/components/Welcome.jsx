import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Logo } from './icons';
import Shelf from './Shelf';

// Shown once, right after a successful sign-in. Login sets the flag; this clears it.
export const WELCOME_FLAG = 'ss-welcome';
const HOLD = 3000; // time on screen before it fades
const FADE = 450;

const greet = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
const ART = [{ label: 'a', units: 6 }, { label: "b", units: 9 }, { label: "c", units: 4 }];

export default function Welcome() {
  const { user } = useAuth();
  const [phase, setPhase] = useState(() => (sessionStorage.getItem(WELCOME_FLAG) ? 'in' : 'done'));

  useEffect(() => {
    if (phase === 'done') return undefined;
    sessionStorage.removeItem(WELCOME_FLAG);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t1 = setTimeout(() => setPhase('out'), reduce ? 700 : HOLD);
    const skip = () => setPhase('out');
    window.addEventListener('keydown', skip);
    return () => { clearTimeout(t1); window.removeEventListener('keydown', skip); };
  }, [phase === 'done']); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase !== 'out') return undefined;
    const t = setTimeout(() => setPhase('done'), FADE);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === 'done' || !user) return null;
  const first = (user.name || '').split(/\s+/)[0];
  const where = user.retailerName || (user.locations?.length ? user.locations.map((l) => l.name).join(', ') : 'All locations');

  return (
    <div className={`welcome ${phase}`} role="status" aria-live="polite" onClick={() => setPhase('out')}>
      <div className="welcome-inner">
        <span className="welcome-logo"><Logo size={36} /></span>
        <div className="welcome-shelf"><Shelf stacks={ART} maxFolds={9} showLegend={false} label="Folded stock on a shelf" /></div>
        <p className="welcome-greet">{greet()},</p>
        <h1 className="welcome-name">{first}</h1>
        <p className="welcome-role">{user.roleName} <span aria-hidden="true">·</span> {where}</p>
        <div className="welcome-bar" aria-hidden="true"><div /></div>
        <p className="welcome-skip">Click or press any key to skip</p>
      </div>
    </div>
  );
}
