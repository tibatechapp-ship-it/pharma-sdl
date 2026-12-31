import { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, FileWarning, RotateCcw } from 'lucide-react';
import { constantTimeEqual, sha256Hex, stableStringify } from '../lib/crypto';
import { SAMPLE_SPARK_ANCHOR } from '../data/pharmaData';
import { buildRykoReceipt, RYKO_OPS } from '../lib/rykoEngine';

interface VerifyResult {
  kind: string;
  ok: boolean;
  stored: string;
  computed: string;
  canonical: string;
}

interface VerifyTabProps {
  initialInput?: string;
}

function collectReceipts(node: unknown): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  if (Array.isArray(node)) {
    for (const item of node) {
      found.push(...collectReceipts(item));
    }
    return found;
  }
  if (node && typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    if (typeof rec.digest === 'string') {
      found.push(rec);
    } else {
      for (const value of Object.values(rec)) {
        if (value && typeof value === 'object') {
          found.push(...collectReceipts(value));
        }
      }
    }
  }
  return found;
}

function receiptLabel(r: Record<string, unknown>): string {
  if ('pmid' in r) return `مرساة أدبية · PMID ${String(r.pmid)}`;
  if ('module' in r && 'op' in r) return `إيصال ${String(r.module)}.${String(r.op)}`;
  return 'إيصال';
}

