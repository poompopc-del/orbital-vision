// Download satellite images — a simpler take on the Copernicus Browser:
// ① area → ② satellite and dates → ③ pick scenes (AOI-cropped previews) → ④ picture style → ⑤ file type → download.
// Everything comes from the original bands on Microsoft Planetary Computer; several scenes are bundled into one ZIP.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLang } from '../i18n';
import GlobeHost from '../components/GlobeHost';
import AoiPicker from '../components/AoiPicker';
import { Badge, Button, Notice, Spinner, cx } from '../components/ui';
import { Cesium, CYAN, flyToBbox, getLabelsLayer, showAoi } from '../lib/cesium';
import { searchArchive, type ImageryItem, type StacCollectionId } from '../lib/stac';
import { useWorkspace } from '../store';
import { isoDay } from '../lib/format';
import { areaKm2 } from '../lib/geo';
import { pcProvider } from '../components/gis/sceneLayer';
import {
  COMPOSITES, DEFAULT_STRETCH, INDICES, PC_DATA, compositeAvailability, compositeTileUrl, indexExpression, indexTileUrl, sarDbExpression, type SensorKind,
} from '../lib/spectral';
import { bboxOf, bboxPolygonOf, encodeGeoTiff, ORIGINAL_ASSETS, renderScene, safeName, saveBlob, signedAssetUrl } from '../lib/export';
import { makeZip } from '../lib/zipWrite';
import { logAudit } from '../lib/repo';

const useL = () => {
  const lang = useLang((s) => s.lang);
  return (th: string, en: string) => (lang === 'th' ? th : en);
};

const TH_MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const EN_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function niceDate(iso: string, th: boolean) {
  const d = new Date(iso);
  return th ? `${d.getDate()} ${TH_MON[d.getMonth()]} ${d.getFullYear() + 543}` : `${d.getDate()} ${EN_MON[d.getMonth()]} ${d.getFullYear()}`;
}

// ---------------------------------------------------------------- satellites
interface Sat { id: StacCollectionId; th: string; en: string; noteTh: string; noteEn: string; res: number; optical: boolean }
const SATS: Sat[] = [
  { id: 'sentinel-2-l2a', th: 'Sentinel-2', en: 'Sentinel-2', noteTh: 'ภาพสี ละเอียด 10 ม. · ภาพใหม่ทุก 2–5 วัน', noteEn: 'Colour, 10 m · new image every 2–5 days', res: 10, optical: true },
  { id: 'landsat-c2-l2', th: 'Landsat 8/9', en: 'Landsat 8/9', noteTh: 'ภาพสี ละเอียด 30 ม. · ย้อนหลังได้นาน', noteEn: 'Colour, 30 m · long archive', res: 30, optical: true },
  { id: 'sentinel-1-rtc', th: 'Sentinel-1 เรดาร์', en: 'Sentinel-1 radar', noteTh: 'ขาวดำ 10 ม. · มองทะลุเมฆ ถ่ายได้ทั้งกลางวันกลางคืน', noteEn: 'Greyscale, 10 m · sees through cloud, day and night', res: 10, optical: false },
];

const RANGES: { d: number; th: string; en: string }[] = [
  { d: 14, th: '2 สัปดาห์', en: '2 weeks' },
  { d: 30, th: '1 เดือน', en: '1 month' },
  { d: 90, th: '3 เดือน', en: '3 months' },
  { d: 365, th: '1 ปี', en: '1 year' },
];

