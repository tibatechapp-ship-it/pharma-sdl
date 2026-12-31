"""عميل طبقة الأدلة الأدبية — SPARK عبر عقد HTTP قابل للحقن (ADR-0019/0020).

SPARK (مستودع spark-pubmed الشقيق) محرك استرجاع أدبي طبي يقف خارج هذه
المنصة ويتطور باستقلال — التكامل هنا عبر عقد HTTP المعلن حصراً: لا
استيراد كود ولا تبعية حزم (رخصته ملكية والمنصة MIT، والدمج قابل للفك
بحذف هذه الحزمة وحدها).

العقد المقصود (من api_server في SPARK):
    GET {base}/v1/search?q=...&limit=N
    ← 200 {"query": str, "count": int, "results": [hit, ...]}
    hit = {"pmid": str, "title": str, "abstract": str, "score": float,
           "journal": str?, "pub_year": int?, "doi": str?}
    المصادقة اختيارية: Authorization: Bearer <token> عندما يضبطها مشغّل
    الخادم — وبدونها يظل الخادم حصرياً للـloopback (سياسة SPARK نفسها).

قواعد الصدق المستودعية المطبقة هنا:
  * بلا رابط مهيأ: العميل «غير متاح» معلناً — لا اقتباسات مختلقة أبداً.
  * فشل الشبكة/العقد: خطأ صادق ثنائي اللغة يسمّي السبب (لا قوائم فارغة صامتة).
  * النقل قابل للحقن دائماً — الشبكة لا تدخل الاختبارات (قاعدة AGENTS.md).

المرونة التشغيلية (ADR-0020) — كلها قابلة للحقن فلا انتظار في الاختبارات:
  * إعادة محاولة بتهدئة أسّية وارتجاج لأكواد الضغط المؤقت حصراً (429/5xx)
    — طلب القراءة GET متسامح مع التكرار، والفشل النهائي خطأ صادق كالعادة.
  * تخزين مؤقت TTL محدود بسقف إدخالات وإخلاء FIFO — الإيصالات مشتقة
    حتمياً من النتائج فالتخزين لا يمس الصدق (نفس الاستعلام = نفس البصمات).
  * عدادات مراقبة صمّاء لكل عميل — عيون جاهزة لبوابة القياس (ADR-0019).
"""

from __future__ import annotations

import json
import random
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from pharma_sdl.errors import EvidenceError, EvidenceUnavailableError

# سقف نتائج الأدلة للاستعلام الواحد — المراسي تُنتقى لا تُغرق.
MAX_EVIDENCE_LIMIT = 20
# أكواد الضغط المؤقت التي تُعاد محاولتها بتهدئة أسّية (ADR-0020) — ما
# عداها (404/401/...) فشل فوري صادق لا معنى لتكراره.
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
# تهدئة أسّية بارتجاح: base × 2^محاولة + ارتجاج موزّع [0, JITTER].
BACKOFF_BASE_S = 0.5
BACKOFF_JITTER_S = 0.25
# سقف التخزين المؤقت (إدخالات) — إخلاء FIFO بعده (ADR-0020).
CACHE_MAX_ENTRIES = 64
# سقف إعادة المحاولة القابل للضبط من البيئة (PHARMA_SDL_SPARK_RETRIES).
MAX_RETRIES = 5


@dataclass(frozen=True)
class EvidenceHit:
    """نتيجة أدبية واحدة كما أعادها SPARK — بلا أي إضافة من عندنا."""

    pmid: str
    title: str
    abstract: str
    score: float
    journal: str = ""
    pub_year: int | None = None
    doi: str = ""


class EvidenceTransport(Protocol):
    """عقد النقل — دالة (method, url, headers, body) → (status, raw)."""

    def __call__(
        self, method: str, url: str, headers: dict[str, str], body: bytes | None
    ) -> tuple[int, bytes]: ...  # pragma: no cover — عقد شكلي


def _default_transport(timeout_s: float) -> EvidenceTransport:
    """النقل الافتراضي فوق requests — الاختبارات تحقن بديلها دائماً."""

    def transport(
        method: str, url: str, headers: dict[str, str], body: bytes | None
    ) -> tuple[int, bytes]:
        import requests

        resp = requests.request(method, url, headers=headers, data=body, timeout=timeout_s)
        return resp.status_code, resp.content

    return transport


@dataclass
class EvidenceMetrics:
    """عدادات مراقبة داخل العملية (ADR-0020) — صمّاء بلا هويات ولا محتوى.

    عدادات لكل عميل لا مقاطع مشتركة بين العمال: كافية لقراءة سلوك الجسر
    تحت الحمل (بوابة القياس في ADR-0019)، وليست نظام قياس عاماً.
    """

    searches: int = 0
    cache_hits: int = 0
    retries: int = 0
    http_errors: int = 0
    network_errors: int = 0
    contract_errors: int = 0


