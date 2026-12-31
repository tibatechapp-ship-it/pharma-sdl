import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import * as $3Dmol from '3dmol';
import {
  Box,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  ZoomIn,
  AlertTriangle,
  CheckCircle2,
  Upload,
} from 'lucide-react';
import { DEMO_LIGANDS, DemoLigand, TARGETS } from '../data/pharmaData';
import {
  analyzeSmiles,
  computeSarEfficiency,
  exportRowsToCSV,
  exportRowsToSDF,
  matchesSubstructure,
  parseLibraryUpload,
  smilesToMolfile,
  tanimotoSimilarity,
} from '../lib/cheminfo';
import { downloadTextFile } from '../lib/crypto';
import { fetchRcsbEntry, fetchRcsbPdbFile, RcsbEntrySummary } from '../lib/liveIntegrations';
import { extractPocketInteractions, PocketInteraction } from '../lib/pdbInteractions';
import { runDeterministicScreening } from '../lib/screening';

interface MolecularLabTabProps {
  initialLigandId?: string;
}

const SUBSTRUCTURE_PRESETS: { label: string; smiles: string }[] = [
  { label: 'الكل', smiles: '' },
  { label: 'حلقة بنزين', smiles: 'c1ccccc1' },
  { label: 'أميد (C(=O)N)', smiles: 'C(=O)N' },
  { label: 'بيريدين', smiles: 'c1ccncc1' },
  { label: 'حمض كربوكسيلي', smiles: 'C(=O)O' },
];

const INTERACTION_COLORS: Record<PocketInteraction['kind'], string> = {
  hbond: '#fbbf24', // amber dashed
  ionic: '#f43f5e', // rose
  halogen: '#38bdf8', // sky
  hydrophobic: '#a3e635', // lime
};

