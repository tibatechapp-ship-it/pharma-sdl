import { canonicalFloat, sha256Hex, stableStringify } from './crypto';

export interface DoseResponsePoint {
  concNm: number; // Concentration in nM (> 0)
  response: number; // % Inhibition (0..100) or normalized RFU
}

export interface FourPLResult {
  valid: boolean;
  error?: string;
  bottom: number;
  top: number;
  logIc50Nm: number; // log10(IC50 in nM)
  ic50Nm: number;
  pIc50: number; // -log10(IC50 in Molar) = 9 - log10(IC50 in nM)
  hillSlope: number;
  rSquared: number;
  rmse: number;
  ic50CiLowNm: number;
  ic50CiHighNm: number;
  iterations: number;
  curvePoints: { logConcNm: number; predicted: number }[];
  residuals: { concNm: number; logConcNm: number; observed: number; predicted: number; residual: number }[];
}

export interface ZPrimeResult {
  valid: boolean;
  posMean: number;
  posStd: number;
  negMean: number;
  negStd: number;
  zPrime: number;
  signalWindow: number;
  sToB: number;
  grade: 'excellent' | 'marginal' | 'unacceptable';
  labelAr: string;
}

export const DOSE_RESPONSE_PRESETS: {
  id: string;
  labelAr: string;
  descriptionAr: string;
  csv: string;
  posControls: number[];
  negControls: number[];
}[] = [
  {
    id: 'mpro_strong',
    labelAr: 'مثبط Mpro قوي (~28 nM)',
    descriptionAr: 'منحنى FRET نموذجي بميل Hill قريب من 1.0 ونافذة إشارة نظيفة.',
    csv: [
      '0.5,3.2',
      '1.5,6.8',
      '5,17.4',
      '15,36.2',
      '50,62.5',
      '150,82.1',
      '500,92.8',
      '1500,96.4',
      '5000,98.1',
    ].join('\n'),
    posControls: [97.4, 98.1, 96.8, 99.0, 97.9, 98.5],
    negControls: [1.8, 2.5, 0.9, 3.1, 2.0, 1.4],
  },
  {
    id: 'partial_hit',
    labelAr: 'مثبط جزئي (سقف ~74%)',
    descriptionAr: 'يوضح قدرة 4PL على التقاط سقف فعالية أقل من 100% وميل Hill أشد انحداراً.',
    csv: [
      '1,4.5',
      '3,7.1',
      '10,12.8',
      '30,24.6',
      '100,45.2',
      '300,63.5',
      '1000,70.4',
      '3000,73.1',
      '10000,74.0',
    ].join('\n'),
    posControls: [73.2, 74.9, 71.8, 75.5, 72.6, 74.1],
    negControls: [3.2, 4.8, 2.5, 5.1, 3.9, 4.2],
  },
  {
    id: 'noisy_plate',
    labelAr: 'صفيحة مشوشة (مراجعة QC)',
    descriptionAr: 'بيانات بتشتت أعلى لكشف أثر الضوضاء على معامل Z\' وفترة الثقة 95%.',
    csv: [
      '2,8.0',
      '6,15.5',
      '20,21.0',
      '60,44.2',
      '200,52.8',
      '600,76.4',
      '2000,71.2',
      '6000,88.5',
      '20000,84.1',
    ].join('\n'),
    posControls: [88, 72, 95, 68, 84, 77],
    negControls: [12, 22, 5, 19, 14, 24],
  },
];

export function parseDoseResponseCSV(raw: string): DoseResponsePoint[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  const pts: DoseResponsePoint[] = [];
  for (const line of lines) {
    const parts = line.split(/[,\t;]+/).map((p) => p.trim());
    if (parts.length < 2) continue;
    const conc = Number(parts[0]);
    const resp = Number(parts[1]);
    if (Number.isFinite(conc) && conc > 0 && Number.isFinite(resp)) {
      pts.push({ concNm: conc, response: resp });
    }
  }
  return pts.sort((a, b) => a.concNm - b.concNm);
}

// Evaluate 4PL: y = bottom + (top - bottom) / (1 + 10^((logIC50 - x) * hill))
function eval4PL(x: number, p: [number, number, number, number]): number {
  const [bottom, top, logIc50, hill] = p;
  const expo = Math.max(-40, Math.min(40, (logIc50 - x) * hill));
  return bottom + (top - bottom) / (1 + Math.pow(10, expo));
}

function solve4x4(A: number[][], b: number[]): number[] | null {
  const n = 4;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    for (let k = i + 1; k < n; k++) {
      if (Math.abs(M[k][i]) > Math.abs(M[pivotRow][i])) pivotRow = k;
    }
    const tmp = M[i];
    M[i] = M[pivotRow];
    M[pivotRow] = tmp;

    const piv = M[i][i];
    if (!Number.isFinite(piv) || Math.abs(piv) < 1e-12) return null;
    for (let j = i; j <= n; j++) M[i][j] /= piv;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const f = M[k][i];
      for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j];
    }
  }
  return M.map((row) => row[n]);
}

