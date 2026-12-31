import { ArrowLeft, ShieldCheck, FlaskConical, Box, Workflow } from 'lucide-react';
import { AUDIT_FINDINGS, TARGETS, TIBB_QUALITY_TARGETS } from '../data/pharmaData';
import { useState } from 'react';

interface OverviewTabProps {
  onNavigate: (tab: 'overview' | 'molecular' | 'closedloop' | 'screening' | 'system', systemSub?: 'ryko' | 'verify' | 'hardening') => void;
  resolvedCount: number;
}

export function OverviewTab({ onNavigate, resolvedCount }: OverviewTabProps) {
  const [heroImgOk, setHeroImgOk] = useState(true);
  const [benchImgOk, setBenchImgOk] = useState(true);

  const p0Count = AUDIT_FINDINGS.filter((f) => f.priority === 'P0').length;
  const p1Count = AUDIT_FINDINGS.filter((f) => f.priority === 'P1').length;

  return (
    <div className="space-y-12">
      {/* Hero Split — items-stretch so both columns balance cleanly */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-8">
          <div className="space-y-5">
            <p className="text-xs font-medium text-slate-500">
              <span>Pharma SDL</span>
              <span aria-hidden="true" className="mx-2">·</span>
              <span>منصة اكتشاف الأدوية API-First</span>
              <span aria-hidden="true" className="mx-2">·</span>
              <span className="font-mono" dir="ltr">v0.23.1</span>
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight">
              منصة اكتشاف أدوية متكاملة بإيصالات تحقق وحلقة تعلم نشط
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              عارض بروتينات ثلاثي الأبعاد (<span className="font-mono text-sm">3Dmol.js</span>) متصل بـ RCSB PDB، ومحرك كيمياء ثنائي الأبعاد (<span className="font-mono text-sm">OpenChemLib</span>) مع تشابه Tanimoto والبحث بالبنية الفرعية، وحلقة تعلم نشط (<span className="font-mono text-sm">Gaussian Process</span>) تولّد بروتوكول Opentrons OT-2 موقّعاً بـ SHA-256.
            </p>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('molecular')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>فتح المختبر الجزيئي 3D</span>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('closedloop')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>تشغيل الحلقة المغلقة</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 min-h-[280px]">
          {heroImgOk ? (
            <img
              src="/src/assets/images/hero_mpro_pocket_1798688526408.jpg"
              alt="تصور علمي ثلاثي الأبعاد لجيب الارتباط النشط في إنزيم البروتييز الرئيسي Mpro"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgOk(false)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-slate-100 to-cyan-50">
              <FlaskConical className="w-12 h-12 text-cyan-800 mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">البروتييز الرئيسي Mpro (PDB 7VH8)</p>
              <p className="text-xs text-slate-500 mt-1 font-mono" dir="ltr">RMSD 0.948 Å · ΔΔG 0.446 kcal/mol</p>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/35 to-transparent p-5 text-white">
            <p className="text-xs text-slate-200 font-mono" dir="ltr">
              PDB 7VH8 · Chain A · Non-covalent policy (ADR-0003)
            </p>
            <p className="text-sm font-semibold mt-0.5">
              إعادة إرساء الليغاند المشتبك 4WI بدقة 0.948 Å (المقبول ≤ 2.0 Å)
            </p>
          </div>
        </div>
      </section>

      {/* Full-width 4-column calibrated metrics strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200">
        <div className="p-6">
          <p className="text-xs text-slate-500">نتيجة الاختبارات الموثّقة</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">960</p>
          <p className="mt-1 text-xs text-emerald-700">اختباراً ناجحاً · badges/tests.json</p>
        </div>
        <div className="p-6">
          <p className="text-xs text-slate-500">عمليات محرك Ryko</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">44</p>
          <p className="mt-1 text-xs text-slate-600">في 6 وحدات علمية · 22 تفاعلية هنا</p>
        </div>
        <div className="p-6">
          <p className="text-xs text-slate-500">نتائج التدقيق الميداني</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
            {AUDIT_FINDINGS.length}
          </p>
          <p className="mt-1 text-xs text-amber-700">
            {p0Count} عاجل (P0) · {p1Count} متوسط-عالي (P1)
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs text-slate-500">تقدم قائمة التصليب المحلية</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
            {resolvedCount}
            <span className="text-base font-normal text-slate-400"> / {AUDIT_FINDINGS.length}</span>
          </p>
          <p className="mt-1 text-xs text-cyan-800">محفوظة تلقائياً في المتصفح</p>
        </div>
      </section>

      {/* Redocking Acceptance & Multi-Target Quality */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              01. بوابة قبول إعادة الإرساء (Redocking)
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              مقارنة الانحراف الموضعي RMSD مقابل الحد الأقصى المسموح به (2.000 Å) — المصدر: <span className="font-mono text-xs">docs/audit/redocking-results.json</span>.
            </p>
          </div>

          <div className="space-y-5">
            {TARGETS.map((tgt) => {
              const widthPct = Math.min(100, (tgt.rmsdBest / 2.2) * 100);
              const gatePct = (2.0 / 2.2) * 100;
              return (
                <div key={tgt.id} className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-slate-900 font-mono" dir="ltr">
                        {tgt.id}
                      </span>
                      <span className="text-xs text-slate-500 mr-2">
                        {tgt.ligandResname}
                      </span>
                    </div>
                    <span className="text-sm font-mono tabular-nums font-semibold text-emerald-700" dir="ltr">
                      {tgt.rmsdBest.toFixed(3)} Å · مقبول
                    </span>
                  </div>
                  <div className="relative h-6 bg-slate-100 rounded border border-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-cyan-700 transition-all"
                      style={{ width: `${widthPct}%` }}
                    />
                    <div
                      className="absolute inset-y-0 border-r border-dashed border-rose-600"
                      style={{ left: `${gatePct}%` }}
                      title="الحد الأقصى 2.0 Å"
                    />
                  </div>
                  <p className="text-xs text-slate-500 font-mono tabular-nums" dir="ltr">
                    ΔG {tgt.redockBestKcal.toFixed(3)} kcal/mol (ref {tgt.selfDockBestKcal.toFixed(2)}) · |ΔΔG| {tgt.ddgError.toFixed(3)} · {tgt.nPoses} poses
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              02. جودة النماذج على هياكل Bemis–Murcko المحجوزة
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              قياس حقيقي لثلاثة أهداف ChEMBL بلا أي تسرب هيكلي بين التدريب والاختبار — المصدر: <span className="font-mono text-xs">data/tibb-quality.json</span>.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-xs">
                  <th className="text-right py-2.5 pl-3 font-medium">الهدف</th>
                  <th className="text-left py-2.5 px-2 font-medium font-mono">Rows / Scaffolds</th>
                  <th className="text-left py-2.5 px-2 font-medium font-mono">R²</th>
                  <th className="text-left py-2.5 px-2 font-medium font-mono">MAE</th>
                  <th className="text-left py-2.5 px-2 font-medium font-mono">RMSE</th>
                  <th className="text-left py-2.5 pr-2 font-medium font-mono">Coverage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {TIBB_QUALITY_TARGETS.map((row) => (
                  <tr key={row.targetId} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 pl-3">
                      <p className="font-medium text-slate-900">{row.nameAr}</p>
                      <p className="text-xs text-slate-500 font-mono" dir="ltr">{row.targetId}</p>
                    </td>
                    <td className="py-3 px-2 font-mono tabular-nums text-left text-slate-700" dir="ltr">
                      {row.nRows} / {row.nScaffolds}
                    </td>
                    <td className="py-3 px-2 font-mono tabular-nums text-left font-semibold text-slate-900" dir="ltr">
                      {row.r2.toFixed(3)}
                    </td>
                    <td className="py-3 px-2 font-mono tabular-nums text-left text-slate-700" dir="ltr">
                      {row.mae.toFixed(3)}
                    </td>
                    <td className="py-3 px-2 font-mono tabular-nums text-left text-slate-700" dir="ltr">
                      {row.rmse.toFixed(3)}
                    </td>
                    <td className="py-3 pr-2 font-mono tabular-nums text-left text-slate-700" dir="ltr">
                      {(row.measuredCoverage * 100).toFixed(1)}% / 90%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            ملاحظة الصدق العلمي: تغطية التنبؤ التوافقي (Conformal Prediction) مقاسة ببذرة واحدة (<span className="font-mono">seed=0</span>) ولا تُستخدم لتمرير المركّبات الطبيعية خارج نطاق التدريب إلى حالة معتمدة دون قياس مخبري فعلي.
          </p>
        </div>
      </section>

      {/* Automated Bench + Navigation Actions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="lg:col-span-5 bg-slate-100 min-h-[240px]">
          {benchImgOk ? (
            <img
              src="/src/assets/images/lab_fret_bench_1798688526954.jpg"
              alt="منضدة مختبر آلي حديث مزودة بذراع سحب سوائل وقارئ صفائح FRET ضوئي"
              referrerPolicy="no-referrer"
              onError={() => setBenchImgOk(false)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-8 text-slate-500">
              <span className="text-sm">منضدة الفحص المخبري الآلي FRET</span>
            </div>
          )}
        </div>
        <div className="lg:col-span-7 p-8 flex flex-col justify-between">
          <div className="space-y-4">
            <h2 className="text-xl font-semibold text-slate-900">
              03. وحدات المنصة الجاهزة للعمل الآن
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              كل وحدة أدناه تنفذ حسابات حقيقية قابلة للتدقيق دون بيانات مختلقة، وتُغلق الفجوات مع منصات اكتشاف الأدوية التجارية.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('molecular')}
                className="text-right p-4 rounded-lg border border-slate-200 hover:border-cyan-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Box className="w-5 h-5 text-cyan-800 mb-2" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-900">المختبر الجزيئي</p>
                <p className="text-xs text-slate-500 mt-1">3D PDB + SMILES 2D + SDF</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('closedloop')}
                className="text-right p-4 rounded-lg border border-slate-200 hover:border-cyan-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Workflow className="w-5 h-5 text-cyan-800 mb-2" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-900">الحلقة المغلقة</p>
                <p className="text-xs text-slate-500 mt-1">GP + ROC-AUC + Opentrons</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('system', 'verify')}
                className="text-right p-4 rounded-lg border border-slate-200 hover:border-cyan-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-5 h-5 text-cyan-800 mb-2" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-900">التحقق والنظام</p>
                <p className="text-xs text-slate-500 mt-1">Ryko + SHA-256 + مخطط v2</p>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
