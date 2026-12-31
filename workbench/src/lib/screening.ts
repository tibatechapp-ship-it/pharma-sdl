import { DemoLigand, TargetSpec } from '../data/pharmaData';

export interface ScreeningHit {
  ligand: DemoLigand;
  status: 'passed' | 'rejected_policy' | 'rejected_pains';
  reasonAr: string;
  dgKcal: number;
  estimatedIc50Nm: number;
  covalentAlert: string | null;
  mwEstimate: number;
  clogpEstimate: number;
}

const COVALENT_PATTERNS: { pattern: RegExp; labelAr: string }[] = [
  { pattern: /C=CC\(=O\)N/i, labelAr: 'أكريلاميد (Acrylamide)' },
  { pattern: /C#N/i, labelAr: 'نيتريل تفاعلي (Nitrile warhead)' },
  { pattern: /CCl$/i, labelAr: 'كلوروأسيتاميد (Chloroacetamide)' },
  { pattern: /O=Cc1/i, labelAr: 'ألدهيد تفاعلي (Aldehyde)' },
  { pattern: /S\(=O\)\(=O\)\(C=C\)/i, labelAr: 'فينيل سلفون (Vinyl sulfone)' },
];

export function detectCovalentWarhead(smiles: string): string | null {
  for (const rule of COVALENT_PATTERNS) {
    if (rule.pattern.test(smiles)) {
      return rule.labelAr;
    }
  }
  return null;
}

function estimateProps(smiles: string): { mw: number; clogp: number } {
  const atoms = (smiles.match(/[A-Z][a-z]?/g) || []).length;
  const carbons = (smiles.match(/C|c/g) || []).length;
  const nitrogens = (smiles.match(/N|n/g) || []).length;
  const oxygens = (smiles.match(/O|o/g) || []).length;
  const halogens = (smiles.match(/Cl|F|Br/g) || []).length;
  const mw = Math.round(atoms * 13.4 + halogens * 14.5 + oxygens * 2.2);
  const clogp = Number((carbons * 0.34 + halogens * 0.52 - oxygens * 0.58 - nitrogens * 0.45).toFixed(2));
  return { mw, clogp };
}

// Deterministic hash-backed simulation score (explicitly labeled as simulation lane, never lab data)
function deterministicDg(targetId: string, ligand: DemoLigand): number {
  if (ligand.id === 'PF8-01' && targetId === '7VH8_A') return -8.73;
  if (ligand.id === 'ENS-01' && targetId === '7VH8_A') return -8.91;
  if (ligand.id === 'X77-01' && targetId === '7VH8_A') return -8.42;
  if (ligand.id === 'BAI-01' && targetId === '7VH8_A') return -7.65;
  if (ligand.id === 'NIR-01' && targetId === '7VH8_A') return -8.12;
  let h = 2166136261;
  const key = `${targetId}::${ligand.smiles}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const normalized = ((h >>> 0) % 1000) / 1000;
  const base = targetId === '7CMD_A' ? -5.6 : -5.1;
  const spread = ligand.category === 'known' ? 3.2 : ligand.category === 'trap' ? 1.8 : 2.1;
  return Number((base - normalized * spread).toFixed(2));
}

export function runDeterministicScreening(
  target: TargetSpec,
  ligands: DemoLigand[],
  rejectPains: boolean
): ScreeningHit[] {
  const hits: ScreeningHit[] = ligands.map((ligand) => {
    const covalentAlert = detectCovalentWarhead(ligand.smiles);
    const { mw, clogp } = estimateProps(ligand.smiles);
    const dgKcal = deterministicDg(target.id, ligand);
    const kdM = Math.exp(dgKcal / (0.0019872 * 298.15));
    const estimatedIc50Nm = Number((kdM * 1e9 * 1.5).toFixed(2));

    if (target.nonCovalentOnly && covalentAlert) {
      return {
        ligand,
        status: 'rejected_policy',
        reasonAr: `رفض سياسة ${target.pdbId} غير التساهمية: ${covalentAlert}`,
        dgKcal,
        estimatedIc50Nm,
        covalentAlert,
        mwEstimate: mw,
        clogpEstimate: clogp,
      };
    }
    if (rejectPains && ligand.painsFlag) {
      return {
        ligand,
        status: 'rejected_pains',
        reasonAr: `استُبعد بفلتر التنقية: ${ligand.painsFlag}`,
        dgKcal,
        estimatedIc50Nm,
        covalentAlert,
        mwEstimate: mw,
        clogpEstimate: clogp,
      };
    }
    return {
      ligand,
      status: 'passed',
      reasonAr: 'مقبول ضمن مسار المحاكاة الحتمية',
      dgKcal,
      estimatedIc50Nm,
      covalentAlert,
      mwEstimate: mw,
      clogpEstimate: clogp,
    };
  });

  return hits.sort((a, b) => {
    if (a.status === 'passed' && b.status !== 'passed') return -1;
    if (a.status !== 'passed' && b.status === 'passed') return 1;
    return a.dgKcal - b.dgKcal;
  });
}

export type ValidationState =
  | 'UNVALIDATED'
  | 'COMPUTATIONALLY_VALIDATED'
  | 'EXPERIMENTALLY_SUPPORTED'
  | 'INDEPENDENTLY_REPRODUCED';

export const VALIDATION_ORDER: ValidationState[] = [
  'UNVALIDATED',
  'COMPUTATIONALLY_VALIDATED',
  'EXPERIMENTALLY_SUPPORTED',
  'INDEPENDENTLY_REPRODUCED',
];

export const VALIDATION_LABELS_AR: Record<ValidationState, string> = {
  UNVALIDATED: 'غير معتمد',
  COMPUTATIONALLY_VALIDATED: 'مُتحقَّق حاسوبياً',
  EXPERIMENTALLY_SUPPORTED: 'مدعوم مخبرياً',
  INDEPENDENTLY_REPRODUCED: 'مُعاد إنتاجه مستقلاً',
};

export interface ValidationEvent {
  at: string;
  action: 'promote' | 'revoke';
  from: ValidationState;
  to: ValidationState;
  actorKeyId: string;
  reason: string;
  assayRef?: string;
  protocol?: string;
  independentLab?: string;
}

export interface ExperimentItem {
  id: string;
  parentId: string | null;
  targetId: string;
  titleAr: string;
  engine: 'simulation';
  passedCount: number;
  rejectedCount: number;
  bestDgKcal: number;
  state: ValidationState;
  history: ValidationEvent[];
  createdAt: string;
}

// Cycle-safe lineage resolution (fixes infinite-loop bug found in experiments/pg_store.py:241-252)
export function resolveLineageSafe(items: ExperimentItem[], id: string): { chain: ExperimentItem[]; cycleDetected: boolean } {
  const byId = new Map(items.map((item) => [item.id, item]));
  const chain: ExperimentItem[] = [];
  const seen = new Set<string>();
  let current = byId.get(id) ?? null;
  let cycleDetected = false;

  while (current !== null) {
    if (seen.has(current.id)) {
      cycleDetected = true;
      break;
    }
    seen.add(current.id);
    chain.push(current);
    current = current.parentId ? (byId.get(current.parentId) ?? null) : null;
  }
  return { chain: chain.reverse(), cycleDetected };
}
