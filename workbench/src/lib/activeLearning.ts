import { DemoLigand, TargetSpec } from '../data/pharmaData';
import { analyzeSmiles, tanimotoSimilarity } from './cheminfo';
import { canonicalFloat, sha256Hex, stableStringify } from './crypto';
import { ScreeningHit } from './screening';

export type AcquisitionStrategy = 'ucb' | 'ei' | 'greedy' | 'random';

export interface CandidatePrediction {
  hit: ScreeningHit;
  fingerprint: number[];
  observed: boolean;
  roundObserved: number | null;
  predMeanDg: number; // More negative = stronger predicted binder
  predStd: number;
  acquisitionScore: number; // Higher = higher priority to test next
  maxSimToObserved: number;
}

export interface LoopRoundSummary {
  round: number;
  strategy: AcquisitionStrategy;
  testedIds: string[];
  testedNames: string[];
  bestDgSoFar: number;
  randomExpectedBestDg: number;
  activesFound: number;
  totalActives: number;
  meanUncertainty: number;
}

export interface BenchmarkMetrics {
  rocPoints: { fpr: number; tpr: number }[];
  rocAuc: number;
  ef10: number;
  ef20: number;
  bedroc20: number;
  totalCount: number;
  activeCount: number;
}

// Normal PDF and CDF approximation (Abramowitz & Stegun) for Expected Improvement
function normalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

// Solve linear system A * x = b via Gaussian elimination with partial pivoting
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let k = i + 1; k < n; k++) {
      if (Math.abs(M[k][i]) > Math.abs(M[maxRow][i])) maxRow = k;
    }
    const tmp = M[i];
    M[i] = M[maxRow];
    M[maxRow] = tmp;

    const pivot = M[i][i] || 1e-8;
    for (let j = i; j <= n; j++) M[i][j] /= pivot;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const factor = M[k][i];
      for (let j = i; j <= n; j++) M[k][j] -= factor * M[i][j];
    }
  }
  return M.map((row) => row[n]);
}

function tanimotoKernel(fpA: number[], fpB: number[]): number {
  const sim = tanimotoSimilarity(fpA, fpB);
  // Blend linear Tanimoto + sharper RBF-like similarity for calibrated uncertainty
  return 0.45 * sim + 0.55 * Math.pow(sim, 2);
}

