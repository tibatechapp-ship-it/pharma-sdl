export interface TargetSpec {
  id: string;
  pdbId: string;
  ligandResname: string;
  nameAr: string;
  nameEn: string;
  noteAr: string;
  nonCovalentOnly: boolean;
  center: [number, number, number];
  boxSize: [number, number, number];
  selfDockBestKcal: number;
  redockBestKcal: number;
  rmsdBest: number;
  ddgError: number;
  nPoses: number;
  accepted: boolean;
}

export const TARGETS: TargetSpec[] = [
  {
    id: '7VH8_A',
    pdbId: '7VH8',
    ligandResname: '4WI',
    nameAr: 'البروتييز الرئيسي لفيروس SARS-CoV-2 (Mpro)',
    nameEn: 'SARS-CoV-2 Main Protease (Mpro)',
    noteAr: 'الهدف الأساسي في المنصة وفق ADR-0003: سياسة غير تساهمية حصراً، والمركّب المشتبك PF-00835231 هو السلف الأصلي لنيرماتريلڤير.',
    nonCovalentOnly: true,
    center: [-18.76, 17.15, -25.14],
    boxSize: [18.0, 18.9, 19.5],
    selfDockBestKcal: -8.28,
    redockBestKcal: -8.726,
    rmsdBest: 0.948,
    ddgError: 0.446,
    nPoses: 9,
    accepted: true,
  },
  {
    id: '7CMD_A',
    pdbId: '7CMD',
    ligandResname: 'TTT',
    nameAr: 'البروتييز الشبيه بالبابايين (PLpro)',
    nameEn: 'SARS-CoV-2 Papain-like Protease (PLpro)',
    noteAr: 'إنزيم ثانٍ من الفيروس نفسه مع مثبط بنزاميد-نافثيل (TTT) مشتبك في الجيب النشط.',
    nonCovalentOnly: false,
    center: [-34.25, -11.65, -30.07],
    boxSize: [18.0, 18.0, 20.3],
    selfDockBestKcal: -10.0,
    redockBestKcal: -10.014,
    rmsdBest: 0.176,
    ddgError: 0.014,
    nPoses: 3,
    accepted: true,
  },
];

export interface TibbQualityTarget {
  targetId: string;
  nameAr: string;
  nameEn: string;
  nRows: number;
  nScaffolds: number;
  r2: number;
  mae: number;
  rmse: number;
  nominalCoverage: number;
  measuredCoverage: number;
  qHat: number;
}

export const TIBB_QUALITY_TARGETS: TibbQualityTarget[] = [
  {
    targetId: 'CHEMBL4523582',
    nameAr: 'البروتياز الرئيسي لفيروس SARS-CoV-2 (Mpro)',
    nameEn: 'SARS-CoV-2 main protease (Mpro)',
    nRows: 900,
    nScaffolds: 537,
    r2: 0.537,
    mae: 0.523,
    rmse: 0.706,
    nominalCoverage: 0.9,
    measuredCoverage: 0.927,
    qHat: 1.282,
  },
  {
    targetId: 'CHEMBL220',
    nameAr: 'أستيل كولين أستيراز البشري (AChE)',
    nameEn: 'Human acetylcholinesterase (AChE)',
    nRows: 900,
    nScaffolds: 499,
    r2: 0.432,
    mae: 0.721,
    rmse: 0.948,
    nominalCoverage: 0.9,
    measuredCoverage: 0.85,
    qHat: 1.387,
  },
  {
    targetId: 'CHEMBL203',
    nameAr: 'مستقبل عامل النمو الطلائي البشري (EGFR)',
    nameEn: 'Human epidermal growth factor receptor (EGFR)',
    nRows: 900,
    nScaffolds: 410,
    r2: 0.403,
    mae: 0.743,
    rmse: 0.991,
    nominalCoverage: 0.9,
    measuredCoverage: 0.861,
    qHat: 1.431,
  },
];

export interface DemoLigand {
  id: string;
  name: string;
  smiles: string;
  source: string;
  category: 'known' | 'trap' | 'fragment';
  painsFlag?: string;
}

