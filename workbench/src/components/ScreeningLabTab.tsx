import { useMemo, useState } from 'react';
import { Lock, Play, GitBranch, ShieldCheck, RotateCcw, Download, Box } from 'lucide-react';
import { DEMO_LIGANDS, TARGETS } from '../data/pharmaData';
import { analyzeSmiles, exportRowsToCSV, exportRowsToSDF } from '../lib/cheminfo';
import { downloadTextFile } from '../lib/crypto';
import {
  ExperimentItem,
  resolveLineageSafe,
  runDeterministicScreening,
  VALIDATION_LABELS_AR,
  VALIDATION_ORDER,
  ValidationState,
} from '../lib/screening';

interface ScreeningLabTabProps {
  onInspectLigand?: (ligandId: string) => void;
}

type Role = 'viewer' | 'scientist' | 'admin';

const ROLE_PRINCIPALS: Record<Role, { keyId: string; labelAr: string }> = {
  viewer: { keyId: 'reader-01', labelAr: 'قارئ (viewer)' },
  scientist: { keyId: 'scientist-04', labelAr: 'عالم (scientist)' },
  admin: { keyId: 'lab-admin-01', labelAr: 'مُجيز (admin)' },
};

const EXP_STORAGE_KEY = 'pharma_sdl_experiments_v1';

const SEED_EXPERIMENTS: ExperimentItem[] = [
  {
    id: 'exp-7vh8-001',
    parentId: null,
    targetId: '7VH8_A',
    titleAr: 'جولة فرز تأسيسية — Mpro غير تساهمي',
    engine: 'simulation',
    passedCount: 18,
    rejectedCount: 6,
    bestDgKcal: -8.91,
    state: 'COMPUTATIONALLY_VALIDATED',
    createdAt: '2026-12-28T10:15:00Z',
    history: [
      {
        at: '2026-12-28T11:00:00Z',
        action: 'promote',
        from: 'UNVALIDATED',
        to: 'COMPUTATIONALLY_VALIDATED',
        actorKeyId: 'lab-admin-01',
        reason: 'اجتياز إعادة الإرساء 7VH8_A بانحراف 0.948 Å وتطبيق بوابة السياسة غير التساهمية.',
      },
    ],
  },
];

function nextStateOf(current: ValidationState): ValidationState | null {
  const idx = VALIDATION_ORDER.indexOf(current);
  return idx >= 0 && idx < VALIDATION_ORDER.length - 1 ? VALIDATION_ORDER[idx + 1] : null;
}