export function VerifyTab({ initialInput }: VerifyTabProps) {
  const [rawText, setRawText] = useState(initialInput ?? '');
  const [results, setResults] = useState<VerifyResult[] | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  useEffect(() => {
    if (initialInput) {
      setRawText(initialInput);
      void runVerify(initialInput);
    }
  }, [initialInput]);

  const runVerify = async (text: string) => {
    setParseError(null);
    setResults(null);
    const trimmed = text.trim();
    if (!trimmed) {
      setParseError('ألصق إيصالاً بتنسيق JSON أولاً.');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      setParseError(`إدخال JSON غير سليم: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    const items = collectReceipts(parsed);
    if (items.length === 0) {
      setParseError('لم يُعثر على أي إيصال يحمل حقلاً باسم digest.');
      return;
    }
    const out: VerifyResult[] = [];
    for (const r of items) {
      const stored = String(r.digest ?? '');
      const clone: Record<string, unknown> = { ...r };
      delete clone.digest;
      const canonical = stableStringify(clone);
      const computed = await sha256Hex(canonical);
      out.push({
        kind: receiptLabel(r),
        ok: constantTimeEqual(stored, computed),
        stored,
        computed,
        canonical,
      });
    }
    setResults(out);
  };

  const loadValidRyko = async () => {
    const op = RYKO_OPS.find((o) => o.op === 'cheng_prusoff_ki')!;
    const { receipt } = await buildRykoReceipt(op, { ic50: 45, ligand_nm: 100, kd_nm: 50 });
    const txt = JSON.stringify(receipt, null, 2);
    setRawText(txt);
    await runVerify(txt);
  };

  const loadTampered = async () => {
    const op = RYKO_OPS.find((o) => o.op === 'cheng_prusoff_ki')!;
    const { receipt } = await buildRykoReceipt(op, { ic50: 45, ligand_nm: 100, kd_nm: 50 });
    const tampered = { ...receipt, value: 999.99 };
    const txt = JSON.stringify(tampered, null, 2);
    setRawText(txt);
    await runVerify(txt);
  };

  const loadSparkAnchor = async () => {
    const canonical = stableStringify(SAMPLE_SPARK_ANCHOR);
    const digest = await sha256Hex(canonical);
    const txt = JSON.stringify({ ...SAMPLE_SPARK_ANCHOR, digest }, null, 2);
    setRawText(txt);
    await runVerify(txt);
  };

  const loadXssPayloadTest = async () => {
    const malicious = {
      module: '<img src=x onerror="alert(1)">',
      op: '<script>window.__xss=true</script>',
      value: 42,
      digest: '<svg onload=alert(1)>bad_digest',
    };
    const txt = JSON.stringify(malicious, null, 2);
    setRawText(txt);
    await runVerify(txt);
  };

  const goodCount = results?.filter((r) => r.ok).length ?? 0;

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="text-2xl font-bold text-slate-900">
          مدقق الإيصالات المحصّن (XSS-Safe)
        </h1>
        <p className="text-sm text-slate-600 mt-1 max-w-3xl">
          يعالج هذا المدقق ثغرة حقن السكربت المكتشفة في <span className="font-mono text-xs">docs/verify.html</span>: تُعرض جميع القيم النصية وحقول الإيصالات عبر ربط JSX الآمن دون استخدام innerHTML مطلقاً، مع مقارنة البصمة بـ SHA-256 بزمن ثابت.
        </p>
      </div>

      {/* Presets bar */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void loadValidRyko()}
          className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg text-slate-800 cursor-pointer"
        >
          إيصال Ryko سليم
        </button>
        <button
          type="button"
          onClick={() => void loadTampered()}
          className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg text-slate-800 cursor-pointer"
        >
          تجربة إيصال مُعدَّل
        </button>
        <button
          type="button"
          onClick={() => void loadSparkAnchor()}
          className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-50 rounded-lg text-slate-800 cursor-pointer"
        >
          مرساة أدبية (PMID 39106202)
        </button>
        <button
          type="button"
          onClick={() => void loadXssPayloadTest()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg text-amber-900 cursor-pointer"
        >
          <FileWarning className="w-3.5 h-3.5" aria-hidden="true" />
          <span>اختبار حمولة XSS</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <label htmlFor="verify-json" className="block text-sm font-semibold text-slate-900">
            نص الإيصال (JSON)
          </label>
          <textarea
            id="verify-json"
            rows={13}
            dir="ltr"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder='{"module":"pharma","op":"cheng_prusoff_ki", ... ,"digest":"..."}'
            className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
          />
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void runVerify(rawText)}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg transition-colors cursor-pointer"
            >
              فحص البصمة الآن
            </button>
            <button
              type="button"
              onClick={() => {
                setRawText('');
                setResults(null);
                setParseError(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>مسح</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 space-y-4">
          {parseError && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-5 text-sm text-rose-900">
              {parseError}
            </div>
          )}

          {results ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div
                className={`flex items-center gap-3 p-4 rounded-lg border text-sm font-semibold ${
                  goodCount === results.length
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {goodCount === results.length ? (
                  <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {goodCount === results.length
                    ? `${goodCount} من ${results.length} إيصالات سليمة — البصمة مطابقة حرفياً.`
                    : `${goodCount} من ${results.length} فقط سليمة — تم رصد تعديل أو عدم تطابق في البصمة.`}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="text-right py-2 pl-2 font-medium">الإيصال</th>
                      <th className="text-right py-2 px-2 font-medium">الحكم</th>
                      <th className="text-left py-2 px-2 font-medium font-mono">المخزنة</th>
                      <th className="text-left py-2 pr-2 font-medium font-mono">المحسوبة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {results.map((res, i) => (
                      <tr key={i}>
                        <td className="py-2.5 pl-2 font-mono text-slate-800 break-all max-w-[180px]">
                          {res.kind}
                        </td>
                        <td className={`py-2.5 px-2 font-semibold whitespace-nowrap ${res.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {res.ok ? 'سليم ✓' : 'مُعدَّل ✗'}
                        </td>
                        <td className="py-2.5 px-2 font-mono text-slate-600 text-left" dir="ltr">
                          {res.stored.slice(0, 14)}…
                        </td>
                        <td className="py-2.5 pr-2 font-mono text-slate-600 text-left" dir="ltr">
                          {res.computed.slice(0, 14)}…
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-4">
                <p className="text-xs font-medium text-slate-600">الصيغة القانونية المرتبة (Canonical JSON)</p>
                {results.map((res, i) => (
                  <pre
                    key={i}
                    dir="ltr"
                    className="p-3 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] text-slate-800 overflow-x-auto whitespace-pre-wrap break-all"
                  >
                    {res.canonical}
                    {'\n\nsha256 = '}
                    {res.computed}
                  </pre>
                ))}
              </div>
            </div>
          ) : !parseError ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              اختر أحد الأمثلة الجاهزة أعلاه أو الصق إيصال JSON للتحقق من بصمته هنا. جرّب «اختبار حمولة XSS» للتأكد من أن الوسوم الخبيثة تُعرض كنص صامت آمن.
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
