"""اختبارات طبقة الأدلة الأدبية (ADR-0019) — عقد SPARK عبر نقل مفبرك.

لا شبكة هنا إطلاقاً (قاعدة المستودع): النقل قابل للحقن، وكل سيناريو
فشل صريح — شبكة مقطوعة، استجابة غير JSON، عقد مخرق، غياب تهيئة.
الحدود الصادقة (لا اقتباس مختلق، بصمة حتمية، اقتطاع حرفي) تُقاس
لا تُدَّعى.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from pharma_sdl.config import reset_settings
from pharma_sdl.errors import ConfigError, EvidenceError, EvidenceUnavailableError
from pharma_sdl.evidence import (
    MAX_EVIDENCE_LIMIT,
    EvidenceHit,
    EvidenceReceipt,
    SparkEvidenceClient,
    clip_quote,
    default_client,
    receipts_for_hits,
    stored,
)


def _ok_response(results: list[dict]) -> tuple[int, bytes]:
    return 200, json.dumps(
        {"query": "q", "count": len(results), "results": results}, ensure_ascii=False
    ).encode("utf-8")


def _valid_hits() -> list[dict]:
    return [
        {
            "pmid": "39106202",
            "title": "Nirmatrelvir resistance mapping",
            "abstract": "The main protease of SARS-CoV-2 remains a validated target. "
            "We map resistance pathways for the covalent inhibitor.",
            "score": -3.21,
            "journal": "Nature",
            "pub_year": 2024,
            "doi": "10.1038/x",
        }
    ]


class TestUnavailableHonesty:
    """الغياب معلن — لا محاكاة ولا اقتباس مختلق."""

    def test_unconfigured_client_is_unavailable(self):
        client = SparkEvidenceClient(None)
        assert client.available() is False

    def test_unconfigured_search_refuses_explicitly(self):
        client = SparkEvidenceClient("")
        with pytest.raises(EvidenceUnavailableError) as err:
            client.search("Mpro inhibitor")
        assert "PHARMA_SDL_SPARK_ENDPOINT" in str(err.value)
        assert err.value.message_en  # رسالة ثنائية اللغة

    def test_default_client_none_without_env(self, monkeypatch):
        monkeypatch.delenv("PHARMA_SDL_SPARK_ENDPOINT", raising=False)
        reset_settings()
        assert default_client() is None

    def test_default_client_built_from_env(self, monkeypatch):
        monkeypatch.setenv("PHARMA_SDL_SPARK_ENDPOINT", "http://127.0.0.1:8080")
        reset_settings()
        client = default_client()
        assert client is not None and client.available()
        assert client.endpoint == "http://127.0.0.1:8080"
        reset_settings()


class TestSearchContract:
    """عقد /v1/search كما يعلنه SPARK — كل انحراف رفض صريح."""

    def _client(self, transport):
        return SparkEvidenceClient("http://spark.test", transport=transport)

    def test_search_parses_hits(self):
        captured: dict = {}

        def transport(method, url, headers, body):
            captured.update(method=method, url=url, headers=headers)
            return _ok_response(_valid_hits())

        hits = self._client(transport).search("Mpro inhibitor", limit=3)
        assert captured["method"] == "GET"
        assert "/v1/search?q=Mpro%20inhibitor&limit=3" in captured["url"]
        assert len(hits) == 1
        h = hits[0]
        assert isinstance(h, EvidenceHit)
        assert h.pmid == "39106202" and h.pub_year == 2024 and h.journal == "Nature"

    def test_bearer_token_sent_when_configured(self):
        captured: dict = {}

        def transport(method, url, headers, body):
            captured.update(headers=headers)
            return _ok_response([])

        client = SparkEvidenceClient(
            "http://spark.test", token="secret-1", transport=transport
        )
        client.search("x")
        assert captured["headers"]["Authorization"] == "Bearer secret-1"

    def test_network_failure_raises_explicit(self):
        def transport(method, url, headers, body):
            raise OSError("connection refused")

        with pytest.raises(EvidenceError, match="SPARK"):
            self._client(transport).search("Mpro")

    def test_http_error_status_raises(self):
        def transport(method, url, headers, body):
            return 500, b'{"error": "internal"}'

        with pytest.raises(EvidenceError, match="500"):
            self._client(transport).search("Mpro")

    def test_non_json_response_raises(self):
        def transport(method, url, headers, body):
            return 200, b"<html>not json</html>"

        with pytest.raises(EvidenceError, match="JSON"):
            self._client(transport).search("Mpro")

    def test_missing_results_list_raises(self):
        def transport(method, url, headers, body):
            return 200, json.dumps({"query": "Mpro"}).encode()

        with pytest.raises(EvidenceError, match="results"):
            self._client(transport).search("Mpro")

    def test_hit_without_pmid_raises(self):
        def transport(method, url, headers, body):
            return _ok_response([{"title": "orphan", "abstract": "no pmid"}])

        with pytest.raises(EvidenceError, match="pmid"):
            self._client(transport).search("Mpro")

    def test_non_numeric_score_is_honest_contract_error(self):
        """v0.22.1: درجة غير رقمية تفسد الترتيب — رفض صادق ثنائي اللغة لا ValueError خام."""
        def transport(method, url, headers, body):
            return _ok_response(
                [{"pmid": "1", "title": "t", "abstract": "a", "score": "not-a-number"}]
            )

        with pytest.raises(EvidenceError) as err:
            self._client(transport).search("Mpro")
        assert "not-a-number" in str(err.value)
        assert "score" in err.value.message_en  # رسالة إنجليزية كاملة — ثنائية اللغة

    def test_empty_query_refuses(self):
        def transport(method, url, headers, body):  # pragma: no cover — لا يُستدعى
            return _ok_response([])

        with pytest.raises(EvidenceError, match="فارغ"):
            self._client(transport).search("   ")

    def test_limit_bounds_enforced(self):
        def transport(method, url, headers, body):  # pragma: no cover — لا يُستدعى
            return _ok_response([])

        for bad in (0, -1, MAX_EVIDENCE_LIMIT + 1):
            with pytest.raises(EvidenceError, match="بين 1"):
                self._client(transport).search("Mpro", limit=bad)


class TestReceipts:
    """بصمة حتمية بالبايت — واقتباس بادئة حرفية قابلة للتحقق."""

    def _hits(self) -> list[EvidenceHit]:
        return [
            EvidenceHit(
                pmid="1",
                title="T1",
                abstract="A" * 400,
                score=-1.0,
            ),
            EvidenceHit(pmid="2", title="Title only", abstract="", score=-2.0),
            EvidenceHit(pmid="3", title="", abstract="", score=-3.0),
        ]

    def test_fingerprint_deterministic_and_tamper_detected(self):
        r = EvidenceReceipt(
            query="Mpro",
            pmid="1",
            title="T",
            journal="J",
            pub_year=2024,
            quote="quoted text",
        )
        again = EvidenceReceipt(
            query="Mpro",
            pmid="1",
            title="T",
            journal="J",
            pub_year=2024,
            quote="quoted text",
        )
        assert r.digest == again.digest  # حتمية
        tampered = {**r.to_dict(), "quote": "altered text"}
        assert EvidenceReceipt.verify_stored(r.to_dict()) is True
        assert EvidenceReceipt.verify_stored(tampered) is False

    def test_quote_is_verbatim_prefix_of_abstract(self):
        flat = " ".join("word" for _ in range(120))  # 600 حرف تقريباً
        cut = clip_quote(flat, 50)
        assert flat.startswith(cut)  # بادئة حرفية — لا حرف مضاف
        assert len(cut) <= 50

    def test_quote_is_verbatim_substring_with_irregular_whitespace(self):
        """v0.22.1: نص خام متعدد الأسطر — substring حرفي بلا تطبيع داخلي.

        كان التطبيع (`" ".join(split())`) يفصل الاقتباس المخزَّن عن نص
        السجل الخام، فتنكسر مطابقة substring في spark verify-evidence.
        """
        raw = "SARS-CoV-2  main protease\n\nremains\tvalidated."
        q = clip_quote(raw)
        assert q in raw  # قابل للمطابقة الحرفية ضد المصدر
        assert "\n" in q and "\t" in q  # الأسطر والجدولات تُخزَّن كما وردت

    def test_receipts_for_hits_falls_back_to_title_then_skips(self):
        recs = receipts_for_hits("q", self._hits())
        assert [r.pmid for r in recs] == ["1", "2"]  # الثالث غائب صادقاً
        assert recs[1].quote == "Title only"

    def test_stored_roundtrip_all_verifiable(self):
        recs = receipts_for_hits("Mpro inhibitor", self._hits()[:2])
        dicts = stored(recs)
        assert all(EvidenceReceipt.verify_stored(d) for d in dicts)
        assert all(d["source"] for d in dicts)  # المصدر معلن داخل البصمة


class TestResilience:
    """مرونة ADR-0020: إعادة محاولة + تخزين مؤقت + عدادات — بلا نوم ولا شبكة.

    النقل والنوم والساعة كلها مفبركة: التهدئة الأسّية تُقاس نطاقاً لا
    انتظاراً، وصلاحية المخزن تُقارب بساعة وهمية، والعدادات تُقرأ نسخاً.
    """

    def _client(self, transport, **kw):
        sleeps: list[float] = []
        client = SparkEvidenceClient(
            "http://spark.test", transport=transport, sleep=sleeps.append, **kw
        )
        return client, sleeps

    def test_retry_then_success_on_transient_5xx(self):
        statuses = iter([503, 503, 200])

        def transport(method, url, headers, body):
            return next(statuses), _ok_response(_valid_hits())[1]

        client, sleeps = self._client(transport)
        hits = client.search("Mpro")
        assert hits[0].pmid == "39106202"  # نجح بعد الضغط المؤقت
        assert len(sleeps) == 2  # محاولتا تهدئة حصراً
        assert 0.5 <= sleeps[0] <= 0.75  # أسّية ×1 + ارتجاج ≤ 0.25
        assert 1.0 <= sleeps[1] <= 1.25  # أسّية ×2 + ارتجاج ≤ 0.25
        assert client.stats().retries == 2 and client.stats().searches == 1

    def test_429_exhausts_retries_with_honest_rate_limit_error(self):
        def transport(method, url, headers, body):
            return 429, b"{}"

        client, sleeps = self._client(transport)
        with pytest.raises(EvidenceError) as err:
            client.search("Mpro")
        assert "حد معدل" in str(err.value)  # يسمّي السبب صراحة
        assert "PHARMA_SDL_SPARK_RETRIES" in err.value.message_en  # ويرشد للضبط
        assert len(sleeps) == 2  # retries الافتراضي = 2
        stats = client.stats()
        assert stats.retries == 2 and stats.http_errors == 1 and stats.searches == 0

    def test_network_error_is_immediate_without_retry(self):
        def transport(method, url, headers, body):
            raise OSError("connection refused")

        client, sleeps = self._client(transport)
        with pytest.raises(EvidenceError, match="غير قابل للوصول"):
            client.search("Mpro")
        assert sleeps == []  # الخادم الغائب لا يُعاد طلبه — فشل صادق فوري
        assert client.stats().network_errors == 1

    def test_non_retryable_status_fails_immediately(self):
        def transport(method, url, headers, body):
            return 404, b"{}"

        client, sleeps = self._client(transport)
        with pytest.raises(EvidenceError, match="404"):
            client.search("Mpro")
        assert sleeps == []  # 404 ليس ضغطاً مؤقتاً — لا معنى لتكراره
        assert client.stats().http_errors == 1 and client.stats().retries == 0

    def test_retries_zero_disables_retry(self):
        statuses = iter([503, 200])

        def transport(method, url, headers, body):
            return next(statuses), b"{}"

        client, sleeps = self._client(transport, retries=0)
        with pytest.raises(EvidenceError, match="503"):
            client.search("Mpro")
        assert sleeps == []

    def test_cache_hit_calls_transport_once_and_returns_copy(self):
        calls = {"n": 0}

        def transport(method, url, headers, body):
            calls["n"] += 1
            return _ok_response(_valid_hits())

        client, _ = self._client(transport)
        first = client.search("Mpro")
        first.clear()  # تشويه النسخة المُعادة لا يسمّم المخزن
        second = client.search("Mpro")
        assert calls["n"] == 1
        assert second[0].pmid == "39106202"
        assert client.stats().cache_hits == 1 and client.stats().searches == 1

    def test_cache_ttl_expiry_via_injected_clock(self):
        calls = {"n": 0}

        def transport(method, url, headers, body):
            calls["n"] += 1
            return _ok_response(_valid_hits())

        # متتالية الساعة: كتابة عند t=0، ثم قراءة عند t=301 (منتهية)، ثم كتابة
        times = iter([0.0, 301.0, 301.0])
        client, _ = self._client(transport, cache_ttl_s=300.0, clock=lambda: next(times))
        client.search("Mpro")  # يُكتب المخزن عند t=0
        client.search("Mpro")  # القراءة عند t=301 — منتهية الصلاحية
        assert calls["n"] == 2
        assert client.stats().cache_hits == 0

    def test_cache_within_ttl_served_without_transport(self):
        calls = {"n": 0}

        def transport(method, url, headers, body):
            calls["n"] += 1
            return _ok_response(_valid_hits())

        times = iter([0.0, 299.0])  # كتابة عند t=0 ثم قراءة عند t=299 (صالحة)
        client, _ = self._client(transport, cache_ttl_s=300.0, clock=lambda: next(times))
        client.search("Mpro")
        client.search("Mpro")  # 299 < 300 — لا تزال صالحة
        assert calls["n"] == 1
        assert client.stats().cache_hits == 1

    def test_cache_disabled_at_zero_ttl(self):
        calls = {"n": 0}

        def transport(method, url, headers, body):
            calls["n"] += 1
            return _ok_response(_valid_hits())

        client, _ = self._client(transport, cache_ttl_s=0.0)
        client.search("Mpro")
        client.search("Mpro")
        assert calls["n"] == 2 and client.stats().cache_hits == 0

    def test_refresh_bypasses_cache(self):
        calls = {"n": 0}

        def transport(method, url, headers, body):
            calls["n"] += 1
            return _ok_response(_valid_hits())

        client, _ = self._client(transport)
        client.search("Mpro")
        client.search("Mpro", refresh=True)  # قراءة حية إجبارية
        assert calls["n"] == 2

    def test_metrics_counters_track_all_paths(self):
        responses = iter(
            [
                _ok_response(_valid_hits()),  # نجاح
                (200, json.dumps({"results": [{"title": "orphan"}]}).encode()),  # خرق عقد
                (404, b"{}"),  # خطأ HTTP
            ]
        )

        def transport(method, url, headers, body):
            return next(responses)

        client, _ = self._client(transport)
        client.search("q1")  # نجاح (ويُخزَّن)
        with pytest.raises(EvidenceError, match="pmid"):
            client.search("q2")  # خرق عقد pmid
        with pytest.raises(EvidenceError, match="404"):
            client.search("q3")  # خطأ HTTP
        stats = client.stats()
        assert stats.searches == 1
        assert stats.contract_errors == 1
        assert stats.http_errors == 1
        assert stats.cache_hits == 0

    def test_stats_json_is_one_ordered_line_of_six_counters(self):
        """سجل المراقبة (v0.23.1): سطر JSON واحد — مفاتيح مرتبة حتمية،
        بلا هويات ولا محتوى استعلامات."""
        import json as _json

        client, _ = self._client(lambda *a: _ok_response(_valid_hits()))
        client.search("Mpro")
        line = client.stats_json()
        assert "\n" not in line  # سطر واحد قابل للإلحاق
        parsed = _json.loads(line)
        assert parsed["searches"] == 1
        assert set(parsed) == {
            "searches",
            "cache_hits",
            "retries",
            "http_errors",
            "network_errors",
            "contract_errors",
        }
        # ترتيب المفاتيح حتمي (sort_keys) — نفس السطر في كل تشغيل
        assert line == client.stats_json()

    def test_settings_reject_out_of_range_retries(self, monkeypatch):
        monkeypatch.setenv("PHARMA_SDL_SPARK_ENDPOINT", "http://x")
        monkeypatch.setenv("PHARMA_SDL_SPARK_RETRIES", "7")
        reset_settings()
        from pharma_sdl.config import get_settings

        with pytest.raises(ConfigError, match="RETRIES"):
            get_settings()
        reset_settings()

    def test_settings_reject_negative_cache_ttl(self, monkeypatch):
        monkeypatch.setenv("PHARMA_SDL_SPARK_ENDPOINT", "http://x")
        monkeypatch.setenv("PHARMA_SDL_SPARK_CACHE_TTL_S", "-5")
        reset_settings()
        from pharma_sdl.config import get_settings

        with pytest.raises(ConfigError, match="TTL"):
            get_settings()
        reset_settings()

    def test_settings_accept_valid_resilience_values(self, monkeypatch):
        monkeypatch.setenv("PHARMA_SDL_SPARK_ENDPOINT", "http://127.0.0.1:8080")
        monkeypatch.setenv("PHARMA_SDL_SPARK_RETRIES", "3")
        monkeypatch.setenv("PHARMA_SDL_SPARK_CACHE_TTL_S", "60")
        reset_settings()
        from pharma_sdl.config import get_settings

        settings = get_settings()
        assert settings.spark_retries == 3 and settings.spark_cache_ttl_s == 60.0
        client = default_client()
        assert client is not None
        reset_settings()
