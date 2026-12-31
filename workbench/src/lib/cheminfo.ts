import {
  Molecule,
  MoleculeProperties,
  SSSearcher,
  SSSearcherWithIndex,
} from 'openchemlib';
import { DemoLigand } from '../data/pharmaData';
import { detectCovalentWarhead } from './screening';

export interface ChemicalAnalysis {
  valid: boolean;
  error?: string;
  smiles: string;
  canonicalSmiles: string;
  formula: string;
  mw: number;
  logP: number;
  logS: number;
  tpsa: number;
  hbd: number;
  hba: number;
  rotatableBonds: number;
  stereoCenters: number;
  heavyAtoms: number;
  aromaticRings: number;
  qed: number; // Exact Bickerton et al. 2012 QED (0..1)
  saEstimate: number; // Heuristic synthetic accessibility 1 (easy) .. 10 (hard)
  lipinskiViolations: number;
  lipinskiPass: boolean;
  veberPass: boolean;
  covalentAlert: string | null;
  svgDataUri: string;
  fingerprint: number[];
}

export interface SarEfficiency {
  pIc50: number;
  le: number; // Ligand Efficiency: 1.37 * pIC50 / N_heavy (ideal >= 0.30)
  lle: number; // Lipophilic Ligand Efficiency: pIC50 - cLogP (ideal >= 5.0)
}

const analysisCache = new Map<string, ChemicalAnalysis>();

// Exact Bickerton et al. (2012) Nature Chemistry ADS parameters for QED
const QED_PARAMS: Record<
  'mw' | 'alogp' | 'hba' | 'hbd' | 'psa' | 'rotb' | 'arom' | 'alerts',
  { w: number; a: number; b: number; c: number; d: number; e: number; f: number; dmax: number }
> = {
  mw: { w: 0.66, a: 2.817065973, b: 392.5754953, c: 290.7489764, d: 2.419764353, e: 49.22325677, f: 65.37051707, dmax: 104.98055614 },
  alogp: { w: 0.46, a: 3.172690585, b: 137.8624751, c: 2.534937431, d: 4.581497897, e: 0.822739154, f: 0.576295591, dmax: 131.31866035 },
  hba: { w: 0.05, a: 2.948620388, b: 160.4605972, c: 3.615294657, d: 4.435986202, e: 0.290141953, f: 1.300669958, dmax: 148.77630464 },
  hbd: { w: 0.61, a: 1.618662227, b: 1010.051101, c: 0.985094388, d: 0.000000001, e: 0.713820843, f: 0.920922555, dmax: 258.16326158 },
  psa: { w: 0.06, a: 1.876861559, b: 125.2232657, c: 62.90773554, d: 87.83366614, e: 12.01999824, f: 28.51324732, dmax: 104.56861672 },
  rotb: { w: 0.65, a: 0.010000000, b: 272.4121427, c: 2.558379970, d: 1.565547684, e: 1.271567166, f: 2.758063707, dmax: 105.44204028 },
  arom: { w: 0.48, a: 3.217788970, b: 957.7374108, c: 2.274627939, d: 0.000000001, e: 1.317690384, f: 0.375760881, dmax: 312.33726097 },
  alerts: { w: 0.95, a: 0.010000000, b: 1199.094025, c: -0.09002883, d: 0.000000001, e: 0.185904477, f: 0.875193782, dmax: 417.72531400 },
};

function adsScore(x: number, p: { a: number; b: number; c: number; d: number; e: number; f: number; dmax: number }): number {
  const t1 = 1 / (1 + Math.exp(-(x - p.c + p.d / 2) / p.e));
  const t2 = 1 - 1 / (1 + Math.exp(-(x - p.c - p.d / 2) / p.f));
  const raw = (p.a + p.b * t1 * t2) / p.dmax;
  return Math.max(1e-6, Math.min(1, raw));
}

