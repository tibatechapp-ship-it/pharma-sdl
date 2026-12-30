"""طبقة الأدلة الأدبية (ADR-0019) — مراسٍ من فهرس SPARK عبر عقد HTTP.

الوعد: كل ادعاء علمي في تقارير المنصة يمكن أن يحمل بجوار معادلته
(إيصالات Ryko) مرساة أدبية قابلة للتحقق: PMID + اقتباس حرفي + بصمة
SHA-256 — والتحقق الكامل ضد المصدر الأصلي يتم في SPARK نفسه.

الحدود الصادقة المعلنة:
  * الطبقة اختيارية قابلة للحقن: بلا PHARMA_SDL_SPARK_ENDPOINT تُعلن
    غائبة (لا اقتباسات مختلقة ولا فشل صامت).
  * جودة الاسترجاع على استعلامات الصيدلة **غير مقاسة بعد** — بوابة
    التقييم المجمد (ADR-0019 §التقييم) تسبق أي ادعاء جودة.
"""

from __future__ import annotations

from .client import (
    CACHE_MAX_ENTRIES,
    MAX_EVIDENCE_LIMIT,
    RETRY_STATUSES,
    EvidenceHit,
    EvidenceMetrics,
    EvidenceTransport,
    SparkEvidenceClient,
    default_client,
)
from .receipts import (
    EVIDENCE_SOURCE,
    MAX_QUOTE_CHARS,
    EvidenceReceipt,
    clip_quote,
    receipts_for_hits,
    stored,
)

__all__ = [
    "CACHE_MAX_ENTRIES",
    "EVIDENCE_SOURCE",
    "MAX_EVIDENCE_LIMIT",
    "MAX_QUOTE_CHARS",
    "RETRY_STATUSES",
    "EvidenceHit",
    "EvidenceMetrics",
    "EvidenceReceipt",
    "EvidenceTransport",
    "SparkEvidenceClient",
    "clip_quote",
    "default_client",
    "receipts_for_hits",
    "stored",
]
