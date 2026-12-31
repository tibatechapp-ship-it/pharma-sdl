import { useEffect, useMemo, useState } from 'react';
import { Copy, Check, ShieldCheck, Trash2 } from 'lucide-react';
import {
  buildRykoReceipt,
  PlotSeries,
  RYKO_MODULES,
  RYKO_OPS,
  RykoError,
  RykoModuleId,
  RykoReceipt,
} from '../lib/rykoEngine';

interface RykoLabTabProps {
  onSendToVerifier: (jsonText: string) => void;
}

const HISTORY_KEY = 'pharma_sdl_ryko_history_v1';

function ScientificPlot({ series }: { series: PlotSeries }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 560;
  const h = 220;
  const pad = { top: 20, right: 20, bottom: 36, left: 52 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const xs = series.points.map((p) => p.x);
  const ys = series.points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(0, ...ys);
  const maxY = Math.max(...ys) * 1.08 || 1;
  const rangeX = maxX - minX || 1;
  const rangeY = maxY - minY || 1;

  const sx = (x: number) => pad.left + ((x - minX) / rangeX) * plotW;
  const sy = (y: number) => pad.top + plotH - ((y - minY) / rangeY) * plotH;

  const pathD = series.points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`)
    .join(' ');
  const areaD = `${pathD} L ${sx(series.points[series.points.length - 1].x).toFixed(1)} ${sy(minY).toFixed(1)} L ${sx(series.points[0].x).toFixed(1)} ${sy(minY).toFixed(1)} Z`;

  const activePoint = hoverIdx !== null ? series.points[hoverIdx] : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs font-medium text-slate-600">{series.titleAr}</p>
        {activePoint ? (
          <p className="text-xs font-mono tabular-nums text-cyan-800" dir="ltr">
            {series.xLabel}={activePoint.x}{series.xUnit ? ` ${series.xUnit}` : ''} · {series.yLabel}={activePoint.y}{series.yUnit ? ` ${series.yUnit}` : ''}
          </p>
        ) : series.marker ? (
          <p className="text-xs font-mono tabular-nums text-slate-500" dir="ltr">
            {series.marker.label}
          </p>
        ) : null}
      </div>
      <div dir="ltr" className="border border-slate-200 rounded-lg bg-slate-50 p-2 overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full h-auto max-h-[240px] cursor-crosshair select-none"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * w;
            const norm = Math.max(0, Math.min(1, (relX - pad.left) / plotW));
            const idx = Math.round(norm * (series.points.length - 1));
            setHoverIdx(idx);
          }}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = pad.top + t * plotH;
            const val = maxY - t * rangeY;
            return (
              <g key={t}>
                <line x1={pad.left} y1={y} x2={w - pad.right} y2={y} stroke="#e2e8f0" strokeWidth={1} />
                <text x={pad.left - 8} y={y + 3} textAnchor="end" fill="#64748b" fontSize={10} fontFamily="IBM Plex Mono">
                  {val.toFixed(val >= 10 ? 0 : 1)}
                </text>
              </g>
            );
          })}
          <path d={areaD} fill="#0e7490" fillOpacity={0.09} />
          <path d={pathD} fill="none" stroke="#0e7490" strokeWidth={2} />
          {series.marker && (
            <g>
              <line
                x1={sx(series.marker.x)}
                y1={pad.top}
                x2={sx(series.marker.x)}
                y2={h - pad.bottom}
                stroke="#0f172a"
                strokeDasharray="3 3"
                strokeOpacity={0.35}
              />
              <circle cx={sx(series.marker.x)} cy={sy(series.marker.y)} r={4.5} fill="#0e7490" stroke="#ffffff" strokeWidth={1.5} />
            </g>
          )}
          {activePoint && (
            <g>
              <line
                x1={sx(activePoint.x)}
                y1={pad.top}
                x2={sx(activePoint.x)}
                y2={h - pad.bottom}
                stroke="#0e7490"
                strokeOpacity={0.5}
              />
              <circle cx={sx(activePoint.x)} cy={sy(activePoint.y)} r={4} fill="#0f172a" />
            </g>
          )}
          <text x={pad.left + plotW / 2} y={h - 8} textAnchor="middle" fill="#475569" fontSize={11} fontFamily="IBM Plex Mono">
            {series.xLabel}{series.xUnit ? ` (${series.xUnit})` : ''}
          </text>
          <text
            x={14}
            y={pad.top + plotH / 2}
            textAnchor="middle"
            fill="#475569"
            fontSize={11}
            fontFamily="IBM Plex Mono"
            transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
          >
            {series.yLabel}
          </text>
        </svg>
      </div>
    </div>
  );
}

export function RykoLabTab({ onSendToVerifier }: RykoLabTabProps) {
  const [moduleId, setModuleId] = useState<RykoModuleId>('pharma');
  const opsInModule = useMemo(() => RYKO_OPS.filter((o) => o.module === moduleId), [moduleId]);
  const [opKey, setOpKey] = useState<string>(opsInModule[0].op);
  const currentOp = useMemo(
    () => opsInModule.find((o) => o.op === opKey) ?? opsInModule[0],
    [opsInModule, opKey]
  );

  const [values, setValues] = useState<Record<string, number | boolean | string>>({});
  const [receipt, setReceipt] = useState<RykoReceipt | null>(null);
  const [plot, setPlot] = useState<PlotSeries | undefined>(undefined);
  const [error, setError] = useState<RykoError | null>(null);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<RykoReceipt[]>(() => {
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      return saved ? (JSON.parse(saved) as RykoReceipt[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const first = opsInModule[0];
    setOpKey(first.op);
  }, [opsInModule]);

  useEffect(() => {
    const defaults: Record<string, number | boolean | string> = {};
    for (const f of currentOp.fields) {
      defaults[f.key] = f.defaultValue;
    }
    setValues(defaults);
  }, [currentOp]);

  useEffect(() => {
    if (Object.keys(values).length === 0) return;
    let active = true;
    buildRykoReceipt(currentOp, values)
      .then((res) => {
        if (!active) return;
        setReceipt(res.receipt);
        setPlot(res.plot);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setReceipt(null);
        setPlot(undefined);
        setError(err as RykoError);
      });
    return () => {
      active = false;
    };
  }, [currentOp, values]);

  const handleSave = () => {
    if (!receipt) return;
    const next = [receipt, ...history.filter((h) => h.digest !== receipt.digest)].slice(0, 12);
    setHistory(next);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleCopy = async () => {
    if (!receipt) return;
    await navigator.clipboard.writeText(JSON.stringify(receipt, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-8">
      {/* Header + Module segmented switcher */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">محرك Ryko العلمي</h1>
          <p className="text-sm text-slate-600 mt-1">
            حسابات دوائية وفيزيائية حتمية داخل المتصفح — كل ناتج يولّد إيصالاً متوافقاً حرفياً مع معيار بصمة SHA-256 في المستودع.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg">
          {RYKO_MODULES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setModuleId(m.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                moduleId === m.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.titleAr}
            </button>
          ))}
        </div>
      </div>

      {/* Asymmetric Split Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Parameter Column */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="space-y-2">
            <label htmlFor="ryko-op" className="block text-xs font-semibold text-slate-700">
              العملية العلمية
            </label>
            <select
              id="ryko-op"
              value={currentOp.op}
              onChange={(e) => setOpKey(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-700 focus:outline-none"
            >
              {opsInModule.map((op) => (
                <option key={op.op} value={op.op}>
                  {op.titleAr}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-4 border-t border-slate-100 pt-4">
            {currentOp.fields.map((field) => (
              <div key={field.key} className="space-y-1.5">
                {field.type === 'boolean' ? (
                  <label className="flex items-center gap-3 text-sm text-slate-800 cursor-pointer py-1">
                    <input
                      type="checkbox"
                      checked={Boolean(values[field.key])}
                      onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.checked }))}
                      className="w-4 h-4 accent-cyan-800 rounded"
                    />
                    <span>{field.labelAr}</span>
                  </label>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`f-${field.key}`} className="text-xs font-medium text-slate-700">
                        {field.labelAr}
                      </label>
                      {field.unit && (
                        <span className="text-xs font-mono text-slate-400" dir="ltr">
                          {field.unit}
                        </span>
                      )}
                    </div>
                    <input
                      id={`f-${field.key}`}
                      type={field.type === 'list' ? 'text' : 'number'}
                      step={field.step}
                      dir="ltr"
                      value={String(values[field.key] ?? '')}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
                    />
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-2 text-xs text-slate-500">
            <p className="font-semibold text-slate-700">المصدر العلمي</p>
            <p>{currentOp.source}</p>
            <p className="font-semibold text-slate-700 pt-2">الافتراضات المصرح بها</p>
            <ul className="space-y-1 list-disc list-inside">
              {currentOp.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>
        </aside>

        {/* Main Result & Plot Viewport */}
        <div className="lg:col-span-8 space-y-6">
          {error ? (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-rose-900 space-y-1">
              <p className="text-sm font-semibold">خطأ تحقق في المدخلات (422)</p>
              <p className="text-sm">{error.message_ar}</p>
              <p className="text-xs font-mono text-rose-700" dir="ltr">{error.message_en}</p>
            </div>
          ) : receipt ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 font-mono" dir="ltr">
                    {receipt.module}.{receipt.op}
                  </p>
                  <div className="mt-2 flex items-baseline gap-2.5 flex-wrap">
                    <span className="text-4xl font-bold font-mono tabular-nums text-slate-900" dir="ltr">
                      {typeof receipt.value === 'number'
                        ? Math.abs(receipt.value) < 0.0001 && receipt.value !== 0
                          ? receipt.value.toExponential(4)
                          : receipt.value.toLocaleString('en-US', { maximumFractionDigits: 4 })
                        : receipt.value}
                    </span>
                    <span className="text-sm font-mono text-slate-500" dir="ltr">
                      {receipt.unit}
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded px-2.5 py-1 inline-block" dir="ltr">
                    {receipt.formula}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'تم النسخ' : 'نسخ الإيصال'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendToVerifier(JSON.stringify(receipt, null, 2))}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>تحقق من البصمة</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>حفظ في السجل</span>
                  </button>
                </div>
              </div>

              {Object.keys(receipt.extra).length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-slate-100 pt-4">
                  {Object.entries(receipt.extra).map(([k, v]) => (
                    <div key={k}>
                      <p className="text-xs text-slate-500 font-mono" dir="ltr">{k}</p>
                      <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {typeof v === 'boolean' ? (v ? 'نعم' : 'لا') : String(v)}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {plot && <ScientificPlot series={plot} />}

              <div className="border-t border-slate-100 pt-4 space-y-1.5">
                <p className="text-xs font-medium text-slate-500">بصمة الإيصال الحتمية (SHA-256)</p>
                <p className="text-xs font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 break-all" dir="ltr">
                  {receipt.digest}
                </p>
              </div>
            </div>
          ) : null}

          {/* History Tray */}
          {history.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  سجل الإيصالات المحفوظة محلياً ({history.length})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setHistory([]);
                    localStorage.removeItem(HISTORY_KEY);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-rose-700 hover:text-rose-800 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>مسح السجل</span>
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {history.map((item) => (
                  <div key={item.digest} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-slate-900" dir="ltr">
                        {item.module}.{item.op}
                      </span>
                      <span className="mx-2 text-slate-300">·</span>
                      <span className="font-mono tabular-nums text-cyan-800" dir="ltr">
                        {typeof item.value === 'number' ? item.value.toFixed(4) : item.value} {item.unit}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSendToVerifier(JSON.stringify(item, null, 2))}
                      className="text-cyan-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      فحص البصمة
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