export const DEMO_LIGANDS: DemoLigand[] = [
  { id: 'ENS-01', name: 'Ensitrelvir', smiles: 'CN1C=C2C=C(C(=CC2=N1)Cl)NC3=NC(=O)N(C(=O)N3CC4=CC(=C(C=C4F)F)F)CC5=NN(C=N5)C', source: 'PubChem — مثبط Mpro غير تساهمي معتمد سريرياً', category: 'known' },
  { id: 'X77-01', name: 'X77', smiles: 'CC(C)(C)C1=CC=C(C=C1)N(C(C2=CN=CC=C2)C(=O)NC3CCCCC3)C(=O)C4=CN=CN4', source: 'PubChem — مثبط Mpro غير تساهمي (PDB 6W63)', category: 'known' },
  { id: 'PF8-01', name: 'PF-00835231', smiles: '[H]/N=C\\[C@H](C[C@@H]1CCNC1=O)NC(=O)[C@@H]1[C@@H]2[C@H](CN1C(=O)[C@@H](NC(=O)C(F)(F)F)C(C)(C)C)C2(C)C', source: 'receptors.json — الليغاند المشتبك في 7VH8', category: 'known' },
  { id: 'BAI-01', name: 'Baicalein', smiles: 'C1=CC=C(C=C1)C2=CC(=O)C3=C(O2)C=C(C(=C3O)O)O', source: 'PubChem — فلافونويد غير تساهمي', category: 'known', painsFlag: 'كاتيكول/فلافونويد — يستحق فحص تداخل' },
  { id: 'NIR-01', name: 'Nirmatrelvir', smiles: 'CC1(C2C1C(N(C2)C(=O)C(C(C)(C)C)NC(=O)C(F)(F)F)C(=O)NC(CC3CCNC3=O)C#N)C', source: 'PubChem — مثبط تساهمي (نيتريل) لاختبار بوابة السياسة', category: 'trap' },
  { id: 'COV-01', name: 'N-phenylacrylamide', smiles: 'C=CC(=O)Nc1ccccc1', source: 'trap — أكريلاميد تفاعلي', category: 'trap' },
  { id: 'COV-02', name: '4-chlorobenzaldehyde', smiles: 'O=Cc1ccc(Cl)cc1', source: 'trap — ألدهيد تفاعلي', category: 'trap' },
  { id: 'COV-03', name: '2-chloro-N-phenylacetamide', smiles: 'O=C(Nc1ccccc1)CCl', source: 'trap — كلوروأسيتاميد', category: 'trap' },
  { id: 'COV-04', name: 'Phenyl vinyl sulfone', smiles: 'O=S(=O)(C=C)c1ccccc1', source: 'trap — فينيل سلفون', category: 'trap' },
  { id: 'FRG-01', name: 'Benzamide', smiles: 'O=C(N)c1ccccc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-02', name: '4-Fluorobenzamide', smiles: 'O=C(N)c1ccc(F)cc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-03', name: 'Acetanilide', smiles: 'CC(=O)Nc1ccccc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-04', name: 'Paracetamol', smiles: 'CC(=O)Nc1ccc(O)cc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-05', name: 'Caffeine', smiles: 'Cn1cnc2c1c(=O)n(C)c(=O)n2C', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-06', name: 'Indole-3-carbinol', smiles: 'OCc1c[nH]c2ccccc12', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-07', name: 'Ibuprofen', smiles: 'CC(C)Cc1ccc(cc1)C(C)C(=O)O', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-08', name: 'Naproxen', smiles: 'COc1ccc2cc(ccc2c1)[C@H](C)C(=O)O', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-09', name: 'Nicotinamide', smiles: 'NC(=O)c1ccncc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-10', name: 'Isoniazid', smiles: 'NNC(=O)c1ccncc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-11', name: 'Phenylurea', smiles: 'NC(=O)Nc1ccccc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-12', name: 'Benzylamine', smiles: 'NCc1ccccc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-13', name: 'Diphenyl ether', smiles: 'O(c1ccccc1)c1ccccc1', source: 'شظية قياسية (fragment)', category: 'fragment' },
  { id: 'FRG-14', name: 'Behenic acid', smiles: 'CCCCCCCCCCCCCCCCCCCC(=O)O', source: 'شظية — تنبيه LogP مرتفع', category: 'fragment', painsFlag: 'سلسلة أليفاتية طويلة (LogP مرتفع)' },
  { id: 'FRG-15', name: 'Sulfanilamide', smiles: 'Nc1ccc(S(N)(=O)=O)cc1', source: 'سلفوناميد كلاسيكي', category: 'fragment' },
];

export type PriorityLevel = 'P0' | 'P1' | 'P2';
export type FindingCategory = 'الأمان' | 'المخطط' | 'التغليف' | 'الموثوقية';

export interface AuditFinding {
  id: string;
  priority: PriorityLevel;
  category: FindingCategory;
  file: string;
  titleAr: string;
  impactAr: string;
  fixSummaryAr: string;
  patchFileId?: string;
}

