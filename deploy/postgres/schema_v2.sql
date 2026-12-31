-- Pharma SDL — PostgreSQL Schema v2 (مسودة غير موصولة — Production Hardened)
--
-- ⚠️ حدّ صدق معلن (مراجعة شاملة 2026-12-31): هذا الملف **مسودة تصميم
-- غير موصولة بالتنفيذ** — لا مخزن على المنصة ينفّذه، ولا أداة ترحيل
-- تديره. المصدر الملزم للمخطط الفعلي هو DDL ذاتي التثبيت داخل
-- pharma_sdl/experiments/pg_store.py و pharma_sdl/jobs/pg_store.py
-- (مخطط v1: CREATE TABLE IF NOT EXISTS عند الإقلاع).
--
-- توصيل هذه المسودة بالمخازن (استبدال DDL الداخلي أو بناء مسار ترحيل
-- من v1 إلى v2) قرار معماري معلق — يجب أن يقرر عبر ADR مع اختبارات
-- pgserver تقارن الأعمدة بين المسودة والمخازن، لا دمجاً صامتاً. حتى
-- ذلك الحين لا يُعد هذا الملف جزءاً من السلوك المنتشر بأي صورة.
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
    status                TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
    validation_state      TEXT NOT NULL DEFAULT 'UNVALIDATED'
                          CHECK (validation_state IN ('UNVALIDATED', 'COMPUTATIONALLY_VALIDATED', 'EXPERIMENTALLY_SUPPORTED', 'INDEPENDENTLY_REPRODUCED')),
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
    status         TEXT NOT NULL CHECK (status IN ('pending', 'running', 'done', 'failed')),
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

CREATE INDEX IF NOT EXISTS idx_jobs_queue_claim     ON jobs (created_at ASC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_jobs_kind_created    ON jobs (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status_finished ON jobs (status, finished_at) WHERE status IN ('done', 'failed');
CREATE INDEX IF NOT EXISTS idx_jobs_worker_active   ON jobs (worker_id) WHERE status = 'running';

INSERT INTO schema_migrations (version, description)
VALUES (2, 'TIMESTAMPTZ, CHECK constraints, multi-worker locking, GIN & lineage indexes')
ON CONFLICT (version) DO NOTHING;
