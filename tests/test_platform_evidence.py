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
from pharma_sdl.errors import EvidenceError, EvidenceUnavailableError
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
