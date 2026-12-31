"""حارس اتساق التعبئة — كل حزمة مصدرية مدرجة في عجلة التوزيع.

درس v0.23.1: قائمة ``[tool.setuptools].packages`` الصريحة أسقطت
``pharma_sdl.ryko`` — العجلة المبنية بلا العقل العلمي، و``create_app``
يرفض الإقلاع بعد ``pip install`` بينما تنجح كل الاختبارات من جذر
المستودع (الشجرة تحجب الخلل). هذا الحارس يقارن القرص بالقائمة في
الاتجاهين، وبوابة ``wheel-smoke`` في CI تكمل الصورة بالتثبيت الفعلي.
"""

from __future__ import annotations

import tomllib
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
TOP_LEVEL = ("core", "pharma_sdl", "tools")


def _declared() -> set[str]:
    data = tomllib.loads((REPO / "pyproject.toml").read_text(encoding="utf-8"))
    return set(data["tool"]["setuptools"]["packages"])


def _on_disk() -> set[str]:
    found: set[str] = set()
    for top in TOP_LEVEL:
        base = REPO / top
        for init in base.rglob("__init__.py"):
            rel = init.parent.relative_to(REPO)
            found.add(".".join(rel.parts))
    return found


def test_every_source_package_is_declared():
    missing = _on_disk() - _declared()
    assert not missing, (
        "حزم موجودة على القرص وغائبة عن [tool.setuptools].packages — "
        f"العجلة ستُسقطها: {sorted(missing)}"
    )


def test_no_phantom_packages_declared():
    phantom = _declared() - _on_disk()
    assert not phantom, (
        "حزم معلنة بلا وجود على القرص (اسم متقادم؟): " f"{sorted(phantom)}"
    )
