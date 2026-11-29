/** @type {import('tailwindcss').Config} */
// Design tokens — "mission control" palette: deep navy surfaces, sky-blue accent, amber selection.
// The token NAMES are kept from the first theme (ink / navy / cyan …) so every page picks up
// the new look without touching its class names:
//   ink   = app background layers      navy = panels / elevated panels
//   cyan  = accent (sky blue)       sel  = selection (amber)
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#070b12', 900: '#0b111a', 850: '#0e1520', 800: '#121a26' },
        navy: { 900: '#111925', 850: '#15202d', 800: '#1a2533', 700: '#223044' },
        line: '#253244',
        cyan: { 300: '#7dd3fc', 400: '#38bdf8', 500: '#0ea5e9' },
        sel: { 300: '#fcd34d', 400: '#f5b83d', 500: '#d99a1e' },
        volt: { 400: '#a5b4fc', 500: '#818cf8' },
        muted: '#8b98a9',
        warn: '#f5b83d',
        bad: '#f87171',
        ok: '#34d399',
        slate: {
          100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#a3b0c2', 500: '#8b98a9',
          600: '#64748b', 700: '#475569', 800: '#1e293b', 900: '#111925',
        },
      },
      fontFamily: {
        sans: ['Inter', '"Noto Sans Thai"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Noto Sans Thai"', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '6px',
        md: '8px',
        lg: '10px',
        xl: '14px',
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(56,189,248,0.55), 0 0 14px rgba(56,189,248,0.22)',
        panel: 'inset 0 1px 0 rgba(255,255,255,0.04), 0 10px 28px rgba(0,0,0,0.35)',
      },
    },
  },
  plugins: [],
};