// ---------------------------------------------------------------- picture styles
interface Style {
  id: string;
  th: string;
  en: string;
  descTh: string;
  descEn: string;
  sensors: SensorKind[];
  tpl: (it: ImageryItem) => string;
  legend?: { colors: string[]; loTh: string; hiTh: string; loEn: string; hiEn: string };
}
const comp = (id: string) => COMPOSITES.find((c) => c.id === id)!;
const idx = (id: string) => INDICES.find((i) => i.id === id)!;
const STYLES: Style[] = [
  { id: 'true', th: 'สีจริง', en: 'True colour', descTh: 'เหมือนตาเห็น ใช้ดูทั่วไปและทำรายงาน', descEn: 'As the eye sees it — for viewing and reports', sensors: ['s2', 'landsat'], tpl: (it) => compositeTileUrl(it, comp('true').rgb, DEFAULT_STRETCH) },
  { id: 'cir', th: 'สีเท็จ (พืชเป็นสีแดง)', en: 'False colour (vegetation red)', descTh: 'พืชสีแดงสด แยกป่า/พืชกับพื้นที่โล่งได้ชัด', descEn: 'Vegetation bright red — forest vs cleared land stands out', sensors: ['s2', 'landsat'], tpl: (it) => compositeTileUrl(it, comp('cir').rgb, { ...DEFAULT_STRETCH, max: 0.45 }) },
  { id: 'agri', th: 'เกษตร / ถางป่า', en: 'Agriculture / clearing', descTh: 'พืชสีเขียวสด ดินโล่งสีชมพู-น้ำตาล เห็นการถางป่าชัด', descEn: 'Vegetation green, bare soil pink-brown — clearing is obvious', sensors: ['s2', 'landsat'], tpl: (it) => compositeTileUrl(it, comp('agri').rgb, { ...DEFAULT_STRETCH, max: 0.45 }) },
  { id: 'flood', th: 'น้ำ / น้ำท่วม', en: 'Water / flood', descTh: 'น้ำเป็นสีดำ-น้ำเงินเข้ม ดินเปียกเข้มกว่าดินแห้ง', descEn: 'Water black / dark blue, wet soil darker than dry', sensors: ['s2', 'landsat'], tpl: (it) => compositeTileUrl(it, comp('flood').rgb, { ...DEFAULT_STRETCH, max: 0.45 }) },
  { id: 'urban', th: 'เมือง / สิ่งปลูกสร้าง', en: 'Urban / built-up', descTh: 'อาคาร ถนน ลานคอนกรีตเด่นออกมาจากพืช', descEn: 'Buildings, roads and concrete stand out from vegetation', sensors: ['s2', 'landsat'], tpl: (it) => compositeTileUrl(it, comp('urban').rgb, { ...DEFAULT_STRETCH, max: 0.45 }) },
  {
    id: 'ndvi', th: 'ดัชนีพืช (NDVI)', en: 'Vegetation index (NDVI)', descTh: 'เขียว = พืชหนาแน่น · เหลือง = พืชเบาบาง · แดง = ดิน น้ำ สิ่งปลูกสร้าง', descEn: 'Green = dense vegetation · yellow = sparse · red = soil, water, built-up', sensors: ['s2', 'landsat'],
    tpl: (it) => indexTileUrl(it, indexExpression(it, idx('ndvi')), idx('ndvi').range, idx('ndvi').colormap),
    legend: { colors: ['#a50026', '#f46d43', '#fee08b', '#a6d96a', '#1a9850'], loTh: 'ไม่มีพืช', hiTh: 'พืชหนาแน่น', loEn: 'no vegetation', hiEn: 'dense vegetation' },
  },
  {
    id: 'ndwi', th: 'ดัชนีน้ำ (MNDWI)', en: 'Water index (MNDWI)', descTh: 'น้ำเงิน = น้ำ/ความชื้นสูง · แดง = ดินแห้ง พืช', descEn: 'Blue = water / wet · red = dry soil, vegetation', sensors: ['s2', 'landsat'],
    tpl: (it) => indexTileUrl(it, indexExpression(it, idx('mndwi')), idx('mndwi').range, idx('mndwi').colormap),
    legend: { colors: ['#b2182b', '#f4a582', '#f7f7f7', '#92c5de', '#2166ac'], loTh: 'แห้ง', hiTh: 'น้ำ', loEn: 'dry', hiEn: 'water' },
  },
  {
    id: 'vv', th: 'เรดาร์ VV', en: 'Radar VV', descTh: 'มืด = ผิวเรียบ เช่น น้ำนิ่ง ลานบิน · สว่าง = อาคาร ป่า พื้นผิวขรุขระ', descEn: 'Dark = smooth (calm water, runways) · bright = buildings, forest, rough ground', sensors: ['s1'],
    tpl: (it) => indexTileUrl(it, sarDbExpression('vv'), [-25, 0], 'greys_r'),
    legend: { colors: ['#000000', '#ffffff'], loTh: '−25 dB', hiTh: '0 dB', loEn: '−25 dB', hiEn: '0 dB' },
  },
  {
    id: 'vh', th: 'เรดาร์ VH', en: 'Radar VH', descTh: 'ไวต่อพืชพรรณ ป่าสว่าง พื้นที่ถางหรือน้ำมืด', descEn: 'Sensitive to vegetation — forest bright, clearings and water dark', sensors: ['s1'],
    tpl: (it) => indexTileUrl(it, sarDbExpression('vh'), [-30, -8], 'greys_r'),
    legend: { colors: ['#000000', '#ffffff'], loTh: '−30 dB', hiTh: '−8 dB', loEn: '−30 dB', hiEn: '−8 dB' },
  },
];
const stylesFor = (k: SensorKind) => STYLES.filter((s) => s.sensors.includes(k));