function computeQed(
  mw: number,
  logP: number,
  hba: number,
  hbd: number,
  tpsa: number,
  rotb: number,
  aromRings: number,
  alerts: number
): number {
  const entries: [number, keyof typeof QED_PARAMS][] = [
    [mw, 'mw'],
    [logP, 'alogp'],
    [hba, 'hba'],
    [hbd, 'hbd'],
    [tpsa, 'psa'],
    [rotb, 'rotb'],
    [aromRings, 'arom'],
    [alerts, 'alerts'],
  ];
  let weightedLog = 0;
  let weightSum = 0;
  for (const [val, key] of entries) {
    const p = QED_PARAMS[key];
    weightedLog += p.w * Math.log(adsScore(val, p));
    weightSum += p.w;
  }
  return Number(Math.exp(weightedLog / weightSum).toFixed(3));
}

export function computeSarEfficiency(dgKcal: number, heavyAtoms: number, logP: number): SarEfficiency {
  // ΔG = RT ln(Kd) => pKd ≈ -ΔG / (2.303 * R * T) = -ΔG / 1.364
  const pIc50 = Math.max(0, -dgKcal / 1.364);
  const le = heavyAtoms > 0 ? (1.37 * pIc50) / heavyAtoms : 0;
  const lle = pIc50 - logP;
  return {
    pIc50: Number(pIc50.toFixed(2)),
    le: Number(le.toFixed(2)),
    lle: Number(lle.toFixed(2)),
  };
}