export const AUDIT_FINDINGS: AuditFinding[] = [
  {
    id: 'F-01',
    priority: 'P0',
    category: 'الأمان',
    file: 'pharma_sdl/api/routes/ryko.py:19,32',
    titleAr: 'مسارات Ryko مكشوفة بلا مصادقة RBAC',
    impactAr: 'أي عميل بلا مفتاح API يستطيع استدعاء /ryko/catalog و/ryko/compute حتى في وضع production.',
    fixSummaryAr: 'إلزام require_role(Role.VIEWER) على الكتالوج وrequire_role(Role.SCIENTIST) على الحساب وتوحيد أخطاء PlatformError.',
    patchFileId: 'ryko_py',
  },
  {
    id: 'F-02',
    priority: 'P0',
    category: 'الأمان',
    file: 'docs/verify.html:345,357,359,361',
    titleAr: 'ثغرة حقن سكربت (DOM XSS) في مدقق الإيصالات',
    impactAr: 'دمج err.message وreceiptKind() وres.stored في innerHTML دون تهريب يسمح بتنفيذ JavaScript عند لصق إيصال مُعدّ.',
    fixSummaryAr: 'تهريب كل القيم الديناميكية بـ escapeHtml (مع علامتي الاقتباس) أو استخدام textContent حصراً.',
    patchFileId: 'verify_html',
  },
  {
    id: 'F-03',
    priority: 'P0',
    category: 'التغليف',
    file: 'pyproject.toml:76-97',
    titleAr: 'غياب pharma_sdl.ryko من قائمة حزم التثبيت',
    impactAr: 'الحزمة المبنية عبر pip install . أو wheel تنهار فوراً عند استيراد api/app.py:32.',
    fixSummaryAr: 'إضافة pharma_sdl.ryko إلى [tool.setuptools] packages وفحص التثبيت غير التحريري في CI.',
    patchFileId: 'pyproject_toml',
  },
  {
    id: 'F-04',
    priority: 'P0',
    category: 'التغليف',
    file: 'docker-compose.yml:54-87 & Dockerfile:15',
    titleAr: 'تشغيل api-pg بـ Postgres في صورة بلا psycopg',
    impactAr: 'Dockerfile يثبت requirements.txt فقط دون psycopg[binary]، فتسقط خدمة api-pg عند الإقلاع.',
    fixSummaryAr: 'توفير build arg لتثبيت psycopg[binary] وإزالة كلمة المرور الافتراضية الثابتة من Compose.',
    patchFileId: 'docker_setup',
  },
  {
    id: 'F-05',
    priority: 'P0',
    category: 'الأمان',
    file: 'jobs/pg_store.py:141 & jobs/runner.py:103',
    titleAr: 'استيراد وحدات ديناميكي بلا قائمة بيضاء',
    impactAr: 'قراءة result_kind من قاعدة البيانات وتمريرها مباشرة إلى importlib.import_module يوسع سطح الهجوم.',
    fixSummaryAr: 'اعتماد فك ترميز آمن يقتصر على قائمة بيضاء صريحة لنماذج النتائج المسموحة.',
    patchFileId: 'safe_decoder',
  },
  {
    id: 'F-06',
    priority: 'P0',
    category: 'التغليف',
    file: 'experiments/registry.py:30,81-87',
    titleAr: 'استدعاء git غير محمي في حاوية بلا git',
    impactAr: 'code_version() ترمي FileNotFoundError داخل صورة python:3.12-slim وتخفق عند جلب نسخة الكود.',
    fixSummaryAr: 'تغليف subprocess.run بـ try/except (FileNotFoundError, OSError) مع العودة إلى متغير البيئة.',
    patchFileId: 'pyproject_toml',
  },
  {
    id: 'F-07',
    priority: 'P1',
    category: 'الأمان',
    file: 'api/routes/experiments.py:92,112',
    titleAr: 'إمكانية تزوير هوية المُجيز (actor) في سجل الاعتماد',
    impactAr: 'يؤخذ actor من جسم الطلب بدلاً من ربطه بهوية المفتاح الموثّق (Principal.key_id).',
    fixSummaryAr: 'حقن Principal عبر require_role(Role.ADMIN) وفرض actor = principal.key_id في كل ترقية أو تخفيض.',
    patchFileId: 'experiments_py',
  },
  {
    id: 'F-08',
    priority: 'P1',
    category: 'الأمان',
    file: 'lab/gateway_app.py:196-217, 110-134, 282-296',
    titleAr: 'مقارنة غير ثابتة الزمن + سباق TOCTOU + فتح رفع النتائج',
    impactAr: 'استخدام == بدل compare_digest، وسباق idempotency_key، وترك مسارات المختبر مفتوحة عند ضبط مفتاح المنصة وحده.',
    fixSummaryAr: 'تفعيل hmac.compare_digest، بوابة إنتاج تمنع التشغيل بلا مفتاحين، وINSERT OR IGNORE وتحديث شرطي.',
    patchFileId: 'gateway_app',
  },
  {
    id: 'F-09',
    priority: 'P1',
    category: 'الأمان',
    file: 'api/auth.py:76,118 & api/app.py:85',
    titleAr: 'إعادة تحليل مفاتيح API مع كل طلب وCORS مفتوح *',
    impactAr: 'بطء غير ضروري وعدم اكتشاف مفتاح مشوّه عند الإقلاع، ومشاركة موارد مفتوحة في الإنتاج.',
    fixSummaryAr: 'تخزين المفاتيح محلّلة ومجزّأة مرة واحدة، واستخدام hmac.compare_digest، وتقييد CORS حسب البيئة.',
    patchFileId: 'auth_py',
  },
  {
    id: 'F-10',
    priority: 'P1',
    category: 'الموثوقية',
    file: 'jobs/pg_store.py:166-173 & 240-260',
    titleAr: 'إفشال مهام النسخ الأخرى عند الإقلاع ومسح شامل للتنظيف',
    impactAr: 'بدء نسخة ثانية يُفشل كل المهام الجارية؛ و_cleanup() يفحص الجدول كله في كل get/list وبعد الجلب.',
    fixSummaryAr: 'تقييد الاسترجاع بـ worker_id والتنظيف بجملة DELETE ... WHERE finished_at < NOW() - interval.',
    patchFileId: 'schema_v2',
  },
  {
    id: 'F-11',
    priority: 'P1',
    category: 'الموثوقية',
    file: 'evidence/client.py:132-133, 224',
    titleAr: 'سباق خيوط في ذاكرة التخزين المؤقت وعدادات SPARK',
    impactAr: 'تعديل _cache و_metrics من عدة طلبات متزامنة بلا threading.Lock.',
    fixSummaryAr: 'حماية القراءة والكتابة والإخلاء والعدادات بقفل threading.Lock داخل SparkEvidenceClient.',
    patchFileId: 'auth_py',
  },
  {
    id: 'F-12',
    priority: 'P1',
    category: 'التغليف',
    file: '.github/workflows/platform.yml',
    titleAr: 'غياب permissions وقائمة اختبارات يدوية تغفل ryko وlab',
    impactAr: 'صلاحيات workflow افتراضية أوسع من اللازم وإسقاط test_ryko_*.py وtest_platform_hardening.py من البوابة.',
    fixSummaryAr: 'إضافة permissions: contents: read واختبار pip install . وتوسيع pytest ليشمل كل اختبارات المنصة.',
    patchFileId: 'platform_yml',
  },
  {
    id: 'F-13',
    priority: 'P2',
    category: 'المخطط',
    file: 'deploy/postgres/schema.sql',
    titleAr: 'تواريخ TEXT وغياب CHECK وفهارس parent/kind/GIN',
    impactAr: 'ضعف سلامة البيانات وتعذّر الفهرسة الزمنية وتضاعف تكلفة استعلامات النسب والاعتماد.',
    fixSummaryAr: 'ترقية المخطط إلى schema_v2.sql مع TIMESTAMPTZ وCHECK وFOR UPDATE SKIP LOCKED وschema_migrations.',
    patchFileId: 'schema_v2',
  },
  {
    id: 'F-14',
    priority: 'P2',
    category: 'الموثوقية',
    file: 'experiments/registry.py & jobs/runner.py',
    titleAr: 'تسرب اتصالات SQLite وغياب كشف الدورات في lineage()',
    impactAr: 'with sqlite3.connect(...) لا يغلق الاتصال؛ وأي حلقة في parent_experiment_id تُدخل lineage في دوران لا نهائي.',
    fixSummaryAr: 'استخدام contextlib.closing حول الاتصالات وإضافة مجموعة seen واستعلام WITH RECURSIVE في Postgres.',
    patchFileId: 'schema_v2',
  },
];

