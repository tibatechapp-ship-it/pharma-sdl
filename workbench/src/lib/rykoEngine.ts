import { canonicalFloat, sha256Hex, stableStringify } from './crypto';

export type RykoModuleId =
  | 'pharma'
  | 'math'
  | 'pharmaceutics'
  | 'physics'
  | 'chem'
  | 'diagnostics';

export interface RykoFieldDef {
  key: string;
  labelAr: string;
  unit?: string;
  type: 'number' | 'boolean' | 'list';
  defaultValue: number | boolean | string;
  step?: number;
  min?: number;
  max?: number;
  hintAr?: string;
}

export interface PlotSeries {
  xLabel: string;
  yLabel: string;
  xUnit?: string;
  yUnit?: string;
  titleAr: string;
  points: { x: number; y: number }[];
  marker?: { x: number; y: number; label: string };
  logX?: boolean;
}

export interface RykoOpDef {
  module: RykoModuleId;
  op: string;
  titleAr: string;
  formula: string;
  unit: string;
  source: string;
  assumptions: string[];
  fields: RykoFieldDef[];
  compute: (raw: Record<string, number | boolean | string>) => {
    value: number | string;
    inputs: Record<string, unknown>;
    extra?: Record<string, unknown>;
    plot?: PlotSeries;
  };
}

export interface RykoReceipt {
  module: RykoModuleId;
  op: string;
  inputs: Record<string, unknown>;
  value: number | string;
  unit: string;
  formula: string;
  source: string;
  assumptions: string[];
  extra: Record<string, unknown>;
  digest: string;
}

export interface RykoError {
  code: string;
  message_ar: string;
  message_en: string;
}

export const RYKO_MODULES: { id: RykoModuleId; titleAr: string; subtitleAr: string }[] = [
  { id: 'pharma', titleAr: 'الفارماكولوجيا', subtitleAr: 'Hill وCheng–Prusoff والأمان' },
  { id: 'math', titleAr: 'الحساب الدوائي (PK)', subtitleAr: 'AUC والتصفية ونصف العمر' },
  { id: 'pharmaceutics', titleAr: 'الصيدلانيات والجرعات', subtitleAr: 'BCS وCockcroft–Gault' },
  { id: 'physics', titleAr: 'الفيزياء الحرارية', subtitleAr: 'ΔG وKd وArrhenius' },
  { id: 'chem', titleAr: 'الكيمياء والأيونة', subtitleAr: 'Henderson–Hasselbalch' },
  { id: 'diagnostics', titleAr: 'التشخيص البايزي', subtitleAr: 'PPV وLR وKappa' },
];

const R_KCAL = 0.00198720425864083;
const R_J = 8.31446261815324;
const K_B = 1.380649e-23;

function num(raw: Record<string, number | boolean | string>, key: string, label: string): number {
  const v = Number(raw[key]);
  if (!Number.isFinite(v)) {
    throw {
      code: 'invalid_number',
      message_ar: `القيمة المدخلة للحقل «${label}» ليست رقماً صالحاً`,
      message_en: `Input '${key}' must be a finite number`,
    } satisfies RykoError;
  }
  return v;
}

function pos(raw: Record<string, number | boolean | string>, key: string, label: string): number {
  const v = num(raw, key, label);
  if (v <= 0) {
    throw {
      code: 'must_be_positive',
      message_ar: `الحقل «${label}» يجب أن يكون أكبر من الصفر`,
      message_en: `Input '${key}' must be strictly positive`,
    } satisfies RykoError;
  }
  return v;
}

function prob(raw: Record<string, number | boolean | string>, key: string, label: string): number {
  const v = num(raw, key, label);
  if (v <= 0 || v >= 1) {
    throw {
      code: 'invalid_probability',
      message_ar: `الاحتمال «${label}» يجب أن يقع بين 0 و1 (حصراً)`,
      message_en: `Probability '${key}' must lie strictly between 0 and 1`,
    } satisfies RykoError;
  }
  return v;
}

function parseList(raw: string, label: string): number[] {
  const arr = raw
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
  if (arr.length < 2 || arr.some((n) => !Number.isFinite(n))) {
    throw {
      code: 'invalid_list',
      message_ar: `الحقل «${label}» يتطلب رقمين صالحين على الأقل مفصولين بفواصل`,
      message_en: `Field '${label}' requires at least 2 comma-separated numbers`,
    } satisfies RykoError;
  }
  return arr;
}

