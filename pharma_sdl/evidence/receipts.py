"""إيصالات الأدلة الأدبية — مراسٍ قابلة للتحقق بجوار إيصالات Ryko (ADR-0019).

الإيصال الأدبي يوثّق **مرساة**: PMID + عنوان + اقتباس حرفي من الملخص،
وبصمة SHA-256 مشتقة من الحقول حصراً (بلا درجة ترتيب ولا طوابع زمنية —
حتمية بالبايت).

حدود الصدق المعلنة (تُطبع مع كل تقرير):
  * بصمة الإيصال تثبت **عدم التلاعب بالنقل** (إعادة اشتقاقها محلياً تكشف
    أي تعديل حرفيّ في PMID/العنوان/الاقتباس).
  * التحقق من أن الاقتباس نفسه موجود فعلاً في سجل PubMed الأصلي يتم في
    SPARK حصراً عبر الأمر `spark verify-evidence` — المصدر الأصلي خارج
    هذه المنصة ولا ندّعاء مراقبته من هنا.

الاقتباس المختزن بادئة حرفية من الملخص (تُقتطع عند حد كلمة، بلا إضافة
أي حرف) — ليكون قابلاً للتحقق حرفياً ضد SPARK دون اتصال من جهتنا
وتحققاً كاملاً من جهته.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # pragma: no cover — استيراد شكلي للمفاتح فقط
    from pharma_sdl.evidence.client import EvidenceHit

# طول الاقتباس الأقصى في الإيصال — كافٍ لجملة سياق كاملة دون إغراق التقرير.
MAX_QUOTE_CHARS = 280
# مصدر الإيصال — ثابت معلن يدخل البصمة، فأي تغيير فيه يُكتشف.
EVIDENCE_SOURCE = "SPARK — فهرس PubMed محلي (التحقق: spark verify-evidence)"


@dataclass(frozen=True)
class EvidenceReceipt:
    """مرساة أدبية واحدة — قابلة للتحقق دون اتصال (بصمة النقل)."""

    query: str
    pmid: str
    title: str
    journal: str
    pub_year: int | None
    quote: str
    source: str = EVIDENCE_SOURCE

    def to_payload(self) -> dict:
        """حمولة الإيصال القياسية — الحقول نفسها التي تُحتسب منها البصمة."""
        return {
            "query": self.query,
            "pmid": self.pmid,
            "title": self.title,
            "journal": self.journal,
            "pub_year": self.pub_year,
            "quote": self.quote,
            "source": self.source,
        }

    @property
    def digest(self) -> str:
        """بصمة SHA-256 للحمولة الكانونية (مفاتيح مرتبة، صفر عشوائية)."""
        canonical = json.dumps(
            self.to_payload(), sort_keys=True, ensure_ascii=False, separators=(",", ":")
        )
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()

    def to_dict(self) -> dict:
        """الشكل المخزَّن/المنشور: الحقول + البصمة."""
        return {**self.to_payload(), "digest": self.digest}

    @staticmethod
    def verify_stored(stored: dict) -> bool:
        """إعادة الحساب دون اتصال: بصمة الإيصال المخزَّن تُشتق مجدداً وتُقارن.

        أي تعديل حرفيّ في PMID أو العنوان أو الاقتباس أو المصدر يجعل
        التحقق يفشل — نفس عقد حتمية RykoReceipt بالبايت.
        """
        if "digest" not in stored:
            return False
        fields = {k: v for k, v in stored.items() if k != "digest"}
        canonical = json.dumps(fields, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
        expected = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        return hmac.compare_digest(expected, str(stored["digest"]))


def clip_quote(text: str, limit: int = MAX_QUOTE_CHARS) -> str:
    """اقتطاع جزء حرفي عند حد كلمة — بلا أي تعديل داخل النص.

    الحتمية الحرفية شرط التحقق: ما يُخزَّن في الإيصال يجب أن يكون
    substring فعلياً من النص **كما ورد عبر السلك** — تجريد المسافات
    الطرفية وحدها مسموح. تطبيع الأسطر والمسافات الداخلية ممنوع:
    كان يفصل الاقتباس المخزَّن عن سجل المصدر فتفشل مطابقة substring
    في `spark verify-evidence` على أي ملخص متعدد الأسطر (تعديل v0.22.1).
    """
    raw = text.strip()  # الأطراف وحدها — الداخل لا يُمس
    if len(raw) <= limit:
        return raw
    cut = raw[:limit]
    if " " in cut:
        cut = cut[: cut.rfind(" ")]
    return cut.rstrip()


def receipts_for_hits(
    query: str, hits: list[EvidenceHit], *, max_quote_chars: int = MAX_QUOTE_CHARS
) -> list[EvidenceReceipt]:
    """بناء الإيصالات من نتائج SPARK — غياب صادق عند غياب الاقتباس.

    ملخص غائب → الاقتباس من العنوان؛ وعنوان غائب كذلك → لا إيصال
    (لا مرساة بلا نص أصلي — القائمة الناقصة أصدق من المختلق).
    """
    receipts: list[EvidenceReceipt] = []
    for hit in hits:
        quote = clip_quote(hit.abstract, max_quote_chars) or clip_quote(hit.title, max_quote_chars)
        if not quote:
            continue
        receipts.append(
            EvidenceReceipt(
                query=query,
                pmid=hit.pmid,
                title=hit.title,
                journal=hit.journal,
                pub_year=hit.pub_year,
                quote=quote,
            )
        )
    return receipts


def stored(receipts: list[EvidenceReceipt]) -> list[dict]:
    """الشكل المخزَّن لقائمة إيصالات — للطباعة والتقارير والتحقق."""
    return [r.to_dict() for r in receipts]
