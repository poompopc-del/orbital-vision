import { useEffect, useState } from 'react';

/**
 * Short "system start" screen shown once per browser session (or always with ?intro=1,
 * handy for recording demos). Click anywhere to skip.
 */
const STEPS = ['ESTABLISHING UPLINK', 'LOADING ORBITAL ELEMENTS', 'SYNCING IMAGERY ARCHIVES', 'SYSTEM READY'];

export default function BootIntro() {
  const [show, setShow] = useState(() => {
    try {
      if (new URLSearchParams(window.location.search).get('intro') === '1') return true;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
      return !sessionStorage.getItem('ov-intro');
    } catch {
      return false;
    }
  });
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!show) return;
    try { sessionStorage.setItem('ov-intro', '1'); } catch { /* private mode */ }
    const timers = [
      ...STEPS.map((_, i) => setTimeout(() => setStep(i), 200 + i * 520)),
      setTimeout(() => setLeaving(true), 2500),
      setTimeout(() => setShow(false), 3200),
    ];
    return () => timers.forEach(clearTimeout);
  }, [show]);

  if (!show) return null;
  return (
    <div className={'ov-boot' + (leaving ? ' is-leaving' : '')} onClick={() => { setLeaving(true); setTimeout(() => setShow(false), 500); }}>
      <div className="ov-boot__grid" />
      <div className="ov-boot__core">
        <div className="ov-boot__emblem">
          <svg viewBox="0 0 200 200" className="ov-boot__rings">
            <circle cx="100" cy="100" r="92" className="r1" />
            <circle cx="100" cy="100" r="80" className="r2" />
            <circle cx="100" cy="100" r="98" className="r3" />
          </svg>
          <img src="/isr-logo.png" alt="" />
        </div>
        <div className="ov-boot__title">
          <span>RIGEL</span>
        </div>
        <div className="ov-boot__sub">RECONNAISSANCE IMAGERY GROUND-CHANGE EVALUATION LAYER</div>
        <div className="ov-boot__sub">ISR DIVISION · กองลาดตระเวนและเฝ้าตรวจทางอวกาศ</div>
        <div className="ov-boot__bar"><i style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
        <div className="ov-boot__status">
          <span className={step === STEPS.length - 1 ? 'ok' : ''}>{STEPS[step]}</span>
          <span>{String(Math.round(((step + 1) / STEPS.length) * 100)).padStart(3, '0')}%</span>
        </div>
      </div>
    </div>
  );
}
