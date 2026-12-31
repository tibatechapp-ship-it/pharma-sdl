import { useMemo, useState } from 'react';
import {
  Play,
  RotateCcw,
  Download,
  ShieldCheck,
  Globe,
  RefreshCw,
  FastForward,
} from 'lucide-react';
import { DEMO_LIGANDS, TARGETS, TIBB_QUALITY_TARGETS } from '../data/pharmaData';
import {
  AcquisitionStrategy,
  buildBatchReceipt,
  computeBenchmarkMetrics,
  computeExpectedRandomBest,
  evaluateActiveLearningPool,
  generateOpentronsProtocol,
  LoopRoundSummary,
} from '../lib/activeLearning';
import { downloadTextFile } from '../lib/crypto';
import {
  BackendProbeResult,
  ChemblTargetSummary,
  fetchChemblTarget,
  fetchRcsbEntry,
  probePharmaSdlBackend,
  RcsbEntrySummary,
} from '../lib/liveIntegrations';
import { runDeterministicScreening } from '../lib/screening';
import {
  buildAssayQcReceipt,
  computeZPrime,
  DOSE_RESPONSE_PRESETS,
  fitFourPL,
  parseDoseResponseCSV,
} from '../lib/doseResponse';

interface ClosedLoopTabProps {
  onSendToVerifier: (jsonText: string) => void;
}

const STRATEGY_LABELS: Record<AcquisitionStrategy, string> = {
  ucb: 'UCB (توازن استكشاف/استغلال)',
  ei: 'EI (التحسن المتوقع)',
  greedy: 'Greedy (استغلال فقط)',
  random: 'Random (خط الأساس العشوائي)',
};