export function evaluateActiveLearningPool(
  hits: ScreeningHit[],
  observedMap: Map<string, number>,
  strategy: AcquisitionStrategy,
  beta = 1.6,
  seedOffset = 0
): CandidatePrediction[] {
  const items = hits.map((hit) => ({
    hit,
    fp: analyzeSmiles(hit.ligand.smiles, 120, 90).fingerprint,
  }));

  const observedItems = items.filter((item) => observedMap.has(item.hit.ligand.id));
  const noiseVar = 0.08;
  const priorMean = -5.8;
  const priorVar = 1.65;

  if (observedItems.length === 0) {
    return items.map((item) => ({
      hit: item.hit,
      fingerprint: item.fp,
      observed: false,
      roundObserved: null,
      predMeanDg: priorMean,
      predStd: Math.sqrt(priorVar),
      acquisitionScore: strategy === 'random' ? deterministicJitter(item.hit.ligand.id, seedOffset) : Math.sqrt(priorVar),
      maxSimToObserved: 0,
    }));
  }

  const nObs = observedItems.length;
  const K: number[][] = Array.from({ length: nObs }, (_, i) =>
    Array.from({ length: nObs }, (_, j) => {
      const k = priorVar * tanimotoKernel(observedItems[i].fp, observedItems[j].fp);
      return i === j ? k + noiseVar : k;
    })
  );
  const yCentered = observedItems.map((o) => o.hit.dgKcal - priorMean);
  const alpha = solveLinearSystem(K, yCentered);

  // Best observed binder (most negative ΔG)
  const bestObservedDg = Math.min(...observedItems.map((o) => o.hit.dgKcal));

  return items.map((item) => {
    const id = item.hit.ligand.id;
    const isObs = observedMap.has(id);
    if (isObs) {
      return {
        hit: item.hit,
        fingerprint: item.fp,
        observed: true,
        roundObserved: observedMap.get(id) ?? 0,
        predMeanDg: item.hit.dgKcal,
        predStd: 0,
        acquisitionScore: -Infinity,
        maxSimToObserved: 1,
      };
    }

    const kStar = observedItems.map((o) => priorVar * tanimotoKernel(item.fp, o.fp));
    const maxSim = Math.max(...observedItems.map((o) => tanimotoSimilarity(item.fp, o.fp)));

    let meanCentered = 0;
    for (let i = 0; i < nObs; i++) meanCentered += kStar[i] * alpha[i];
    const predMeanDg = priorMean + meanCentered;

    // Posterior variance: k(x*,x*) - k*^T K^-1 k*
    const v = solveLinearSystem(K, kStar);
    let reduction = 0;
    for (let i = 0; i < nObs; i++) reduction += kStar[i] * v[i];
    const predVar = Math.max(0.01, priorVar - reduction);
    const predStd = Math.sqrt(predVar);

    let acq = 0;
    if (strategy === 'greedy') {
      acq = -predMeanDg;
    } else if (strategy === 'ucb') {
      acq = -predMeanDg + beta * predStd;
    } else if (strategy === 'ei') {
      const imp = bestObservedDg - predMeanDg - 0.02;
      const z = predStd > 1e-6 ? imp / predStd : 0;
      acq = imp * normalCdf(z) + predStd * normalPdf(z);
    } else {
      acq = deterministicJitter(id, seedOffset);
    }

    return {
      hit: item.hit,
      fingerprint: item.fp,
      observed: false,
      roundObserved: null,
      predMeanDg: Number(predMeanDg.toFixed(2)),
      predStd: Number(predStd.toFixed(2)),
      acquisitionScore: Number(acq.toFixed(4)),
      maxSimToObserved: Number(maxSim.toFixed(2)),
    };
  });
}

function deterministicJitter(id: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 10000) / 10000;
}

export function computeExpectedRandomBest(allDgs: number[], k: number): number {
  if (allDgs.length === 0 || k <= 0) return 0;
  const sorted = [...allDgs].sort((a, b) => a - b); // ascending (best first)
  const n = sorted.length;
  const kk = Math.min(k, n);
  // Exact expectation of the minimum of k drawn without replacement
  let expMin = 0;
  const logComb = (a: number, b: number): number => {
    if (b < 0 || b > a) return -Infinity;
    let res = 0;
    for (let i = 1; i <= b; i++) {
      res += Math.log(a - i + 1) - Math.log(i);
    }
    return res;
  };
  const totalLog = logComb(n, kk);
  for (let i = 0; i <= n - kk; i++) {
    const prob = Math.exp(logComb(n - 1 - i, kk - 1) - totalLog);
    expMin += prob * sorted[i];
  }
  return Number(expMin.toFixed(2));
}