// ---------------------------------------------------------------- raw bands
const RAW: Record<string, { key: string; th: string; en: string; def?: boolean }[]> = {
  s2: [
    { key: 'B02', th: 'B2 น้ำเงิน', en: 'B2 Blue', def: true },
    { key: 'B03', th: 'B3 เขียว', en: 'B3 Green', def: true },
    { key: 'B04', th: 'B4 แดง', en: 'B4 Red', def: true },
    { key: 'B08', th: 'B8 อินฟราเรดใกล้', en: 'B8 NIR', def: true },
    { key: 'B05', th: 'B5 ขอบแดง', en: 'B5 Red edge' },
    { key: 'B8A', th: 'B8A อินฟราเรดใกล้แคบ', en: 'B8A NIR narrow' },
    { key: 'B11', th: 'B11 SWIR1', en: 'B11 SWIR1' },
    { key: 'B12', th: 'B12 SWIR2', en: 'B12 SWIR2' },
    { key: 'SCL', th: 'SCL จำแนกเมฆ/น้ำ', en: 'SCL scene class' },
  ],
  landsat: [
    { key: 'blue', th: 'น้ำเงิน', en: 'Blue', def: true },
    { key: 'green', th: 'เขียว', en: 'Green', def: true },
    { key: 'red', th: 'แดง', en: 'Red', def: true },
    { key: 'nir08', th: 'อินฟราเรดใกล้', en: 'NIR', def: true },
    { key: 'swir16', th: 'SWIR1', en: 'SWIR1' },
    { key: 'swir22', th: 'SWIR2', en: 'SWIR2' },
  ],
  s1: [
    { key: 'vv', th: 'VV', en: 'VV', def: true },
    { key: 'vh', th: 'VH', en: 'VH', def: true },
  ],
};

type Fmt = 'jpg' | 'png' | 'tif' | 'raw';
const MAX_RAW_PX = 2500;

/** Bounding-box render (one request) of a tile template — used for the AOI-cropped previews. */
function bboxUrl(tpl: string, b: { west: number; south: number; east: number; north: number }, w: number, h: number) {
  return tpl.replace('/item/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.png?', `/item/bbox/${b.west},${b.south},${b.east},${b.north}/${w}x${h}.png?`);
}
const groundKm = (b: { west: number; south: number; east: number; north: number }) => {
  const lat = ((b.north + b.south) / 2) * (Math.PI / 180);
  return { w: (b.east - b.west) * 111.32 * Math.cos(lat), h: (b.north - b.south) * 110.57 };
};

function Card({ n, title, right, children }: { n: number; title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-md border border-line bg-navy-900/90">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-400 text-xs font-bold text-ink-950">{n}</span>
        <span className="text-sm font-semibold text-white">{title}</span>
        <span className="ml-auto">{right}</span>
      </div>
      <div className="p-3">{children}</div>
    </section>
  );
}

const Chip = ({ on, onClick, children, disabled, title }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean; title?: string }) => (
  <button
    type="button"
    title={title}
    disabled={disabled}
    onClick={onClick}
    className={cx('rounded-full border px-3 py-1 text-xs transition', on ? 'border-cyan-400 bg-cyan-400/15 text-cyan-200' : 'border-line text-slate-300 hover:border-slate-400', disabled && 'cursor-not-allowed opacity-40')}
  >
    {children}
  </button>
);