export function ClosedLoopTab({ onSendToVerifier }: ClosedLoopTabProps) {
  const [targetId, setTargetId] = useState(TARGETS[0].id);
  const [strategy, setStrategy] = useState<AcquisitionStrategy>('ucb');
  const [beta, setBeta] = useState(1.6);
  const [batchSize, setBatchSize] = useState(3);
  const [observedMap, setObservedMap] = useState<Map<string, number>>(() => {
    // Seed round 0 with 3 diverse starting fragments/compounds
    return new Map<string, number>([
      ['FRG-01', 0],
      ['FRG-05', 0],
      ['FRG-07', 0],
    ]);
  });
  const [history, setHistory] = useState<LoopRoundSummary[]>([]);
  const [receiptBusy, setReceiptBusy] = useState(false);

  // 4PL Dose-Response IC50 & Z'-factor HTS QC state
  const [drPresetId, setDrPresetId] = useState(DOSE_RESPONSE_PRESETS[0].id);
  const [drCsv, setDrCsv] = useState(DOSE_RESPONSE_PRESETS[0].csv);
  const [posCtrlText, setPosCtrlText] = useState(DOSE_RESPONSE_PRESETS[0].posControls.join(', '));
  const [negCtrlText, setNegCtrlText] = useState(DOSE_RESPONSE_PRESETS[0].negControls.join(', '));

  const drPoints = useMemo(() => parseDoseResponseCSV(drCsv), [drCsv]);
  const fourPl = useMemo(() => fitFourPL(drPoints), [drPoints]);
  const zPrime = useMemo(() => {
    const parseNums = (s: string) =>
      s
        .split(/[\s,;]+/)
        .map((v) => Number(v.trim()))
        .filter((v) => Number.isFinite(v));
    return computeZPrime(parseNums(posCtrlText), parseNums(negCtrlText));
  }, [posCtrlText, negCtrlText]);

  const handleSelectDrPreset = (presetId: string) => {
    const found = DOSE_RESPONSE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setDrPresetId(found.id);
    setDrCsv(found.csv);
    setPosCtrlText(found.posControls.join(', '));
    setNegCtrlText(found.negControls.join(', '));
  };

  const handleSendQcReceipt = async () => {
    if (!fourPl.valid) return;
    setReceiptBusy(true);
    try {
      const receipt = await buildAssayQcReceipt(target.id, fourPl, zPrime);
      onSendToVerifier(JSON.stringify(receipt, null, 2));
    } finally {
      setReceiptBusy(false);
    }
  };

  // Live External Connectors state
  const [rcsbData, setRcsbData] = useState<Record<string, RcsbEntrySummary>>({});
  const [chemblData, setChemblData] = useState<Record<string, ChemblTargetSummary>>({});
  const [extLoading, setExtLoading] = useState<string | null>(null);
  const [extError, setExtError] = useState<string | null>(null);

  const [backendUrl, setBackendUrl] = useState('http://127.0.0.1:8000');
  const [backendApiKey, setBackendApiKey] = useState('');
  const [probeEndpoint, setProbeEndpoint] = useState<'/health' | '/targets' | '/ryko/catalog'>('/health');
  const [probeResult, setProbeResult] = useState<BackendProbeResult | null>(null);
  const [probeLoading, setProbeLoading] = useState(false);

  const target = useMemo(() => TARGETS.find((t) => t.id === targetId) ?? TARGETS[0], [targetId]);
  const pool = useMemo(
    () => runDeterministicScreening(target, DEMO_LIGANDS, false),
    [target]
  );
  const allDgs = useMemo(() => pool.map((h) => h.dgKcal), [pool]);
  const totalActives = useMemo(
    () => pool.filter((h) => h.ligand.category === 'known').length,
    [pool]
  );

  const predictions = useMemo(
    () => evaluateActiveLearningPool(pool, observedMap, strategy, beta, history.length + 1),
    [pool, observedMap, strategy, beta, history.length]
  );

  const nextBatch = useMemo(
    () =>
      predictions
        .filter((p) => !p.observed)
        .sort((a, b) => b.acquisitionScore - a.acquisitionScore)
        .slice(0, batchSize),
    [predictions, batchSize]
  );

  const observedBest = useMemo(() => {
    const obs = pool.filter((h) => observedMap.has(h.ligand.id));
    return obs.length ? Math.min(...obs.map((o) => o.dgKcal)) : 0;
  }, [pool, observedMap]);

  const observedActives = useMemo(
    () => pool.filter((h) => observedMap.has(h.ligand.id) && h.ligand.category === 'known').length,
    [pool, observedMap]
  );

  // Benchmark: compare our GP surrogate ranking (or raw ΔG) over the pool
  const benchmarkMetrics = useMemo(() => {
    const scored = predictions.map((p) => ({
      ligand: p.hit.ligand,
      scoreHigherIsBetter: p.observed ? -p.hit.dgKcal : -p.predMeanDg + 0.1 * p.predStd,
    }));
    return computeBenchmarkMetrics(scored);
  }, [predictions]);

  const simulationBench = useMemo(
    () =>
      computeBenchmarkMetrics(
        pool.map((h) => ({ ligand: h.ligand, scoreHigherIsBetter: -h.dgKcal }))
      ),
    [pool]
  );

  const handleRunOneRound = () => {
    if (nextBatch.length === 0) return;
    const roundNum = history.length + 1;
    const nextObs = new Map(observedMap);
    for (const item of nextBatch) nextObs.set(item.hit.ligand.id, roundNum);

    const obsAfter = pool.filter((h) => nextObs.has(h.ligand.id));
    const bestDg = Math.min(...obsAfter.map((o) => o.dgKcal));
    const activesFound = obsAfter.filter((o) => o.ligand.category === 'known').length;
    const unobs = predictions.filter((p) => !nextObs.has(p.hit.ligand.id));
    const meanUncertainty = unobs.length
      ? Number((unobs.reduce((s, p) => s + p.predStd, 0) / unobs.length).toFixed(2))
      : 0;

    setObservedMap(nextObs);
    setHistory((prev) => [
      ...prev,
      {
        round: roundNum,
        strategy,
        testedIds: nextBatch.map((b) => b.hit.ligand.id),
        testedNames: nextBatch.map((b) => b.hit.ligand.name),
        bestDgSoFar: bestDg,
        randomExpectedBestDg: computeExpectedRandomBest(allDgs, nextObs.size),
        activesFound,
        totalActives,
        meanUncertainty,
      },
    ]);
  };

  const handleAutoRun = () => {
    let curObs = new Map(observedMap);
    const newHist: LoopRoundSummary[] = [...history];
    let step = 0;
    while (curObs.size < pool.length && step < 4) {
      const preds = evaluateActiveLearningPool(pool, curObs, strategy, beta, newHist.length + 1);
      const batch = preds
        .filter((p) => !p.observed)
        .sort((a, b) => b.acquisitionScore - a.acquisitionScore)
        .slice(0, batchSize);
      if (batch.length === 0) break;
      const roundNum = newHist.length + 1;
      for (const item of batch) curObs.set(item.hit.ligand.id, roundNum);
      const obsAfter = pool.filter((h) => curObs.has(h.ligand.id));
      const bestDg = Math.min(...obsAfter.map((o) => o.dgKcal));
      const activesFound = obsAfter.filter((o) => o.ligand.category === 'known').length;
      const unobs = preds.filter((p) => !curObs.has(p.hit.ligand.id));
      const meanUncertainty = unobs.length
        ? Number((unobs.reduce((s, p) => s + p.predStd, 0) / unobs.length).toFixed(2))
        : 0;
      newHist.push({
        round: roundNum,
        strategy,
        testedIds: batch.map((b) => b.hit.ligand.id),
        testedNames: batch.map((b) => b.hit.ligand.name),
        bestDgSoFar: bestDg,
        randomExpectedBestDg: computeExpectedRandomBest(allDgs, curObs.size),
        activesFound,
        totalActives,
        meanUncertainty,
      });
      step += 1;
    }
    setObservedMap(curObs);
    setHistory(newHist);
  };

  const handleReset = () => {
    setObservedMap(
      new Map<string, number>([
        ['FRG-01', 0],
        ['FRG-05', 0],
        ['FRG-07', 0],
      ])
    );
    setHistory([]);
  };

  const opentronsCode = useMemo(
    () => generateOpentronsProtocol(target, nextBatch.length ? nextBatch : predictions.slice(0, batchSize)),
    [target, nextBatch, predictions, batchSize]
  );

  const handleSendBatchReceipt = async () => {
    const batch = nextBatch.length ? nextBatch : predictions.slice(0, batchSize);
    setReceiptBusy(true);
    try {
      const receipt = await buildBatchReceipt(target, strategy, history.length + 1, batch);
      onSendToVerifier(JSON.stringify(receipt, null, 2));
    } finally {
      setReceiptBusy(false);
    }
  };

  const handleFetchRcsb = async (pdbId: string) => {
    setExtLoading(pdbId);
    setExtError(null);
    try {
      const entry = await fetchRcsbEntry(pdbId);
      setRcsbData((prev) => ({ ...prev, [pdbId]: entry }));
    } catch (err) {
      setExtError(err instanceof Error ? err.message : 'فشل الاتصال بـ RCSB PDB.');
    } finally {
      setExtLoading(null);
    }
  };

  const handleFetchChembl = async (chemblId: string) => {
    setExtLoading(chemblId);
    setExtError(null);
    try {
      const entry = await fetchChemblTarget(chemblId);
      setChemblData((prev) => ({ ...prev, [chemblId]: entry }));
    } catch (err) {
      setExtError(err instanceof Error ? err.message : 'فشل الاتصال بـ ChEMBL.');
    } finally {
      setExtLoading(null);
    }
  };

  const handleProbeBackend = async () => {
    setProbeLoading(true);
    try {
      const res = await probePharmaSdlBackend(backendUrl, probeEndpoint, backendApiKey);
      setProbeResult(res);
    } finally {
      setProbeLoading(false);
    }
  };

  // Convergence SVG chart geometry
  const chartPoints = useMemo(() => {
    const seedObs = pool.filter((h) => ['FRG-01', 'FRG-05', 'FRG-07'].includes(h.ligand.id));
    const seedBest = Math.min(...seedObs.map((o) => o.dgKcal));
    const pts = [
      {
        label: 'R0',
        activeBest: seedBest,
        randomBest: computeExpectedRandomBest(allDgs, 3),
      },
      ...history.map((h) => ({
        label: `R${h.round}`,
        activeBest: h.bestDgSoFar,
        randomBest: h.randomExpectedBestDg,
      })),
    ];
    return pts;
  }, [history, pool, allDgs]);

  const svgW = 460;
  const svgH = 200;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const minY = -9.5;
  const maxY = -5.0;
  const toX = (idx: number) =>
    chartPoints.length <= 1
      ? padL + (svgW - padL - padR) / 2
      : padL + (idx / (chartPoints.length - 1)) * (svgW - padL - padR);
  const toY = (dg: number) =>
    padT + ((maxY - Math.max(minY, Math.min(maxY, dg))) / (maxY - minY)) * (svgH - padT - padB);

  // ROC Curve SVG geometry
  const rocSize = 210;
  const rocPad = 28;
  const rocToX = (fpr: number) => rocPad + fpr * (rocSize - rocPad - 12);
  const rocToY = (tpr: number) => 12 + (1 - tpr) * (rocSize - rocPad - 12);
  const rocPolyline = benchmarkMetrics.rocPoints
    .map((p) => `${rocToX(p.fpr).toFixed(1)},${rocToY(p.tpr).toFixed(1)}`)
    .join(' ');
  const simRocPolyline = simulationBench.rocPoints
    .map((p) => `${rocToX(p.fpr).toFixed(1)},${rocToY(p.tpr).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-10">
      {/* Header & Strategy Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">الحلقة المغلقة، المعايير العلمية، وأتمتة المختبر</h1>
          <p className="text-sm text-slate-600 mt-1">
            نموذج <span className="font-mono text-xs">Gaussian Process</span> حقيقي بنواة <span className="font-mono text-xs">Tanimoto</span> لإغلاق حلقة التعلم النشط، مع مقاييس <span className="font-mono text-xs">ROC-AUC / EF / BEDROC</span>، وتوليد بروتوكول <span className="font-mono text-xs">Opentrons OT-2</span> موقّع بـ <span className="font-mono text-xs">SHA-256</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {TARGETS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTargetId(t.id);
                  handleReset();
                }}
                className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  targetId === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.pdbId}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleRunOneRound}
            disabled={nextBatch.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-cyan-800 hover:bg-cyan-900 disabled:opacity-40 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تشغيل الجولة التالية</span>
          </button>
          <button
            type="button"
            onClick={handleAutoRun}
            disabled={nextBatch.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تشغيل 4 جولات</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>إعادة ضبط</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200">
        <div className="p-5">
          <p className="text-xs text-slate-500">المركّبات المُختبرة / الإجمالي</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {observedMap.size}
            <span className="text-sm font-normal text-slate-400"> / {pool.length}</span>
          </p>
          <p className="mt-1 text-xs text-slate-600">الجولة الحالية: {history.length}</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">أقوى ارتباط مكتشف (ΔG)</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900" dir="ltr">
            {observedBest.toFixed(2)} kcal/mol
          </p>
          <p className="mt-1 text-xs text-cyan-800">
            المتوقع عشوائياً: {computeExpectedRandomBest(allDgs, observedMap.size).toFixed(2)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">النشِطات المعروفة المكتشفة</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {observedActives}
            <span className="text-sm font-normal text-slate-400"> / {totalActives}</span>
          </p>
          <p className="mt-1 text-xs text-emerald-700">معدل استرجاع {((observedActives / Math.max(1, totalActives)) * 100).toFixed(0)}%</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">ROC-AUC (النموذج / المحاكاة)</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900" dir="ltr">
            {benchmarkMetrics.rocAuc.toFixed(3)}
            <span className="text-sm font-normal text-slate-400"> / {simulationBench.rocAuc.toFixed(3)}</span>
          </p>
          <p className="mt-1 text-xs text-slate-600 font-mono" dir="ltr">
            EF10% {benchmarkMetrics.ef10.toFixed(2)}× · BEDROC {benchmarkMetrics.bedroc20.toFixed(2)}
          </p>
        </div>
      </section>

      {/* Active Learning Controls + Convergence Chart */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-base font-semibold text-slate-900">01. إعدادات استراتيجية الاكتساب</h2>

          <div className="space-y-3">
            <label htmlFor="acq-select" className="block text-xs font-medium text-slate-700">
              دالة الاكتساب (Acquisition Function)
            </label>
            <select
              id="acq-select"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as AcquisitionStrategy)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
            >
              {(Object.keys(STRATEGY_LABELS) as AcquisitionStrategy[]).map((key) => (
                <option key={key} value={key}>
                  {STRATEGY_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-700">معامل الاستكشاف β (لـ UCB)</span>
              <span className="font-mono tabular-nums text-slate-900">{beta.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={3.5}
              step={0.1}
              value={beta}
              onChange={(e) => setBeta(Number(e.target.value))}
              className="w-full accent-cyan-800"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-700">حجم الدفعة المخبرية في كل جولة</span>
              <span className="font-mono tabular-nums text-slate-900">{batchSize} مركّبات</span>
            </div>
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
              {[2, 3, 4, 6].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setBatchSize(sz)}
                  className={`flex-1 py-1.5 text-xs font-mono rounded-md cursor-pointer ${
                    batchSize === sz ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-600'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-2">
            <p className="text-xs font-semibold text-slate-800">الدفعة القادمة المقترحة ({nextBatch.length})</p>
            {nextBatch.length === 0 ? (
              <p className="text-xs text-emerald-700">اكتملت تغطية كامل المكتبة الـ 24.</p>
            ) : (
              <div className="space-y-2">
                {nextBatch.map((item) => (
                  <div key={item.hit.ligand.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0">
                    <div>
                      <p className="font-medium text-slate-900">{item.hit.ligand.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono" dir="ltr">
                        {item.hit.ligand.id} · maxSim {item.maxSimToObserved.toFixed(2)}
                      </p>
                    </div>
                    <div className="text-left font-mono tabular-nums" dir="ltr">
                      <p className="text-slate-900 font-semibold">{item.predMeanDg.toFixed(2)} ± {item.predStd.toFixed(2)}</p>
                      <p className="text-[11px] text-cyan-800">acq {item.acquisitionScore.toFixed(2)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">02. منحنى اكتشاف أفضل مركّب مقابل العشوائي</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              الخط المتصل الأزرق = التعلم النشط (أكثر سلبية يعني ارتباطاً أقوى). الخط المتقطع الرمادي = التوقع الرياضي للاختيار العشوائي بنفس عدد التجارب.
            </p>
          </div>

          <div dir="ltr" className="w-full overflow-x-auto">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full max-w-[540px] h-auto">
              {[-5, -6, -7, -8, -9].map((tick) => (
                <g key={tick}>
                  <line
                    x1={padL}
                    x2={svgW - padR}
                    y1={toY(tick)}
                    y2={toY(tick)}
                    stroke="#e2e8f0"
                    strokeDasharray="3 3"
                  />
                  <text x={padL - 8} y={toY(tick) + 4} textAnchor="end" fontSize="10" fill="#64748b" fontFamily="IBM Plex Mono, monospace">
                    {tick.toFixed(1)}
                  </text>
                </g>
              ))}

              {/* Random baseline */}
              <polyline
                fill="none"
                stroke="#94a3b8"
                strokeWidth="2"
                strokeDasharray="5 4"
                points={chartPoints.map((p, i) => `${toX(i)},${toY(p.randomBest)}`).join(' ')}
              />
              {/* Active Learning curve */}
              <polyline
                fill="none"
                stroke="#0e7490"
                strokeWidth="2.5"
                points={chartPoints.map((p, i) => `${toX(i)},${toY(p.activeBest)}`).join(' ')}
              />
              {chartPoints.map((p, i) => (
                <g key={p.label}>
                  <circle cx={toX(i)} cy={toY(p.activeBest)} r="4" fill="#0e7490" />
                  <circle cx={toX(i)} cy={toY(p.randomBest)} r="3" fill="#94a3b8" />
                  <text x={toX(i)} y={svgH - 8} textAnchor="middle" fontSize="10" fill="#475569" fontFamily="IBM Plex Mono, monospace">
                    {p.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          {/* ROC Curve + Benchmark Metrics */}
          <div className="border-t border-slate-100 pt-5 grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
            <div className="sm:col-span-5" dir="ltr">
              <svg viewBox={`0 0 ${rocSize} ${rocSize}`} className="w-full max-w-[210px] mx-auto">
                <rect x={rocPad} y={12} width={rocSize - rocPad - 12} height={rocSize - rocPad - 12} fill="#f8fafc" stroke="#cbd5e1" />
                <line x1={rocToX(0)} y1={rocToY(0)} x2={rocToX(1)} y2={rocToY(1)} stroke="#94a3b8" strokeDasharray="4 4" />
                <polyline fill="none" stroke="#64748b" strokeWidth="1.5" strokeDasharray="3 2" points={simRocPolyline} />
                <polyline fill="none" stroke="#0e7490" strokeWidth="2.2" points={rocPolyline} />
                <text x={rocSize / 2} y={rocSize - 4} textAnchor="middle" fontSize="9" fill="#475569" fontFamily="IBM Plex Mono, monospace">
                  FPR (1 - Specificity)
                </text>
                <text x={10} y={rocSize / 2} textAnchor="middle" fontSize="9" fill="#475569" fontFamily="IBM Plex Mono, monospace" transform={`rotate(-90 10 ${rocSize / 2})`}>
                  TPR
                </text>
              </svg>
            </div>
            <div className="sm:col-span-7 space-y-2 text-xs">
              <h3 className="font-semibold text-slate-900">مقاييس الترتيب المرجعية (Benchmark)</h3>
              <p className="text-slate-500 leading-relaxed">
                مقاسة على مجموعة <span className="font-mono">DEMO_LIGANDS</span> ({benchmarkMetrics.activeCount} نشِطات معروفة مقابل {benchmarkMetrics.totalCount - benchmarkMetrics.activeCount} شظايا/مصائد). لأغراض إثبات الخوارزمية؛ لا تغني عن DUD-E أو LIT-PCBA.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1 font-mono tabular-nums" dir="ltr">
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-[10px] text-slate-500 block">GP ROC-AUC</span>
                  <strong className="text-slate-900">{benchmarkMetrics.rocAuc.toFixed(3)}</strong>
                </div>
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-[10px] text-slate-500 block">EF 10% / EF 20%</span>
                  <strong className="text-slate-900">{benchmarkMetrics.ef10.toFixed(2)}× / {benchmarkMetrics.ef20.toFixed(2)}×</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Opentrons OT-2 Protocol Export + SHA-256 Receipt */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              03. بروتوكول Opentrons OT-2 الجاهز للمختبر الآلي + إيصال SHA-256
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              يُحوِّل الدفعة ذات الأولوية مباشرةً إلى سكربت <span className="font-mono">apiLevel 2.15</span> قابل للمحاكاة والتنفيذ مع إيصال حتمي غير قابل للتلاعب.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadTextFile(`opentrons-${target.pdbId.toLowerCase()}-batch.py`, opentronsCode, 'text/x-python')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>تنزيل بروتوكول .py</span>
            </button>
            <button
              type="button"
              onClick={handleSendBatchReceipt}
              disabled={receiptBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-cyan-900 bg-cyan-50 border border-cyan-200 hover:bg-cyan-100 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>توليد وإرسال إيصال للتحقق</span>
            </button>
          </div>
        </div>

        <pre
          dir="ltr"
          className="text-[11px] font-mono bg-slate-950 text-slate-100 p-4 rounded-xl overflow-x-auto max-h-[260px] overflow-y-auto leading-relaxed"
        >
          {opentronsCode}
        </pre>
      </section>

      {/* Commercial-Grade 4PL Dose-Response IC50 & Zhang Z'-Factor Assay QC */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              04. ملاءمة منحنى الجرعة-الاستجابة (4PL IC50) وضبط جودة الصفيحة (Z&apos;-factor)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              انحدار لاخطي حقيقي بخوارزمية <span className="font-mono">Levenberg–Marquardt</span> مع فترة ثقة 95% و<span className="font-mono">Z&apos;-factor</span> (Zhang et al. 1999) وإيصال QC موقّع بـ <span className="font-mono">SHA-256</span>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
              {DOSE_RESPONSE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectDrPreset(preset.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    drPresetId === preset.id ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-600'
                  }`}
                >
                  {preset.labelAr}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleSendQcReceipt}
              disabled={!fourPl.valid || receiptBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-cyan-900 bg-cyan-50 border border-cyan-200 hover:bg-cyan-100 disabled:opacity-40 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>إيصال QC للتحقق</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Fitted 4PL SVG Curve */}
          <div className="lg:col-span-7 space-y-4">
            {fourPl.valid ? (
              <>
                <div dir="ltr" className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <svg viewBox="0 0 460 220" className="w-full h-auto">
                    {(() => {
                      const w = 460;
                      const h = 220;
                      const pL = 44;
                      const pR = 16;
                      const pT = 16;
                      const pB = 30;
                      const xs = fourPl.curvePoints.map((c) => c.logConcNm);
                      const minX = Math.min(...xs);
                      const maxX = Math.max(...xs);
                      const minYv = Math.min(0, ...fourPl.residuals.map((r) => r.observed), fourPl.bottom) - 5;
                      const maxYv = Math.max(100, ...fourPl.residuals.map((r) => r.observed), fourPl.top) + 5;
                      const fx = (x: number) => pL + ((x - minX) / Math.max(0.1, maxX - minX)) * (w - pL - pR);
                      const fy = (y: number) => pT + ((maxYv - y) / Math.max(1, maxYv - minYv)) * (h - pT - pB);
                      const halfY = 0.5 * (fourPl.top + fourPl.bottom);
                      return (
                        <g>
                          {[0, 25, 50, 75, 100].map((tick) => (
                            <g key={tick}>
                              <line x1={pL} x2={w - pR} y1={fy(tick)} y2={fy(tick)} stroke="#e2e8f0" strokeDasharray="3 3" />
                              <text x={pL - 8} y={fy(tick) + 3.5} textAnchor="end" fontSize="9.5" fill="#64748b" fontFamily="IBM Plex Mono, monospace">
                                {tick}%
                              </text>
                            </g>
                          ))}
                          {/* IC50 crosshair */}
                          <line x1={fx(fourPl.logIc50Nm)} x2={fx(fourPl.logIc50Nm)} y1={fy(halfY)} y2={h - pB} stroke="#0e7490" strokeDasharray="4 3" />
                          <line x1={pL} x2={fx(fourPl.logIc50Nm)} y1={fy(halfY)} y2={fy(halfY)} stroke="#0e7490" strokeDasharray="4 3" />
                          {/* 4PL curve */}
                          <polyline
                            fill="none"
                            stroke="#0e7490"
                            strokeWidth="2.5"
                            points={fourPl.curvePoints.map((c) => `${fx(c.logConcNm).toFixed(1)},${fy(c.predicted).toFixed(1)}`).join(' ')}
                          />
                          {/* Experimental points */}
                          {fourPl.residuals.map((pt, i) => (
                            <circle key={i} cx={fx(pt.logConcNm)} cy={fy(pt.observed)} r="4" fill="#0f172a" stroke="#ffffff" strokeWidth="1.2" />
                          ))}
                          <text x={w / 2} y={h - 6} textAnchor="middle" fontSize="10" fill="#475569" fontFamily="IBM Plex Mono, monospace">
                            log10 [Inhibitor] (nM) · IC50 = {fourPl.ic50Nm.toFixed(1)} nM (pIC50 {fourPl.pIc50.toFixed(2)})
                          </text>
                        </g>
                      );
                    })()}
                  </svg>
                </div>

                {/* Calibrated Readout Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums" dir="ltr">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <span className="text-[10px] text-slate-500 block">IC50 (95% CI)</span>
                    <strong className="text-slate-900">{fourPl.ic50Nm.toFixed(1)} nM</strong>
                    <span className="text-[10px] text-slate-500 block">[{fourPl.ic50CiLowNm.toFixed(1)} – {fourPl.ic50CiHighNm.toFixed(1)}]</span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <span className="text-[10px] text-slate-500 block">pIC50 / Hill</span>
                    <strong className="text-slate-900">{fourPl.pIc50.toFixed(2)} / {fourPl.hillSlope.toFixed(2)}</strong>
                    <span className="text-[10px] text-slate-500 block">{fourPl.iterations}LM iter</span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <span className="text-[10px] text-slate-500 block">R² / RMSE</span>
                    <strong className="text-slate-900">{fourPl.rSquared.toFixed(4)}</strong>
                    <span className="text-[10px] text-slate-500 block">RMSE {fourPl.rmse.toFixed(2)}%</span>
                  </div>
                  <div className={`p-3 border rounded-lg ${zPrime.grade === 'excellent' ? 'bg-emerald-50 border-emerald-200' : zPrime.grade === 'marginal' ? 'bg-amber-50 border-amber-200' : 'bg-rose-50 border-rose-200'}`}>
                    <span className="text-[10px] text-slate-600 block">Z&apos;-factor (HTS)</span>
                    <strong className={zPrime.grade === 'excellent' ? 'text-emerald-800' : zPrime.grade === 'marginal' ? 'text-amber-800' : 'text-rose-800'}>
                      {zPrime.valid ? zPrime.zPrime.toFixed(3) : '—'}
                    </strong>
                    <span className="text-[10px] text-slate-600 block">S/B {zPrime.sToB.toFixed(1)}×</span>
                  </div>
                </div>
                <p className="text-xs text-slate-600">
                  تقييم جودة الصفيحة: <strong>{zPrime.labelAr}</strong>
                </p>
              </>
            ) : (
              <div className="p-6 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {fourPl.error}
              </div>
            )}
          </div>

          {/* Editable Data & Plate Controls */}
          <div className="lg:col-span-5 space-y-4 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="dr-csv" className="font-medium text-slate-700 block">
                بيانات الجرعة-الاستجابة (تركيز nM، نسبة التثبيط %)
              </label>
              <textarea
                id="dr-csv"
                dir="ltr"
                rows={7}
                value={drCsv}
                onChange={(e) => setDrCsv(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="pos-ctrl" className="font-medium text-slate-700 block">
                  ضوابط إيجابية (%)
                </label>
                <input
                  id="pos-ctrl"
                  type="text"
                  dir="ltr"
                  value={posCtrlText}
                  onChange={(e) => setPosCtrlText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="neg-ctrl" className="font-medium text-slate-700 block">
                  ضوابط سلبية DMSO (%)
                </label>
                <input
                  id="neg-ctrl"
                  type="text"
                  dir="ltr"
                  value={negCtrlText}
                  onChange={(e) => setNegCtrlText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live External Integrations (RCSB, ChEMBL, Pharma SDL Backend API) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-cyan-800" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">05. موصلات قواعد البيانات الحيّة (RCSB & ChEMBL)</h2>
          </div>
          <p className="text-xs text-slate-500">
            استعلام HTTP مباشر حقيقي من المتصفح (بلا بيانات مخبأة أو وهمية).
          </p>

          {extError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {extError}
            </div>
          )}

          <div className="space-y-3">
            <p className="text-xs font-medium text-slate-700">RCSB PDB</p>
            <div className="flex flex-wrap gap-2">
              {TARGETS.map((t) => (
                <button
                  key={t.pdbId}
                  type="button"
                  onClick={() => handleFetchRcsb(t.pdbId)}
                  disabled={extLoading === t.pdbId}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  {extLoading === t.pdbId && <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />}
                  <span>جلب {t.pdbId}</span>
                </button>
              ))}
            </div>
            {Object.values(rcsbData).map((entry) => (
              <div key={entry.pdbId} className="text-xs p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <p className="font-mono font-semibold text-slate-900" dir="ltr">
                  {entry.pdbId} · {entry.resolutionA ? `${entry.resolutionA} Å` : '—'} · {entry.releaseDate}
                </p>
                <p className="text-slate-600" dir="ltr">{entry.title}</p>
              </div>
            ))}
          </div>

          <div className="space-y-3 border-t border-slate-100 pt-4">
            <p className="text-xs font-medium text-slate-700">EBI ChEMBL</p>
            <div className="flex flex-wrap gap-2">
              {TIBB_QUALITY_TARGETS.map((t) => (
                <button
                  key={t.targetId}
                  type="button"
                  onClick={() => handleFetchChembl(t.targetId)}
                  disabled={extLoading === t.targetId}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  {extLoading === t.targetId && <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />}
                  <span>جلب {t.targetId}</span>
                </button>
              ))}
            </div>
            {Object.values(chemblData).map((entry) => (
              <div key={entry.chemblId} className="text-xs p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <p className="font-mono font-semibold text-slate-900" dir="ltr">
                  {entry.chemblId} · {entry.targetType}
                </p>
                <p className="text-slate-600" dir="ltr">{entry.prefName} ({entry.organism})</p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">06. ربط خادم Pharma SDL الفعلي (FastAPI)</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            أدخل رابط خادم <span className="font-mono">pharma_sdl.api</span> المشغَّل لديك لفحصه حيّاً. لا يُحفظ مفتاح API في التخزين المحلي ويُستخدم في الذاكرة فقط للطلب الحالي.
          </p>

          <div className="space-y-3">
            <input
              type="text"
              dir="ltr"
              value={backendUrl}
              onChange={(e) => setBackendUrl(e.target.value)}
              placeholder="http://127.0.0.1:8000"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
            />
            <input
              type="password"
              dir="ltr"
              value={backendApiKey}
              onChange={(e) => setBackendApiKey(e.target.value)}
              placeholder="X-API-Key (اختياري — في الذاكرة فقط)"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
                {(['/health', '/targets', '/ryko/catalog'] as const).map((ep) => (
                  <button
                    key={ep}
                    type="button"
                    onClick={() => setProbeEndpoint(ep)}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md cursor-pointer ${
                      probeEndpoint === ep ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-600'
                    }`}
                  >
                    {ep}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleProbeBackend}
                disabled={probeLoading}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg cursor-pointer whitespace-nowrap"
              >
                {probeLoading && <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />}
                <span>اختبار الاتصال</span>
              </button>
            </div>
          </div>

          {probeResult && (
            <div
              className={`p-3 rounded-lg border text-xs space-y-2 ${
                probeResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <p className="font-semibold">{probeResult.summary}</p>
              <p className="font-mono text-[11px]" dir="ltr">{probeResult.url}</p>
              {probeResult.rawPreview && (
                <pre dir="ltr" className="text-[11px] font-mono bg-white/80 p-2 rounded overflow-x-auto max-h-32">
                  {probeResult.rawPreview}
                </pre>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
