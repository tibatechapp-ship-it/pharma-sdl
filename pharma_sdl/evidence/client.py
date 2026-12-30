"""عميل طبقة الأدلة الأدبية — SPARK عبر عقد HTTP قابل للحقن (ADR-0019).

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
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Protocol

from pharma_sdl.errors import EvidenceError, EvidenceUnavailableError

# سقف نتائج الأدلة للاستعلام الواحد — المراسي تُنتقى لا تُغرق.
MAX_EVIDENCE_LIMIT = 20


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


class SparkEvidenceClient:
    """عميل الأدلة الأدبية — بحث في فهرس SPARK المحلي عبر عقد HTTP."""

    def __init__(
        self,
        endpoint: str | None = None,
        *,
        token: str | None = None,
        timeout_s: float = 10.0,
        transport: EvidenceTransport | None = None,
    ) -> None:
        self._base = (endpoint or "").rstrip("/")
        self._token = (token or "").strip() or None
        self._transport = transport or _default_transport(timeout_s)

    @property
    def endpoint(self) -> str:
        return self._base

    def available(self) -> bool:
        """الطبقة مهيأة؟ — الغياب حالة معلنة يستدعيها المستدعي بصدق."""
        return bool(self._base)

    def search(self, query: str, *, limit: int = 5) -> list[EvidenceHit]:
        """البحث عن أدلة — عقد صارم يرفض كل انحراف صريحاً.

        limit مقيد بـMAX_EVIDENCE_LIMIT: المراسي عينة مُنتقاة للتقرير،
        لا تفريغ فهرس كامل في صفحة مستخدم.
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
        from urllib.parse import quote

        url = f"{self._base}/v1/search?q={quote(q)}&limit={limit}"
        headers = {"Accept": "application/json"}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        try:
            status, raw = self._transport("GET", url, headers, None)
        except Exception as exc:  # شبكة/مهلة/DNS — فشل صادق بلا تفاصيل توكن
            raise EvidenceError(
                f"خادم الأدلة (SPARK) غير قابل للوصول: {type(exc).__name__}",
                f"Evidence server (SPARK) unreachable: {type(exc).__name__}",
            ) from exc
        if status != 200:
            raise EvidenceError(
                f"خادم الأدلة أعاد {status} بدل 200 — راجع أن الرابط يشير إلى خادم SPARK",
                f"Evidence server returned {status} instead of 200 — verify the URL "
                "points to a SPARK server",
            )
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise EvidenceError(
                "استجابة خادم الأدلة ليست JSON سليماً — عقد مخرق",
                "Evidence server response is not valid JSON — contract violated",
            ) from exc
        if not isinstance(data, dict) or not isinstance(data.get("results"), list):
            raise EvidenceError(
                "استجابة البحث بلا حقل results قائم — عقد /v1/search مخرق",
                "Search response lacks a list 'results' field — /v1/search contract violated",
            )
        hits: list[EvidenceHit] = []
        for i, item in enumerate(data["results"]):
            if not isinstance(item, dict) or not str(item.get("pmid") or "").strip():
                raise EvidenceError(
                    f"نتيجة أدبية #{i} بلا pmid صالح — عقد مخرق",
                    f"Evidence hit #{i} lacks a valid pmid — contract violated",
                )
            year = item.get("pub_year")
            try:
                score = float(item.get("score") or 0.0)
            except (TypeError, ValueError) as exc:
                # درجة غير رقمية تفسد الترتيب لو هُوّنت إلى صفر بصمت — رفض صادق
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
    )
