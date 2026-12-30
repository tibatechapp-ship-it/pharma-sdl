"""اختبارات خصائص بتوليد مبذور (ADR-0020) — بلا تبعيات جديدة.

بذور ثابتة تُعلن في الملف: نفس الأرقام في كل تشغيل (قاعدة الحتمية
المستودعية)، ومئات الحالات المولّلة تختبر الخاصية نفسها:
  * الاقتباس دائماً substring حرفي مهما كانت مسافات النص الأصلي.
  * البصمة حتمية بالبايت، وأي عبث بأي حقل يُكشف.
  * تسلسلات الفشل العشوائية تنتهي دائماً إلى نجاح أو خطأ صادق — لا شيء
    بينهما، وعدد التهدئات يطابق الحساب دائماً.
  * المخزن المؤقت بسقفه: الأقدم يخرج والنتائج المكافئة لا تتغير.
"""

from __future__ import annotations

import json
import random
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from pharma_sdl.errors import EvidenceError
from pharma_sdl.evidence import (
    CACHE_MAX_ENTRIES,
    RETRY_STATUSES,
    EvidenceHit,
    EvidenceReceipt,
    SparkEvidenceClient,
    clip_quote,
)

SEED = 20261231  # البذرة المعلنة — ثابتة عبر كل التشغيلات

_ARABIC_WORDS = ["بروتين", "مثبط", "مستقبل", "تعبير", "جزيء", "تنقية", "مقاومة"]
_LATIN_WORDS = ["protease", "inhibitor", "binding", "assay", "resistance", "mutant"]
_SEPARATORS = [" ", "  ", "\n", "\t", "\n\n", " \t", "  \n"]


def _random_text(rng: random.Random, words: int) -> str:
    """نص بشوائب واقعية: كلمات تفصلها مسافات/أسطر/جدولات عشوائية."""
    pool = _ARABIC_WORDS + _LATIN_WORDS
    pieces = []
    for _ in range(words):
        word = rng.choice(pool)
        if rng.random() < 0.3:  # تشويه إملائي بسيط
            word = word[: rng.randint(1, len(word))]
        pieces.append(word)
    return rng.choice(_SEPARATORS).join(pieces)


class TestQuoteProperties:
    def test_quote_always_verbatim_substring_any_whitespace(self):
        rng = random.Random(SEED)
        for _ in range(400):
            text = _random_text(rng, rng.randint(1, 90))
            limit = rng.randint(1, 400)
            q = clip_quote(text, limit)
            assert q == "" or q in text  # قابل للمطابقة الحرفية ضد المصدر
            assert len(q) <= limit  # الحد صارم دائماً

    def test_quote_empty_text_stays_empty(self):
        rng = random.Random(SEED + 1)
        for _ in range(50):
            blank = " " * rng.randint(0, 10) + "\n" * rng.randint(0, 3)
            assert clip_quote(blank, 100) == ""


class TestDigestProperties:
    def _random_receipt(self, rng: random.Random) -> EvidenceReceipt:
        return EvidenceReceipt(
            query=_random_text(rng, rng.randint(1, 4)),
            pmid=str(rng.randint(1, 10**9)),
            title=_random_text(rng, rng.randint(1, 8)),
            journal=_random_text(rng, rng.randint(1, 3)),
            pub_year=rng.choice([None, rng.randint(1970, 2026)]),
            quote=_random_text(rng, rng.randint(1, 30)),
        )

    def test_digest_deterministic_and_tamper_evident(self):
        rng = random.Random(SEED + 2)
        for _ in range(300):
            rec = self._random_receipt(rng)
            # الحتمية: إعادة بناء نفس الحقول → نفس البصمة بالبايت
            assert rec.digest == EvidenceReceipt(**vars(rec)).digest
            stored_dict = rec.to_dict()
            assert EvidenceReceipt.verify_stored(stored_dict)
            # العبث بحقل عشوائي (بما فيه حقل نصي بحروف ثنائية الاتجاه) يُكشف
            fields = [k for k in stored_dict if k != "digest"]
            victim = rng.choice(fields)
            tampered = dict(stored_dict)
            if isinstance(tampered[victim], int) and tampered[victim] is not None:
                tampered[victim] = tampered[victim] + 1
            elif tampered[victim] is None:
                tampered[victim] = 2020
            else:
                tampered[victim] = str(tampered[victim]) + "x"
            assert not EvidenceReceipt.verify_stored(tampered)

    def test_receipts_from_random_hits_always_verifiable(self):
        rng = random.Random(SEED + 3)
        from pharma_sdl.evidence import receipts_for_hits, stored

        for _ in range(120):
            hits = [
                EvidenceHit(
                    pmid=str(rng.randint(1, 10**8)),
                    title=_random_text(rng, rng.randint(0, 6)),
                    abstract=_random_text(rng, rng.randint(0, 40)),
                    score=rng.uniform(-10.0, 0.0),
                )
                for _ in range(rng.randint(0, 6))
            ]
            dicts = stored(receipts_for_hits("q", hits))
            # كل إيصال ناتج يتحقق — والغياب (لا نص أصلي) غياب صادق
            assert all(EvidenceReceipt.verify_stored(d) for d in dicts)


