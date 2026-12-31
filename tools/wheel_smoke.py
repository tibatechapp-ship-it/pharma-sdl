"""دخان العجلة — تثبيت نظيف ثم إقلاع فعلي (بوابة CI: wheel-smoke).

الاختبارات العادية تعمل من جذر المستودع فلا ترى نقص التعبئة؛ هذا الفحص
يستورد من site-packages حصراً، وينادي /health و/ryko/catalog عبر
TestClient — نفس مسار الإقلاع الذي يكسره نقص حزمة واحدة.

التشغيل (بعد تثبيت العجلة في بيئة نظيفة):
    python tools/wheel_smoke.py
"""

from __future__ import annotations

import sys
from importlib.metadata import version

import pharma_sdl


def main() -> int:
    if "site-packages" not in (pharma_sdl.__file__ or ""):
        print(
            "رفض: الفحص يجب أن يعمل على العجلة المثبتة لا شجرة المصدر — "
            f"{pharma_sdl.__file__}"
        )
        return 2
    from fastapi.testclient import TestClient

    from pharma_sdl import ryko  # الحزمة التي سقطت من العجلة تاريخياً
    from pharma_sdl.api.app import create_app

    client = TestClient(create_app())
    health = client.get("/api/v1/health")
    assert health.status_code == 200, health.text
    catalog = client.get("/api/v1/ryko/catalog")
    assert catalog.status_code == 200, catalog.text
    body = catalog.json()
    assert body["operations"] >= 44, body
    print(
        f"wheel smoke OK — pharma-sdl {version('pharma-sdl')} · "
        f"ryko {ryko.__version__} · ops={body['operations']} · health=200"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