function invert4x4(A: number[][]): number[][] | null {
  const invCols: number[][] = [];
  for (let col = 0; col < 4; col++) {
    const e = [0, 0, 0, 0];
    e[col] = 1;
    const x = solve4x4(A, e);
    if (!x) return null;
    invCols.push(x);
  }
  return Array.from({ length: 4 }, (_, r) => Array.from({ length: 4 }, (_, c) => invCols[c][r]));
}

export function fitFourPL(points: DoseResponsePoint[]): FourPLResult {
  if (points.length < 5) {
    return {
      valid: false,
      error: 'يتطلب نموذج 4PL ما لا يقل عن 5 نقاط تركيز/استجابة صحيحة.',
      bottom: 0,
      top: 100,
      logIc50Nm: 2,
      ic50Nm: 100,
      pIc50: 7,
      hillSlope: 1,
      rSquared: 0,
      rmse: 0,
      ic50CiLowNm: 0,
      ic50CiHighNm: 0,
      iterations: 0,
      curvePoints: [],
      residuals: [],
    };
  }

  const xs = points.map((p) => Math.log10(p.concNm));
  const ys = points.map((p) => p.response);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);
  const yMean = ys.reduce((a, b) => a + b, 0) / ys.length;
  const ssTot = ys.reduce((s, y) => s + Math.pow(y - yMean, 2), 0);

  // Smart initial guess
  const midY = 0.5 * (yMin + yMax);
  let closestIdx = 0;
  for (let i = 1; i < ys.length; i++) {
    if (Math.abs(ys[i] - midY) < Math.abs(ys[closestIdx] - midY)) closestIdx = i;
  }
  let p: [number, number, number, number] = [yMin, yMax, xs[closestIdx], 1.0];

  const sseOf = (params: [number, number, number, number]) =>
    xs.reduce((s, x, i) => {
      const r = ys[i] - eval4PL(x, params);
      return s + r * r;
    }, 0);

  let lambda = 1e-2;
  let sse = sseOf(p);
  let iterations = 0;
  const h = 1e-5;

  for (let iter = 0; iter < 80; iter++) {
    iterations = iter + 1;
    const JTJ: number[][] = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    const JTr: number[] = [0, 0, 0, 0];

    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const f0 = eval4PL(x, p);
      const r = ys[i] - f0;
      const j = [0, 0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const pk: [number, number, number, number] = [...p] as [number, number, number, number];
        pk[k] += h;
        j[k] = (eval4PL(x, pk) - f0) / h;
      }
      for (let a = 0; a < 4; a++) {
        JTr[a] += j[a] * r;
        for (let b = 0; b < 4; b++) {
          JTJ[a][b] += j[a] * j[b];
        }
      }
    }

    const damped = JTJ.map((row, rIdx) =>
      row.map((val, cIdx) => (rIdx === cIdx ? val + lambda * Math.max(1, val) : val))
    );
    const delta = solve4x4(damped, JTr);
    if (!delta) {
      lambda *= 10;
      continue;
    }

    const candidate: [number, number, number, number] = [
      p[0] + delta[0],
      p[1] + delta[1],
      Math.max(Math.min(...xs) - 2, Math.min(Math.max(...xs) + 2, p[2] + delta[2])),
      Math.max(0.2, Math.min(5.0, p[3] + delta[3])),
    ];
    const candSse = sseOf(candidate);

    if (candSse < sse) {
      const relImprove = (sse - candSse) / Math.max(sse, 1e-12);
      p = candidate;
      sse = candSse;
      lambda = Math.max(1e-7, lambda * 0.3);
      if (relImprove < 1e-9) break;
    } else {
      lambda = Math.min(1e7, lambda * 5);
    }
  }

  const dof = Math.max(1, ys.length - 4);
  const mse = sse / dof;
  const rmse = Math.sqrt(mse);
  const rSquared = ssTot > 0 ? Math.max(0, 1 - sse / ssTot) : 1;

  // Approximate standard error on log10(IC50) from inverse JTJ
  let seLogIc50 = 0.15;
  const JTJFinal: number[][] = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const f0 = eval4PL(x, p);
    const j = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const pk: [number, number, number, number] = [...p] as [number, number, number, number];
      pk[k] += h;
      j[k] = (eval4PL(x, pk) - f0) / h;
    }
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) JTJFinal[a][b] += j[a] * j[b];
    }
  }
  const inv = invert4x4(JTJFinal.map((r, ri) => r.map((v, ci) => (ri === ci ? v + 1e-9 : v))));
  if (inv && inv[2][2] > 0 && Number.isFinite(inv[2][2])) {
    seLogIc50 = Math.sqrt(mse * inv[2][2]);
  }
  const tCrit = 2.13; // ~95% CI for small plate df
  const ic50Nm = Math.pow(10, p[2]);
  const ic50CiLowNm = Math.pow(10, p[2] - tCrit * Math.min(seLogIc50, 1.5));
  const ic50CiHighNm = Math.pow(10, p[2] + tCrit * Math.min(seLogIc50, 1.5));

  const minX = Math.min(...xs) - 0.35;
  const maxX = Math.max(...xs) + 0.35;
  const curvePoints: { logConcNm: number; predicted: number }[] = [];
  for (let i = 0; i <= 48; i++) {
    const x = minX + (i / 48) * (maxX - minX);
    curvePoints.push({ logConcNm: x, predicted: eval4PL(x, p) });
  }

  const residuals = points.map((pt, i) => {
    const pred = eval4PL(xs[i], p);
    return {
      concNm: pt.concNm,
      logConcNm: xs[i],
      observed: pt.response,
      predicted: pred,
      residual: Number((pt.response - pred).toFixed(2)),
    };
  });

  return {
    valid: true,
    bottom: Number(p[0].toFixed(2)),
    top: Number(p[1].toFixed(2)),
    logIc50Nm: Number(p[2].toFixed(3)),
    ic50Nm: Number(ic50Nm.toFixed(2)),
    pIc50: Number((9 - p[2]).toFixed(2)),
    hillSlope: Number(p[3].toFixed(2)),
    rSquared: Number(rSquared.toFixed(4)),
    rmse: Number(rmse.toFixed(2)),
    ic50CiLowNm: Number(ic50CiLowNm.toFixed(2)),
    ic50CiHighNm: Number(ic50CiHighNm.toFixed(2)),
    iterations,
    curvePoints,
    residuals,
  };
}