export function buildSvgDataUri(svg: string): string {
  const safeSvg = svg.replace(/<script[\s\S]*?<\/script>/gi, '');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`;
}

export function analyzeSmiles(rawSmiles: string, width = 260, height = 180): ChemicalAnalysis {
  const smiles = rawSmiles.trim();
  const cacheKey = `${smiles}::${width}x${height}`;
  const cached = analysisCache.get(cacheKey);
  if (cached) return cached;

  if (!smiles) {
    return {
      valid: false,
      error: 'أدخل سلسلة SMILES صحيحة للتحليل.',
      smiles: '',
      canonicalSmiles: '',
      formula: '—',
      mw: 0,
      logP: 0,
      logS: 0,
      tpsa: 0,
      hbd: 0,
      hba: 0,
      rotatableBonds: 0,
      stereoCenters: 0,
      heavyAtoms: 0,
      aromaticRings: 0,
      qed: 0,
      saEstimate: 10,
      lipinskiViolations: 0,
      lipinskiPass: false,
      veberPass: false,
      covalentAlert: null,
      svgDataUri: '',
      fingerprint: [],
    };
  }

  try {
    const mol = Molecule.fromSmiles(smiles);
    const props = new MoleculeProperties(mol);
    const mf = mol.getMolecularFormula();
    const mw = Number(mf.relativeWeight.toFixed(2));
    const logP = Number(props.logP.toFixed(2));
    const logS = Number(props.logS.toFixed(2));
    const tpsa = Number(props.polarSurfaceArea.toFixed(1));
    const hbd = props.donorCount;
    const hba = props.acceptorCount;
    const rotatableBonds = props.rotatableBondCount;
    const stereoCenters = props.stereoCenterCount;
    const heavyAtoms = mol.getAtoms();

    // Count aromatic rings cleanly via RingSet
    const ringSet = mol.getRingSet();
    let aromaticRings = 0;
    for (let i = 0; i < ringSet.getSize(); i++) {
      if (ringSet.isAromatic(i)) aromaticRings += 1;
    }

    const covalentAlert = detectCovalentGraph(mol, smiles);
    const alertCount = covalentAlert ? 1 : 0;
    const qed = computeQed(mw, logP, hba, hbd, tpsa, rotatableBonds, aromaticRings, alertCount);

    // Transparent heuristic synthetic accessibility (1 easy .. 10 complex)
    const saRaw =
      1.6 +
      0.045 * heavyAtoms +
      0.55 * stereoCenters +
      0.28 * Math.max(0, ringSet.getSize() - 2) +
      0.35 * alertCount;
    const saEstimate = Number(Math.max(1.0, Math.min(10.0, saRaw)).toFixed(1));

    let lipinskiViolations = 0;
    if (mw > 500) lipinskiViolations += 1;
    if (logP > 5) lipinskiViolations += 1;
    if (hbd > 5) lipinskiViolations += 1;
    if (hba > 10) lipinskiViolations += 1;

    const svg = mol.toSVG(width, height, `ocl-${Math.abs(hashText(cacheKey))}`, {
      autoCrop: true,
      autoCropMargin: 12,
      suppressChiralText: false,
      suppressCIPParity: true,
      suppressESR: true,
      noStereoProblem: true,
      fontWeight: '500',
      strokeWidth: 1.7,
    });

    const result: ChemicalAnalysis = {
      valid: true,
      smiles,
      canonicalSmiles: mol.toSmiles(),
      formula: mf.formula,
      mw,
      logP,
      logS,
      tpsa,
      hbd,
      hba,
      rotatableBonds,
      stereoCenters,
      heavyAtoms,
      aromaticRings,
      qed,
      saEstimate,
      lipinskiViolations,
      lipinskiPass: lipinskiViolations <= 1,
      veberPass: rotatableBonds <= 10 && tpsa <= 140,
      covalentAlert,
      svgDataUri: buildSvgDataUri(svg),
      fingerprint: mol.getIndex(),
    };
    analysisCache.set(cacheKey, result);
    return result;
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'صيغة SMILES غير صالحة كيميائياً.',
      smiles,
      canonicalSmiles: '',
      formula: '—',
      mw: 0,
      logP: 0,
      logS: 0,
      tpsa: 0,
      hbd: 0,
      hba: 0,
      rotatableBonds: 0,
      stereoCenters: 0,
      heavyAtoms: 0,
      aromaticRings: 0,
      qed: 0,
      saEstimate: 10,
      lipinskiViolations: 0,
      lipinskiPass: false,
      veberPass: false,
      covalentAlert: detectCovalentWarhead(smiles),
      svgDataUri: '',
      fingerprint: [],
    };
  }
}

function hasDoubleBondToElement(mol: Molecule, atom: number, targetAtomicNo: number, allowAromatic = false): boolean {
  const nConn = mol.getConnAtoms(atom);
  for (let i = 0; i < nConn; i++) {
    const nb = mol.getConnAtom(atom, i);
    const bond = mol.getConnBond(atom, i);
    if (mol.getAtomicNo(nb) === targetAtomicNo && mol.getBondOrder(bond) === 2 && (allowAromatic || !mol.isAromaticBond(bond))) {
      return true;
    }
  }
  return false;
}

function isNonAromaticAlkeneCarbon(mol: Molecule, atom: number): boolean {
  if (mol.getAtomicNo(atom) !== 6) return false;
  const nConn = mol.getConnAtoms(atom);
  for (let i = 0; i < nConn; i++) {
    const nb = mol.getConnAtom(atom, i);
    const bond = mol.getConnBond(atom, i);
    if (mol.getAtomicNo(nb) === 6 && mol.getBondOrder(bond) === 2 && !mol.isAromaticBond(bond) && !mol.isAromaticAtom(atom) && !mol.isAromaticAtom(nb)) {
      return true;
    }
  }
  return false;
}

export function detectCovalentGraph(mol: Molecule, rawSmiles: string): string | null {
  const nAtoms = mol.getAtoms();
  for (let a = 0; a < nAtoms; a++) {
    const z = mol.getAtomicNo(a);
    const nConn = mol.getConnAtoms(a);

    // 1. Nitrile warhead (-C#N)
    if (z === 6) {
      for (let i = 0; i < nConn; i++) {
        const nb = mol.getConnAtom(a, i);
        const bond = mol.getConnBond(a, i);
        if (mol.getAtomicNo(nb) === 7 && mol.getBondOrder(bond) === 3) {
          return 'نيتريل تفاعلي (Nitrile warhead)';
        }
      }
    }

    // 2. Carbonyl-based warheads: aldehyde, acrylamide, chloroacetamide
    if (z === 6 && hasDoubleBondToElement(mol, a, 8, false)) {
      const neighbors: number[] = [];
      let hasN = false;
      let hasCl = false;
      let hasO = false;
      let hasAlkene = false;
      let hasCh2Cl = false;
      let carbonSingle = 0;

      for (let i = 0; i < nConn; i++) {
        const nb = mol.getConnAtom(a, i);
        const bond = mol.getConnBond(a, i);
        if (mol.getAtomicNo(nb) === 8 && mol.getBondOrder(bond) === 2) continue;
        neighbors.push(nb);
        const nbZ = mol.getAtomicNo(nb);
        if (nbZ === 7) hasN = true;
        if (nbZ === 17) hasCl = true;
        if (nbZ === 8) hasO = true;
        if (nbZ === 6 && mol.getBondOrder(bond) === 1) {
          carbonSingle += 1;
          if (isNonAromaticAlkeneCarbon(mol, nb)) hasAlkene = true;
          // Check alpha-chloro carbon (-CH2-Cl / -CHR-Cl)
          const nbConn = mol.getConnAtoms(nb);
          for (let j = 0; j < nbConn; j++) {
            if (mol.getAtomicNo(mol.getConnAtom(nb, j)) === 17) {
              hasCh2Cl = true;
            }
          }
        }
      }

      if (hasN && hasAlkene) return 'أكريلاميد (Acrylamide)';
      if (hasN && hasCh2Cl) return 'كلوروأسيتاميد (Chloroacetamide)';
      if (neighbors.length === 1 && carbonSingle === 1 && !hasN && !hasO && !hasCl) {
        return 'ألدهيد تفاعلي (Aldehyde)';
      }
    }

    // 3. Vinyl sulfone (C=C-S(=O)(=O))
    if (z === 16) {
      let dblO = 0;
      let alkene = false;
      for (let i = 0; i < nConn; i++) {
        const nb = mol.getConnAtom(a, i);
        const bond = mol.getConnBond(a, i);
        if (mol.getAtomicNo(nb) === 8 && mol.getBondOrder(bond) === 2) dblO += 1;
        if (mol.getAtomicNo(nb) === 6 && mol.getBondOrder(bond) === 1 && isNonAromaticAlkeneCarbon(mol, nb)) {
          alkene = true;
        }
      }
      if (dblO >= 2 && alkene) return 'فينيل سلفون (Vinyl sulfone)';
    }
  }
  void rawSmiles;
  return null;
}

function hashText(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h;
}

export function tanimotoSimilarity(fpA: number[], fpB: number[]): number {
  if (!fpA.length || !fpB.length) return 0;
  try {
    const score = SSSearcherWithIndex.getSimilarityTanimoto(fpA, fpB);
    return Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : 0;
  } catch {
    return 0;
  }
}

export function matchesSubstructure(targetSmiles: string, querySmiles: string): boolean {
  const q = querySmiles.trim();
  if (!q) return true;
  try {
    const target = Molecule.fromSmiles(targetSmiles);
    const fragment = Molecule.fromSmiles(q);
    fragment.setFragment(true);
    const searcher = new SSSearcher();
    searcher.setFragment(fragment);
    searcher.setMolecule(target);
    return searcher.isFragmentInMolecule();
  } catch {
    return false;
  }
}

export function smilesToMolfile(smiles: string): string | null {
  try {
    return Molecule.fromSmiles(smiles).toMolfile();
  } catch {
    return null;
  }
}

// Safe CSV/SDF bulk library parser (up to 500 compounds directly in browser)
export function parseLibraryUpload(filename: string, content: string, maxItems = 500): {
  ligands: DemoLigand[];
  skipped: number;
  error?: string;
} {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const ligands: DemoLigand[] = [];
  let skipped = 0;

  if (ext === 'sdf' || ext === 'sd' || content.includes('$$$$')) {
    const blocks = content.split('$$$$');
    for (let i = 0; i < blocks.length && ligands.length < maxItems; i++) {
      const rawBlock = blocks[i].replace(/^\r?\n/, '').trimEnd();
      if (!rawBlock || (!rawBlock.includes('V2000') && !rawBlock.includes('V3000'))) continue;
      const molEnd = rawBlock.indexOf('M  END');
      if (molEnd < 0) {
        skipped += 1;
        continue;
      }
      let molBlock = rawBlock.slice(0, molEnd + 6);
      // Guarantee MDL V2000/V3000 counts line is at index 3 (line 4) even after trimming
      const molLines = molBlock.split(/\r?\n/);
      const countsIdx = molLines.findIndex((l) => l.includes('V2000') || l.includes('V3000'));
      if (countsIdx >= 0 && countsIdx < 3) {
        molBlock = '\n'.repeat(3 - countsIdx) + molBlock;
      } else if (countsIdx > 3) {
        molBlock = molLines.slice(countsIdx - 3).join('\n');
      }
      const block = rawBlock;
      try {
        const mol = Molecule.fromMolfile(molBlock);
        const smiles = mol.toSmiles();
        if (!smiles) {
          skipped += 1;
          continue;
        }
        const nameMatch =
          block.match(/>\s*<(?:NAME|TITLE|COMPOUND_NAME)>\s*\r?\n([^\r\n]+)/i) ||
          block.match(/>\s*<ID>\s*\r?\n([^\r\n]+)/i);
        const idMatch = block.match(/>\s*<(?:ID|COMPOUND_ID|CHEMBL_ID)>\s*\r?\n([^\r\n]+)/i);
        const firstLine = block.split(/\r?\n/)[0]?.trim();
        const name = nameMatch?.[1]?.trim() || firstLine || `SDF-${ligands.length + 1}`;
        const id = idMatch?.[1]?.trim() || `IMP-${String(ligands.length + 1).padStart(3, '0')}`;
        const isTrap = Boolean(detectCovalentGraph(mol, smiles));
        ligands.push({
          id,
          name,
          smiles,
          source: `مستورد من ${filename}`,
          category: isTrap ? 'trap' : 'fragment',
        });
      } catch {
        skipped += 1;
      }
    }
    return ligands.length
      ? { ligands, skipped }
      : { ligands: [], skipped, error: 'لم يتم العثور على جزيئات صالحة داخل ملف SDF.' };
  }

  // CSV / TSV parsing
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { ligands: [], skipped: 0, error: 'ملف CSV فارغ أو لا يحتوي على صفوف بيانات.' };
  }
  const delim = lines[0].includes('\t') ? '\t' : ',';
  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const smiIdx = headers.findIndex((h) => ['smiles', 'canonical_smiles', 'smi'].includes(h));
  if (smiIdx < 0) {
    return {
      ligands: [],
      skipped: 0,
      error: 'يجب أن يحتوي ملف CSV على عمود باسم smiles أو canonical_smiles.',
    };
  }
  const idIdx = headers.findIndex((h) => ['id', 'compound_id', 'chembl_id'].includes(h));
  const nameIdx = headers.findIndex((h) => ['name', 'compound_name', 'title'].includes(h));

  for (let i = 1; i < lines.length && ligands.length < maxItems; i++) {
    const cols = splitRow(lines[i]);
    const smiles = cols[smiIdx]?.trim();
    if (!smiles) {
      skipped += 1;
      continue;
    }
    try {
      Molecule.fromSmiles(smiles);
      const id = (idIdx >= 0 && cols[idIdx]) || `CSV-${String(ligands.length + 1).padStart(3, '0')}`;
      const name = (nameIdx >= 0 && cols[nameIdx]) || id;
      const isTrap = Boolean(detectCovalentWarhead(smiles));
      ligands.push({
        id,
        name,
        smiles,
        source: `مستورد من ${filename}`,
        category: isTrap ? 'trap' : 'fragment',
      });
    } catch {
      skipped += 1;
    }
  }

  return ligands.length
    ? { ligands, skipped }
    : { ligands: [], skipped, error: 'لم يتم العثور على سلاسل SMILES صالحة داخل الملف.' };
}

export interface SdfExportRow {
  id: string;
  name: string;
  smiles: string;
  dgKcal: number;
  status: string;
  analysis: ChemicalAnalysis;
}

export function exportRowsToSDF(rows: SdfExportRow[]): string {
  const records: string[] = [];
  for (const row of rows) {
    const molfile = smilesToMolfile(row.smiles);
    if (!molfile) continue;
    const props = [
      `>  <ID>\n${row.id}`,
      `>  <NAME>\n${row.name}`,
      `>  <SMILES>\n${row.analysis.canonicalSmiles || row.smiles}`,
      `>  <FORMULA>\n${row.analysis.formula}`,
      `>  <MW>\n${row.analysis.mw.toFixed(2)}`,
      `>  <CLOGP>\n${row.analysis.logP.toFixed(2)}`,
      `>  <TPSA>\n${row.analysis.tpsa.toFixed(1)}`,
      `>  <QED>\n${row.analysis.qed.toFixed(3)}`,
      `>  <SA_ESTIMATE>\n${row.analysis.saEstimate.toFixed(1)}`,
      `>  <HBD>\n${row.analysis.hbd}`,
      `>  <HBA>\n${row.analysis.hba}`,
      `>  <LIPINSKI_VIOLATIONS>\n${row.analysis.lipinskiViolations}`,
      `>  <DG_SIM_KCAL_MOL>\n${row.dgKcal.toFixed(3)}`,
      `>  <POLICY_STATUS>\n${row.status}`,
      `>  <DATA_PROVENANCE>\nPharma SDL deterministic simulation (not wet-lab measured)`,
    ].join('\n\n');
    const rawMol = molfile.trimEnd();
    const molLines = rawMol.split(/\r?\n/);
    if (molLines.length > 0 && !molLines[0].trim()) {
      molLines[0] = row.name.slice(0, 72);
    }
    records.push(`${molLines.join('\n')}\n${props}\n\n$$$$`);
  }
  return records.join('\n') + '\n';
}

function csvCell(value: string | number | boolean): string {
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function exportRowsToCSV(rows: SdfExportRow[]): string {
  const header = [
    'id',
    'name',
    'smiles',
    'formula',
    'mw',
    'clogp',
    'logS',
    'tpsa',
    'qed',
    'sa_estimate',
    'hbd',
    'hba',
    'rotatable_bonds',
    'lipinski_pass',
    'veber_pass',
    'covalent_alert',
    'dg_sim_kcal_mol',
    'policy_status',
  ];
  const lines = rows.map((row) =>
    [
      row.id,
      row.name,
      row.analysis.canonicalSmiles || row.smiles,
      row.analysis.formula,
      row.analysis.mw.toFixed(2),
      row.analysis.logP.toFixed(2),
      row.analysis.logS.toFixed(2),
      row.analysis.tpsa.toFixed(1),
      row.analysis.qed.toFixed(3),
      row.analysis.saEstimate.toFixed(1),
      row.analysis.hbd,
      row.analysis.hba,
      row.analysis.rotatableBonds,
      row.analysis.lipinskiPass,
      row.analysis.veberPass,
      row.analysis.covalentAlert ?? '',
      row.dgKcal.toFixed(3),
      row.status,
    ]
      .map(csvCell)
      .join(',')
  );
  return '\uFEFF' + [header.join(','), ...lines].join('\n') + '\n';
}