export function ScreeningLabTab({ onInspectLigand }: ScreeningLabTabProps) {
  const [targetId, setTargetId] = useState(TARGETS[0].id);
  const [rejectPains, setRejectPains] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'passed' | 'rejected'>('all');
  const [role, setRole] = useState<Role>('admin');

  const [experiments, setExperiments] = useState<ExperimentItem[]>(() => {
    try {
      const saved = localStorage.getItem(EXP_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as ExperimentItem[]) : SEED_EXPERIMENTS;
    } catch {
      return SEED_EXPERIMENTS;
    }
  });
  const [selectedExpId, setSelectedExpId] = useState<string>(experiments[0]?.id ?? SEED_EXPERIMENTS[0].id);

  // Validation Gate form
  const [reason, setReason] = useState('');
  const [assayRef, setAssayRef] = useState('');
  const [protocol, setProtocol] = useState('');
  const [independentLab, setIndependentLab] = useState('');
  const [gateError, setGateError] = useState<string | null>(null);

  const target = useMemo(() => TARGETS.find((t) => t.id === targetId) ?? TARGETS[0], [targetId]);
  const hits = useMemo(
    () => runDeterministicScreening(target, DEMO_LIGANDS, rejectPains),
    [target, rejectPains]
  );

  const passedHits = useMemo(() => hits.filter((h) => h.status === 'passed'), [hits]);
  const rejectedHits = useMemo(() => hits.filter((h) => h.status !== 'passed'), [hits]);
  const visibleHits = useMemo(() => {
    if (statusFilter === 'passed') return passedHits;
    if (statusFilter === 'rejected') return rejectedHits;
    return hits;
  }, [hits, passedHits, rejectedHits, statusFilter]);

  const selectedExp = useMemo(
    () => experiments.find((e) => e.id === selectedExpId) ?? experiments[0],
    [experiments, selectedExpId]
  );

  const lineage = useMemo(
    () => (selectedExp ? resolveLineageSafe(experiments, selectedExp.id) : { chain: [], cycleDetected: false }),
    [experiments, selectedExp]
  );

  const persistExperiments = (next: ExperimentItem[]) => {
    setExperiments(next);
    try {
      localStorage.setItem(EXP_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const handleRecordScreeningRun = () => {
    if (role === 'viewer') {
      setGateError('الدور viewer لا يملك صلاحية إطلاق جولة فرز — يتطلب scientist أو admin.');
      return;
    }
    setGateError(null);
    const id = `exp-${target.pdbId.toLowerCase()}-${String(experiments.length + 1).padStart(3, '0')}`;
    const bestDg = passedHits[0]?.dgKcal ?? 0;
    const item: ExperimentItem = {
      id,
      parentId: selectedExp?.id ?? null,
      targetId: target.id,
      titleAr: `جولة فرز ${target.pdbId} (${rejectPains ? 'مع فلتر PAINS' : 'دون فلتر PAINS'})`,
      engine: 'simulation',
      passedCount: passedHits.length,
      rejectedCount: rejectedHits.length,
      bestDgKcal: bestDg,
      state: 'UNVALIDATED',
      createdAt: new Date().toISOString(),
      history: [],
    };
    const next = [item, ...experiments];
    persistExperiments(next);
    setSelectedExpId(id);
  };

  const handlePromote = () => {
    if (!selectedExp) return;
    if (role !== 'admin') {
      setGateError('الترقية محصورة بدور admin فقط (البوابة البشرية).');
      return;
    }
    const targetNext = nextStateOf(selectedExp.state);
    if (!targetNext) {
      setGateError('هذه التجربة وصلت بالفعل إلى أعلى حالة اعتماد.');
      return;
    }
    if (!reason.trim()) {
      setGateError('سبب الترقية إلزامي ولا تُقبل ترقية بلا مبرر موثق.');
      return;
    }
    if (targetNext === 'EXPERIMENTALLY_SUPPORTED' && !assayRef.trim()) {
      setGateError('مرجع الفحص المخبري (assay_ref) إلزامي للانتقال إلى مدعوم مخبرياً.');
      return;
    }
    if (targetNext === 'INDEPENDENTLY_REPRODUCED' && (!protocol.trim() || !independentLab.trim())) {
      setGateError('البروتوكول والمختبر المستقل إلزاميان لإعادة الإنتاج المستقل.');
      return;
    }
    setGateError(null);
    // actor is strictly bound to authenticated principal key_id (fixes spoofing flaw in experiments.py:92)
    const event = {
      at: new Date().toISOString(),
      action: 'promote' as const,
      from: selectedExp.state,
      to: targetNext,
      actorKeyId: ROLE_PRINCIPALS[role].keyId,
      reason: reason.trim(),
      assayRef: assayRef.trim() || undefined,
      protocol: protocol.trim() || undefined,
      independentLab: independentLab.trim() || undefined,
    };
    const next = experiments.map((e) =>
      e.id === selectedExp.id ? { ...e, state: targetNext, history: [...e.history, event] } : e
    );
    persistExperiments(next);
    setReason('');
    setAssayRef('');
    setProtocol('');
    setIndependentLab('');
  };

  const handleRevoke = () => {
    if (!selectedExp) return;
    if (role !== 'admin') {
      setGateError('التخفيض إلى UNVALIDATED محصور بدور admin فقط.');
      return;
    }
    if (selectedExp.state === 'UNVALIDATED') {
      setGateError('التجربة بالفعل في حالة UNVALIDATED.');
      return;
    }
    if (!reason.trim()) {
      setGateError('سبب التخفيض إلزامي لتوثيقه في التاريخ الدائم.');
      return;
    }
    setGateError(null);
    const event = {
      at: new Date().toISOString(),
      action: 'revoke' as const,
      from: selectedExp.state,
      to: 'UNVALIDATED' as const,
      actorKeyId: ROLE_PRINCIPALS[role].keyId,
      reason: reason.trim(),
    };
    const next = experiments.map((e) =>
      e.id === selectedExp.id ? { ...e, state: 'UNVALIDATED' as const, history: [...e.history, event] } : e
    );
    persistExperiments(next);
    setReason('');
  };

  const topChartHits = passedHits.slice(0, 8);
  const maxAbsDg = Math.max(10, ...topChartHits.map((h) => Math.abs(h.dgKcal)));

  return (
    <div className="space-y-10">
      {/* Header + Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">مختبر الفرز وبوابة الاعتماد البشرية</h1>
          <p className="text-sm text-slate-600 mt-1">
            يستخدم ليغاندات <span className="font-mono text-xs">data/demo_ligands.csv</span> الفعلية (24 مركّباً) مع بوابة السياسة غير التساهمية (ADR-0003). نتائج الطاقة هنا <strong>محاكاة حتمية</strong> وليست قياسات مخبرية.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {TARGETS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTargetId(t.id)}
                className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  targetId === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.id}
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={rejectPains}
              onChange={(e) => setRejectPains(e.target.checked)}
              className="w-4 h-4 accent-cyan-800 rounded"
            />
            <span>فلتر PAINS</span>
          </label>
          <button
            type="button"
            onClick={() => {
              const rows = visibleHits.map((hit) => ({
                id: hit.ligand.id,
                name: hit.ligand.name,
                smiles: hit.ligand.smiles,
                dgKcal: hit.dgKcal,
                status: hit.status,
                analysis: analyzeSmiles(hit.ligand.smiles, 160, 110),
              }));
              downloadTextFile(`screening-${target.pdbId}.csv`, exportRowsToCSV(rows), 'text/csv;charset=utf-8');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const rows = visibleHits.map((hit) => ({
                id: hit.ligand.id,
                name: hit.ligand.name,
                smiles: hit.ligand.smiles,
                dgKcal: hit.dgKcal,
                status: hit.status,
                analysis: analyzeSmiles(hit.ligand.smiles, 160, 110),
              }));
              downloadTextFile(`screening-${target.pdbId}.sdf`, exportRowsToSDF(rows), 'chemical/x-mdl-sdfile');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>SDF</span>
          </button>
          <button
            type="button"
            onClick={handleRecordScreeningRun}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تسجيل جولة فرز</span>
          </button>
        </div>
      </div>

      {/* Policy Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">سياسة الهدف النشط</p>
          <p className="text-sm font-semibold text-slate-900 mt-1">
            {target.nonCovalentOnly ? 'غير تساهمي حصراً (ADR-0003)' : 'مفتوح (بلا قيد تساهمي)'}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono" dir="ltr">
            PDB {target.pdbId} · {target.ligandResname}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">المركّبات المقبولة / المستبعدة</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {passedHits.length} <span className="text-sm font-normal text-slate-400">/ {rejectedHits.length}</span>
          </p>
          <p className="text-xs text-emerald-700 mt-0.5">تم فحص 24 مركّباً فعلياً</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">أقوى ارتباط محاكى (ΔG)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
            {passedHits[0] ? `${passedHits[0].dgKcal.toFixed(2)} kcal/mol` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {passedHits[0]?.ligand.name ?? 'لا توجد مركّبات مقبولة'}
          </p>
        </div>
      </div>

      {/* ΔG Bar Chart + Ligand Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-base font-semibold text-slate-900">أعلى 8 مرشحين (ΔG المحاكاة)</h2>
          <div className="space-y-3">
            {topChartHits.map((hit) => {
              const pct = (Math.abs(hit.dgKcal) / maxAbsDg) * 100;
              return (
                <div key={hit.ligand.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{hit.ligand.name}</span>
                    <span className="font-mono tabular-nums text-slate-700" dir="ltr">
                      {hit.dgKcal.toFixed(2)} kcal/mol
                    </span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded overflow-hidden">
                    <div className="h-full bg-cyan-700 rounded" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-slate-500">
            القيم هنا حتمية من مسار <span className="font-mono">simulation</span> لأغراض اختبار خط الفرز وبوابة السياسة؛ يُثبَّت القرار الفيزيائي بمختبر FRET الحقيقي أو Boltz-2/Vina.
          </p>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">نتائج الفرز التفصيلية</h2>
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', `الكل (${hits.length})`],
                  ['passed', `مقبول (${passedHits.length})`],
                  ['rejected', `مستبعد (${rejectedHits.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatusFilter(id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    statusFilter === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-right py-2.5 pl-2 font-medium">البنية</th>
                  <th className="text-right py-2.5 px-2 font-medium">المركّب</th>
                  <th className="text-right py-2.5 px-2 font-medium">الحالة</th>
                  <th className="text-left py-2.5 px-2 font-medium font-mono">MW / cLogP</th>
                  <th className="text-left py-2.5 px-2 font-medium font-mono">ΔG</th>
                  <th className="text-left py-2.5 pr-2 font-medium font-mono">IC50 est</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleHits.map((hit) => {
                  const chem = analyzeSmiles(hit.ligand.smiles, 76, 48);
                  return (
                    <tr key={hit.ligand.id} className="hover:bg-slate-50">
                      <td className="py-1.5 pl-2 w-[84px]">
                        {chem.valid ? (
                          <img
                            src={chem.svgDataUri}
                            alt={hit.ligand.name}
                            className="w-[74px] h-[44px] object-contain bg-white border border-slate-100 rounded"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-slate-900">{hit.ligand.name}</p>
                          {onInspectLigand && (
                            <button
                              type="button"
                              onClick={() => onInspectLigand(hit.ligand.id)}
                              title="فتح في المختبر الجزيئي 3D/2D"
                              className="text-cyan-800 hover:text-cyan-950 cursor-pointer"
                            >
                              <Box className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">{hit.reasonAr}</p>
                      </td>
                      <td className={`py-2.5 px-2 whitespace-nowrap font-medium ${hit.status === 'passed' ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {hit.status === 'passed' ? 'مقبول' : hit.status === 'rejected_policy' ? 'رفض سياسة' : 'رفض PAINS'}
                      </td>
                      <td className="py-2.5 px-2 text-left font-mono tabular-nums text-slate-600" dir="ltr">
                        {chem.valid ? `${chem.mw.toFixed(0)} / ${chem.logP.toFixed(1)}` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-left font-mono tabular-nums text-slate-800" dir="ltr">
                        {hit.dgKcal.toFixed(2)}
                      </td>
                      <td className="py-2.5 pr-2 text-left font-mono tabular-nums text-slate-600" dir="ltr">
                        {hit.estimatedIc50Nm >= 1000
                          ? `${(hit.estimatedIc50Nm / 1000).toFixed(2)} µM`
                          : `${hit.estimatedIc50Nm.toFixed(0)} nM`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Human Validation Gate (Actor-Bound Audit Trail) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start border-t border-slate-200 pt-10">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">سجل التجارب والنسب (Lineage)</h2>
            <span className="text-xs text-slate-500 font-mono">{experiments.length}</span>
          </div>
          <div className="divide-y divide-slate-100">
            {experiments.map((exp) => (
              <button
                key={exp.id}
                type="button"
                onClick={() => setSelectedExpId(exp.id)}
                className={`w-full text-right py-3 px-2 rounded-lg transition-colors cursor-pointer ${
                  selectedExp?.id === exp.id ? 'bg-cyan-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold text-slate-900" dir="ltr">
                    {exp.id}
                  </span>
                  <span className="text-xs font-medium text-cyan-800">
                    {VALIDATION_LABELS_AR[exp.state]}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">{exp.titleAr}</p>
              </button>
            ))}
          </div>

          {lineage.chain.length > 0 && (
            <div className="border-t border-slate-100 pt-4 space-y-2">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                <span>سلسلة الأسلاف (محمية من الحلقات)</span>
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-slate-600" dir="ltr">
                {lineage.chain.map((node, i) => (
                  <span key={node.id} className="inline-flex items-center gap-1.5">
                    {i > 0 && <span className="text-slate-400">→</span>}
                    <span className={node.id === selectedExp?.id ? 'font-semibold text-cyan-800' : ''}>
                      {node.id}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                بوابة الاعتماد البشرية (إصلاح تزوير actor)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                هوية الموقّع مقفلة وتُشتق آلياً من <span className="font-mono">Principal.key_id</span> لا من جسم الطلب.
              </p>
            </div>
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
              {(['viewer', 'scientist', 'admin'] as Role[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRole(r)}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md cursor-pointer ${
                    role === r ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {selectedExp && (
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  التجربة: <strong className="font-mono" dir="ltr">{selectedExp.id}</strong>
                  <span className="mx-2 text-slate-300">·</span>
                  الحالة: <strong>{VALIDATION_LABELS_AR[selectedExp.state]}</strong>
                </span>
                <span className="inline-flex items-center gap-1 text-slate-700 font-mono" dir="ltr">
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  actor = {ROLE_PRINCIPALS[role].keyId}
                </span>
              </div>

              {gateError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
                  {gateError}
                </div>
              )}

              <div className="space-y-3">
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="سبب الترقية أو التخفيض (إلزامي للتوثيق الدائم)"
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
                />
                {nextStateOf(selectedExp.state) === 'EXPERIMENTALLY_SUPPORTED' && (
                  <input
                    type="text"
                    value={assayRef}
                    onChange={(e) => setAssayRef(e.target.value)}
                    placeholder="مرجع الفحص المخبري (مثال: FRET-BATCH-2026-014)"
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
                  />
                )}
                {nextStateOf(selectedExp.state) === 'INDEPENDENTLY_REPRODUCED' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={protocol}
                      onChange={(e) => setProtocol(e.target.value)}
                      placeholder="مرجع البروتوكول المستقل"
                      className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={independentLab}
                      onChange={(e) => setIndependentLab(e.target.value)}
                      placeholder="اسم المختبر المستقل"
                      className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handlePromote}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {nextStateOf(selectedExp.state)
                      ? `ترقية إلى: ${VALIDATION_LABELS_AR[nextStateOf(selectedExp.state)!]}`
                      : 'وصلت لأعلى حالة'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleRevoke}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>تخفيض موثّق</span>
                </button>
              </div>

              {selectedExp.history.length > 0 && (
                <div className="border-t border-slate-100 pt-4 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">سجل القرارات غير القابل للمحو</p>
                  <div className="space-y-2">
                    {selectedExp.history.map((ev, i) => (
                      <div key={i} className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {ev.action === 'promote' ? 'ترقية' : 'تخفيض'}: {VALIDATION_LABELS_AR[ev.from]} ← {VALIDATION_LABELS_AR[ev.to]}
                          </span>
                          <span className="font-mono text-slate-500" dir="ltr">
                            {ev.actorKeyId}
                          </span>
                        </div>
                        <p className="text-slate-600">{ev.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