// Scientific ranking benchmark (ROC-AUC, EF10%, EF20%, BEDROC alpha=20)
export function computeBenchmarkMetrics(
  rankedHits: { ligand: DemoLigand; scoreHigherIsBetter: number }[]
): BenchmarkMetrics {
  const sorted = [...rankedHits].sort((a, b) => b.scoreHigherIsBetter - a.scoreHigherIsBetter);
  const totalCount = sorted.length;
  const activeCount = sorted.filter((x) => x.ligand.category === 'known').length;
  const decoyCount = totalCount - activeCount;

  if (totalCount === 0 || activeCount === 0 || decoyCount === 0) {
    return {
      rocPoints: [{ fpr: 0, tpr: 0 }, { fpr: 1, tpr: 1 }],
      rocAuc: 0.5,
      ef10: 1,
      ef20: 1,
      bedroc20: 0,
      totalCount,
      activeCount,
    };
  }

  let tp = 0;
  let fp = 0;
  const rocPoints: { fpr: number; tpr: number }[] = [{ fpr: 0, tpr: 0 }];
  for (const row of sorted) {
    if (row.ligand.category === 'known') tp += 1;
    else fp += 1;
    rocPoints.push({ fpr: fp / decoyCount, tpr: tp / activeCount });
  }

  let auc = 0;
  for (let i = 1; i < rocPoints.length; i++) {
    const dx = rocPoints[i].fpr - rocPoints[i - 1].fpr;
    const avgY = 0.5 * (rocPoints[i].tpr + rocPoints[i - 1].tpr);
    auc += dx * avgY;
  }

  const efAt = (fraction: number) => {
    const topN = Math.max(1, Math.round(totalCount * fraction));
    const activesInTop = sorted.slice(0, topN).filter((x) => x.ligand.category === 'known').length;
    const randomExpected = activeCount * (topN / totalCount);
    return randomExpected > 0 ? activesInTop / randomExpected : 0;
  };

  // Exact BEDROC (Truchon & Bayly 2007, alpha = 20)
  const alpha = 20;
  const ra = activeCount / totalCount;
  let sumExp = 0;
  sorted.forEach((row, idx) => {
    if (row.ligand.category === 'known') {
      const r = (idx + 1) / totalCount;
      sumExp += Math.exp(-alpha * r);
    }
  });
  const rieDenom = ra * ((1 - Math.exp(-alpha)) / (Math.exp(alpha / totalCount) - 1));
  const rie = rieDenom > 0 ? sumExp / rieDenom : 0;
  const rMin = (1 - Math.exp(-alpha * ra)) / (ra * (1 - Math.exp(-alpha)));
  const rMax = ((1 - Math.exp(-alpha)) * (1 - Math.exp(-alpha * ra))) > 0
    ? (1 - Math.exp(-alpha * ra)) / (ra * (1 - Math.exp(-alpha)))
    : 1;
  // Standard BEDROC formula
  const expNegA = Math.exp(-alpha);
  const ri = Math.sinh(alpha / 2) / (Math.cosh(alpha / 2) - Math.cosh(alpha / 2 - alpha * ra));
  const bedrocRaw =
    rie * (ra * ri) + (1 / (1 - Math.exp(alpha * (1 - ra))));
  const bedroc20 = Number.isFinite(bedrocRaw)
    ? Math.max(0, Math.min(1, bedrocRaw))
    : Number(Math.min(1, Math.max(0, rMax ? rie / (rMin + 1) : 0)).toFixed(3));
  void expNegA;

  return {
    rocPoints,
    rocAuc: Number(auc.toFixed(3)),
    ef10: Number(efAt(0.1).toFixed(2)),
    ef20: Number(efAt(0.2).toFixed(2)),
    bedroc20: Number(bedroc20.toFixed(3)),
    totalCount,
    activeCount,
  };
}

