"""أخطاء المنصة — تسلسل واحد واضح تترجمه طبقة الـAPI إلى رموز HTTP صادقة."""

from __future__ import annotations


class PlatformError(Exception):
    """أساس كل أخطاء المنصة — رسالة عربية + رمز HTTP."""

    http_status = 500
    code = "platform_error"

    def __init__(self, message_ar: str, message_en: str | None = None) -> None:
        super().__init__(message_ar)
        self.message_ar = message_ar
        self.message_en = message_en or message_ar


class ConfigError(PlatformError, ValueError):
    """خطأ إعداد منصة (P16/ADR-0016) — خطأ قيمة وخطأ منصة في آن واحد.

    الوراثة المزدوجة مقصودة عقداً: طبقة الإعداد تلتقطه كـ ValueError
    (حدود منطقية عند القراءة)، وطبقة النشر/API تلتقطه كـ PlatformError
    فتترجمه إلى رمز HTTP صادق بدل انهيار صامت أو 500 مجهول.
    """

    http_status = 500
    code = "config_error"


class ValidationError(PlatformError):
    """إدخال غير صالح من المستدعي."""

    http_status = 422
    code = "validation_error"


class NotFoundError(PlatformError):
    """العنصر المطلوب غير موجود (هدف، جولة، مهمة...)."""

    http_status = 404
    code = "not_found"


class EngineUnavailableError(PlatformError):
    """المحرك المطلوب غير مركَّب/غير مهيأ في هذه البيئة."""

    http_status = 409
    code = "engine_unavailable"


class ScreeningError(PlatformError):
    """فشل داخلي أثناء تنفيذ جولة فرز."""

    http_status = 500
    code = "screening_error"


class UnauthorizedError(PlatformError):
    """لا هوية أو هوية غير معروفة — المصادقة مفعلة والمفتاح مفقود/مرفوض (P2)."""

    http_status = 401
    code = "unauthorized"


class ForbiddenError(PlatformError):
    """هوية معروفة لكن دورها أدنى مما تتطلبه العملية — RBAC (P2)."""

    http_status = 403
    code = "forbidden"


class RateLimitError(PlatformError):
    """تجاوز حد المعدل في وضع العرض العام — عدالة الحساب المشترك (P2)."""

    http_status = 429
    code = "rate_limited"


class StoreUnavailableError(PlatformError):
    """خلفية التخزين الحية غير قابلة للوصول (P3) — فشل صريح لا ادعاء تشغيل."""

    http_status = 503
    code = "store_unavailable"


class LabError(PlatformError):
    """فشل جسر المختبر (P8) — شبكة أو بوابة LIMS أو مهلة استطلاع.

    الصدق بنيوياً: عند ضبط بوابة حقيقية فإن فشلها فشل صريح — لا عودة
    صامتة إلى المحاكاة، فذلك تلفيق نتائج مخبرية لم تقع أصلاً.
    """

    http_status = 502
    code = "lab_error"


class LimsContractError(LabError):
    """خرق عقد بوابة المختبر (ADR-0013) — استجابة لا تطابق العقد المعلن.

    انضباط عقود ChEMBL نفسه مطبق على الفيزياء: كل الخروق تُجمع في رفض
    واحد، والدفعة تُرفض كاملة لا تُقبل جزئياً بلا سؤال.
    """

    http_status = 502
    code = "lims_contract_violation"


class InstrumentError(PlatformError):
    """فشل سواقة جهاز مخبري (P10) — اتصال أو بروتوكول أو حالة الجهاز.

    جهة الميدان في ADR-0013/0014: السواقة تقف خلف نقطة رفع البوابة،
    وفشلها فشل صريح — لا قيمة تُختلق عند فشل قياس أبداً.
    """

    http_status = 502
    code = "instrument_error"


class InstrumentConnectionError(InstrumentError):
    """تعذّر الاتصال بالجهاز أو انقطع أثناء جلسة القياس."""

    http_status = 502
    code = "instrument_connection_error"


class CalibrationError(InstrumentError):
    """فشل معايرة الجهاز — لا قياس بعد معايرة فاشلة."""

    http_status = 502
    code = "instrument_calibration_error"


class SafetyViolation(InstrumentError):
    """خرق حاجز سلامة ميداني (P10) — موافقة غائبة أو حد استخدام متجاوز.

    الجهاز الفيزيائي مورد نادر: كل قياس حقيقي يتطلب رمز موافقة بشرية
    موثقاً، وخرق الحواجز رفض صريح لا تحذير يُتجاهل.
    """

    http_status = 403
    code = "safety_violation"


class EvidenceError(PlatformError):
    """فشل عقد طبقة الأدلة الأدبية (شبكة/استجابة غير سليمة) — ADR-0019.

    فشل صريح لا صمت: صفحة الأدلة إما تُسترد بعقد سليم أو تُعلن فاشلة
    برسالة تسمّي السبب — لا اقتباسات مختلقة ولا قوائم فارض صمتاً.
    """

    http_status = 500
    code = "evidence_error"


class EvidenceUnavailableError(EvidenceError):
    """طبقة الأدلة غير مهيأة (بلا رابط SPARK) — الغياب معلن لا محاكاة.

    مرآة EngineUnavailableError: خيار قابل للحقن غائب = رفض صريح، والفارغ
    المُعاد من الطبقة المستدعية حالة معلنة («غير مهيأة») لا نجاح زائف.
    """

    http_status = 409
    code = "evidence_unavailable"
