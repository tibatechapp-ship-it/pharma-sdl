import { useMemo, useState } from 'react';
import { Copy, Check, Download, CheckSquare, Square } from 'lucide-react';
import { AUDIT_FINDINGS, FindingCategory, PATCH_FILES, PriorityLevel } from '../data/pharmaData';
import { downloadTextFile } from '../lib/crypto';

interface HardeningTabProps {
  resolvedIds: string[];
  onToggleResolved: (id: string) => void;
  onExportBundle: () => void;
}

export function HardeningTab({ resolvedIds, onToggleResolved, onExportBundle }: HardeningTabProps) {
  const [filter, setFilter] = useState<'ALL' | PriorityLevel | FindingCategory>('ALL');
  const [activePatchId, setActivePatchId] = useState<string>(PATCH_FILES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredFindings = useMemo(() => {
    if (filter === 'ALL') return AUDIT_FINDINGS;
    return AUDIT_FINDINGS.filter((f) => f.priority === filter || f.category === filter);
  }, [filter]);

  const activePatch = useMemo(
    () => PATCH_FILES.find((p) => p.id === activePatchId) ?? PATCH_FILES[0],
    [activePatchId]
  );

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const priorityStyle = (p: PriorityLevel) =>
    p === 'P0'
      ? 'text-rose-800 font-semibold'
      : p === 'P1'
        ? 'text-amber-800 font-semibold'
        : 'text-slate-600 font-medium';

  const progressPct = Math.round((resolvedIds.length / AUDIT_FINDINGS.length) * 100);

  return (
    <div className="space-y-10">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">التصليب الهندسي ومخطط PostgreSQL v2</h1>
          <p className="text-sm text-slate-600 mt-1">
            جميع الإصلاحات المثبتة من فحص <span className="font-mono text-xs">v0.23.1</span> جاهزة للنسخ أو التنزيل الفردي أو كحزمة واحدة.
          </p>
        </div>
        <button
          type="button"
          onClick={onExportBundle}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>تصدير حزمة الإصلاحات كاملة</span>
        </button>
      </div>

      {/* Progress bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-slate-900">تقدم إغلاق الملاحظات</span>
          <span className="font-mono tabular-nums text-cyan-800 font-semibold">
            {resolvedIds.length} / {AUDIT_FINDINGS.length} ({progressPct}%)
          </span>
        </div>
        <div className="h-2.5 bg-slate-100 rounded overflow-hidden">
          <div
            className="h-full bg-cyan-700 transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Filter Bar & Checklist */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">قائمة الفحص والإغلاق</h2>
          <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
            {(['ALL', 'P0', 'P1', 'P2', 'الأمان', 'المخطط', 'التغليف', 'الموثوقية'] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setFilter(item)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  filter === item ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item === 'ALL' ? 'الكل' : item}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {filteredFindings.map((finding) => {
            const done = resolvedIds.includes(finding.id);
            return (
              <div key={finding.id} className="py-4 flex flex-col sm:flex-row sm:items-start gap-4">
                <button
                  type="button"
                  onClick={() => onToggleResolved(finding.id)}
                  className="mt-0.5 text-cyan-800 hover:text-cyan-900 shrink-0 cursor-pointer"
                  aria-label={done ? 'إلغاء الإغلاق' : 'تحديد كمغلق'}
                >
                  {done ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-slate-400" />}
                </button>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-slate-500">{finding.id}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className={priorityStyle(finding.priority)}>{finding.priority}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-slate-600">{finding.category}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-slate-500 break-all" dir="ltr">{finding.file}</span>
                  </div>
                  <p className={`text-sm font-semibold ${done ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                    {finding.titleAr}
                  </p>
                  <p className="text-xs text-slate-600">{finding.impactAr}</p>
                  <p className="text-xs text-emerald-800">الإصلاح: {finding.fixSummaryAr}</p>
                </div>
                {finding.patchFileId && (
                  <button
                    type="button"
                    onClick={() => {
                      setActivePatchId(finding.patchFileId!);
                      document.getElementById('patch-viewer')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="self-start px-3 py-1.5 text-xs font-medium text-cyan-800 border border-slate-200 hover:border-cyan-700 hover:bg-cyan-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    عرض الكود المصحح
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Patch & Schema Viewer */}
      <section id="patch-viewer" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-semibold text-slate-500 px-3 py-2">الملفات الجاهزة للتطبيق</p>
          {PATCH_FILES.map((pf) => (
            <button
              key={pf.id}
              type="button"
              onClick={() => setActivePatchId(pf.id)}
              className={`w-full text-right px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                activePatch.id === pf.id ? 'bg-cyan-50 text-cyan-950' : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <p className="text-xs font-semibold">{pf.titleAr}</p>
              <p className="text-[11px] font-mono text-slate-500 mt-0.5 truncate" dir="ltr">
                {pf.filename}
              </p>
            </button>
          ))}
        </aside>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{activePatch.titleAr}</h2>
              <p className="text-xs font-mono text-slate-500 mt-0.5" dir="ltr">{activePatch.filename}</p>
              <p className="text-xs text-slate-600 mt-2">{activePatch.summaryAr}</p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopy(activePatch.id, activePatch.afterContent)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
              >
                {copiedId === activePatch.id ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === activePatch.id ? 'تم النسخ' : 'نسخ الملف'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const baseName = activePatch.filename.split('/').pop()?.replace(/\s.*/, '') || `${activePatch.id}.txt`;
                  downloadTextFile(baseName, activePatch.afterContent);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-rose-800">قبل الإصلاح (الخلل المرصود)</p>
            <pre
              dir="ltr"
              className="p-4 rounded-lg bg-rose-50/70 border border-rose-200 text-xs font-mono text-rose-950 overflow-x-auto leading-relaxed"
            >
              {activePatch.beforeSnippet}
            </pre>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-emerald-800">بعد الإصلاح (جاهز للتطبيق)</p>
            <pre
              dir="ltr"
              className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100 overflow-x-auto max-h-[460px] leading-relaxed"
            >
              {activePatch.afterContent}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