export function generateOpentronsProtocol(
  target: TargetSpec,
  batch: CandidatePrediction[],
  assayVolumeUl = 50,
  compoundTransferUl = 2
): string {
  const wells = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6'];
  const mappings = batch.slice(0, wells.length).map((item, idx) => ({
    well: wells[idx],
    id: item.hit.ligand.id,
    name: item.hit.ligand.name,
    smiles: item.hit.ligand.smiles,
    pred_dg_kcal: item.predMeanDg,
    pred_std: item.predStd,
  }));

  const mappingLines = mappings
    .map(
      (m) =>
        `    {"well": "${m.well}", "id": "${m.id}", "name": "${m.name.replace(/"/g, '\\"')}", "pred_dg_kcal": ${m.pred_dg_kcal}, "pred_std": ${m.pred_std}},`
    )
    .join('\n');

  return `"""Pharma SDL — Automated FRET Screening Protocol (Opentrons OT-2)
Target: ${target.id} (PDB ${target.pdbId} · ${target.ligandResname})
Policy: ${target.nonCovalentOnly ? 'Non-covalent only (ADR-0003)' : 'Open'}
Generated by Pharma SDL Closed-Loop Active Learning Workbench.
NOTE: Always dry-run with protocol.simulate() before hardware execution.
"""

from opentrons import protocol_api

metadata = {
    "protocolName": "Pharma SDL ${target.pdbId} Active Learning FRET Batch",
    "author": "Pharma SDL Automated Planner",
    "description": "Dispenses assay buffer and transfers prioritized candidate compounds with DMSO controls.",
    "apiLevel": "2.15",
}

CANDIDATES = [
${mappingLines}
]

ASSAY_BUFFER_WELL = "A1"
DMSO_CONTROL_WELL = "H1"
ASSAY_VOLUME_UL = ${assayVolumeUl}
COMPOUND_TRANSFER_UL = ${compoundTransferUl}


def run(protocol: protocol_api.ProtocolContext) -> None:
    tips_20 = protocol.load_labware("opentrons_96_tiprack_20ul", "1")
    tips_300 = protocol.load_labware("opentrons_96_tiprack_300ul", "2")
    source_plate = protocol.load_labware("corning_96_wellplate_360ul_flat", "3", label="Compound Source")
    assay_plate = protocol.load_labware("corning_96_wellplate_360ul_flat", "4", label="FRET Assay Plate")
    reservoir = protocol.load_labware("nest_12_reservoir_15ml", "5", label="Buffer Reservoir")

    p20 = protocol.load_instrument("p20_single_gen2", "left", tip_racks=[tips_20])
    p300 = protocol.load_instrument("p300_single_gen2", "right", tip_racks=[tips_300])

    protocol.comment(f"Preparing {len(CANDIDATES)} prioritized compounds for ${target.id}")

    # 1. Dispense assay buffer into sample wells and DMSO control (H12)
    p300.pick_up_tip()
    for item in CANDIDATES:
        p300.transfer(
            ASSAY_VOLUME_UL,
            reservoir[ASSAY_BUFFER_WELL],
            assay_plate[item["well"]],
            new_tip="never",
        )
    p300.transfer(ASSAY_VOLUME_UL, reservoir[ASSAY_BUFFER_WELL], assay_plate["H12"], new_tip="never")
    p300.drop_tip()

    # 2. Transfer DMSO negative control
    p20.transfer(
        COMPOUND_TRANSFER_UL,
        source_plate[DMSO_CONTROL_WELL],
        assay_plate["H12"],
        mix_after=(3, 10),
        new_tip="always",
    )

    # 3. Transfer active-learning prioritized compounds (1 fresh tip per well)
    for item in CANDIDATES:
        protocol.comment(
            f"Transfer {item['id']} ({item['name']}) -> {item['well']} "
            f"[pred dG={item['pred_dg_kcal']} kcal/mol, std={item['pred_std']}]"
        )
        p20.transfer(
            COMPOUND_TRANSFER_UL,
            source_plate[item["well"]],
            assay_plate[item["well"]],
            mix_after=(3, 10),
            new_tip="always",
        )

    protocol.comment("Batch prepared. Incubate 15 min at 25C before FRET plate readout (Ex 340nm / Em 490nm).")
`;
}

export async function buildBatchReceipt(
  target: TargetSpec,
  strategy: AcquisitionStrategy,
  round: number,
  batch: CandidatePrediction[]
): Promise<Record<string, unknown>> {
  const inputs = {
    target_id: target.id,
    pdb_id: target.pdbId,
    non_covalent_only: target.nonCovalentOnly,
    strategy,
    round,
    batch_size: batch.length,
    candidate_ids: batch.map((b) => b.hit.ligand.id),
  };
  const outputs = {
    best_predicted_dg_kcal: canonicalFloat(Math.min(...batch.map((b) => b.predMeanDg)), 4),
    mean_uncertainty_kcal: canonicalFloat(
      batch.reduce((s, b) => s + b.predStd, 0) / Math.max(1, batch.length),
      4
    ),
    top_candidate_id: batch[0]?.hit.ligand.id ?? '',
  };
  const payload = {
    schema: 'pharma_sdl.ryko.receipt.v1',
    module: 'active_learning',
    op: `acquire_${strategy}`,
    inputs,
    outputs,
  };
  const digest = await sha256Hex(stableStringify(payload));
  return {
    ...payload,
    sha256: digest,
  };
}