export interface PatchFile {
  id: string;
  filename: string;
  titleAr: string;
  summaryAr: string;
  language: 'sql' | 'python' | 'toml' | 'yaml' | 'html' | 'dockerfile';
  beforeSnippet: string;
  afterContent: string;
}

export const PATCH_FILES: PatchFile[] = [
  {
    id: 'schema_v2',
    filename: 'deploy/postgres/schema_v2.sql',
    titleAr: 'مخطط PostgreSQL v2 المحصّن',
    summaryAr: 'يستبدل TEXT بـ TIMESTAMPTZ ويضيف قيود CHECK وفهارس parent/kind/GIN/validation_state ودعم تعدد العمال والنسخ.',
    language: 'sql',
    beforeSnippet: `CREATE TABLE IF NOT EXISTS experiments (
    experiment_id         TEXT PRIMARY KEY,
    created_at            TEXT NOT NULL,
    updated_at            TEXT NOT NULL,
    status                TEXT NOT NULL,
    target_id             TEXT,
    engine_used           TEXT,
    parent_experiment_id  TEXT REFERENCES experiments(experiment_id),
    payload               JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
    id             TEXT PRIMARY KEY,
    kind           TEXT NOT NULL,
    status         TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    started_at     TEXT,
    finished_at    TEXT,
    error          TEXT,
    detail         JSONB NOT NULL DEFAULT '{}',
    result_kind    TEXT,
    result_payload JSONB
);`,
    afterContent: `-- Pharma SDL — PostgreSQL Schema v2 (Production Hardened)
-- يضيف: TIMESTAMPTZ، قيود CHECK، فهارس كاملة، تعدد عمال آمن، سجل ترحيلات، وعزل مالك السجل.

CREATE TABLE IF NOT EXISTS schema_migrations (
    version      INTEGER PRIMARY KEY,
    description  TEXT NOT NULL,
    applied_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS experiments (
    experiment_id         TEXT PRIMARY KEY,
    owner_key_id          TEXT NOT NULL DEFAULT 'legacy',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status                TEXT NOT NULL
                          CHECK (status IN ('running', 'completed', 'failed')),
    validation_state      TEXT NOT NULL DEFAULT 'UNVALIDATED'
                          CHECK (validation_state IN (
                              'UNVALIDATED',
                              'COMPUTATIONALLY_VALIDATED',
                              'EXPERIMENTALLY_SUPPORTED',
                              'INDEPENDENTLY_REPRODUCED'
                          )),
    target_id             TEXT,
    engine_used           TEXT,
    parent_experiment_id  TEXT REFERENCES experiments(experiment_id) ON DELETE SET NULL,
    version               INTEGER NOT NULL DEFAULT 1,
    payload               JSONB NOT NULL,
    CONSTRAINT chk_no_self_parent CHECK (parent_experiment_id IS DISTINCT FROM experiment_id)
);

CREATE INDEX IF NOT EXISTS idx_experiments_created_desc ON experiments (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_experiments_target       ON experiments (target_id) WHERE target_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_experiments_status       ON experiments (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_experiments_parent       ON experiments (parent_experiment_id) WHERE parent_experiment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_experiments_validation   ON experiments (validation_state);
CREATE INDEX IF NOT EXISTS idx_experiments_owner        ON experiments (owner_key_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_experiments_payload_gin  ON experiments USING GIN (payload jsonb_path_ops);

CREATE TABLE IF NOT EXISTS jobs (
    id             TEXT PRIMARY KEY,
    owner_key_id   TEXT NOT NULL DEFAULT 'legacy',
    kind           TEXT NOT NULL,
    status         TEXT NOT NULL
                   CHECK (status IN ('pending', 'running', 'done', 'failed')),
    worker_id      TEXT,
    attempts       INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts   INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
    locked_until   TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at     TIMESTAMPTZ,
    finished_at    TIMESTAMPTZ,
    error_code     TEXT,
    error_summary  TEXT,
    detail         JSONB NOT NULL DEFAULT '{}'::jsonb,
    result_kind    TEXT,
    result_payload JSONB
);

CREATE INDEX IF NOT EXISTS idx_jobs_queue_claim
    ON jobs (created_at ASC)
    WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_jobs_kind_created
    ON jobs (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status_finished
    ON jobs (status, finished_at)
    WHERE status IN ('done', 'failed');
CREATE INDEX IF NOT EXISTS idx_jobs_worker_active
    ON jobs (worker_id)
    WHERE status = 'running';

-- مثال استرجاع مهام آمن لمتعدد النسخ:
-- SELECT id FROM jobs
-- WHERE status = 'pending' AND attempts < max_attempts
-- ORDER BY created_at ASC
-- FOR UPDATE SKIP LOCKED
-- LIMIT 1;

-- مثال نسب خالٍ من الحلقات والـ N+1:
-- WITH RECURSIVE chain AS (
--     SELECT e.*, 0 AS depth, ARRAY[e.experiment_id] AS visited
--     FROM experiments e WHERE e.experiment_id = $1
--   UNION ALL
--     SELECT p.*, c.depth + 1, c.visited || p.experiment_id
--     FROM experiments p
--     JOIN chain c ON p.experiment_id = c.parent_experiment_id
--     WHERE NOT (p.experiment_id = ANY(c.visited)) AND c.depth < 64
-- )
-- SELECT payload FROM chain ORDER BY depth DESC;

INSERT INTO schema_migrations (version, description)
VALUES (2, 'TIMESTAMPTZ, CHECK constraints, multi-worker locking, GIN & lineage indexes')
ON CONFLICT (version) DO NOTHING;`,
  },
  {
    id: 'ryko_py',
    filename: 'pharma_sdl/api/routes/ryko.py',
    titleAr: 'إغلاق مسارات Ryko بـ RBAC وتوحيد الأخطاء',
    summaryAr: 'يضيف require_role(Role.VIEWER) للكتالوج وrequire_role(Role.SCIENTIST) للحساب ويوحد الاستثناءات عبر PlatformError.',
    language: 'python',
    beforeSnippet: `@router.get("/ryko/catalog", response_model=RykoCatalogOut)
def ryko_catalog() -> RykoCatalogOut:
    ...

@router.post("/ryko/compute", response_model=RykoReceiptOut)
def ryko_compute(body: RykoComputeIn) -> RykoReceiptOut:
    try:
        receipt = get_engine().compute(body.module, body.op, **body.inputs)
    except RykoInputError as exc:
        raise HTTPException(status_code=422, detail=exc.as_dict()) from exc`,
    afterContent: `"""مسارات Ryko — محمية بـ RBAC وتلتزم بعقد أخطاء PlatformError الموحد."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from pharma_sdl.api.auth import Role, require_role
from pharma_sdl.api.schemas import RykoCatalogOut, RykoComputeIn, RykoReceiptOut
from pharma_sdl.errors import NotFoundError, ValidationError
from pharma_sdl.ryko import get_engine
from pharma_sdl.ryko.errors import RykoInputError, RykoUnknownOpError

router = APIRouter(tags=["ryko"])


@router.get(
    "/ryko/catalog",
    response_model=RykoCatalogOut,
    dependencies=[Depends(require_role(Role.VIEWER))],
)
def ryko_catalog() -> RykoCatalogOut:
    engine = get_engine()
    stats = engine.stats()
    return RykoCatalogOut(
        version=stats["version"],
        modules=stats["modules"],
        operations=stats["operations"],
        catalog=engine.catalog(),
    )


@router.post(
    "/ryko/compute",
    response_model=RykoReceiptOut,
    dependencies=[Depends(require_role(Role.SCIENTIST))],
)
def ryko_compute(body: RykoComputeIn) -> RykoReceiptOut:
    try:
        receipt = get_engine().compute(body.module, body.op, **body.inputs)
    except RykoInputError as exc:
        payload = exc.as_dict()
        raise ValidationError(
            payload.get("message_ar", str(exc)),
            payload.get("message_en", str(exc)),
        ) from exc
    except RykoUnknownOpError as exc:
        payload = exc.as_dict()
        raise NotFoundError(
            payload.get("message_ar", str(exc)),
            payload.get("message_en", str(exc)),
        ) from exc
    return RykoReceiptOut(**receipt.to_dict())
`,
  },
  {
    id: 'safe_decoder',
    filename: 'pharma_sdl/jobs/safe_decoder.py',
    titleAr: 'فك ترميز آمن بقائمة بيضاء (بدل importlib الحر)',
    summaryAr: 'يمنع استيراد وحدات Python عشوائية من عمود result_kind داخل PostgreSQL أو SQLite.',
    language: 'python',
    beforeSnippet: `if kind.startswith("pydantic:"):
    _, module, qualname = kind.split(":", 2)
    mod = importlib.import_module(module)
    target = getattr(mod, part)
    return target.model_validate_json(raw)`,
    afterContent: `"""فك ترميز نتائج المهام بقائمة بيضاء صارمة — يمنع استيراد وحدات غير موثوقة."""

from __future__ import annotations

import json
from typing import Any

from pydantic import BaseModel

_ALLOWED_MODELS: dict[str, type[BaseModel]] | None = None


def _registry() -> dict[str, type[BaseModel]]:
    global _ALLOWED_MODELS
    if _ALLOWED_MODELS is not None:
        return _ALLOWED_MODELS
    from pharma_sdl.models import ScreeningResult

    models: tuple[type[BaseModel], ...] = (ScreeningResult,)
    _ALLOWED_MODELS = {
        f"pydantic:{cls.__module__}:{cls.__qualname__}": cls for cls in models
    }
    return _ALLOWED_MODELS


def encode_result(value: Any) -> tuple[str, str] | None:
    if isinstance(value, BaseModel):
        cls = type(value)
        key = f"pydantic:{cls.__module__}:{cls.__qualname__}"
        if key not in _registry():
            return ("json:", value.model_dump_json())
        return (key, value.model_dump_json())
    try:
        return ("json:", json.dumps(value, ensure_ascii=False))
    except (TypeError, ValueError):
        return None


def decode_result(kind: str | None, payload: Any) -> Any:
    if kind is None or payload is None:
        return None
    raw = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
    if kind == "json:":
        return json.loads(raw)
    model_cls = _registry().get(kind)
    if model_cls is None:
        return None
    try:
        return model_cls.model_validate_json(raw)
    except ValueError:
        return None
`,
  },
  {
    id: 'auth_py',
    filename: 'pharma_sdl/api/auth.py',
    titleAr: 'مفاتيح API مخبأة + مقارنة ثابتة الزمن',
    summaryAr: 'يحلل المفاتيح عند الإقلاع مرة واحدة، يستخدم hmac.compare_digest، ويقبل : داخل المفتاح نفسه بأمان.',
    language: 'python',
    beforeSnippet: `parts = chunk.split(":")
...
principal = parse_api_keys(raw).get(hash_key(x_api_key))`,
    afterContent: `"""المصادقة والأدوار (RBAC) — تحليل مرة واحدة ومقارنة ثابتة الزمن."""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import dataclass
from enum import Enum
from functools import lru_cache

from fastapi import Header

from pharma_sdl.errors import ForbiddenError, UnauthorizedError, ValidationError


class Role(str, Enum):
    VIEWER = "viewer"
    SCIENTIST = "scientist"
    ADMIN = "admin"

    @property
    def rank(self) -> int:
        return _RANK[self]


_RANK: dict[Role, int] = {Role.VIEWER: 0, Role.SCIENTIST: 1, Role.ADMIN: 2}


@dataclass(frozen=True)
class Principal:
    key_id: str
    role: Role

    def public(self) -> dict[str, str]:
        return {"key_id": self.key_id, "role": self.role.value}


_ANONYMOUS = Principal(key_id="anonymous", role=Role.ADMIN)


def hash_key(raw: str) -> str:
    return hashlib.sha256(raw.strip().encode("utf-8")).hexdigest()


@lru_cache(maxsize=8)
def parse_api_keys_cached(raw: str) -> tuple[tuple[str, Principal], ...]:
    seen_digests: set[str] = set()
    items: list[tuple[str, Principal]] = []
    for chunk in raw.split(","):
        chunk = chunk.strip()
        if not chunk:
            continue
        # split مرة من اليسار ومرة من اليمين حتى لا ينكسر إذا احتوى المفتاح على ":"
        if chunk.count(":") < 2:
            raise ValidationError(
                "مفتاح API مشوه — الصيغة المطلوبة: id:key:role",
                "Malformed API key — expected id:key:role",
            )
        key_id, rest = chunk.split(":", 1)
        secret, role_raw = rest.rsplit(":", 1)
        if not key_id.strip() or not secret.strip():
            raise ValidationError(
                "مفتاح API مشوه — أجزاء فارغة غير مسموحة",
                "Malformed API key — empty id or secret",
            )
        try:
            role = Role(role_raw.strip().lower())
        except ValueError as exc:
            raise ValidationError(
                f"دور غير معروف للمفتاح {key_id}: {role_raw}",
                f"Unknown role for key {key_id}: {role_raw}",
            ) from exc
        digest = hash_key(secret)
        if digest in seen_digests:
            raise ValidationError(f"مفتاح مكرر البصمة: {key_id}", f"Duplicate key: {key_id}")
        seen_digests.add(digest)
        items.append((digest, Principal(key_id=key_id.strip(), role=role)))
    return tuple(items)


def resolve_principal(x_api_key: str | None) -> Principal:
    from pharma_sdl.api.deps import app_settings

    raw = app_settings().api_keys
    if not raw.strip():
        return _ANONYMOUS
    if not x_api_key:
        raise UnauthorizedError("ترويسة X-API-Key مفقودة", "X-API-Key header missing")
    candidate = hash_key(x_api_key)
    matched: Principal | None = None
    for stored_digest, principal in parse_api_keys_cached(raw):
        if hmac.compare_digest(candidate, stored_digest):
            matched = principal
    if matched is None:
        raise UnauthorizedError("مفتاح API غير معروف", "Unknown API key")
    return matched


def require_role(minimum: Role):
    def _dependency(x_api_key: str | None = Header(default=None)) -> Principal:
        principal = resolve_principal(x_api_key)
        if principal.role.rank < minimum.rank:
            raise ForbiddenError(
                f"الدور {principal.role.value} أدنى من المطلوب {minimum.value}",
                f"Role '{principal.role.value}' is below required '{minimum.value}'",
            )
        return principal

    return _dependency
`,
  },
  {
    id: 'experiments_py',
    filename: 'pharma_sdl/api/routes/experiments.py',
    titleAr: 'ربط هوية المُجيز actor بالمفتاح الموثّق',
    summaryAr: 'يمنع تزوير اسم الموقّع في سجل الاعتماد البشري بأخذه من Principal.key_id.',
    language: 'python',
    beforeSnippet: `def promote_validation(experiment_id: str, body: ValidationTransitionIn):
    promoted = promote(card, to=body.to, reason=body.reason, actor=body.actor, ...)`,
    afterContent: `@router.post(
    "/{experiment_id}/validation/promote",
    response_model=ValidationCard,
)
def promote_validation(
    experiment_id: str,
    body: ValidationTransitionIn,
    principal: Principal = Depends(require_role(Role.ADMIN)),
) -> ValidationCard:
    """actor مشتق من المفتاح الموثق — لا يُقبل ادعاء هوية حرة من جسم الطلب."""
    registry = experiment_registry()
    _load(registry, experiment_id)
    card = registry.validation_card_of(experiment_id)
    promoted = promote(
        card,
        to=body.to,
        reason=body.reason,
        actor=principal.key_id,
        checks=body.checks,
        assay_ref=body.assay_ref,
        protocol=body.protocol,
        independent_lab=body.independent_lab,
    )
    registry.save_validation_card(experiment_id, promoted)
    return promoted`,
  },
  {
    id: 'gateway_app',
    filename: 'pharma_sdl/lab/gateway_app.py',
    titleAr: 'تصليب بوابة المختبر (compare_digest + ذرية SQLite)',
    summaryAr: 'يسدّ سباق idempotency_key وupload_results ويغلق اتصالات SQLite ويفعل بوابة الإنتاج للمفتاحين.',
    language: 'python',
    beforeSnippet: `if token == expected:
    return
...
row = con.execute("SELECT * FROM batches WHERE idempotency_key = ?", ...).fetchone()
con.execute("INSERT INTO batches VALUES (...)")`,
    afterContent: `from contextlib import closing
import hmac
import os
import sqlite3

def _connect(path):
    con = sqlite3.connect(path, timeout=10.0, check_same_thread=False)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA busy_timeout=5000")
    con.row_factory = sqlite3.Row
    return con

# إنشاء أمر عمل ذري خالٍ من TOCTOU
def create_idempotent(path, batch_id, key, payload_json, now):
    with closing(_connect(path)) as con, con:
        cur = con.execute(
            "INSERT OR IGNORE INTO batches "
            "(batch_id, idempotency_key, payload, status, created_at, updated_at) "
            "VALUES (?, ?, ?, 'pending', ?, ?)",
            (batch_id, key, payload_json, now, now),
        )
        created = cur.rowcount == 1
        row = con.execute(
            "SELECT * FROM batches WHERE idempotency_key = ?", (key,)
        ).fetchone()
        return row, created

# تحديث شرطي يمنع الكتابة فوق دفعة نهائية
def complete_atomic(path, batch_id, results_json, now):
    with closing(_connect(path)) as con, con:
        cur = con.execute(
            "UPDATE batches SET status='completed', results=?, updated_at=? "
            "WHERE batch_id=? AND status IN ('pending', 'running')",
            (results_json, now, batch_id),
        )
        return cur.rowcount == 1

# التحقق من بوابة الإنتاج للمفتاحين معاً
if os.getenv("PHARMA_SDL_ENV", "development").lower() == "production":
    if not platform_key or not lab_key:
        raise RuntimeError("production requires both platform_key and lab_key")

# مقارنة ثابتة الزمن
if hmac.compare_digest(token, expected):
    return
`,
  },
  {
    id: 'verify_html',
    filename: 'docs/verify.html (patch)',
    titleAr: 'إصلاح DOM XSS في مدقق الإيصالات العلني',
    summaryAr: 'يمرر كل القيم المشتقة من إدخال المستخدم أو JSON عبر escapeHtml المحسّنة.',
    language: 'html',
    beforeSnippet: `summary.innerHTML = '<span class="bad-text">إدخال JSON غير سليم: ' + String(err.message) + "</span>";
rows += "<tr><td>" + receiptKind(receipts[k]) + "</td>" + ...
  '<td class="mono">' + res.stored.slice(0, 16) + "…</td>";`,
    afterContent: `function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// في runVerify:
catch (err) {
  summary.innerHTML =
    '<span class="bad-text">إدخال JSON غير سليم: ' + escapeHtml(err.message) + "</span>";
  return;
}

rows +=
  "<tr><td>" + escapeHtml(receiptKind(receipts[k])) + "</td>" +
  '<td class="mono">' + (res.ok ? "سليم ✓" : "مُعدَّل ✗") + "</td>" +
  '<td class="mono">' + escapeHtml(String(res.stored).slice(0, 16)) + "…</td>" +
  '<td class="mono">' + escapeHtml(String(res.computed).slice(0, 16)) + "…</td></tr>";`,
  },
  {
    id: 'pyproject_toml',
    filename: 'pyproject.toml + code_version() patch',
    titleAr: 'إضافة pharma_sdl.ryko وحماية git في Docker',
    summaryAr: 'يصلح الحزمة المفقودة عند البناء غير التحريري ويمنع FileNotFoundError داخل صور slim.',
    language: 'toml',
    beforeSnippet: `[tool.setuptools]
packages = [
    ...
    "pharma_sdl.reporting",
    "pharma_sdl.screening",
    ...
]`,
    afterContent: `[tool.setuptools]
packages = [
    "core",
    "core.clients",
    "pharma_sdl",
    "pharma_sdl.api",
    "pharma_sdl.api.routes",
    "pharma_sdl.affinity",
    "pharma_sdl.chemistry",
    "pharma_sdl.curation",
    "pharma_sdl.engines",
    "pharma_sdl.evidence",
    "pharma_sdl.experiments",
    "pharma_sdl.jobs",
    "pharma_sdl.lab",
    "pharma_sdl.lab.instruments",
    "pharma_sdl.loop",
    "pharma_sdl.reporting",
    "pharma_sdl.ryko",        # <-- تمت الإضافة (كانت مفقودة!)
    "pharma_sdl.screening",
    "pharma_sdl.targets",
    "pharma_sdl.validation",
    "tools",
]

# وفي pharma_sdl/experiments/registry.py:
# def code_version() -> str:
#     import os
#     try:
#         env = subprocess.run(
#             ["git", "rev-parse", "--short", "HEAD"],
#             cwd=Path(__file__).resolve().parents[2],
#             capture_output=True, text=True, check=False, timeout=5,
#         )
#         if env.returncode == 0 and env.stdout.strip():
#             return env.stdout.strip()
#     except (FileNotFoundError, OSError, subprocess.SubprocessError):
#         pass
#     return os.getenv("PHARMA_SDL_CODE_VERSION", "unknown")`,
  },
  {
    id: 'docker_setup',
    filename: 'Dockerfile (pg-enabled)',
    titleAr: 'دعم psycopg[binary] لصورة PostgreSQL',
    summaryAr: 'يضيف build-arg اختياري لتثبيت psycopg[binary] ويزيل كلمة المرور الافتراضية الثابتة.',
    language: 'dockerfile',
    beforeSnippet: `COPY requirements.txt ./
RUN pip install -r requirements.txt`,
    afterContent: `FROM python:3.12-slim

ARG INSTALL_PG=0
ENV PYTHONUNBUFFERED=1 \\
    PYTHONDONTWRITEBYTECODE=1 \\
    PIP_NO_CACHE_DIR=1 \\
    PHARMA_SDL_DATA_DIR=/app/data

WORKDIR /app

COPY requirements.txt pyproject.toml ./
COPY core/ ./core/
COPY pharma_sdl/ ./pharma_sdl/
COPY data/ ./data/
COPY app.py ./
COPY deploy/ ./deploy/

RUN pip install -r requirements.txt \\
    && if [ "$INSTALL_PG" = "1" ]; then pip install "psycopg[binary]==3.3.11"; fi \\
    && pip install --no-deps .

RUN useradd --create-home --uid 10001 appuser \\
    && mkdir -p /app/data \\
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000
CMD ["uvicorn", "pharma_sdl.api.app:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]

# في docker-compose.yml لخدمة api-pg:
#   build:
#     context: .
#     args:
#       INSTALL_PG: "1"
#   environment:
#     POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}`,
  },
  {
    id: 'platform_yml',
    filename: '.github/workflows/platform.yml',
    titleAr: 'تحصين بوابة CI (أقل صلاحية + تثبيت wheel + كامل الاختبارات)',
    summaryAr: 'يضيف permissions: contents: read ويكتشف أي وحدة ناقصة في pyproject.toml ويشغل اختبارات ryko وlab وhardening.',
    language: 'yaml',
    beforeSnippet: `jobs:
  quality:
    steps:
      - run: pip install -e . --no-deps
      - run: pytest tests/test_platform_targets.py ...`,
    afterContent: `name: Platform (API-First)

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main, develop]

permissions:
  contents: read

jobs:
  quality:
    name: Ruff + Wheel install + Full Platform tests
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-python@v7
        with:
          python-version: '3.12'
          cache: 'pip'
      - name: Install dependencies and verify non-editable wheel
        run: |
          python -m pip install --upgrade pip
          pip install -r requirements.txt -r requirements-dev.txt
          pip install --no-deps .
          python -c "from pharma_sdl.api.app import create_app; create_app()"
      - name: Ruff lint
        run: ruff check pharma_sdl tests/
      - name: Platform, Ryko, Lab & Hardening tests
        run: |
          pytest tests/test_platform_*.py tests/test_ryko_*.py \\
            tests/test_lab_bridge.py tests/test_physical_loop.py \\
            tests/test_instrument_driver.py tests/test_anomaly_detector.py \\
            tests/test_verify_page.py tests/test_redocking.py -v --no-cov`,
  },
];

export const SAMPLE_SPARK_ANCHOR = {
  query: 'SARS-CoV-2 Mpro inhibitor',
  pmid: '39106202',
  title: 'Nirmatrelvir resistance mapping',
  journal: 'Nature',
  pub_year: 2024,
  quote: 'The main protease remains a validated antiviral target.',
  source: 'SPARK — فهرس PubMed محلي (التحقق: spark verify-evidence)',
};