export default function ImageryDownload() {
  const L = useL();
  const th = useLang((s) => s.lang) === 'th';
  const { aoi } = useWorkspace();
  const [viewer, setViewer] = useState<Cesium.Viewer | null>(null);
  const [sat, setSat] = useState<StacCollectionId>('sentinel-2-l2a');
  const [days, setDays] = useState<number | null>(90);
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 90 * 86400e3)));
  const [to, setTo] = useState(isoDay(new Date()));
  const [maxCloud, setMaxCloud] = useState(30);
  const [sort, setSort] = useState<'new' | 'cloud'>('new');
  const [results, setResults] = useState<ImageryItem[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [styleId, setStyleId] = useState('true');
  const [fmt, setFmt] = useState<Fmt>('jpg');
  const [whole, setWhole] = useState(false);
  const [quality, setQuality] = useState<1024 | 2048 | 4096>(2048);
  const [rawBands, setRawBands] = useState<string[]>([]);
  const [rawRes, setRawRes] = useState<1 | 2 | 4>(1);
  const [dl, setDl] = useState('');
  const [dlErr, setDlErr] = useState('');
  const [done, setDone] = useState('');
  const abort = useRef<AbortController | null>(null);
  const layer = useRef<Cesium.ImageryLayer | null>(null);

  const satDef = SATS.find((s) => s.id === sat)!;
  const kind: SensorKind = sat === 'sentinel-2-l2a' ? 's2' : sat === 'landsat-c2-l2' ? 'landsat' : 's1';
  const styles = stylesFor(kind);
  const style = styles.find((s) => s.id === styleId) ?? styles[0];
  const ab = aoi ? bboxOf(aoi.geometry) : null;
  const gk = ab ? groundKm(ab) : null;

  // satellite change → its default style and raw bands
  useEffect(() => {
    setStyleId(stylesFor(kind)[0].id);
    setRawBands(RAW[kind].filter((b) => b.def).map((b) => b.key));
    setResults([]);
    setSel([]);
    setPreview(null);
    setSearched(false);
  }, [kind]);

  const shown = useMemo(() => {
    const r = results.filter((x) => (x.coveragePct ?? 100) >= 50);
    return sort === 'cloud' ? [...r].sort((a, b) => (a.cloudCover ?? 0) - (b.cloudCover ?? 0)) : r;
  }, [results, sort]);

  useEffect(() => {
    if (viewer) showAoi(viewer, aoi?.geometry ?? null);
  }, [viewer, aoi]);

  // footprints of the selected scenes
  useEffect(() => {
    if (!viewer) return;
    viewer.entities.values.filter((e) => String(e.id).startsWith('dl-fp-')).forEach((e) => viewer.entities.remove(e));
    results.filter((r) => sel.includes(r.id)).forEach((r) => {
      const ring = r.geometry.type === 'Polygon' ? r.geometry.coordinates[0] : r.geometry.coordinates[0][0];
      viewer.entities.add({ id: `dl-fp-${r.id}`, polyline: { positions: Cesium.Cartesian3.fromDegreesArray(ring.flatMap((c) => [c[0], c[1]])), width: 1.2, material: CYAN.withAlpha(0.5) } });
    });
  }, [viewer, results, sel]);

  // full-resolution preview of one scene in the chosen style
  useEffect(() => {
    if (!viewer) return;
    if (layer.current) {
      viewer.imageryLayers.remove(layer.current, true);
      layer.current = null;
    }
    const it = results.find((r) => r.id === preview);
    if (!it || !style) return;
    layer.current = viewer.imageryLayers.addImageryProvider(pcProvider(style.tpl(it), it));
    const lab = getLabelsLayer(viewer);
    if (lab) viewer.imageryLayers.raiseToTop(lab);
  }, [viewer, preview, styleId, results]);

  const pickRange = (d: number) => {
    setDays(d);
    setFrom(isoDay(new Date(Date.now() - d * 86400e3)));
    setTo(isoDay(new Date()));
  };

  const search = async () => {
    if (!aoi) return setErr(L('เลือกพื้นที่ก่อนครับ', 'Choose an area first.'));
    setErr('');
    setBusy(true);
    setSel([]);
    setPreview(null);
    try {
      const r = await searchArchive({ aoi: aoi.geometry, collections: [sat], from, to, maxCloud: satDef.optical ? maxCloud : undefined, limit: 100 });
      setResults(r);
      setSearched(true);
      const first = r.find((x) => (x.coveragePct ?? 100) >= 50);
      if (first) setPreview(first.id);
      if (viewer && ab) flyToBbox(viewer, ab.west, ab.south, ab.east, ab.north);
      void logAudit('download.search', { collection: sat, from, to, maxCloud, results: r.length });
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleSel = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  // ---- size estimate for raw bands
  const rawPx = useMemo(() => {
    if (!ab || !gk) return null;
    const b = whole ? null : gk;
    const km = b ?? { w: 110, h: 110 };
    let res = satDef.res * rawRes;
    let W = Math.round((km.w * 1000) / res), H = Math.round((km.h * 1000) / res);
    let capped = false;
    if (Math.max(W, H) > MAX_RAW_PX) {
      const f = Math.max(W, H) / MAX_RAW_PX;
      W = Math.round(W / f); H = Math.round(H / f); res = res * f; capped = true;
    }
    return { W, H, res, capped, mb: (W * H * rawBands.length * (kind === 's1' ? 4 : 2)) / 1e6 };
  }, [ab, gk, whole, rawRes, rawBands, satDef, kind]);

  const fileBase = (it: ImageryItem) => `RIGEL_${it.datetime.slice(0, 10)}_${safeName(satDef.en)}_${fmt === 'raw' ? 'bands' : style.id}_${safeName(whole ? 'fullscene' : aoi?.name ?? 'area')}`;

  async function makeOne(it: ImageryItem, signal: AbortSignal, tag: string): Promise<{ name: string; data: Blob }> {
    if (fmt === 'raw') {
      const b = whole ? bboxOf(bboxPolygonOf(it)) : ab!;
      const px = rawPx!;
      const W = whole ? Math.min(MAX_RAW_PX, px.W) : px.W, H = whole ? Math.min(MAX_RAW_PX, px.H) : px.H;
      const url = `${PC_DATA}/item/bbox/${b.west},${b.south},${b.east},${b.north}/${W}x${H}.tif?collection=${encodeURIComponent(it.collection)}&item=${encodeURIComponent(it.id)}&${rawBands.map((k) => `assets=${k}`).join('&')}`;
      setDl(`${tag} ${L('กำลังดึงข้อมูลแบนด์…', 'fetching bands…')}`);
      const r = await fetch(url, { signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { name: `${fileBase(it)}_${rawBands.join('-')}.tif`, data: await r.blob() };
    }
    const poly = whole || !aoi ? bboxPolygonOf(it) : aoi.geometry;
    const g = await renderScene(it, poly, {
      template: style.tpl(it),
      maxPx: whole ? Math.min(quality, 2048) : quality,
      maxTiles: quality >= 4096 ? 300 : 100,
      signal,
      onProgress: (d, n) => setDl(`${tag} ${L('กำลังประกอบภาพ', 'assembling')} ${Math.round((d / n) * 100)}%`),
    });
    if (fmt === 'tif') return { name: `${fileBase(it)}.tif`, data: encodeGeoTiff(g, { rgb: true }) };
    let c = g.canvas;
    if (fmt === 'jpg') {
      c = document.createElement('canvas');
      c.width = g.canvas.width;
      c.height = g.canvas.height;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0b1222';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(g.canvas, 0, 0);
    }
    const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), fmt === 'jpg' ? 'image/jpeg' : 'image/png', 0.92));
    return { name: `${fileBase(it)}.${fmt}`, data: blob };
  }

  const download = async () => {
    const items = results.filter((r) => sel.includes(r.id));
    if (!items.length) return;
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setDlErr('');
    setDone('');
    const files: { name: string; data: Blob | string }[] = [];
    const failed: string[] = [];
    try {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const tag = items.length > 1 ? `${i + 1}/${items.length} ·` : '';
        try {
          files.push(await makeOne(it, ac.signal, tag));
        } catch (e: any) {
          if (e.name === 'AbortError') throw e;
          failed.push(`${niceDate(it.datetime, th)}: ${e.message}`);
        }
      }
      if (!files.length) throw new Error(failed.join(' · ') || L('ไม่ได้ไฟล์', 'No file produced'));
      if (files.length === 1) saveBlob(files[0].data as Blob, files[0].name);
      else {
        setDl(L('กำลังรวมไฟล์ ZIP…', 'Building ZIP…'));
        files.push({ name: 'README.txt', data: readme(items) });
        saveBlob(await makeZip(files), `RIGEL_${safeName(aoi?.name ?? 'area')}_${items.length}${L('ภาพ', 'images')}.zip`);
      }
      setDone(L(`ดาวน์โหลดแล้ว ${files.filter((f) => f.name !== 'README.txt').length} ภาพ`, `Downloaded ${files.filter((f) => f.name !== 'README.txt').length} image(s)`) + (failed.length ? ` · ${L('ไม่สำเร็จ', 'failed')}: ${failed.join(' · ')}` : ''));
      void logAudit('download.images', { collection: sat, n: files.length, fmt, style: style.id, whole });
    } catch (e: any) {
      if (e.name !== 'AbortError') setDlErr(e.message);
    } finally {
      setDl('');
    }
  };

  const readme = (items: ImageryItem[]) => [
    'RIGEL — ภาพถ่ายดาวเทียม / satellite images',
    `พื้นที่ / area: ${whole ? 'ทั้งภาพ (full scene)' : aoi?.name ?? '-'}`,
    `ดาวเทียม / satellite: ${satDef.en} (${sat})`,
    fmt === 'raw'
      ? `ข้อมูลดิบรายแบนด์ / raw bands: ${rawBands.join(', ')} · GeoTIFF EPSG:4326${kind === 's2' ? ' · Sentinel-2: reflectance = (DN − 1000) / 10000 สำหรับภาพตั้งแต่ 25 ม.ค. 2022' : kind === 's1' ? ' · Sentinel-1 RTC: ค่า γ⁰ เชิงเส้น (dB = 10·log10)' : ' · Landsat C2 L2: reflectance = DN × 0.0000275 − 0.2'}`
      : `รูปแบบภาพ / style: ${style.th} (${style.en}) · ${fmt.toUpperCase()}${fmt === 'tif' ? ' (GeoTIFF EPSG:4326)' : ''}`,
    '',
    ...items.map((it) => `${it.datetime.slice(0, 10)} · ${it.platform} · ${it.cloudCover != null ? `เมฆ ${it.cloudCover.toFixed(0)}% · ` : ''}${it.id}`),
    '',
    'ที่มา / source: Copernicus Sentinel / USGS Landsat via Microsoft Planetary Computer',
  ].join('\r\n');

  const openOriginal = async (it: ImageryItem, key: string) => {
    try {
      window.open(await signedAssetUrl(it.assets[key].href), '_blank', 'noopener');
    } catch (e: any) {
      setDlErr(e.message);
    }
  };

  const tooBig = aoi && areaKm2(aoi.geometry) > 40000;
  const previewItem = results.find((r) => r.id === preview) ?? null;

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <aside className="flex w-full shrink-0 flex-col gap-3 overflow-y-auto border-line bg-ink-900 p-3 scroll-thin lg:w-[460px] lg:border-r">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-cyan-400">{L('ดาวน์โหลดภาพ', 'Download images')}</div>
          <h1 className="text-base font-semibold text-white">{L('ดาวน์โหลดภาพถ่ายดาวเทียม', 'Download satellite images')}</h1>
          <p className="text-[11px] text-muted">{L('เลือกพื้นที่ → วันที่ → ภาพ → รูปแบบ แล้วกดดาวน์โหลด ได้ทั้งภาพสำหรับดู/ทำรายงาน และไฟล์มีพิกัดสำหรับ GIS', 'Area → dates → images → style, then download — pictures for reports or georeferenced files for GIS')}</p>
        </div>

        <Card n={1} title={L('พื้นที่', 'Area')}>
          <AoiPicker viewer={viewer} compact />
          {gk && <p className="mt-1.5 text-[11px] text-muted">{L('ขนาดกรอบ', 'Box size')} ≈ {gk.w.toFixed(1)} × {gk.h.toFixed(1)} {L('กม.', 'km')}</p>}
          {tooBig && <Notice tone="warn">{L('พื้นที่ใหญ่มาก ภาพจะถูกลดความละเอียดลง', 'Very large area — images will be downsampled')}</Notice>}
        </Card>

        <Card n={2} title={L('ดาวเทียมและช่วงวันที่', 'Satellite and dates')}>
          <div className="space-y-2.5">
            <div className="grid gap-1.5">
              {SATS.map((s) => (
                <button key={s.id} type="button" onClick={() => setSat(s.id)} className={cx('flex items-center gap-2 rounded border px-2.5 py-1.5 text-left', sat === s.id ? 'border-cyan-400 bg-cyan-400/10' : 'border-line hover:border-slate-500')}>
                  <span className={cx('h-3 w-3 shrink-0 rounded-full border-2', sat === s.id ? 'border-cyan-300 bg-cyan-300' : 'border-slate-500')} />
                  <span className="text-sm font-semibold text-white">{th ? s.th : s.en}</span>
                  <span className="ml-auto text-[11px] text-muted">{th ? s.noteTh : s.noteEn}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {RANGES.map((r) => <Chip key={r.d} on={days === r.d} onClick={() => pickRange(r.d)}>{th ? r.th : r.en}</Chip>)}
              <Chip on={days === null} onClick={() => setDays(null)}>{L('กำหนดเอง', 'Custom')}</Chip>
            </div>
            {days === null && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-0.5"><span className="text-muted">{L('ตั้งแต่', 'From')}</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full rounded border border-line bg-ink-950 px-2 py-1 text-slate-200" /></label>
                <label className="space-y-0.5"><span className="text-muted">{L('ถึง', 'To')}</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full rounded border border-line bg-ink-950 px-2 py-1 text-slate-200" /></label>
              </div>
            )}
            {satDef.optical && (
              <label className="block text-xs">
                <span className="text-muted">{L('เมฆไม่เกิน', 'Cloud up to')} <b className="text-white">{maxCloud}%</b> {L('(ทั้งภาพ)', '(whole scene)')}</span>
                <input type="range" min={0} max={100} step={5} value={maxCloud} onChange={(e) => setMaxCloud(+e.target.value)} className="w-full" />
              </label>
            )}
            <Button variant="primary" className="w-full" onClick={search} disabled={busy || !aoi}>
              {busy ? <><Spinner /> {L('กำลังค้นหา…', 'Searching…')}</> : aoi ? L('ค้นหาภาพ', 'Find images') : L('เลือกพื้นที่ก่อน', 'Choose an area first')}
            </Button>
            {err && <Notice tone="bad">{err}</Notice>}
          </div>
        </Card>

        {searched && (
          <Card
            n={3}
            title={`${L('เลือกภาพ', 'Pick images')} (${shown.length})`}
            right={shown.length > 0 && (
              <span className="flex items-center gap-1 text-[11px]">
                <select value={sort} onChange={(e) => setSort(e.target.value as 'new' | 'cloud')} className="rounded border border-line bg-ink-900 px-1 text-slate-300">
                  <option value="new">{L('ใหม่สุดก่อน', 'Newest first')}</option>
                  <option value="cloud">{L('เมฆน้อยสุดก่อน', 'Least cloud first')}</option>
                </select>
              </span>
            )}
          >
            {!shown.length ? (
              <p className="text-xs text-muted">{L('ไม่พบภาพในช่วงนี้ ลองขยายช่วงวันที่หรือยอมให้มีเมฆมากขึ้น', 'No images in this period — widen the dates or allow more cloud')}</p>
            ) : (
              <>
                <div className="mb-2 flex items-center gap-2 text-[11px]">
                  <span className="text-muted">{L('แตะภาพเพื่อดูบนแผนที่ · ติ๊กเพื่อดาวน์โหลด', 'Tap to view on the map · tick to download')}</span>
                  <button className="ml-auto text-cyan-300 hover:underline" onClick={() => setSel(shown.map((r) => r.id))}>{L('เลือกทั้งหมด', 'All')}</button>
                  <button className="text-slate-400 hover:underline" onClick={() => setSel([])}>{L('ล้าง', 'None')}</button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {shown.map((r) => {
                    const on = sel.includes(r.id);
                    const pv = preview === r.id;
                    const tw = 200, thh = gk ? Math.max(80, Math.min(200, Math.round((tw * gk.h) / gk.w))) : 140;
                    const thumb = ab ? bboxUrl(STYLES.find((x) => x.id === (kind === 's1' ? 'vv' : 'true'))!.tpl(r), ab, tw, thh) : r.thumbnail;
                    return (
                      <div key={r.id} className={cx('overflow-hidden rounded border bg-ink-950', pv ? 'border-cyan-400' : on ? 'border-cyan-400/50' : 'border-line')}>
                        <button type="button" className="relative block w-full" onClick={() => setPreview(r.id)}>
                          {thumb ? <img src={thumb} loading="lazy" alt="" className="block w-full bg-black/40 object-cover" style={{ aspectRatio: `${tw} / ${thh}` }} /> : <div className="h-24" />}
                          {pv && <span className="absolute left-1 top-1 rounded bg-cyan-400 px-1.5 text-[10px] font-bold text-ink-950">{L('บนแผนที่', 'on map')}</span>}
                        </button>
                        <label className="flex cursor-pointer items-center gap-1.5 px-1.5 py-1 text-[11px]">
                          <input type="checkbox" checked={on} onChange={() => toggleSel(r.id)} />
                          <span className="font-semibold text-white">{niceDate(r.datetime, th)}</span>
                          {r.cloudCover != null && <span className="ml-auto text-muted">☁ {r.cloudCover.toFixed(0)}%</span>}
                        </label>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[10px] text-muted">{L('ภาพตัวอย่างตัดเฉพาะกรอบพื้นที่ จึงเห็นได้ว่ามีเมฆบังตรงพื้นที่หรือไม่ · แสดงเฉพาะภาพที่คลุมพื้นที่ ≥ 50%', 'Previews are cropped to your box, so you can see whether cloud covers it · scenes covering ≥ 50% of the area only')}</p>
              </>
            )}
          </Card>
        )}

        {searched && shown.length > 0 && (
          <Card n={4} title={L('รูปแบบภาพ', 'Picture style')}>
            <div className="flex flex-wrap gap-1.5">
              {styles.map((s) => <Chip key={s.id} on={style.id === s.id} onClick={() => setStyleId(s.id)}>{th ? s.th : s.en}</Chip>)}
            </div>
            <p className="mt-2 text-xs text-slate-300">{th ? style.descTh : style.descEn}</p>
            {style.legend && (
              <div className="mt-1.5">
                <div className="h-2.5 rounded" style={{ background: `linear-gradient(to right, ${style.legend.colors.join(',')})` }} />
                <div className="flex justify-between text-[10px] text-muted"><span>{th ? style.legend.loTh : style.legend.loEn}</span><span>{th ? style.legend.hiTh : style.legend.hiEn}</span></div>
              </div>
            )}
            {previewItem && kind !== 's1' && !compositeAvailability(previewItem, ['red', 'green', 'blue']).ok && <Notice tone="warn">{L('ภาพนี้ไม่มีแบนด์ครบ อาจแสดงไม่ได้', 'This scene lacks some bands')}</Notice>}
          </Card>
        )}

        {searched && shown.length > 0 && (
          <Card n={5} title={L('ดาวน์โหลด', 'Download')}>
            <div className="space-y-2.5 text-xs">
              <div>
                <div className="mb-1 text-muted">{L('ชนิดไฟล์', 'File type')}</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    ['jpg', 'JPG', L('ภาพสำหรับดู ใส่สไลด์/รายงาน ไฟล์เล็ก', 'Picture for slides / reports, small file')],
                    ['png', 'PNG', L('ภาพคมชัด ไม่เสียคุณภาพ', 'Lossless picture')],
                    ['tif', L('GeoTIFF ภาพสี', 'GeoTIFF picture'), L('ภาพมีพิกัด เปิดได้ทั้งโปรแกรมดูรูป, QGIS, Google Earth', 'Georeferenced picture — opens in photo viewers, QGIS, Google Earth')],
                    ['raw', L('ข้อมูลดิบ (QGIS)', 'Raw bands (QGIS)'), L('ค่าแบนด์จริงสำหรับวิเคราะห์ เปิดในโปรแกรมดูรูปจะเห็นเป็นสีดำ', 'Real band values; looks black in photo viewers')],
                  ] as [Fmt, string, string][]).map(([f, t1, t2]) => (
                    <button key={f} type="button" onClick={() => setFmt(f)} className={cx('rounded border px-2 py-1.5 text-left', fmt === f ? 'border-cyan-400 bg-cyan-400/10' : 'border-line hover:border-slate-500')}>
                      <div className="font-semibold text-white">{t1}</div>
                      <div className="text-[10px] leading-tight text-muted">{t2}</div>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-muted">{L('ขอบเขต', 'Extent')}</span>
                <Chip on={!whole} onClick={() => setWhole(false)}>{L('เฉพาะกรอบพื้นที่', 'My box only')}</Chip>
                <Chip on={whole} onClick={() => setWhole(true)}>{L('ทั้งภาพ (~100 กม.)', 'Whole scene (~100 km)')}</Chip>
              </div>
              {fmt !== 'raw' ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted">{L('ขนาดภาพ', 'Image size')}</span>
                  {([[1024, L('เล็ก', 'Small')], [2048, L('กลาง', 'Medium')], [4096, L('ใหญ่สุด', 'Largest')]] as [1024 | 2048 | 4096, string][]).map(([q, lab]) => (
                    <Chip key={q} on={quality === q} onClick={() => setQuality(q)} disabled={whole && q === 4096}>{lab} · {q}px</Chip>
                  ))}
                </div>
              ) : (
                <>
                  <Notice tone="warn">{L('ไฟล์ข้อมูลดิบเก็บค่าตัวเลขจริงของแต่ละแบนด์ ต้องเปิดใน QGIS / ArcGIS แล้วปรับการแสดงผล (Stretch) ถ้าเปิดด้วยโปรแกรมดูรูปทั่วไปจะเห็นเป็นภาพสีดำ — ถ้าต้องการภาพไว้ดู ให้เลือก JPG, PNG หรือ GeoTIFF ภาพสี', 'Raw files hold the real band numbers: open them in QGIS / ArcGIS and apply a stretch. Photo viewers show them as black — for a picture, choose JPG, PNG or GeoTIFF picture.')}</Notice>
                  <div>
                    <div className="mb-1 text-muted">{L('แบนด์ที่ต้องการ', 'Bands')}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {RAW[kind].map((b) => (
                        <Chip key={b.key} on={rawBands.includes(b.key)} onClick={() => setRawBands((x) => (x.includes(b.key) ? x.filter((y) => y !== b.key) : [...x, b.key]))}>{th ? b.th : b.en}</Chip>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted">{L('ความละเอียด', 'Resolution')}</span>
                    {([1, 2, 4] as const).map((m) => <Chip key={m} on={rawRes === m} onClick={() => setRawRes(m)}>{satDef.res * m} {L('ม.', 'm')}</Chip>)}
                  </div>
                  {rawPx && (
                    <p className={cx('text-[11px]', rawPx.capped ? 'text-warn' : 'text-muted')}>
                      {rawPx.W} × {rawPx.H} px · ≈ {rawPx.mb.toFixed(0)} MB {L('ต่อภาพ', 'per image')}
                      {rawPx.capped && ` · ${L(`พื้นที่ใหญ่ ปรับเป็น ${rawPx.res.toFixed(0)} ม. อัตโนมัติ`, `large area — set to ${rawPx.res.toFixed(0)} m automatically`)}`}
                    </p>
                  )}
                </>
              )}
              <Button variant="primary" className="w-full" onClick={download} disabled={!!dl || !sel.length || (fmt === 'raw' && !rawBands.length)}>
                {dl ? <><Spinner /> {dl}</> : sel.length ? `⬇ ${L('ดาวน์โหลด', 'Download')} ${sel.length} ${L('ภาพ', sel.length > 1 ? 'images' : 'image')}${sel.length > 1 ? ' (ZIP)' : ''}` : L('ติ๊กเลือกภาพในข้อ 3 ก่อน', 'Tick images in step 3 first')}
              </Button>
              {dl && <Button variant="danger" className="w-full" onClick={() => abort.current?.abort()}>{L('ยกเลิก', 'Cancel')}</Button>}
              {done && <Notice>{done}</Notice>}
              {dlErr && <Notice tone="bad">{dlErr}</Notice>}
              {previewItem && (ORIGINAL_ASSETS[kind] ?? []).some((a) => previewItem.assets[a.key]?.href) && (
                <details>
                  <summary className="cursor-pointer text-[11px] text-cyan-300">{L('ไฟล์ต้นฉบับทั้งภาพ (สำหรับผู้เชี่ยวชาญ)', 'Original full-scene files (advanced)')}</summary>
                  <p className="mt-1 text-[10px] text-warn">{L(`ของภาพวันที่ ${niceDate(previewItem.datetime, th)} · ไฟล์ใหญ่ หลายสิบถึงหลายร้อย MB ต่อแบนด์ ลิงก์ใช้ได้ราว 1 ชั่วโมง`, `For ${niceDate(previewItem.datetime, th)} · large files (tens to hundreds of MB per band); links last about an hour`)}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(ORIGINAL_ASSETS[kind] ?? []).filter((a) => previewItem.assets[a.key]?.href).map((a) => (
                      <Button key={a.key} onClick={() => openOriginal(previewItem, a.key)}>{a.label}</Button>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </Card>
        )}
      </aside>
      <div className="relative min-h-[320px] flex-1">
        <GlobeHost onReady={setViewer} />
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
          {previewItem && <Badge tone="ok">{`${satDef.en} · ${niceDate(previewItem.datetime, th)} · ${th ? style.th : style.en}`}</Badge>}
          <Badge tone="cyan">{L('ข้อมูลเปิด · Copernicus / USGS ผ่าน Microsoft Planetary Computer', 'Open data · Copernicus / USGS via Microsoft Planetary Computer')}</Badge>
        </div>
      </div>
    </div>
  );
}
