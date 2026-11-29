// Reservoir status from the Royal Irrigation Department public API (via /api/dams),
// located by matching dam names against OpenStreetMap. Nothing here is estimated or simulated.
import { thaiDamLocations, type OsmDam } from './overpass';

export interface DamStatus {
  id: string;
  name: string;
  group: string;
  owner: string;
  capacity: number | null; // million m³ (ล้าน ลบ.ม.)
  normalStorage: number | null; // million m³
  volume: number | null; // million m³ — current storage
  percent: number | null; // % as reported by RID
  inflow: number | null; // million m³/day as reported
  outflow: number | null; // million m³/day as reported
  lat: number | null;
  lon: number | null;
  locationSource: string | null;
  raw: any;
}

export interface DamsResult {
  dams: DamStatus[];
  reportDate: string | null;
  fetchedAt: string;
  source: string;
  locationsNote: string;
}

const num = (v: any): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/เขื่อน|อ่างเก็บน้ำ|อ่างฯ|ฯ|dam|reservoir|\(.*?\)/g, '')
    .replace(/[\s.\-_]/g, '');

function locate(name: string, osm: OsmDam[]): OsmDam | null {
  const k = norm(name);
  if (k.length < 3) return null;
  let best: OsmDam | null = null;
  for (const d of osm) {
    for (const cand of [d.nameTh, d.name, d.nameEn]) {
      if (!cand) continue;
      const c = norm(cand);
      if (c === k) return d;
      if (!best && c.length >= 3 && (c.includes(k) || k.includes(c))) best = d;
    }
  }
  return best;
}

/** Percentage of capacity. Uses RID's own figure when present; otherwise current ÷ maximum × 100. */
export function storagePct(d: DamStatus): number | null {
  if (d.percent != null) return d.percent;
  if (d.volume != null && d.capacity) return (d.volume / d.capacity) * 100;
  return null;
}

/** RID reports flows per day in million m³; 1 million m³/day ≈ 11.574 m³/s. */
export const mcmPerDayToM3s = (v: number) => (v * 1e6) / 86400;


/**
 * Built-in dam-site coordinates (approximate, ~1–3 km) for the 35 large reservoirs RID reports,
 * keyed by RID dam id — so pins show instantly even when OpenStreetMap/Overpass is slow or blocked.
 */
const BUILTIN: Record<string, [number, number]> = {
  '100104': [18.938, 99.130], '100105': [18.524, 99.633], '100106': [18.638, 99.588], '100107': [17.302, 100.461],
  '100108': [17.735, 99.365], '200101': [17.243, 98.972], '200102': [17.762, 100.562], '200103': [19.165, 99.040],
  '100201': [17.392, 102.882], '100202': [17.300, 103.750], '100206': [16.596, 103.441], '100207': [14.860, 101.570],
  '100208': [14.596, 101.854], '100209': [14.425, 102.130], '100210': [14.600, 102.240], '100211': [14.300, 102.703],
  '200203': [16.966, 103.977], '200204': [16.537, 101.650], '200205': [16.775, 102.618], '200212': [15.205, 105.428],
  '100301': [14.836, 101.083], '100302': [15.540, 99.440], '100303': [14.860, 99.640], '200401': [14.410, 99.130],
  '200402': [14.797, 98.597], '100501': [14.317, 101.320], '100502': [13.418, 101.597], '100503': [13.180, 100.990],
  '100504': [12.850, 101.270], '100505': [12.980, 101.680], '100514': [14.050, 101.910], '100602': [12.430, 99.780],
  '200601': [12.917, 99.627], '200603': [8.975, 98.811], '200604': [6.157, 101.273],
};

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export async function loadDams(): Promise<DamsResult> {
  const r = await fetch('/api/dams');
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('json')) throw new Error('The /api/dams proxy is only available on the deployed site (Vercel).');
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);

  const groups: any[] = Array.isArray(j.data?.data) ? j.data.data : [];
  const needOsm = groups.some((g) => (Array.isArray(g.dam) ? g.dam : []).some((d: any) => !BUILTIN[String(d.id)]));
  let osm: OsmDam[] = [];
  let locationsNote = 'Built-in dam-site coordinates (approximate)';
  if (needOsm) {
    try {
      // never let a slow Overpass server hold the whole dam list
      const o = await withTimeout(thaiDamLocations(), 8000);
      osm = o.dams;
      locationsNote += ` + OpenStreetMap name match · ${o.fetchedAt.slice(0, 10)}`;
    } catch (e: any) {
      locationsNote += ` · OpenStreetMap unavailable (${e.message})`;
    }
  }

  const dams: DamStatus[] = [];
  for (const g of groups) {
    const gName = g.region ?? g.name ?? g.title ?? g.group ?? '';
    for (const d of Array.isArray(g.dam) ? g.dam : []) {
      const name = String(d.name ?? '');
      const b = BUILTIN[String(d.id)];
      const loc = b ? { lat: b[0], lon: b[1], osmId: '', nameTh: '', name: 'built-in' } : locate(name, osm);
      dams.push({
        id: String(d.id ?? name),
        name,
        group: String(gName || ''),
        owner: String(d.owner ?? ''),
        capacity: num(d.capacity),
        normalStorage: num(d.storage),
        volume: num(d.volume),
        percent: num(d.percent_storage),
        inflow: num(d.inflow),
        outflow: num(d.outflow),
        lat: loc?.lat ?? null,
        lon: loc?.lon ?? null,
        locationSource: b ? 'Built-in (approximate)' : loc ? `OSM ${loc.osmId} (${loc.nameTh || loc.name})` : null,
        raw: d,
      });
    }
  }
  if (!dams.length) throw new Error('RID response contained no dam records');
  return { dams, reportDate: j.data?.date ?? null, fetchedAt: j.fetchedAt, source: j.source, locationsNote };
}
