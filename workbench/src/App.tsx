import { useState } from 'react';
import { OverviewTab } from './components/OverviewTab';
import { MolecularLabTab } from './components/MolecularLabTab';
import { ClosedLoopTab } from './components/ClosedLoopTab';
import { ScreeningLabTab } from './components/ScreeningLabTab';
import { RykoLabTab } from './components/RykoLabTab';
import { VerifyTab } from './components/VerifyTab';
import { HardeningTab } from './components/HardeningTab';
import { AUDIT_FINDINGS, PATCH_FILES } from './data/pharmaData';
import { downloadTextFile } from './lib/crypto';

type TabId = 'overview' | 'molecular' | 'closedloop' | 'screening' | 'system';
type SystemSubTab = 'ryko' | 'verify' | 'hardening';

const NAV_ITEMS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'نظرة عامة' },
  { id: 'molecular', label: 'المختبر الجزيئي' },
  { id: 'closedloop', label: 'الحلقة المغلقة' },
  { id: 'screening', label: 'مختبر الفرز' },
  { id: 'system', label: 'النظام والتحقق' },
];

const SYSTEM_TABS: { id: SystemSubTab; label: string }[] = [
  { id: 'ryko', label: 'محرك Ryko (22 معادلة)' },
  { id: 'verify', label: 'مدقق الإيصالات (SHA-256)' },
  { id: 'hardening', label: 'التصليب ومخطط v2' },
];

const RESOLVED_KEY = 'pharma_sdl_resolved_findings_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [systemSub, setSystemSub] = useState<SystemSubTab>('ryko');
  const [verifierSeed, setVerifierSeed] = useState<string>('');
  const [selectedLigandId, setSelectedLigandId] = useState<string | undefined>(undefined);
  const [resolvedIds, setResolvedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(RESOLVED_KEY);
      return saved ? (JSON.parse(saved) as string[]) : ['F-02', 'F-07'];
    } catch {
      return ['F-02', 'F-07'];
    }
  });

  const handleNavigate = (tab: TabId, sub?: SystemSubTab) => {
    if (sub) setSystemSub(sub);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleResolved = (id: string) => {
    setResolvedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        localStorage.setItem(RESOLVED_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleSendToVerifier = (jsonText: string) => {
    setVerifierSeed(jsonText);
    setSystemSub('verify');
    setActiveTab('system');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleInspectLigand = (ligandId: string) => {
    setSelectedLigandId(ligandId);
    setActiveTab('molecular');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleExportBundle = () => {
    const sections = PATCH_FILES.map(
      (pf) =>
        `## ${pf.titleAr}\n**File:** \`${pf.filename}\`\n\n${pf.summaryAr}\n\n\`\`\`${pf.language}\n${pf.afterContent}\n\`\`\``
    ).join('\n\n---\n\n');

    const checklist = AUDIT_FINDINGS.map(
      (f) => `- [${resolvedIds.includes(f.id) ? 'x' : ' '}] **${f.id} (${f.priority} · ${f.category})** \`${f.file}\` — ${f.titleAr}\n  - ${f.fixSummaryAr}`
    ).join('\n');

    const markdown = `# Pharma SDL v0.23.1 — Production Hardening Bundle\n\n## قائمة الإصلاحات\n\n${checklist}\n\n---\n\n${sections}\n`;
    downloadTextFile('pharma-sdl-hardening-bundle.md', markdown, 'text/markdown;charset=utf-8');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: exactly 3 single-line zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Pharma SDL
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="التنقل الرئيسي">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'border-cyan-800 text-cyan-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={handleExportBundle}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            تصدير الحزمة
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {/* Compact mobile tab switcher inside main (keeps sticky header lean) */}
        <div className="md:hidden mb-6 flex gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {activeTab === 'overview' && (
          <OverviewTab onNavigate={handleNavigate} resolvedCount={resolvedIds.length} />
        )}
        {activeTab === 'molecular' && <MolecularLabTab initialLigandId={selectedLigandId} />}
        {activeTab === 'closedloop' && <ClosedLoopTab onSendToVerifier={handleSendToVerifier} />}
        {activeTab === 'screening' && <ScreeningLabTab onInspectLigand={handleInspectLigand} />}
        {activeTab === 'system' && (
          <div className="space-y-8">
            <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
              {SYSTEM_TABS.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSystemSub(sub.id)}
                  className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    systemSub === sub.id ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>

            {systemSub === 'ryko' && <RykoLabTab onSendToVerifier={handleSendToVerifier} />}
            {systemSub === 'verify' && <VerifyTab initialInput={verifierSeed} />}
            {systemSub === 'hardening' && (
              <HardeningTab
                resolvedIds={resolvedIds}
                onToggleResolved={handleToggleResolved}
                onExportBundle={handleExportBundle}
              />
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <p>
            Pharma SDL · الإصدار <span className="font-mono" dir="ltr">v0.23.1</span> (<span className="font-mono" dir="ltr">7VH8_A / 7CMD_A / ChEMBL / OpenChemLib / 3Dmol.js</span>)
          </p>
          <p>تحقق تشفيري SHA-256 محلي، بصفر حقن HTML وباتصال مباشر اختياري بـ RCSB وChEMBL وFastAPI.</p>
        </div>
      </footer>
    </div>
  );
}