export function MolecularLabTab({ initialLigandId }: MolecularLabTabProps) {
  const [targetId, setTargetId] = useState(TARGETS[0].id);
  const target = useMemo(() => TARGETS.find((t) => t.id === targetId) ?? TARGETS[0], [targetId]);

  // Library state (built-in 24 OR uploaded bulk SDF/CSV up to 500)
  const [library, setLibrary] = useState<DemoLigand[]>(DEMO_LIGANDS);
  const [uploadStatus, setUploadStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 3D Viewer state
  const viewerContainerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<$3Dmol.GLViewer | null>(null);
  const pdbCacheRef = useRef<Map<string, string>>(new Map());
  const [pdbLoading, setPdbLoading] = useState(false);
  const [pdbError, setPdbError] = useState<string | null>(null);
  const [pdbLoaded, setPdbLoaded] = useState(false);
  const [pdbRetryTick, setPdbRetryTick] = useState(0);
  const [rcsbMeta, setRcsbMeta] = useState<RcsbEntrySummary | null>(null);
  const [interactions, setInteractions] = useState<PocketInteraction[]>([]);
  const [showInteractions, setShowInteractions] = useState(true);
  const [showSurface, setShowSurface] = useState(false);
  const [showBox, setShowBox] = useState(true);
  const [proteinStyle, setProteinStyle] = useState<'cartoon' | 'stick'>('cartoon');
  const [isSpinning, setIsSpinning] = useState(false);

  // 2D Chemistry / SMILES / Substructure / Tanimoto / SAR Pair state
  const [selectedId, setSelectedId] = useState<string>(initialLigandId ?? DEMO_LIGANDS[0].id);
  const [compareId, setCompareId] = useState<string>(DEMO_LIGANDS[1].id);
  const [customSmiles, setCustomSmiles] = useState<string>(
    (DEMO_LIGANDS.find((l) => l.id === initialLigandId) ?? DEMO_LIGANDS[0]).smiles
  );
  const [substructureQuery, setSubstructureQuery] = useState<string>('');
  const [searchText, setSearchText] = useState<string>('');

  useEffect(() => {
    if (!initialLigandId) return;
    const found = library.find((l) => l.id === initialLigandId);
    if (found) {
      setSelectedId(found.id);
      setCustomSmiles(found.smiles);
    }
  }, [initialLigandId, library]);

  // Initialize & load 3Dmol scene with real PDB interaction geometry
  useEffect(() => {
    const container = viewerContainerRef.current;
    if (!container) return;

    let cancelled = false;
    setPdbError(null);
    setPdbLoaded(false);

    if (!viewerRef.current) {
      viewerRef.current = $3Dmol.createViewer(container, {
        backgroundColor: '#0f172a',
        antialias: true,
      });
    }
    const viewer = viewerRef.current;

    const renderScene = (pdbText: string | null) => {
      if (cancelled || !viewerRef.current) return;
      viewer.clear();
      viewer.removeAllSurfaces();
      viewer.removeAllShapes();
      viewer.removeAllLabels();

      let detected: PocketInteraction[] = [];

      if (pdbText) {
        viewer.addModel(pdbText, 'pdb');
        if (proteinStyle === 'cartoon') {
          viewer.setStyle({ hetflag: false }, { cartoon: { color: '#64748b', opacity: 0.85 } });
        } else {
          viewer.setStyle({ hetflag: false }, { stick: { colorscheme: 'cyanCarbon', radius: 0.14 } });
        }

        const ligSel = { resn: target.ligandResname };
        viewer.setStyle(ligSel, {
          stick: { colorscheme: 'greenCarbon', radius: 0.28 },
          sphere: { scale: 0.26, colorscheme: 'greenCarbon' },
        });
        viewer.setStyle(
          { hetflag: false, within: { distance: 5.5, sel: ligSel } },
          {
            cartoon: { color: '#38bdf8' },
            stick: { colorscheme: 'default', radius: 0.14, opacity: 0.85 },
          }
        );

        detected = extractPocketInteractions(pdbText, target.ligandResname, 'A');
        setInteractions(detected);

        if (showInteractions && detected.length > 0) {
          for (const ix of detected.slice(0, 10)) {
            if (ix.kind === 'hydrophobic') continue;
            const color = INTERACTION_COLORS[ix.kind];
            viewer.addCylinder({
              start: ix.from,
              end: ix.to,
              radius: 0.06,
              color,
              dashed: true,
              fromCap: 1,
              toCap: 1,
            });
            const mid = {
              x: (ix.from.x + ix.to.x) / 2,
              y: (ix.from.y + ix.to.y) / 2,
              z: (ix.from.z + ix.to.z) / 2,
            };
            viewer.addLabel(`${ix.proteinRes.split(':')[0]} ${ix.distanceA.toFixed(2)}Å`, {
              position: mid,
              fontSize: 10,
              fontColor: color,
              backgroundColor: 'rgba(15,23,42,0.78)',
              backgroundOpacity: 0.78,
              inFront: true,
            });
          }
        }

        if (showSurface) {
          viewer.addSurface(
            $3Dmol.SurfaceType.VDW,
            { opacity: 0.24, color: '#e2e8f0' },
            { hetflag: false, within: { distance: 7, sel: ligSel } }
          );
        }
      } else {
        setInteractions([]);
      }

      if (showBox) {
        viewer.addBox({
          center: { x: target.center[0], y: target.center[1], z: target.center[2] },
          dimensions: { w: target.boxSize[0], h: target.boxSize[1], d: target.boxSize[2] },
          color: '#22d3ee',
          opacity: 0.14,
          wireframe: true,
        });
        if (!pdbText) {
          viewer.addSphere({
            center: { x: target.center[0], y: target.center[1], z: target.center[2] },
            radius: 1.4,
            color: '#22d3ee',
            opacity: 0.9,
          });
        }
      }

      if (pdbText) viewer.zoomTo({ resn: target.ligandResname }, 400);
      else viewer.zoomTo();
      viewer.spin(isSpinning ? 'y' : false, 0.45);
      viewer.render();
    };

    const load = async () => {
      setPdbLoading(true);
      try {
        let pdbText = pdbCacheRef.current.get(target.pdbId) ?? null;
        if (!pdbText) {
          const [downloaded, meta] = await Promise.all([
            fetchRcsbPdbFile(target.pdbId),
            fetchRcsbEntry(target.pdbId).catch(() => null),
          ]);
          pdbText = downloaded;
          pdbCacheRef.current.set(target.pdbId, downloaded);
          if (!cancelled && meta) setRcsbMeta(meta);
        } else {
          fetchRcsbEntry(target.pdbId)
            .then((meta) => {
              if (!cancelled) setRcsbMeta(meta);
            })
            .catch(() => {});
        }
        if (!cancelled) {
          setPdbLoaded(true);
          renderScene(pdbText);
        }
      } catch (err) {
        if (!cancelled) {
          setPdbError(
            err instanceof Error
              ? `تعذر تحميل إحداثيات PDB من RCSB (${err.message}). يظهر صندوق جيب الالتحام الفعلي فقط.`
              : 'تعذر تحميل إحداثيات PDB من RCSB.'
          );
          renderScene(null);
        }
      } finally {
        if (!cancelled) setPdbLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [target, showSurface, showBox, showInteractions, proteinStyle, isSpinning, pdbRetryTick]);

  useEffect(() => {
    return () => {
      if (viewerRef.current) {
        viewerRef.current.clear();
        viewerRef.current = null;
      }
    };
  }, []);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseLibraryUpload(file.name, text, 500);
      if (parsed.error || parsed.ligands.length === 0) {
        setUploadStatus({ text: parsed.error ?? 'لم تُقرأ أي مركبات صالحة.', error: true });
      } else {
        setLibrary(parsed.ligands);
        setSelectedId(parsed.ligands[0].id);
        setCustomSmiles(parsed.ligands[0].smiles);
        if (parsed.ligands[1]) setCompareId(parsed.ligands[1].id);
        setUploadStatus({
          text: `تم استيراد ${parsed.ligands.length} مركّباً من ${file.name}${parsed.skipped ? ` (تخطي ${parsed.skipped} صفاً غير صالح)` : ''}.`,
        });
      }
    } catch {
      setUploadStatus({ text: 'تعذرت قراءة الملف المحلي.', error: true });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleZoomPocket = () => {
    const v = viewerRef.current;
    if (!v) return;
    if (pdbLoaded) v.zoomTo({ resn: target.ligandResname }, 450);
    else v.zoomTo();
    v.render();
  };

  const handleResetView = () => {
    const v = viewerRef.current;
    if (!v) return;
    v.zoomTo(undefined, 450);
    v.render();
  };

  const activeAnalysis = useMemo(() => analyzeSmiles(customSmiles, 340, 220), [customSmiles]);
  const screeningHits = useMemo(
    () => runDeterministicScreening(target, library, true),
    [target, library]
  );

  const activeHit = useMemo(
    () => screeningHits.find((h) => h.ligand.id === selectedId) ?? screeningHits[0],
    [screeningHits, selectedId]
  );
  const compareHit = useMemo(
    () => screeningHits.find((h) => h.ligand.id === compareId) ?? screeningHits[1] ?? screeningHits[0],
    [screeningHits, compareId]
  );
  const compareAnalysis = useMemo(
    () => (compareHit ? analyzeSmiles(compareHit.ligand.smiles, 240, 150) : null),
    [compareHit]
  );

  const activeSar = useMemo(
    () =>
      activeAnalysis.valid && activeHit
        ? computeSarEfficiency(activeHit.dgKcal, activeAnalysis.heavyAtoms, activeAnalysis.logP)
        : null,
    [activeAnalysis, activeHit]
  );
  const compareSar = useMemo(
    () =>
      compareAnalysis?.valid && compareHit
        ? computeSarEfficiency(compareHit.dgKcal, compareAnalysis.heavyAtoms, compareAnalysis.logP)
        : null,
    [compareAnalysis, compareHit]
  );

  const pairSimilarity = useMemo(
    () =>
      activeAnalysis.valid && compareAnalysis?.valid
        ? tanimotoSimilarity(activeAnalysis.fingerprint, compareAnalysis.fingerprint)
        : 0,
    [activeAnalysis, compareAnalysis]
  );

  const libraryRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return screeningHits
      .map((hit) => {
        const analysis = analyzeSmiles(hit.ligand.smiles, 130, 88);
        const similarity =
          activeAnalysis.valid && analysis.valid
            ? tanimotoSimilarity(activeAnalysis.fingerprint, analysis.fingerprint)
            : 0;
        const subMatch = matchesSubstructure(hit.ligand.smiles, substructureQuery);
        return { hit, analysis, similarity, subMatch };
      })
      .filter((row) => {
        if (!row.subMatch) return false;
        if (!q) return true;
        return (
          row.hit.ligand.name.toLowerCase().includes(q) ||
          row.hit.ligand.id.toLowerCase().includes(q) ||
          row.hit.ligand.smiles.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.similarity - a.similarity);
  }, [screeningHits, activeAnalysis, substructureQuery, searchText]);

  const handleExportMol = () => {
    if (!activeAnalysis.valid) return;
    const molfile = smilesToMolfile(activeAnalysis.canonicalSmiles || customSmiles);
    if (!molfile) return;
    downloadTextFile(`${selectedId || 'custom'}.mol`, molfile, 'chemical/x-mdl-molfile');
  };

  const handleExportSDF = () => {
    const sdf = exportRowsToSDF(
      libraryRows.map((r) => ({
        id: r.hit.ligand.id,
        name: r.hit.ligand.name,
        smiles: r.hit.ligand.smiles,
        dgKcal: r.hit.dgKcal,
        status: r.hit.status,
        analysis: r.analysis,
      }))
    );
    downloadTextFile(`pharma-sdl-${target.pdbId}-library.sdf`, sdf, 'chemical/x-mdl-sdfile');
  };

  const handleExportCSV = () => {
    const csv = exportRowsToCSV(
      libraryRows.map((r) => ({
        id: r.hit.ligand.id,
        name: r.hit.ligand.name,
        smiles: r.hit.ligand.smiles,
        dgKcal: r.hit.dgKcal,
        status: r.hit.status,
        analysis: r.analysis,
      }))
    );
    downloadTextFile(`pharma-sdl-${target.pdbId}-descriptors.csv`, csv, 'text/csv;charset=utf-8');
  };

  const hbondCount = interactions.filter((i) => i.kind === 'hbond' || i.kind === 'ionic').length;

  return (
    <div className="space-y-10">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">المختبر الجزيئي ثلاثي الأبعاد وتحليل SAR</h1>
          <p className="text-sm text-slate-600 mt-1">
            تحليل تفاعلات ذرية فعلية داخل <span className="font-mono text-xs">RCSB PDB</span> (روابط هيدروجينية وجسور ملحية وهالوجينية بالأنغستروم)، مع <span className="font-mono text-xs">QED / LE / LLE</span>، ومقارنة أزواج الجزيئات، واستيراد مكتبات <span className="font-mono text-xs">SDF/CSV</span> حتى 500 مركّب محلياً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                {t.pdbId} · {t.ligandResname}
              </button>
            ))}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.sdf,.sd"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-cyan-900 bg-cyan-50 border border-cyan-200 hover:bg-cyan-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>استيراد SDF/CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportSDF}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-cyan-800 hover:bg-cyan-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تصدير SDF</span>
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تصدير CSV</span>
          </button>
        </div>
      </div>

      {uploadStatus && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border text-xs ${
            uploadStatus.error
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{uploadStatus.text}</span>
          {library !== DEMO_LIGANDS && (
            <button
              type="button"
              onClick={() => {
                setLibrary(DEMO_LIGANDS);
                setSelectedId(DEMO_LIGANDS[0].id);
                setCompareId(DEMO_LIGANDS[1].id);
                setCustomSmiles(DEMO_LIGANDS[0].smiles);
                setUploadStatus(null);
              }}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded text-slate-800 cursor-pointer whitespace-nowrap"
            >
              استعادة المكتبة المدمجة (24)
            </button>
          )}
        </div>
      )}

      {/* 3D Protein-Ligand Pocket Viewer + Real Atom Interactions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-slate-950 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
            <div className="flex items-center gap-2">
              <Box className="w-4 h-4 text-cyan-400" aria-hidden="true" />
              <span className="font-mono" dir="ltr">
                PDB {target.pdbId} · {target.ligandResname}
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="text-slate-400">
                {pdbLoading
                  ? 'جاري التحميل من RCSB...'
                  : pdbLoaded
                  ? `${hbondCount} تفاعل قطبي/أيوني مكتشف`
                  : 'وضع صندوق الجيب فقط'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setProteinStyle((s) => (s === 'cartoon' ? 'stick' : 'cartoon'))}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer whitespace-nowrap"
              >
                {proteinStyle === 'cartoon' ? 'Cartoon' : 'Sticks'}
              </button>
              <button
                type="button"
                onClick={() => setShowInteractions((v) => !v)}
                className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                  showInteractions ? 'bg-amber-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                الروابط ({hbondCount})
              </button>
              <button
                type="button"
                onClick={() => setShowSurface((v) => !v)}
                className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                  showSurface ? 'bg-cyan-700 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                سطح الجيب
              </button>
              <button
                type="button"
                onClick={() => setShowBox((v) => !v)}
                className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                  showBox ? 'bg-cyan-700 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                الصندوق
              </button>
              <button
                type="button"
                onClick={() => setIsSpinning((v) => !v)}
                className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                  isSpinning ? 'bg-cyan-700 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                دوران
              </button>
              <button
                type="button"
                onClick={handleZoomPocket}
                title="تكبير على الجيب النشط"
                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                title="إعادة ضبط الزاوية"
                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="relative flex-1 min-h-[380px] sm:min-h-[430px] bg-slate-900">
            <div ref={viewerContainerRef} className="w-full h-full min-h-[380px] sm:min-h-[430px]" />
            {pdbLoading && (
              <div className="absolute inset-0 bg-slate-950/60 flex flex-col items-center justify-center gap-2 text-slate-200 text-xs">
                <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" aria-hidden="true" />
                <span>جاري تنزيل بنية {target.pdbId}.pdb وحساب مسافات التفاعلات...</span>
              </div>
            )}
            {pdbError && (
              <div className="absolute bottom-3 inset-x-3 bg-amber-950/90 border border-amber-700/70 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100">
                <span>{pdbError}</span>
                <button
                  type="button"
                  onClick={() => setPdbRetryTick((t) => t + 1)}
                  className="px-2.5 py-1 bg-amber-800 hover:bg-amber-700 rounded text-white cursor-pointer whitespace-nowrap"
                >
                  إعادة المحاولة
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Real Atom-to-Atom Contact Distances Table */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">تفاعلات الجيب النشط ({interactions.length})</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              محسوبة مباشرةً من الإحداثيات البلورية لبنية <span className="font-mono">{target.pdbId}</span> (أصفر: هيدروجينية، وردي: أيوني، أزرق: هالوجين).
            </p>
          </div>

          {rcsbMeta && (
            <div className="text-[11px] font-mono text-slate-500 border-b border-slate-100 pb-2" dir="ltr">
              Res {rcsbMeta.resolutionA ? `${rcsbMeta.resolutionA} Å` : '—'} · {rcsbMeta.releaseDate} · RMSD {target.rmsdBest.toFixed(3)} Å
            </div>
          )}

          {interactions.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500 text-center p-4">
              {pdbLoading ? 'جاري تحليل التلامسات الذرية...' : 'لم تُرصد تفاعلات بعد (يتطلب تحميل إحداثيات PDB).'}
            </div>
          ) : (
            <div className="overflow-y-auto max-h-[340px] divide-y divide-slate-100 text-xs">
              {interactions.map((ix) => (
                <div key={ix.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono font-semibold text-slate-900" dir="ltr">
                      {ix.proteinRes} ({ix.proteinAtom}) ↔ {ix.ligandAtom}
                    </p>
                    <p className="text-[11px] text-slate-500">{ix.kindLabelAr}</p>
                  </div>
                  <span
                    className="font-mono tabular-nums font-semibold shrink-0"
                    style={{ color: ix.kind === 'hydrophobic' ? '#4d7c0f' : ix.kind === 'hbond' ? '#b45309' : ix.kind === 'ionic' ? '#be123c' : '#0369a1' }}
                    dir="ltr"
                  >
                    {ix.distanceA.toFixed(2)} Å
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 2D Chemical Structure Inspector (Live Custom SMILES + Exact QED / SA / LE / LLE) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              01. فاحص البنية ثنائية الأبعاد ومؤشرات الكيمياء الطبية (QED · SA · LE · LLE)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              حسابات <span className="font-mono">QED</span> وفق معادلة Bickerton (2012) الدقيقة، و<span className="font-mono">LE/LLE</span> لكفاءة الارتباط، وكشف الرؤوس التساهمية (<span className="font-mono">ADR-0003</span>).
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportMol}
            disabled={!activeAnalysis.valid}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تنزيل ملف MOL V2000</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 flex flex-col items-center justify-center bg-slate-50 border border-slate-200 rounded-xl p-4 min-h-[240px]">
            {activeAnalysis.valid ? (
              <img
                src={activeAnalysis.svgDataUri}
                alt={`البنية الكيميائية ثنائية الأبعاد للمركب ${selectedId}`}
                className="w-full max-w-[340px] h-[220px] object-contain"
              />
            ) : (
              <p className="text-xs text-rose-700 text-center">{activeAnalysis.error}</p>
            )}
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="custom-smiles-input" className="text-xs font-medium text-slate-700">
                سلسلة SMILES النشطة
              </label>
              <input
                id="custom-smiles-input"
                type="text"
                dir="ltr"
                value={customSmiles}
                onChange={(e) => {
                  setSelectedId('CUSTOM');
                  setCustomSmiles(e.target.value);
                }}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-900 focus:bg-white focus:border-cyan-700 focus:outline-none"
              />
            </div>

            {activeAnalysis.valid && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">QED (0–1)</p>
                    <p className={`mt-1 font-mono tabular-nums font-bold ${activeAnalysis.qed >= 0.6 ? 'text-emerald-700' : activeAnalysis.qed >= 0.4 ? 'text-amber-700' : 'text-rose-700'}`} dir="ltr">
                      {activeAnalysis.qed.toFixed(3)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">سهولة التخليق SA</p>
                    <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900" dir="ltr">
                      {activeAnalysis.saEstimate.toFixed(1)} / 10
                    </p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">LE (≥ 0.30)</p>
                    <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900" dir="ltr">
                      {activeSar ? activeSar.le.toFixed(2) : '—'}
                    </p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">LLE (≥ 5.0)</p>
                    <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900" dir="ltr">
                      {activeSar ? activeSar.lle.toFixed(2) : '—'}
                    </p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">الصيغة</p>
                    <p className="mt-1 font-mono font-semibold text-slate-900 truncate" dir="ltr">{activeAnalysis.formula}</p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">الوزن (MW)</p>
                    <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900" dir="ltr">{activeAnalysis.mw.toFixed(1)}</p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">cLogP / logS</p>
                    <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900" dir="ltr">
                      {activeAnalysis.logP.toFixed(2)} / {activeAnalysis.logS.toFixed(2)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">TPSA</p>
                    <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900" dir="ltr">{activeAnalysis.tpsa.toFixed(1)} Å²</p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">HBD / HBA</p>
                    <p className="mt-1 font-mono tabular-nums font-semibold text-slate-900" dir="ltr">{activeAnalysis.hbd} / {activeAnalysis.hba}</p>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-slate-500">Lipinski / Veber</p>
                    <p className={`mt-1 font-semibold ${activeAnalysis.lipinskiPass && activeAnalysis.veberPass ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {activeAnalysis.lipinskiPass ? '✓' : '×'} / {activeAnalysis.veberPass ? '✓' : '×'}
                    </p>
                  </div>
                </div>

                {activeAnalysis.covalentAlert ? (
                  <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>تنبيه رأس تساهمي (ADR-0003): <strong>{activeAnalysis.covalentAlert}</strong> — يُرفض تلقائياً للأهداف غير التساهمية مثل 7VH8_A.</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>خالي من الرؤوس التساهمية المعروفة وفق قواعد ADR-0003.</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {/* Matched Molecular Pair / SAR Delta Comparator */}
      {activeAnalysis.valid && compareAnalysis?.valid && activeHit && compareHit && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">02. مقارنة أزواج الجزيئات وتحليل الفروقات (SAR Delta)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                تشابه <span className="font-mono">Tanimoto</span> بين المركبين: <strong className="font-mono text-cyan-800">{pairSimilarity.toFixed(3)}</strong>
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="compare-select" className="text-slate-600 whitespace-nowrap">مقارنة مع:</label>
              <select
                id="compare-select"
                value={compareId}
                onChange={(e) => setCompareId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900"
              >
                {library.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.id})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
              <img src={activeAnalysis.svgDataUri} alt={activeHit.ligand.name} className="h-[115px] mx-auto object-contain" />
              <p className="text-xs font-semibold text-slate-900 mt-1">{activeHit.ligand.name}</p>
            </div>

            <div className="md:col-span-4 overflow-x-auto">
              <table className="w-full text-xs border-collapse font-mono tabular-nums" dir="ltr">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 text-left font-medium">Metric</th>
                    <th className="py-1.5 text-right font-medium">A</th>
                    <th className="py-1.5 text-right font-medium">B</th>
                    <th className="py-1.5 text-right font-medium">Δ(A-B)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[
                    ['MW', activeAnalysis.mw, compareAnalysis.mw, 1],
                    ['cLogP', activeAnalysis.logP, compareAnalysis.logP, 2],
                    ['TPSA', activeAnalysis.tpsa, compareAnalysis.tpsa, 1],
                    ['QED', activeAnalysis.qed, compareAnalysis.qed, 3],
                    ['LE', activeSar?.le ?? 0, compareSar?.le ?? 0, 2],
                    ['ΔG sim', activeHit.dgKcal, compareHit.dgKcal, 2],
                  ].map(([label, a, b, dec]) => {
                    const diff = Number(a) - Number(b);
                    return (
                      <tr key={String(label)}>
                        <td className="py-1.5 text-slate-600">{label}</td>
                        <td className="py-1.5 text-right text-slate-900">{Number(a).toFixed(Number(dec))}</td>
                        <td className="py-1.5 text-right text-slate-600">{Number(b).toFixed(Number(dec))}</td>
                        <td className={`py-1.5 text-right font-semibold ${diff === 0 ? 'text-slate-400' : 'text-cyan-800'}`}>
                          {diff > 0 ? `+${diff.toFixed(Number(dec))}` : diff.toFixed(Number(dec))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
              <img src={compareAnalysis.svgDataUri} alt={compareHit.ligand.name} className="h-[115px] mx-auto object-contain" />
              <p className="text-xs font-semibold text-slate-900 mt-1">{compareHit.ligand.name}</p>
            </div>
          </div>
        </section>
      )}

      {/* Substructure Search & Tanimoto Similarity Grid */}
      <section className="space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              03. البحث بالبنية الفرعية والترتيب بتشابه Tanimoto
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              المكتبة النشطة: <span className="font-mono font-semibold text-slate-900">{libraryRows.length}</span> / {library.length} مركّب (مرتبة بالتشابه مع المركب النشط).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="بحث بالاسم أو المعرّف"
                className="pr-8 pl-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white focus:border-cyan-700 focus:outline-none w-44"
              />
            </div>
            <input
              type="text"
              dir="ltr"
              value={substructureQuery}
              onChange={(e) => setSubstructureQuery(e.target.value)}
              placeholder="Substructure SMILES"
              className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 bg-white focus:border-cyan-700 focus:outline-none w-44"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SUBSTRUCTURE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => setSubstructureQuery(preset.smiles)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                substructureQuery === preset.smiles
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {libraryRows.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            لا توجد مركبات مطابقة للبنية الفرعية المدخلة. جرّب صيغة أبسط مثل <span className="font-mono">c1ccccc1</span> أو امسح حقل التصفية.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {libraryRows.slice(0, 48).map(({ hit, analysis, similarity }) => {
              const isSelected = selectedId === hit.ligand.id;
              return (
                <button
                  key={hit.ligand.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(hit.ligand.id);
                    setCustomSmiles(hit.ligand.smiles);
                  }}
                  className={`text-right bg-white rounded-xl border p-4 transition-colors cursor-pointer flex flex-col gap-3 ${
                    isSelected
                      ? 'border-cyan-700 bg-cyan-50/40'
                      : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="h-[88px] w-full flex items-center justify-center bg-slate-50 rounded-lg border border-slate-100">
                    {analysis.valid ? (
                      <img
                        src={analysis.svgDataUri}
                        alt={hit.ligand.name}
                        className="max-h-[82px] max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">{hit.ligand.name}</span>
                      <span className="text-xs font-mono tabular-nums text-cyan-800 font-semibold shrink-0" dir="ltr">
                        {similarity.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums" dir="ltr">
                      QED {analysis.qed.toFixed(2)} · MW {analysis.mw.toFixed(0)} · ΔG {hit.dgKcal.toFixed(2)}
                    </p>
                    <p className={`text-[11px] font-medium ${hit.status === 'passed' ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {hit.status === 'passed' ? 'مقبول' : hit.status === 'rejected_policy' ? 'رفض تساهمي' : 'رفض PAINS'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {libraryRows.length > 48 && (
          <p className="text-xs text-slate-500 text-center">
            يُعرض أعلى 48 مركّباً تطابقاً لتسريع التصفح — جميع المركّبات الـ {libraryRows.length} مشمولة في تصدير SDF/CSV.
          </p>
        )}
      </section>
    </div>
  );
}
