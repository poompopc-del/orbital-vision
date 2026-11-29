import { useState, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Panel({
  title, right, children, className, bodyClass, collapsible, storeKey, defaultOpen = true,
}: {
  title?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
  /** header becomes a toggle that folds the body away */
  collapsible?: boolean;
  /** remember open/closed in this browser under this key */
  storeKey?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpenS] = useState<boolean>(() => {
    if (!collapsible || !storeKey) return defaultOpen;
    try {
      const v = localStorage.getItem(`ov.panel.${storeKey}`);
      return v == null ? defaultOpen : v === '1';
    } catch {
      return defaultOpen;
    }
  });
  const setOpen = (v: boolean) => {
    setOpenS(v);
    if (storeKey) {
      try {
        localStorage.setItem(`ov.panel.${storeKey}`, v ? '1' : '0');
      } catch {
        /* storage unavailable */
      }
    }
  };
  const shown = !collapsible || open;
  return (
    <section className={cx('rounded-xl border border-white/[0.07] bg-gradient-to-b from-navy-850/95 to-navy-900/95 shadow-panel backdrop-blur', className)}>
      {title != null && (
        <header className={cx('flex items-center justify-between gap-2 px-3.5 py-2.5', shown && 'border-b border-white/[0.06]')}>
          {collapsible ? (
            <button type="button" onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" aria-expanded={open}>
              <span className={cx('inline-block text-[10px] text-muted transition-transform', open && 'rotate-90')}>▶</span>
              <h2 className="label truncate">{title}</h2>
            </button>
          ) : (
            <h2 className="label">{title}</h2>
          )}
          {shown && right}
        </header>
      )}
      {shown && <div className={cx('p-3.5', bodyClass)}>{children}</div>}
    </section>
  );
}

type Tone = 'idle' | 'info' | 'ok' | 'warn' | 'bad' | 'cyan';
const toneCls: Record<Tone, string> = {
  idle: 'border-white/10 bg-white/[0.04] text-slate-300',
  info: 'border-volt-400/30 bg-volt-400/10 text-volt-400',
  ok: 'border-ok/30 bg-ok/10 text-ok',
  warn: 'border-warn/30 bg-warn/10 text-warn',
  bad: 'border-bad/30 bg-bad/10 text-bad',
  cyan: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300',
};
export function Badge({ tone = 'idle', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-[2px] text-[10.5px] font-semibold tracking-wide', toneCls[tone])}>
      {children}
    </span>
  );
}

export function Button({ variant = 'ghost', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'active' }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40',
        variant === 'primary' && 'bg-gradient-to-b from-cyan-400 to-cyan-500 text-ink-950 shadow-[0_6px_18px_-6px_rgba(56,189,248,0.6)] hover:from-cyan-300 hover:to-cyan-400',
        variant === 'ghost' && 'border border-white/10 bg-white/[0.04] text-slate-200 hover:border-cyan-400/40 hover:bg-white/[0.07] hover:text-white',
        variant === 'active' && 'border border-cyan-400/50 bg-cyan-400/15 text-cyan-300 shadow-glow',
        variant === 'danger' && 'border border-bad/40 bg-bad/5 text-bad hover:bg-bad/15',
        className,
      )}
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

export function Input(p: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx('w-full rounded-md border border-white/10 bg-ink-950/70 px-2.5 py-1.5 text-sm text-white placeholder:text-muted focus:border-cyan-400/60 focus:outline-none focus:ring-2 focus:ring-cyan-400/20', p.className)} />;
}

export function Select(p: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx('w-full rounded-md border border-white/10 bg-ink-950/70 px-2.5 py-1.5 text-sm text-white focus:border-cyan-400/60 focus:outline-none focus:ring-2 focus:ring-cyan-400/20', p.className)} />;
}

export function KV({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(110px,40%)_1fr] gap-2 border-b border-white/5 py-1 text-xs last:border-0">
      <dt className="text-muted">{k}</dt>
      <dd className={cx('text-slate-100', mono && 'font-mono text-[11px]')}>{v ?? <span className="text-muted">—</span>}</dd>
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'bad'; children: ReactNode }) {
  return (
    <div
      className={cx(
        'rounded-lg border px-3 py-2 text-xs leading-relaxed',
        tone === 'info' && 'border-volt-400/30 bg-volt-500/5 text-slate-300',
        tone === 'warn' && 'border-warn/30 bg-warn/5 text-warn',
        tone === 'bad' && 'border-bad/30 bg-bad/5 text-bad',
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({ code, title, sub, right }: { code: string; title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/25 bg-cyan-400/10 px-2 py-[2px] text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
          {code}
        </div>
        <h1 className="mt-1.5 text-xl font-bold tracking-tight text-white">{title}</h1>
        {sub && <p className="mt-1 max-w-3xl text-[13px] text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Spinner() {
  return <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />;
}
