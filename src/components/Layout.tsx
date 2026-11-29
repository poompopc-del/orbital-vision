import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { NavLink, Outlet } from 'react-router-dom';
import { useOrbit } from '../store';
import { useLang } from '../i18n';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { Badge, Button, Input, cx } from './ui';

const NAV = [
  { to: '/', label: 'Home', icon: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z' },
  { to: '/track', label: 'Track satellites', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zm-9 9h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18' },
  { to: '/imagery', label: 'Satellite imagery', icon: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5' },
  { to: '/disaster', label: 'Disasters', icon: 'M12 3l10 17H2L12 3zm0 6v5m0 3v.5' },
  { to: '/request', label: 'Order imagery', icon: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4' },
  { to: '/data', label: 'Data & settings', icon: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3' },
];

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

function UtcClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="font-mono text-[11px] tabular-nums text-slate-400">{now.toISOString().replace('T', ' ').slice(0, 19)} UTC</span>;
}

function AuthControl() {
  const [email, setEmail] = useState('');
  const [user, setUser] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user.email ?? null));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setUser(s?.user.email ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  if (!supabaseConfigured) return <Badge tone="warn" title={t('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable accounts')}>{t('Local storage')}</Badge>;
  if (user)
    return (
      <div className="flex items-center gap-2">
        <Badge tone="ok">{user}</Badge>
        <Button onClick={() => supabase!.auth.signOut()}>{t('Sign out')}</Button>
      </div>
    );
  return (
    <div className="relative">
      <Button onClick={() => setOpen(!open)}>{t('Sign in')}</Button>
      {open && (
        <div className="absolute right-0 top-10 z-50 w-72 space-y-2 rounded-xl border border-white/10 bg-navy-850/95 p-3.5 shadow-panel backdrop-blur">
          <div className="label">{t('Email magic link')}</div>
          <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <Button
            variant="primary"
            className="w-full"
            onClick={async () => {
              const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
              setMsg(error ? error.message : t('Check your inbox for the sign-in link.'));
            }}
          >{t('Send link')} </Button>
          {msg && <p className="text-[11px] text-muted">{msg}</p>}
        </div>
      )}
    </div>
  );
}

function LangToggle() {
  const { lang, setLang } = useLang();
  return (
    <div className="flex overflow-hidden rounded-md border border-white/10 bg-white/[0.03] text-[10.5px] font-semibold">
      {(['th', 'en'] as const).map((l) => (
        <button key={l} onClick={() => setLang(l)} className={cx('px-2.5 py-1 uppercase transition', lang === l ? 'bg-cyan-400/20 text-cyan-200' : 'text-muted hover:text-white')}>
          {l}
        </button>
      ))}
    </div>
  );
}

export default function Layout() {
  const { status, sats, fetchedAt } = useOrbit();
  return (
    <div className="flex h-full flex-col bg-ink-900 md:flex-row">
      <nav className="order-2 flex shrink-0 overflow-x-auto border-t border-white/[0.06] bg-ink-950/95 md:order-1 md:w-[84px] md:flex-col md:gap-1 md:overflow-visible md:border-r md:border-t-0 md:px-2 md:pb-3">
        <div className="hidden h-14 items-center justify-center md:mb-1 md:flex">
          <svg viewBox="0 0 32 32" className="h-8 w-8 drop-shadow-[0_0_10px_rgba(56,189,248,0.45)]">
            <defs>
              <radialGradient id="ovPlanet" cx="35%" cy="35%" r="70%">
                <stop offset="0%" stopColor="#7dd3fc" />
                <stop offset="100%" stopColor="#0369a1" />
              </radialGradient>
            </defs>
            <circle cx="16" cy="16" r="6.5" fill="url(#ovPlanet)" />
            <ellipse cx="16" cy="16" rx="14" ry="5" fill="none" stroke="#f5b83d" strokeWidth="1.4" transform="rotate(-25 16 16)" />
          </svg>
        </div>
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            title={t(n.label)}
            className={({ isActive }) =>
              cx(
                'group relative flex min-w-[72px] flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-muted transition duration-150 hover:bg-white/[0.05] hover:text-white md:min-h-[62px] md:min-w-0',
                isActive && 'bg-cyan-400/10 text-cyan-300 ring-1 ring-inset ring-cyan-400/25 md:before:absolute md:before:-left-2 md:before:top-1/2 md:before:h-7 md:before:w-[3px] md:before:-translate-y-1/2 md:before:rounded-r-full md:before:bg-cyan-400 md:before:shadow-[0_0_10px_rgba(56,189,248,0.8)]',
              )
            }
          >
            <Icon d={n.icon} />
            <span className="text-center text-[10.5px] font-medium leading-tight">{t(n.label)}</span>
          </NavLink>
        ))}
      </nav>
      <div className="order-1 flex min-h-0 min-w-0 flex-1 flex-col md:order-2">
        <header className="relative flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] bg-ink-950/70 px-5 backdrop-blur-md">
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent" />
          <div className="flex items-center gap-3">
            <span className="text-[15px] font-bold tracking-[0.18em] text-white">
              ORBITAL <span className="bg-gradient-to-r from-cyan-300 to-cyan-500 bg-clip-text text-transparent">VISION</span>
            </span>
            <span className="hidden h-4 w-px bg-white/10 lg:inline-block" />
            <span className="hidden text-[12px] text-muted lg:inline">{t('Multi-provider satellite imagery & tasking')}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline">
              {status === 'ready' ? (
                <Badge tone="cyan" title={`Orbital elements fetched ${fetchedAt?.toISOString()}`}>
                  {sats.length} {t('satellites')} · SGP4
                </Badge>
              ) : status === 'loading' ? (
                <Badge tone="info">{t('Loading orbits…')}</Badge>
              ) : status === 'error' ? (
                <Badge tone="bad">{t('Orbital data unavailable')}</Badge>
              ) : null}
            </span>
            <span className="hidden md:inline">
              <UtcClock />
            </span>
            <LangToggle />
            <AuthControl />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
