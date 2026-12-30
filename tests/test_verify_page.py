"""اختبارات صفحة التحقق العلنية (ADR-0020) — ذاتية الاحتواء بالبنية.

الصفحة تعمل من ملف واحد بلا خادم وبلا أي طلب خارجي — الاختبارات هنا
تحرس هذه الخاصية بنيوياً: لا بروتوكولات شبكة مطلقاً، والخوارزميات
المعلنة (SHA-256 + المُسوّي القانوني) موجودة فعلاً. أما المطابقة
البايتية للبصمات فتُفحص في CI عبر tools/check_verify_page.js (Node)
حيث تُقارن ببصمات مرجعية حُسبت بحساب المنصة نفسه — لا ازدواجية هنا.
"""

from __future__ import annotations

from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PAGE = REPO / "docs" / "verify.html"


def test_page_exists_and_ships_with_the_repo():
    """الصفحة جزء من المخرجات المنشورة — غيابها كسر لوعد التحقق العلني."""
    assert PAGE.exists(), "docs/verify.html مفقودة من المستودع"


def test_page_is_fully_self_contained_no_network_ever():
    """لا بروتوكول شبكة في أي مكان من الصفحة — لا مصادر ولا روابط خارجية.

    هذه الخاصية هي الفرق بين «قابل للتحقق» و«قابل للتحقق فعلاً من أي
    شخص»: الصفحة تُفتح من ملف محلي وتعمل كاملة دون إنترنت.
    """
    html = PAGE.read_text(encoding="utf-8")
    assert "http" not in html.lower(), (
        "الصفحة تحوي مرجع شبكة — الذاتية الاحتواء مكسورة"
    )


def test_page_declares_the_verification_algorithms():
    """الخوارزميات المعلنة موجودة فعلاً: SHA-256 خالص ومُسوٍّ قانوني."""
    html = PAGE.read_text(encoding="utf-8")
    for marker in ("sha256Hex", "canonicalJson", "parseJsonPreservingNumbers", "verifyReceipt"):
        assert marker in html, f"الخوارزمية {marker} غائبة من الصفحة"


def test_page_accepts_both_receipt_kinds():
    """الصفحة تتعرف على النوعين: مراسٍ أدبية (pmid) وإيصالات Ryko (module.op)."""
    html = PAGE.read_text(encoding="utf-8")
    assert '"pmid" in r' in html  # كشف المرساة الأدبية
    assert '"module" in r' in html  # كشف إيصال Ryko
    # وتقبل الكائن الواحد والقائمة وكتلة ryko/evidence معاً
    assert "collectReceipts" in html


def test_node_cross_check_tool_ships_with_the_page():
    """أداة الفحص المرجعية موجودة — الصفحة بلا فحص وعود بلا حراسة."""
    tool = REPO / "tools" / "check_verify_page.js"
    assert tool.exists(), "tools/check_verify_page.js مفقودة"
    js = tool.read_text(encoding="utf-8")
    # الحالات المرجعية الثلاث مضمّنة ببصماتها (توليد بايثون لا اجتهاد يدوي)
    assert js.count("digest") >= 3
    for digest_prefix in ("31311b2f", "74b1d266", "1097066b"):
        assert digest_prefix in js, f"بصمة مرجعية {digest_prefix} غائبة من الفحص"