export const RYKO_OPS: RykoOpDef[] = [
  {
    module: 'pharma',
    op: 'cheng_prusoff_ki',
    titleAr: 'ثابت التثبيط Ki (Cheng–Prusoff)',
    formula: 'Ki = IC50 / (1 + [L] / Kd)',
    unit: 'nM',
    source: 'Cheng & Prusoff (1973), Biochem. Pharmacol.',
    assumptions: ['مثبط تنافسي عكسي في حالة اتزان', 'تركيز الركيزة [L] وKd بنفس الوحدة (nM)'],
    fields: [
      { key: 'ic50', labelAr: 'IC50 المقاس', unit: 'nM', type: 'number', defaultValue: 45, step: 1, min: 0.001 },
      { key: 'ligand_nm', labelAr: 'تركيز الركيزة [L]', unit: 'nM', type: 'number', defaultValue: 100, step: 5, min: 0 },
      { key: 'kd_nm', labelAr: 'ثابت التفكك Kd', unit: 'nM', type: 'number', defaultValue: 50, step: 5, min: 0.001 },
    ],
    compute: (raw) => {
      const ic50 = pos(raw, 'ic50', 'IC50');
      const ligand_nm = num(raw, 'ligand_nm', 'تركيز الركيزة');
      if (ligand_nm < 0) {
        throw { code: 'non_negative', message_ar: 'تركيز الركيزة لا يقبل قيمة سالبة', message_en: 'ligand_nm cannot be negative' };
      }
      const kd_nm = pos(raw, 'kd_nm', 'Kd');
      const ki = ic50 / (1 + ligand_nm / kd_nm);
      const pts = Array.from({ length: 40 }, (_, i) => {
        const l = (i / 39) * Math.max(ligand_nm * 2.5, kd_nm * 4, 100);
        return { x: Number(l.toFixed(1)), y: Number((ic50 / (1 + l / kd_nm)).toFixed(3)) };
      });
      return {
        value: ki,
        inputs: { ic50, ligand_nm, kd_nm },
        extra: { shift_factor: canonicalFloat(1 + ligand_nm / kd_nm, 4) },
        plot: {
          titleAr: 'حساسية Ki لتغير تركيز الركيزة [L]',
          xLabel: '[L]',
          yLabel: 'Ki',
          xUnit: 'nM',
          yUnit: 'nM',
          points: pts,
          marker: { x: ligand_nm, y: Number(ki.toFixed(3)), label: `Ki = ${ki.toFixed(2)} nM` },
        },
      };
    },
  },
  {
    module: 'pharma',
    op: 'hill_effect',
    titleAr: 'منحنى الجرعة والاستجابة (Hill)',
    formula: 'E = Emax · Cʰ / (EC50ʰ + Cʰ)',
    unit: 'effect',
    source: 'Hill (1910), J. Physiol.',
    assumptions: ['اتزان الارتباط الكامل', 'تعاونية متجانسة بمعامل هيل h'],
    fields: [
      { key: 'conc', labelAr: 'التركيز C', unit: 'nM', type: 'number', defaultValue: 30, step: 5, min: 0.001 },
      { key: 'emax', labelAr: 'الأثر الأقصى Emax', unit: '%', type: 'number', defaultValue: 100, step: 5, min: 1 },
      { key: 'ec50', labelAr: 'التركيز النصفي EC50', unit: 'nM', type: 'number', defaultValue: 50, step: 5, min: 0.001 },
      { key: 'hill_coeff', labelAr: 'معامل Hill (h)', unit: '—', type: 'number', defaultValue: 1.2, step: 0.1, min: 0.1 },
    ],
    compute: (raw) => {
      const conc = pos(raw, 'conc', 'التركيز');
      const emax = pos(raw, 'emax', 'Emax');
      const ec50 = pos(raw, 'ec50', 'EC50');
      const hill_coeff = pos(raw, 'hill_coeff', 'معامل Hill');
      const effect = (emax * Math.pow(conc, hill_coeff)) / (Math.pow(ec50, hill_coeff) + Math.pow(conc, hill_coeff));
      const minExp = Math.log10(ec50) - 2.5;
      const maxExp = Math.log10(ec50) + 2.5;
      const pts = Array.from({ length: 50 }, (_, i) => {
        const exp = minExp + (i / 49) * (maxExp - minExp);
        const c = Math.pow(10, exp);
        const e = (emax * Math.pow(c, hill_coeff)) / (Math.pow(ec50, hill_coeff) + Math.pow(c, hill_coeff));
        return { x: Number(exp.toFixed(2)), y: Number(e.toFixed(2)) };
      });
      return {
        value: effect,
        inputs: { conc, emax, ec50, hill_coeff },
        extra: { percent_emax: canonicalFloat((effect / emax) * 100, 2) },
        plot: {
          titleAr: 'منحنى الاستجابة اللوغاريتمي (log10[C])',
          xLabel: 'log10(C)',
          yLabel: 'E',
          xUnit: 'nM',
          yUnit: '%',
          points: pts,
          marker: { x: Number(Math.log10(conc).toFixed(2)), y: Number(effect.toFixed(2)), label: `E = ${effect.toFixed(1)}` },
        },
      };
    },
  },
  {
    module: 'pharma',
    op: 'therapeutic_index',
    titleAr: 'المؤشر العلاجي (TI)',
    formula: 'TI = TD50 / ED50',
    unit: 'ratio',
    source: 'Goodman & Gilman Pharmacological Basis',
    assumptions: ['منحنيا السمّية والفعالية متوازيان', 'نفس نوع الكائن وطريق الإعطاء'],
    fields: [
      { key: 'td50', labelAr: 'الجرعة السمّية النصفية TD50', unit: 'mg/kg', type: 'number', defaultValue: 250, step: 10 },
      { key: 'ed50', labelAr: 'الجرعة الفعالة النصفية ED50', unit: 'mg/kg', type: 'number', defaultValue: 12.5, step: 0.5 },
    ],
    compute: (raw) => {
      const td50 = pos(raw, 'td50', 'TD50');
      const ed50 = pos(raw, 'ed50', 'ED50');
      const ti = td50 / ed50;
      const verdict = ti >= 100 ? 'هامش أمان واسع جداً' : ti >= 10 ? 'هامش أمان مقبول' : 'مؤشر علاجي ضيّق — مراقبة دقيقة';
      return { value: ti, inputs: { td50, ed50 }, extra: { window_note_ar: verdict } };
    },
  },
  {
    module: 'pharma',
    op: 'certain_safety_factor',
    titleAr: 'معامل الأمان المؤكد (CSF)',
    formula: 'CSF = TD1 / ED99',
    unit: 'ratio',
    source: 'Standard Toxicology Metrics',
    assumptions: ['قيم مئوية مستخرجة من منحنيات Probit متماسكة'],
    fields: [
      { key: 'td1', labelAr: 'TD1', unit: 'mg/kg', type: 'number', defaultValue: 80, step: 5 },
      { key: 'ed99', labelAr: 'ED99', unit: 'mg/kg', type: 'number', defaultValue: 25, step: 2 },
    ],
    compute: (raw) => {
      const td1 = pos(raw, 'td1', 'TD1');
      const ed99 = pos(raw, 'ed99', 'ED99');
      return { value: td1 / ed99, inputs: { td1, ed99 }, extra: { overlap_risk: td1 < ed99 } };
    },
  },
  {
    module: 'math',
    op: 'pic50_to_ic50',
    titleAr: 'تحويل pIC50 إلى IC50',
    formula: 'IC50 [nM] = 10^(9 − pIC50)',
    unit: 'nM',
    source: 'IUPAC Quantitative Pharmacology',
    assumptions: ['IC50 بوحدة المولار عند تعريف pIC50 = −log10(IC50[M])'],
    fields: [
      { key: 'pic50', labelAr: 'قيمة pIC50', unit: '−log10(M)', type: 'number', defaultValue: 7.5, step: 0.1, min: 1, max: 13 },
    ],
    compute: (raw) => {
      const pic50 = num(raw, 'pic50', 'pIC50');
      const ic50 = Math.pow(10, 9 - pic50);
      return { value: ic50, inputs: { pic50 }, extra: { ic50_um: canonicalFloat(ic50 / 1000, 6) } };
    },
  },
  {
    module: 'math',
    op: 'half_life',
    titleAr: 'عمر النصف t½ من ثابت الإطراح',
    formula: 't½ = ln(2) / kₑ',
    unit: 'h',
    source: 'First-order One-Compartment PK',
    assumptions: ['حركية من الدرجة الأولى', 'نموذج حجرة واحدة متجانسة'],
    fields: [
      { key: 'ke', labelAr: 'ثابت سرعة الإطراح kₑ', unit: '1/h', type: 'number', defaultValue: 0.12, step: 0.01 },
    ],
    compute: (raw) => {
      const ke = pos(raw, 'ke', 'ke');
      const tHalf = Math.LN2 / ke;
      const pts = Array.from({ length: 40 }, (_, i) => {
        const t = (i / 39) * (tHalf * 5);
        return { x: Number(t.toFixed(2)), y: Number((100 * Math.exp(-ke * t)).toFixed(2)) };
      });
      return {
        value: tHalf,
        inputs: { ke },
        extra: { t_95_steady_state_h: canonicalFloat(4.32 * tHalf, 2) },
        plot: {
          titleAr: 'اضمحلال التركيز النسبي (% من C₀)',
          xLabel: 't',
          yLabel: 'C(t)',
          xUnit: 'h',
          yUnit: '%',
          points: pts,
          marker: { x: Number(tHalf.toFixed(2)), y: 50, label: `t½ = ${tHalf.toFixed(2)} h` },
        },
      };
    },
  },
  {
    module: 'math',
    op: 'auc_trapz',
    titleAr: 'المساحة تحت المنحنى AUC (شبه المنحرف)',
    formula: 'AUC = Σ ((Cᵢ + Cᵢ₊₁)/2) · Δt',
    unit: 'mg·h/L',
    source: 'Non-Compartmental Analysis (NCA)',
    assumptions: ['أوقات مرتّبة تصاعدياً بلا تكرار', 'تراكيز غير سالبة'],
    fields: [
      { key: 'times', labelAr: 'الأزمنة (h)', type: 'list', defaultValue: '0, 0.5, 1, 2, 4, 8, 12, 24' },
      { key: 'concs', labelAr: 'التراكيز (mg/L)', type: 'list', defaultValue: '0, 12.4, 18.2, 14.5, 9.8, 4.9, 2.4, 0.6' },
    ],
    compute: (raw) => {
      const times = parseList(String(raw.times), 'الأزمنة');
      const concs = parseList(String(raw.concs), 'التراكيز');
      if (times.length !== concs.length) {
        throw {
          code: 'length_mismatch',
          message_ar: 'يجب أن يتساوى عدد نقاط الزمن مع عدد نقاط التركيز',
          message_en: 'times and concs arrays must have the same length',
        };
      }
      let auc = 0;
      for (let i = 1; i < times.length; i++) {
        if (times[i] <= times[i - 1]) {
          throw {
            code: 'unsorted_times',
            message_ar: 'يجب أن تكون الأزمنة مرتّبة تصاعدياً بشكل صارم',
            message_en: 'times must be strictly increasing',
          };
        }
        auc += ((concs[i] + concs[i - 1]) / 2) * (times[i] - times[i - 1]);
      }
      return {
        value: auc,
        inputs: { times, concs },
        extra: { cmax: Math.max(...concs), tmax: times[concs.indexOf(Math.max(...concs))] },
        plot: {
          titleAr: 'منحنى التركيز-الزمن (AUC)',
          xLabel: 't',
          yLabel: 'C',
          xUnit: 'h',
          yUnit: 'mg/L',
          points: times.map((t, i) => ({ x: t, y: concs[i] })),
        },
      };
    },
  },
  {
    module: 'math',
    op: 'bioavailability',
    titleAr: 'التوافر الحيوي المطلق (F)',
    formula: 'F = (AUCpo / AUCiv) · (Doseiv / Dosepo)',
    unit: 'fraction',
    source: 'Standard Pharmacokinetics',
    assumptions: ['تصفية ثابتة بين الطريقتين (حركية خطية)'],
    fields: [
      { key: 'auc_po', labelAr: 'AUC فموي', unit: 'mg·h/L', type: 'number', defaultValue: 68, step: 2 },
      { key: 'auc_iv', labelAr: 'AUC وريدي', unit: 'mg·h/L', type: 'number', defaultValue: 85, step: 2 },
      { key: 'dose_po', labelAr: 'الجرعة الفموية', unit: 'mg', type: 'number', defaultValue: 100, step: 10 },
      { key: 'dose_iv', labelAr: 'الجرعة الوريدية', unit: 'mg', type: 'number', defaultValue: 50, step: 10 },
    ],
    compute: (raw) => {
      const auc_po = pos(raw, 'auc_po', 'AUC فموي');
      const auc_iv = pos(raw, 'auc_iv', 'AUC وريدي');
      const dose_po = pos(raw, 'dose_po', 'جرعة فموية');
      const dose_iv = pos(raw, 'dose_iv', 'جرعة وريدية');
      const f = (auc_po / auc_iv) * (dose_iv / dose_po);
      return { value: f, inputs: { auc_po, auc_iv, dose_po, dose_iv }, extra: { percent: canonicalFloat(f * 100, 2) } };
    },
  },
  {
    module: 'math',
    op: 'clearance',
    titleAr: 'التصفية الدوائية (CL)',
    formula: 'CL = Dose / AUC',
    unit: 'L/h',
    source: 'One-Compartment IV PK',
    assumptions: ['جرعة وريدية كاملة التوافر (F = 1)'],
    fields: [
      { key: 'dose_mg', labelAr: 'الجرعة', unit: 'mg', type: 'number', defaultValue: 200, step: 10 },
      { key: 'auc', labelAr: 'AUC', unit: 'mg·h/L', type: 'number', defaultValue: 40, step: 2 },
    ],
    compute: (raw) => {
      const dose_mg = pos(raw, 'dose_mg', 'الجرعة');
      const auc = pos(raw, 'auc', 'AUC');
      return { value: dose_mg / auc, inputs: { dose_mg, auc } };
    },
  },
  {
    module: 'math',
    op: 'volume_distribution',
    titleAr: 'حجم التوزيع الظاهري (Vd)',
    formula: 'Vd = CL / kₑ',
    unit: 'L',
    source: 'Standard Pharmacokinetics',
    assumptions: ['توازن توزيع من الدرجة الأولى'],
    fields: [
      { key: 'cl_l_h', labelAr: 'التصفية CL', unit: 'L/h', type: 'number', defaultValue: 5, step: 0.5 },
      { key: 'ke', labelAr: 'ثابت الإطراح kₑ', unit: '1/h', type: 'number', defaultValue: 0.1, step: 0.01 },
    ],
    compute: (raw) => {
      const cl_l_h = pos(raw, 'cl_l_h', 'CL');
      const ke = pos(raw, 'ke', 'ke');
      return { value: cl_l_h / ke, inputs: { cl_l_h, ke } };
    },
  },
  {
    module: 'pharmaceutics',
    op: 'cockcroft_gault',
    titleAr: 'تصفية الكرياتينين (Cockcroft–Gault)',
    formula: 'CrCl = ((140 − age) · weight) / (72 · SCr) × (0.85 if female)',
    unit: 'mL/min',
    source: 'Cockcroft & Gault (1976), Nephron',
    assumptions: ['وظيفة كلوية مستقرة', 'بالغون — الوزن الفعلي أو المثالي حسب البروتوكول'],
    fields: [
      { key: 'age_y', labelAr: 'العمر', unit: 'year', type: 'number', defaultValue: 58, step: 1, min: 18, max: 110 },
      { key: 'weight_kg', labelAr: 'الوزن', unit: 'kg', type: 'number', defaultValue: 72, step: 1, min: 20, max: 250 },
      { key: 'scr_mg_dl', labelAr: 'كرياتينين المصل SCr', unit: 'mg/dL', type: 'number', defaultValue: 1.1, step: 0.05, min: 0.2, max: 15 },
      { key: 'male', labelAr: 'ذكر (إلغاء = أنثى × 0.85)', type: 'boolean', defaultValue: true },
    ],
    compute: (raw) => {
      const age_y = pos(raw, 'age_y', 'العمر');
      if (age_y >= 140) {
        throw { code: 'invalid_age', message_ar: 'العمر يجب أن يكون أقل من 140', message_en: 'age_y must be < 140' };
      }
      const weight_kg = pos(raw, 'weight_kg', 'الوزن');
      const scr_mg_dl = pos(raw, 'scr_mg_dl', 'SCr');
      const male = Boolean(raw.male);
      const crcl = (((140 - age_y) * weight_kg) / (72 * scr_mg_dl)) * (male ? 1 : 0.85);
      const stage = crcl >= 90 ? 'طبيعية' : crcl >= 60 ? 'انخفاض طفيف' : crcl >= 30 ? 'انخفاض متوسط — راجع الجرعة' : 'قصور شديد — يلزم تعديل فوري';
      return { value: crcl, inputs: { age_y, weight_kg, scr_mg_dl, male }, extra: { note_ar: stage } };
    },
  },
  {
    module: 'pharmaceutics',
    op: 'dose_number',
    titleAr: 'رقم الجرعة BCS (D₀)',
    formula: 'D₀ = Dose / (Cs · V)',
    unit: 'D0',
    source: 'FDA BCS Guidance (V = 250 mL)',
    assumptions: ['ذوبانية عند أسوأ pH فسيولوجي في مدى 1.0–6.8'],
    fields: [
      { key: 'dose_mg', labelAr: 'أعلى جرعة مفردة', unit: 'mg', type: 'number', defaultValue: 500, step: 25 },
      { key: 'solubility_mg_ml', labelAr: 'الذوبانية Cs', unit: 'mg/mL', type: 'number', defaultValue: 1.2, step: 0.1 },
      { key: 'volume_ml', labelAr: 'حجم السائل V', unit: 'mL', type: 'number', defaultValue: 250, step: 10 },
    ],
    compute: (raw) => {
      const dose_mg = pos(raw, 'dose_mg', 'الجرعة');
      const solubility_mg_ml = pos(raw, 'solubility_mg_ml', 'الذوبانية');
      const volume_ml = pos(raw, 'volume_ml', 'الحجم');
      const d0 = dose_mg / (solubility_mg_ml * volume_ml);
      return {
        value: d0,
        inputs: { dose_mg, solubility_mg_ml, volume_ml },
        extra: { high_solubility: d0 <= 1, bcs_hint: d0 <= 1 ? 'ذوبانية عالية (Class I أو III)' : 'ذوبانية منخفضة (Class II أو IV)' },
      };
    },
  },
  {
    module: 'pharmaceutics',
    op: 'loading_dose',
    titleAr: 'الجرعة التحميلية (LD)',
    formula: 'LD = (Cp · Vd) / F',
    unit: 'mg',
    source: 'Clinical Pharmacokinetics',
    assumptions: ['وصول سريع إلى التركيز المستهدف Cp في حجرة واحدة'],
    fields: [
      { key: 'vd_l', labelAr: 'حجم التوزيع Vd', unit: 'L', type: 'number', defaultValue: 45, step: 5 },
      { key: 'target_conc_mg_l', labelAr: 'التركيز المستهدف Cp', unit: 'mg/L', type: 'number', defaultValue: 10, step: 1 },
      { key: 'bioavailability_f', labelAr: 'التوافر الحيوي F', unit: '0–1', type: 'number', defaultValue: 0.85, step: 0.05 },
    ],
    compute: (raw) => {
      const vd_l = pos(raw, 'vd_l', 'Vd');
      const target_conc_mg_l = pos(raw, 'target_conc_mg_l', 'Cp');
      const bioavailability_f = pos(raw, 'bioavailability_f', 'F');
      if (bioavailability_f > 1) {
        throw { code: 'invalid_f', message_ar: 'التوافر الحيوي F لا يتجاوز 1.0', message_en: 'bioavailability_f cannot exceed 1.0' };
      }
      return { value: (target_conc_mg_l * vd_l) / bioavailability_f, inputs: { vd_l, target_conc_mg_l, bioavailability_f } };
    },
  },
  {
    module: 'pharmaceutics',
    op: 'infusion_css',
    titleAr: 'تركيز الحالة المستقرة بالتسريب (Css)',
    formula: 'Css = R₀ / CL  ·  t₉₅ ≈ 4.32 · t½',
    unit: 'mg/L',
    source: 'Continuous IV Infusion PK',
    assumptions: ['معدل تسريب ثابت R₀', 'تصفية خطية مستقرة'],
    fields: [
      { key: 'rate_mg_h', labelAr: 'معدل التسريب R₀', unit: 'mg/h', type: 'number', defaultValue: 40, step: 5 },
      { key: 'cl_l_h', labelAr: 'التصفية CL', unit: 'L/h', type: 'number', defaultValue: 4, step: 0.5 },
      { key: 'ke', labelAr: 'ثابت الإطراح kₑ', unit: '1/h', type: 'number', defaultValue: 0.1, step: 0.01 },
    ],
    compute: (raw) => {
      const rate_mg_h = pos(raw, 'rate_mg_h', 'R0');
      const cl_l_h = pos(raw, 'cl_l_h', 'CL');
      const ke = pos(raw, 'ke', 'ke');
      const css = rate_mg_h / cl_l_h;
      const tHalf = Math.LN2 / ke;
      const t95 = 4.32 * tHalf;
      const pts = Array.from({ length: 40 }, (_, i) => {
        const t = (i / 39) * (t95 * 1.3);
        return { x: Number(t.toFixed(1)), y: Number((css * (1 - Math.exp(-ke * t))).toFixed(3)) };
      });
      return {
        value: css,
        inputs: { rate_mg_h, cl_l_h, ke },
        extra: { t_half_h: canonicalFloat(tHalf, 2), t95_h: canonicalFloat(t95, 2) },
        plot: {
          titleAr: 'الصعود إلى الحالة المستقرة Css',
          xLabel: 't',
          yLabel: 'C(t)',
          xUnit: 'h',
          yUnit: 'mg/L',
          points: pts,
          marker: { x: Number(t95.toFixed(1)), y: Number((css * 0.95).toFixed(2)), label: `t95 = ${t95.toFixed(1)} h` },
        },
      };
    },
  },
  {
    module: 'physics',
    op: 'binding_dg',
    titleAr: 'طاقة الارتباط الحرة (ΔG من Kd)',
    formula: 'ΔG = R · T · ln(Kd [M])',
    unit: 'kcal/mol',
    source: 'Thermodynamics of Binding',
    assumptions: ['حالة اتزان حراري', 'R = 1.9872e-3 kcal/(mol·K)'],
    fields: [
      { key: 'kd_um', labelAr: 'ثابت التفكك Kd', unit: 'µM', type: 'number', defaultValue: 0.5, step: 0.05 },
      { key: 'temp_c', labelAr: 'درجة الحرارة', unit: '°C', type: 'number', defaultValue: 25, step: 1 },
    ],
    compute: (raw) => {
      const kd_um = pos(raw, 'kd_um', 'Kd');
      const temp_c = num(raw, 'temp_c', 'درجة الحرارة');
      const tempK = temp_c + 273.15;
      if (tempK <= 0) {
        throw { code: 'invalid_temp', message_ar: 'درجة الحرارة يجب أن تفوق الصفر المطلق', message_en: 'temp_c must be > -273.15' };
      }
      const dg = R_KCAL * tempK * Math.log(kd_um * 1e-6);
      return { value: dg, inputs: { kd_um, temp_c }, extra: { temp_k: canonicalFloat(tempK, 2), pkd: canonicalFloat(-Math.log10(kd_um * 1e-6), 3) } };
    },
  },
  {
    module: 'physics',
    op: 'kd_from_dg',
    titleAr: 'ثابت التفكك Kd من طاقة الارتباط ΔG',
    formula: 'Kd [µM] = exp(ΔG / RT) × 10⁶',
    unit: 'µM',
    source: 'Thermodynamics of Binding',
    assumptions: ['ΔG بوحدة kcal/mol عند درجة حرارة T'],
    fields: [
      { key: 'dg_kcal', labelAr: 'طاقة الارتباط ΔG', unit: 'kcal/mol', type: 'number', defaultValue: -8.73, step: 0.1 },
      { key: 'temp_c', labelAr: 'درجة الحرارة', unit: '°C', type: 'number', defaultValue: 25, step: 1 },
    ],
    compute: (raw) => {
      const dg_kcal = num(raw, 'dg_kcal', 'ΔG');
      const temp_c = num(raw, 'temp_c', 'درجة الحرارة');
      const tempK = temp_c + 273.15;
      const kdUm = Math.exp(dg_kcal / (R_KCAL * tempK)) * 1e6;
      return { value: kdUm, inputs: { dg_kcal, temp_c }, extra: { kd_nm: canonicalFloat(kdUm * 1000, 3) } };
    },
  },
  {
    module: 'physics',
    op: 'arrhenius_ratio',
    titleAr: 'نسبة سرعة التفاعل (Arrhenius)',
    formula: 'k₂ / k₁ = exp(−Ea/R · (1/T₂ − 1/T₁))',
    unit: 'k2/k1',
    source: 'Arrhenius Kinetics (1889)',
    assumptions: ['طاقة تنشيط Ea ثابتة ضمن المدى الحراري'],
    fields: [
      { key: 'ea_j_per_mol', labelAr: 'طاقة التنشيط Ea', unit: 'J/mol', type: 'number', defaultValue: 60000, step: 1000 },
      { key: 'temp1_c', labelAr: 'الحرارة الأولى T₁', unit: '°C', type: 'number', defaultValue: 25, step: 1 },
      { key: 'temp2_c', labelAr: 'الحرارة الثانية T₂', unit: '°C', type: 'number', defaultValue: 37, step: 1 },
    ],
    compute: (raw) => {
      const ea_j_per_mol = pos(raw, 'ea_j_per_mol', 'Ea');
      const temp1_c = num(raw, 'temp1_c', 'T1');
      const temp2_c = num(raw, 'temp2_c', 'T2');
      const t1 = temp1_c + 273.15;
      const t2 = temp2_c + 273.15;
      const ratio = Math.exp((-ea_j_per_mol / R_J) * (1 / t2 - 1 / t1));
      return { value: ratio, inputs: { ea_j_per_mol, temp1_c, temp2_c } };
    },
  },
  {
    module: 'physics',
    op: 'stokes_einstein',
    titleAr: 'معامل الانتشار (Stokes–Einstein)',
    formula: 'D = kB · T / (6 · π · η · r)',
    unit: 'm²/s',
    source: 'Einstein (1905) Diffusion Theory',
    assumptions: ['جسيم كروي في مائع نيوتوني متجانس'],
    fields: [
      { key: 'radius_nm', labelAr: 'نصف القطر r', unit: 'nm', type: 'number', defaultValue: 2.5, step: 0.1 },
      { key: 'viscosity_mpa_s', labelAr: 'اللزوجة η', unit: 'mPa·s', type: 'number', defaultValue: 0.89, step: 0.05 },
      { key: 'temp_c', labelAr: 'الحرارة', unit: '°C', type: 'number', defaultValue: 25, step: 1 },
    ],
    compute: (raw) => {
      const radius_nm = pos(raw, 'radius_nm', 'نصف القطر');
      const viscosity_mpa_s = pos(raw, 'viscosity_mpa_s', 'اللزوجة');
      const temp_c = num(raw, 'temp_c', 'الحرارة');
      const t = temp_c + 273.15;
      const d = (K_B * t) / (6 * Math.PI * (viscosity_mpa_s * 1e-3) * (radius_nm * 1e-9));
      return { value: d, inputs: { radius_nm, viscosity_mpa_s, temp_c }, extra: { scientific: d.toExponential(4) } };
    },
  },
  {
    module: 'chem',
    op: 'ionization_fraction',
    titleAr: 'الكسر غير المتأين (Henderson–Hasselbalch)',
    formula: 'acid: 1/(1 + 10^(pH − pKa))  ·  base: 1/(1 + 10^(pKa − pH))',
    unit: 'fraction_unionized',
    source: 'Henderson–Hasselbalch Equilibrium',
    assumptions: ['محلول مخفف ذو فعالية أيونية موحدة'],
    fields: [
      { key: 'pka', labelAr: 'قيمة pKa', unit: '—', type: 'number', defaultValue: 4.5, step: 0.1, min: 0, max: 14 },
      { key: 'ph', labelAr: 'أس الهيدروجين pH', unit: '—', type: 'number', defaultValue: 7.4, step: 0.1, min: 0, max: 14 },
      { key: 'acid', labelAr: 'حمض ضعيف (إلغاء = قاعدة ضعيفة)', type: 'boolean', defaultValue: true },
    ],
    compute: (raw) => {
      const pka = num(raw, 'pka', 'pKa');
      const ph = num(raw, 'ph', 'pH');
      const acid = Boolean(raw.acid);
      const calc = (x: number) => (acid ? 1 / (1 + Math.pow(10, x - pka)) : 1 / (1 + Math.pow(10, pka - x)));
      const f = calc(ph);
      const pts = Array.from({ length: 57 }, (_, i) => {
        const curPh = i * 0.25;
        return { x: Number(curPh.toFixed(2)), y: Number((calc(curPh) * 100).toFixed(2)) };
      });
      return {
        value: f,
        inputs: { pka, ph, acid },
        extra: { percent_unionized: canonicalFloat(f * 100, 2), percent_ionized: canonicalFloat((1 - f) * 100, 2) },
        plot: {
          titleAr: 'نسبة الشكل غير المتأين القابل للنفاذ عبر الأغشية (%)',
          xLabel: 'pH',
          yLabel: 'غير متأين',
          yUnit: '%',
          points: pts,
          marker: { x: ph, y: Number((f * 100).toFixed(2)), label: `${(f * 100).toFixed(1)}% عند pH ${ph}` },
        },
      };
    },
  },
  {
    module: 'diagnostics',
    op: 'ppv_npv',
    titleAr: 'القيمة التنبؤية الموجبة والسالبة (PPV / NPV)',
    formula: 'PPV = (Se · π) / (Se · π + (1 − Sp)(1 − π))',
    unit: 'PPV',
    source: 'Bayesian Diagnostic Theory',
    assumptions: ['الاختبار ذو نتيجة ثنائية مستقلة عن الانتشار π'],
    fields: [
      { key: 'sensitivity', labelAr: 'الحساسية Se (0–1)', type: 'number', defaultValue: 0.92, step: 0.01, min: 0.01, max: 0.99 },
      { key: 'specificity', labelAr: 'النوعية Sp (0–1)', type: 'number', defaultValue: 0.95, step: 0.01, min: 0.01, max: 0.99 },
      { key: 'prevalence', labelAr: 'معدل الانتشار π (0–1)', type: 'number', defaultValue: 0.05, step: 0.01, min: 0.001, max: 0.99 },
    ],
    compute: (raw) => {
      const sensitivity = prob(raw, 'sensitivity', 'الحساسية');
      const specificity = prob(raw, 'specificity', 'النوعية');
      const prevalence = prob(raw, 'prevalence', 'الانتشار');
      const ppv = (sensitivity * prevalence) / (sensitivity * prevalence + (1 - specificity) * (1 - prevalence));
      const npv = (specificity * (1 - prevalence)) / ((1 - sensitivity) * prevalence + specificity * (1 - prevalence));
      const pts = Array.from({ length: 49 }, (_, i) => {
        const pi = 0.01 + (i / 48) * 0.97;
        const val = (sensitivity * pi) / (sensitivity * pi + (1 - specificity) * (1 - pi));
        return { x: Number((pi * 100).toFixed(1)), y: Number((val * 100).toFixed(1)) };
      });
      return {
        value: ppv,
        inputs: { sensitivity, specificity, prevalence },
        extra: { npv: canonicalFloat(npv, 4), lr_pos: canonicalFloat(sensitivity / (1 - specificity), 3) },
        plot: {
          titleAr: 'تغير PPV مع نسبة انتشار المرض π (%)',
          xLabel: 'الانتشار',
          yLabel: 'PPV',
          xUnit: '%',
          yUnit: '%',
          points: pts,
          marker: { x: Number((prevalence * 100).toFixed(1)), y: Number((ppv * 100).toFixed(1)), label: `PPV = ${(ppv * 100).toFixed(1)}%` },
        },
      };
    },
  },
  {
    module: 'diagnostics',
    op: 'likelihood_ratios',
    titleAr: 'نسب الاحتمال (LR⁺ / LR⁻)',
    formula: 'LR⁺ = Se / (1 − Sp)  ·  LR⁻ = (1 − Se) / Sp',
    unit: 'LR+',
    source: 'Fagan / Bayesian Evidence Framework',
    assumptions: ['Se وSp يقعان في (0, 1)'],
    fields: [
      { key: 'sensitivity', labelAr: 'الحساسية Se', type: 'number', defaultValue: 0.9, step: 0.02 },
      { key: 'specificity', labelAr: 'النوعية Sp', type: 'number', defaultValue: 0.92, step: 0.02 },
    ],
    compute: (raw) => {
      const sensitivity = prob(raw, 'sensitivity', 'الحساسية');
      const specificity = prob(raw, 'specificity', 'النوعية');
      const lrPos = sensitivity / (1 - specificity);
      const lrNeg = (1 - sensitivity) / specificity;
      return { value: lrPos, inputs: { sensitivity, specificity }, extra: { lr_neg: canonicalFloat(lrNeg, 4) } };
    },
  },
  {
    module: 'diagnostics',
    op: 'kappa',
    titleAr: 'معامل التوافق كوهين كابا (κ)',
    formula: 'κ = (Po − Pe) / (1 − Pe)',
    unit: 'kappa',
    source: 'Cohen (1960), Educ. Psychol. Meas.',
    assumptions: ['جدول توافق 2×2 غير سالب بأعداد صحيحة أو موجبة'],
    fields: [
      { key: 'a', labelAr: 'اتفاق موجب (a)', type: 'number', defaultValue: 45, step: 1, min: 0 },
      { key: 'b', labelAr: 'مخالف (+/−) (b)', type: 'number', defaultValue: 5, step: 1, min: 0 },
      { key: 'c', labelAr: 'مخالف (−/+) (c)', type: 'number', defaultValue: 7, step: 1, min: 0 },
      { key: 'd', labelAr: 'اتفاق سالب (d)', type: 'number', defaultValue: 43, step: 1, min: 0 },
    ],
    compute: (raw) => {
      const a = num(raw, 'a', 'a');
      const b = num(raw, 'b', 'b');
      const c = num(raw, 'c', 'c');
      const d = num(raw, 'd', 'd');
      const n = a + b + c + d;
      if (n <= 0 || a < 0 || b < 0 || c < 0 || d < 0) {
        throw { code: 'invalid_table', message_ar: 'قيم الجدول غير سالبة والمجموع يجب أن يكون موجباً', message_en: 'Table cells must be non-negative with positive sum' };
      }
      const po = (a + d) / n;
      const pe = ((a + b) * (a + c) + (c + d) * (b + d)) / (n * n);
      if (pe >= 1) {
        throw { code: 'degenerate_table', message_ar: 'Pe = 1 لا يسمح بحساب كابا', message_en: 'Degenerate table where Pe = 1' };
      }
      return { value: (po - pe) / (1 - pe), inputs: { a, b, c, d }, extra: { po: canonicalFloat(po, 4), pe: canonicalFloat(pe, 4) } };
    },
  },
];

export async function buildRykoReceipt(
  opDef: RykoOpDef,
  rawInputs: Record<string, number | boolean | string>
): Promise<{ receipt: RykoReceipt; plot?: PlotSeries; canonicalJson: string }> {
  const res = opDef.compute(rawInputs);
  const value = typeof res.value === 'number' ? canonicalFloat(res.value, 10) : res.value;
  const payload = {
    module: opDef.module,
    op: opDef.op,
    inputs: res.inputs,
    value,
    unit: opDef.unit,
    formula: opDef.formula,
    source: opDef.source,
    assumptions: opDef.assumptions,
    extra: res.extra ?? {},
  };
  const canonicalJson = stableStringify(payload);
  const digest = await sha256Hex(canonicalJson);
  return {
    receipt: { ...payload, digest },
    plot: res.plot,
    canonicalJson,
  };
}
