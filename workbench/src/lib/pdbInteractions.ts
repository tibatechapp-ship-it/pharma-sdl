export interface PdbAtom {
  record: 'ATOM' | 'HETATM';
  atomName: string;
  resName: string;
  chain: string;
  resSeq: number;
  x: number;
  y: number;
  z: number;
  element: string;
}

export interface PocketInteraction {
  id: string;
  kind: 'hbond' | 'ionic' | 'halogen' | 'hydrophobic';
  kindLabelAr: string;
  ligandAtom: string;
  ligandElement: string;
  proteinRes: string;
  proteinAtom: string;
  proteinElement: string;
  distanceA: number;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
}

const POLAR_ELEMENTS = new Set(['N', 'O', 'S']);
const CHARGED_RESIDUES = new Set(['ASP', 'GLU', 'LYS', 'ARG', 'HIS']);
const HALOGENS = new Set(['F', 'CL', 'BR', 'I']);

function inferElement(line: string, atomName: string): string {
  const col = line.slice(76, 78).trim().toUpperCase();
  if (col) return col;
  const cleaned = atomName.replace(/[0-9]/g, '').trim().toUpperCase();
  return cleaned.slice(0, 1);
}

export function extractPocketInteractions(
  pdbText: string,
  ligandResname: string,
  chainFilter = 'A'
): PocketInteraction[] {
  const ligAtoms: PdbAtom[] = [];
  const protAtoms: PdbAtom[] = [];
  const targetRes = ligandResname.trim().toUpperCase();

  const lines = pdbText.split(/\r?\n/);
  for (const line of lines) {
    if (!(line.startsWith('ATOM  ') || line.startsWith('HETATM'))) continue;
    const record = line.startsWith('HETATM') ? 'HETATM' : 'ATOM';
    const resName = line.slice(17, 20).trim().toUpperCase();
    const chain = line.slice(21, 22).trim().toUpperCase();
    const atomName = line.slice(12, 16).trim();
    const element = inferElement(line, atomName);
    if (element === 'H') continue;

    const x = parseFloat(line.slice(30, 38));
    const y = parseFloat(line.slice(38, 46));
    const z = parseFloat(line.slice(46, 54));
    const resSeq = parseInt(line.slice(22, 26), 10);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

    const atom: PdbAtom = { record, atomName, resName, chain, resSeq, x, y, z, element };
    if (record === 'HETATM' && resName === targetRes && (chain === chainFilter || !chainFilter)) {
      ligAtoms.push(atom);
    } else if (record === 'ATOM' && (chain === chainFilter || !chainFilter)) {
      protAtoms.push(atom);
    }
  }

  // Fallback: if chain A had no ligand atoms, accept any chain
  if (ligAtoms.length === 0 && chainFilter) {
    return extractPocketInteractions(pdbText, ligandResname, '');
  }
  if (ligAtoms.length === 0 || protAtoms.length === 0) return [];

  // Keep closest interaction per (residue + kind) so output stays clean & readable
  const bestByKey = new Map<string, PocketInteraction>();

  for (const l of ligAtoms) {
    for (const p of protAtoms) {
      const dx = l.x - p.x;
      const dy = l.y - p.y;
      const dz = l.z - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 16.0) continue; // > 4.0 A fast reject
      const d = Math.sqrt(d2);

      let kind: PocketInteraction['kind'] | null = null;
      let kindLabelAr = '';

      if (POLAR_ELEMENTS.has(l.element) && POLAR_ELEMENTS.has(p.element) && d >= 2.2 && d <= 3.55) {
        if (CHARGED_RESIDUES.has(p.resName) && d <= 3.35) {
          kind = 'ionic';
          kindLabelAr = 'تفاعل أيوني / جسر ملحي';
        } else {
          kind = 'hbond';
          kindLabelAr = 'رابطة هيدروجينية محتملة';
        }
      } else if (HALOGENS.has(l.element) && POLAR_ELEMENTS.has(p.element) && d >= 2.4 && d <= 3.6) {
        kind = 'halogen';
        kindLabelAr = 'تفاعل هالوجين';
      } else if (l.element === 'C' && p.element === 'C' && d >= 3.2 && d <= 3.95) {
        kind = 'hydrophobic';
        kindLabelAr = 'تلامس كاره للماء';
      }

      if (!kind) continue;
      const resLabel = `${p.resName} ${p.resSeq}${p.chain ? `:${p.chain}` : ''}`;
      const key = `${resLabel}::${kind}`;
      const prev = bestByKey.get(key);
      if (!prev || d < prev.distanceA) {
        bestByKey.set(key, {
          id: key,
          kind,
          kindLabelAr,
          ligandAtom: l.atomName,
          ligandElement: l.element,
          proteinRes: resLabel,
          proteinAtom: p.atomName,
          proteinElement: p.element,
          distanceA: Number(d.toFixed(2)),
          from: { x: l.x, y: l.y, z: l.z },
          to: { x: p.x, y: p.y, z: p.z },
        });
      }
    }
  }

  const order: Record<PocketInteraction['kind'], number> = {
    hbond: 0,
    ionic: 1,
    halogen: 2,
    hydrophobic: 3,
  };
  return Array.from(bestByKey.values())
    .sort((a, b) => (order[a.kind] !== order[b.kind] ? order[a.kind] - order[b.kind] : a.distanceA - b.distanceA))
    .slice(0, 18);
}