class TestRetrySequences:
    def test_random_failure_sequences_resolve_honestly(self):
        """أي تسلسل فشل ينتهي نجاحاً أو خطأ صادقاً — وبالتهدئة المحسوبة حصراً."""
        rng = random.Random(SEED + 4)
        for _ in range(150):
            retries = rng.randint(0, 3)
            transient_fails = rng.randint(0, 6)  # قد يتجاوز السقف أو لا
            should_succeed = transient_fails <= retries
            scripted = [
                (rng.choice(sorted(RETRY_STATUSES)), b"{}")
                for _ in range(transient_fails)
            ] + [(200, _ok_payload(rng))]
            responses = iter(scripted)

            def transport(method, url, headers, body, _r=responses):
                return next(_r)

            sleeps: list[float] = []
            client = SparkEvidenceClient(
                "http://spark.test",
                transport=transport,
                retries=retries,
                sleep=sleeps.append,
            )
            expected_sleeps = min(transient_fails, retries)
            if should_succeed:
                hits = client.search("Mpro")
                assert len(hits) >= 0  # نجح — العقد سليم
                assert client.stats().searches == 1
            else:
                with pytest.raises(EvidenceError):
                    client.search("Mpro")
                assert client.stats().searches == 0
            assert len(sleeps) == expected_sleeps
            assert client.stats().retries == expected_sleeps
            # كل تهدئة أسّية بارتجاح داخل نطاقها المعلن
            for attempt, delay in enumerate(sleeps):
                base = 0.5 * (2**attempt)
                assert base <= delay <= base + 0.25


def _ok_payload(rng: random.Random) -> bytes:
    hits = [
        {
            "pmid": str(rng.randint(1, 10**8)),
            "title": "t",
            "abstract": "a",
            "score": -1.5,
        }
    ]
    return json.dumps({"results": hits}).encode("utf-8")


class TestCacheBoundProperties:
    def test_cache_fifo_eviction_oldest_goes_first(self):
        """تجاوز السقف يُخرج الأقدم — والدليل سلوكي: أول استعلام يُعاد جلبه."""
        calls = {"n": 0}
        rng = random.Random(SEED + 5)

        def transport(method, url, headers, body):
            calls["n"] += 1
            return 200, _ok_payload(rng)

        client = SparkEvidenceClient(
            "http://spark.test", transport=transport, cache_ttl_s=10_000.0
        )
        total = CACHE_MAX_ENTRIES + 10
        for i in range(total):  # إدخالات تفوق السقف
            client.search(f"query-{i}")
        assert calls["n"] == total
        before = calls["n"]
        client.search("query-0")  # الأقدم طُرد — جلب حي جديد
        assert calls["n"] == before + 1
        client.search(f"query-{total - 1}")  # الأحدث لا يزال مخزناً
        assert calls["n"] == before + 1

    def test_cached_hits_are_digest_stable(self):
        """نفس الاستعلام المخزن يعيد نفس النتائج — البصمات لا تتزحزح."""
        calls = {"n": 0}
        rng = random.Random(SEED + 6)

        def transport(method, url, headers, body):
            calls["n"] += 1
            return 200, _ok_payload(rng)

        client = SparkEvidenceClient("http://spark.test", transport=transport)
        first = client.search("Mpro")
        second = client.search("Mpro")
        assert calls["n"] == 1
        assert first == second
