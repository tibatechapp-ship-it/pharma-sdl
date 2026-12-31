# Pharma SDL Interactive Workbench

واجهة تفاعلية (React + Vite + Tailwind + TypeScript) مبنية على بيانات `pharma-sdl`:

- **المختبر الجزيئي (`3Dmol.js` + `OpenChemLib`):** عارض بروتينات ثلاثي الأبعاد متصل بـ RCSB PDB (`7VH8`/`7CMD`) مع تحليل الروابط الهيدروجينية والجسور الملحية وتفاعلات الهالوجين والتلامسات الكارهة للماء بالأنغستروم، فاحص SMILES 2D، حسابات **QED** (Bickerton 2012) و**SA** و**LE/LLE**، مقارنة **SAR Delta**، بحث بالبنية الفرعية وتشابه **Tanimoto**، واستيراد/تصدير مكتبات **SDF/CSV** حتى 500 مركّب محلياً.
- **الحلقة المغلقة والمعايير العلمية:** نموذج **Gaussian Process** بنواة **Tanimoto** (`UCB / EI / Greedy / Random`)، منحنى **ROC** و`ROC-AUC` و`EF10%/20%` و`BEDROC`، ملاءمة **4PL IC50** (Levenberg–Marquardt) و**`Z'-factor`** مع إيصال QC موقّع بـ `SHA-256`، وتوليد بروتوكول **Opentrons OT-2** (`apiLevel 2.15`).
- **مختبر الفرز وبوابة الاعتماد البشرية:** عرض بنية ثنائية الأبعاد + كاشف رؤوس تساهمية مبني على الرسم البياني للذرات والروابط (`ADR-0003`) + قفل `actor = Principal.key_id`.
- **النظام والتحقق:** محرك **Ryko** (22 معادلة حتمية) ومدقق إيصالات **SHA-256** محصّن (صفر `innerHTML`).

## التشغيل المحلي

```bash
cd workbench
npm install
npm run dev
```

## الفحص والبناء

```bash
npm run lint
npm run build
```