function meanAndStd(vals: number[]): { mean: number; std: number } {
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance = vals.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / Math.max(1, vals.length - 1);
  return { mean, std: Math.sqrt(variance) };
}

// Zhang et al. (1999) Z'-factor for HTS Assay Quality Control
export function computeZPrime(posControls: number[], negControls: number[]): ZPrimeResult {
  if (posControls.length < 3 || negControls.length < 3) {
    return {
      valid: false,
      posMean: 0,
      posStd: 0,
      negMean: 0,
      negStd: 0,
      zPrime: 0,
      signalWindow: 0,
      sToB: 0,
      grade: 'unacceptable',
      labelAr: 'بيانات ضوابط غير كافية (يلزم ≥ 3 قراءات لكل ضابط).',
    };
  }
  const pos = meanAndStd(posControls);
  const neg = meanAndStd(negControls);
  const gap = Math.abs(pos.mean - neg.mean);
  const zPrime = gap > 0 ? 1 - (3 * (pos.std + neg.std)) / gap : -1;
  const sToB = Math.abs(neg.mean) > 1e-6 ? pos.mean / neg.mean : 0;

  let grade: ZPrimeResult['grade'] = 'unacceptable';
  let labelAr = 'غير مقبول — ضوضاء عالية تتطلب إعادة المعايرة (Z\' < 0)';
  if (zPrime >= 0.5) {
    grade = 'excellent';
    labelAr = 'ممتاز للفحص عالي الإنتاجية HTS (Z\' ≥ 0.50)';
  } else if (zPrime >= 0) {
    grade = 'marginal';
    labelAr = 'حدّي — يصلح للمراجعة الحذرة فقط (0 ≤ Z\' < 0.50)';
  }

  return {
    valid: true,
    posMean: Number(pos.mean.toFixed(2)),
    posStd: Number(pos.std.toFixed(2)),
    negMean: Number(neg.mean.toFixed(2)),
    negStd: Number(neg.std.toFixed(2)),
    zPrime: Number(zPrime.toFixed(3)),
    signalWindow: Number(gap.toFixed(2)),
    sToB: Number(sToB.toFixed(2)),
    grade,
    labelAr,
  };
}

export async function buildAssayQcReceipt(
  targetId: string,
  fit: FourPLResult,
  zPrime: ZPrimeResult
): Promise<Record<string, unknown>> {
  const payload = {
    schema: 'pharma_sdl.ryko.receipt.v1',
    module: 'assay_qc',
    op: 'fit_4pl_zprime',
    inputs: {
      target_id: targetId,
      n_points: fit.residuals.length,
      zprime_grade: zPrime.grade,
    },
    outputs: {
      ic50_nm: canonicalFloat(fit.ic50Nm, 2),
      pic50: canonicalFloat(fit.pIc50, 2),
      hill_slope: canonicalFloat(fit.hillSlope, 2),
      r_squared: canonicalFloat(fit.rSquared, 4),
      z_prime: canonicalFloat(zPrime.zPrime, 3),
      qc_pass: zPrime.zPrime >= 0.5 && fit.rSquared >= 0.9,
    },
  };
  const sha256 = await sha256Hex(stableStringify(payload));
  return { ...payload, sha256 };
}
