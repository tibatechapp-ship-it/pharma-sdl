"""اختبارات تنسيق أسماء الأدوية — أضعف ملف تغطية في فرز v0.23.1.

السكربت منطق نقي بلا شبكة (تحويلات نصية معلنة): INN (Brand) في أول ذكر
وINN بعده، وحذف الشركات من المتن لا المصادر، وحماية PRESERVE حرفياً.
كل قاعدة تُختبر بسلوكها المعلن في docstring السكربت نفسه.
"""

from __future__ import annotations

import json

from scripts.normalize_drug_names import (
    DRUG_PAIRS,
    PRESERVE,
    normalize_drug_mentions,
    normalize_text,
    process_file,
    protect_preserved,
    remove_companies_from_body,
    restore_preserved,
)


def _pair() -> tuple[str, str]:
    """زوج مرجعي ثابت من قاعدة البيانات نفسها — لا أسماء مختلقة."""
    inn, brand = next(iter(DRUG_PAIRS.items()))
    return inn, brand


# ═══ حماية PRESERVE ═══


def test_protect_and_restore_preserve_roundtrip():
    word = "PubChem"
    assert word in PRESERVE
    protected, tokens = protect_preserved(f"قبل {word} بعد")
    assert "PubChem" not in protected  # اختُفي خلف الرمز
    assert any("PubChem" in v for v in tokens.values())
    assert restore_preserved(protected, tokens) == f"قبل {word} بعد"


def test_preserved_words_survive_normalization_verbatim():
    _, brand = _pair()
    text = f"التجربة على {brand} أُجريت عبر PubChem — انظر PubChem"
    out, _ = normalize_text(text)
    assert out.count("PubChem") == 2  # الكلمة المحمية لا تُلمس ولا تتكرر زوراً


# ═══ تنسيق الأدوية ═══


def test_brand_inn_reversed_to_inn_brand():
    inn, brand = _pair()
    out, changes = normalize_drug_mentions(f"درسنا {brand} ({inn}) اليوم")
    assert out == f"درسنا {inn} ({brand}) اليوم"
    assert changes >= 1


def test_brand_brand_becomes_inn_brand():
    inn, brand = _pair()
    out, changes = normalize_drug_mentions(f"قالب خاطئ: {brand} ({brand})")
    assert out == f"قالب خاطئ: {inn} ({brand})"
    assert changes >= 1


def test_inn_inn_collapses_to_inn():
    inn, _ = _pair()
    out, changes = normalize_drug_mentions(f"تكرار: {inn} ({inn})")
    assert out == f"تكرار: {inn}"
    assert changes >= 1


def test_first_mention_expands_then_subsequent_bare_brand_becomes_inn():
    inn, brand = _pair()
    out, _ = normalize_drug_mentions(f"جرّب {brand} ثم قارن {brand} مرة أخرى")
    # أول ذكر: INN (Brand) — والثاني: INN فقط
    assert out == f"جرّب {inn} ({brand}) ثم قارن {inn} مرة أخرى"


def test_already_expanded_mention_then_bare_brand_is_inn_only():
    inn, brand = _pair()
    out, _ = normalize_drug_mentions(f"بداية {brand} ({inn}) ثم {brand}")
    assert f"{inn} ({brand})" in out
    assert out.endswith(f"ثم {inn}")  # لا تكرار للقوس بعد أول ذكر معلن


def test_clean_text_is_untouched():
    out, changes = normalize_drug_mentions("نص عام لا أسماء فيه إطلاقاً")
    assert out == "نص عام لا أسماء فيه إطلاقاً"
    assert changes == 0


# ═══ الشركات: المتن لا المصادر ═══


def test_companies_removed_from_body_kept_in_references():
    text = "طوّرته AstraZeneca و Merck معاً\n\n## المصادر\n1. AstraZeneca (2026)"
    out = remove_companies_from_body(text)
    assert "AstraZeneca" not in out.split("## المصادر")[0]  # المتن: استُبدلت
    assert "AstraZeneca" in out.split("## المصادر")[1]  # المصادر: بقيت حرفياً


def test_company_cleanup_variants():
    assert "شركة" in remove_companies_from_body("قادته Pfizer")
    out = remove_companies_from_body("قادته شركة و شركة")
    assert "شركات" in out and "شركة و شركة" not in out


# ═══ التركيب الكامل والملفات ═══


def test_normalize_text_reports_both_counters():
    inn, brand = _pair()
    out, stats = normalize_text(f"دواء {brand} من Pfizer")
    assert set(stats) == {"drugs", "companies"}
    assert stats["drugs"] >= 1 and stats["companies"] >= 1
    assert f"{inn} ({brand})" in out


def test_process_file_dry_run_does_not_write(tmp_path):
    _, brand = _pair()
    doc = tmp_path / "note.md"
    doc.write_text(f"جربنا {brand} من Pfizer", encoding="utf-8")
    stats = process_file(doc, dry_run=True)
    # dry-run: احتسب ولم يكتب
    assert stats["drugs"] >= 1
    assert doc.read_text(encoding="utf-8") == f"جربنا {brand} من Pfizer"


def test_process_file_apply_writes_normalized(tmp_path):
    inn, brand = _pair()
    doc = tmp_path / "note.md"
    original = f"جربنا {brand} من Pfizer"
    doc.write_text(original, encoding="utf-8")
    process_file(doc, dry_run=False)
    after = doc.read_text(encoding="utf-8")
    assert after != original
    assert f"{inn} ({brand})" in after


def test_process_file_notebook_cells(tmp_path):
    _, brand = _pair()
    nb = tmp_path / "nb.ipynb"
    nb.write_text(
        json.dumps(
            {"cells": [{"source": [f"دواء {brand}\n", "سطر ثانٍ"]}]},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    stats = process_file(nb, dry_run=True)
    assert stats["drugs"] >= 1
    # dry-run على الدفاتر أيضاً: لا كتابة
    data = json.loads(nb.read_text(encoding="utf-8"))
    assert f"دواء {brand}" in data["cells"][0]["source"][0]