class SparkEvidenceClient:
    """عميل الأدلة الأدبية — بحث في فهرس SPARK المحلي عبر عقد HTTP.

    إعادة المحاولة على الضغط المؤقت حصراً؛ أخطاء الشبكة (خادم غير قابل
    للوصول) فشل فوري صادق — ثلاث مهل متتالية بلا خادم ليست صموداً بل
    إخفاء لغيابه.
    """

    def __init__(
        self,
        endpoint: str | None = None,
        *,
        token: str | None = None,
        timeout_s: float = 10.0,
        transport: EvidenceTransport | None = None,
        retries: int = 2,
        cache_ttl_s: float = 300.0,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._base = (endpoint or "").rstrip("/")
        self._token = (token or "").strip() or None
        self._transport = transport or _default_transport(timeout_s)
        self._retries = max(0, min(int(retries), MAX_RETRIES))
        self._cache_ttl_s = max(0.0, float(cache_ttl_s))
        self._sleep = sleep
        self._clock = clock
        self._lock = threading.Lock()
        self._metrics = EvidenceMetrics()
        self._cache: dict[tuple[str, int], tuple[float, list[EvidenceHit]]] = {}

    @property
    def endpoint(self) -> str:
        return self._base

    def stats(self) -> EvidenceMetrics:
        """قراءة العدادات — نسخة مستقلة عما داخل العميل."""
        with self._lock:
            return EvidenceMetrics(**vars(self._metrics))

    def _inc(self, field: str) -> None:
        with self._lock:
            setattr(self._metrics, field, getattr(self._metrics, field) + 1)

    def stats_json(self) -> str:
        """لقطة العدادات كسطر JSON واحد — سجل مراقبة خفيف لبوابة القياس.

        العدادات نفسها عبر stats()؛ وهذا التمثيل جاهز للسجلات وتجميع
        تجربة القياس (ADR-0020): سطر واحد قابل للإلحاق، حتمي الترتيب
        (مفاتيح مرتبة)، وبلا هويات ولا محتوى استعلامات.
        """
        return json.dumps(vars(self.stats()), sort_keys=True)

    def available(self) -> bool:
        """الطبقة مهيأة؟ — الغياب حالة معلنة يستدعيها المستدعي بصدق."""
        return bool(self._base)

    # ── التخزين المؤقت (ADR-0020): TTL + سقف إدخالات + إخلاء FIFO ──

    def _cache_get(self, key: tuple[str, int]) -> list[EvidenceHit] | None:
        if self._cache_ttl_s <= 0:
            return None
        with self._lock:
            entry = self._cache.get(key)
            if entry is None:
                return None
            stamp, hits = entry
            if self._clock() - stamp >= self._cache_ttl_s:
                self._cache.pop(key, None)  # منتهي الصلاحية — الإخلاء عند القراءة
                return None
            return list(hits)

    def _cache_put(self, key: tuple[str, int], hits: list[EvidenceHit]) -> None:
        if self._cache_ttl_s <= 0:
            return
        with self._lock:
            if len(self._cache) >= CACHE_MAX_ENTRIES:
                self._cache.pop(next(iter(self._cache)))  # الأقدم إدخالاً يخرج
            # نسخة مستقلة داخل المخزن — تشويه المستدعي لقائمته لا يسمّم الجسر
            self._cache[key] = (self._clock(), list(hits))

    def _backoff_s(self, attempt: int) -> float:
        """تهدئة أسّية بارتجاح — عشوائية الارتجاج داخل نطاق معلن."""
        return BACKOFF_BASE_S * (2**attempt) + random.uniform(0.0, BACKOFF_JITTER_S)

    def _fetch(self, url: str, headers: dict[str, str]) -> tuple[int, bytes]:
        """طلب واحد مع إعادة محاولة محدودة لأكواد الضغط المؤقت حصراً."""
        attempts = self._retries + 1
        for attempt in range(attempts):
            try:
                status, raw = self._transport("GET", url, headers, None)
            except Exception as exc:  # شبكة/مهلة/DNS — فشل صادق بلا تفاصيل توكن
                self._inc("network_errors")
                raise EvidenceError(
                    f"خادم الأدلة (SPARK) غير قابل للوصول: {type(exc).__name__}",
                    f"Evidence server (SPARK) unreachable: {type(exc).__name__}",
                ) from exc
            if status in RETRY_STATUSES and attempt < attempts - 1:
                self._inc("retries")
                self._sleep(self._backoff_s(attempt))
                continue
            return status, raw
        return status, raw  # pragma: no cover — الوصول مستحيل بنيوياً

    def search(
        self, query: str, *, limit: int = 5, refresh: bool = False
    ) -> list[EvidenceHit]:
        """البحث عن أدلة — عقد صارم يرفض كل انحراف صريحاً.

        limit مقيد بـMAX_EVIDENCE_LIMIT: المراسي عينة مُنتقاة للتقرير،
        لا تفريغ فهرس كامل في صفحة مستخدم. وrefresh=True يتجاوز التخزين
        المؤقت (قراءة حية إجبارية عند الحاجة لنتيجة طازجة).
        """
        if not self._base:
            raise EvidenceUnavailableError(
                "طبقة الأدلة الأدبية غير مهيأة: اضبط PHARMA_SDL_SPARK_ENDPOINT "
                "(خادم SPARK) — حتى ذلك الحين التقارير بلا مراسٍ أدبية، لا اقتباسات مختلقة",
                "Evidence layer not configured: set PHARMA_SDL_SPARK_ENDPOINT "
                "(a SPARK server) — until then reports carry no literature anchors, "
                "no fabricated quotes",
            )
        q = query.strip()
        if not q:
            raise EvidenceError(
                "استعلام الأدلة فارغ — أدخل مصطلحاً علمياً واحداً على الأقل",
                "Evidence query is empty — provide at least one scientific term",
            )
        if not 1 <= limit <= MAX_EVIDENCE_LIMIT:
            raise EvidenceError(
                f"حد نتائج الأدلة يجب أن يكون بين 1 و{MAX_EVIDENCE_LIMIT}: {limit}",
                f"Evidence limit must be between 1 and {MAX_EVIDENCE_LIMIT}: {limit}",
            )
        key = (q, limit)
        if not refresh:
            cached = self._cache_get(key)
            if cached is not None:
                self._inc("cache_hits")
                return list(cached)  # نسخة — العميل التالي لا يسمم المخزن
        from urllib.parse import quote

        url = f"{self._base}/v1/search?q={quote(q)}&limit={limit}"
        headers = {"Accept": "application/json"}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        status, raw = self._fetch(url, headers)
        if status != 200:
            self._inc("http_errors")
            if status == 429:
                raise EvidenceError(
                    f"خادم الأدلة يطبّق حد معدل (429 بعد {self._retries} إعادة محاولة) — "
                    "أعد المحاولة لاحقاً أو ارفع PHARMA_SDL_SPARK_RETRIES",
                    f"Evidence server is rate-limiting (429 after {self._retries} retries) "
                    "— retry later or raise PHARMA_SDL_SPARK_RETRIES",
                )
            raise EvidenceError(
                f"خادم الأدلة أعاد {status} بدل 200 — راجع أن الرابط يشير إلى خادم SPARK",
                f"Evidence server returned {status} instead of 200 — verify the URL "
                "points to a SPARK server",
            )
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            self._inc("contract_errors")
            raise EvidenceError(
                "استجابة خادم الأدلة ليست JSON سليماً — عقد مخرق",
                "Evidence server response is not valid JSON — contract violated",
            ) from exc
        if not isinstance(data, dict) or not isinstance(data.get("results"), list):
            self._inc("contract_errors")
            raise EvidenceError(
                "استجابة البحث بلا حقل results قائم — عقد /v1/search مخرق",
                "Search response lacks a list 'results' field — /v1/search contract violated",
            )
        hits: list[EvidenceHit] = []
        for i, item in enumerate(data["results"]):
            if not isinstance(item, dict) or not str(item.get("pmid") or "").strip():
                self._inc("contract_errors")
                raise EvidenceError(
                    f"نتيجة أدبية #{i} بلا pmid صالح — عقد مخرق",
                    f"Evidence hit #{i} lacks a valid pmid — contract violated",
                )
            year = item.get("pub_year")
            try:
                score = float(item.get("score") or 0.0)
            except (TypeError, ValueError) as exc:
                # درجة غير رقمية تفسد الترتيب لو هُوّنت إلى صفر بصمت — رفض صادق
                self._inc("contract_errors")
                raise EvidenceError(
                    f"نتيجة أدبية #{i} تحمل درجة غير رقمية ({item.get('score')!r}) — عقد مخرق",
                    f"Evidence hit #{i} carries a non-numeric score "
                    f"({item.get('score')!r}) — contract violated",
                ) from exc
            hits.append(
                EvidenceHit(
                    pmid=str(item["pmid"]).strip(),
                    title=str(item.get("title") or ""),
                    abstract=str(item.get("abstract") or ""),
                    score=score,
                    journal=str(item.get("journal") or ""),
                    pub_year=int(year) if isinstance(year, (int, float)) else None,
                    doi=str(item.get("doi") or ""),
                )
            )
        self._inc("searches")
        self._cache_put(key, hits)
        return hits


def default_client() -> SparkEvidenceClient | None:
    """العميل من إعدادات البيئة — None صريح حين الطبقة غير مهيأة.

    المستدعي (الواجهة/التقارير) يعامل None كغياب معلن: يعرض عبارة
    «غير مهيأة» ويكمل بلا قسم أدلة — لا استدعاء ولا محاكاة.
    """
    from pharma_sdl.config import get_settings

    settings = get_settings()
    if not settings.spark_endpoint:
        return None
    return SparkEvidenceClient(
        settings.spark_endpoint,
        token=settings.spark_token,
        timeout_s=settings.spark_timeout_s,
        retries=settings.spark_retries,
        cache_ttl_s=settings.spark_cache_ttl_s,
    )
