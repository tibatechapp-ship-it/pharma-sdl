#!/usr/bin/env python3
"""تجهيز حزمة سطح المكتب — مصدر واحد للحقيقة بدل قائمة يدوية تنجرف.

درس v0.23.1: خريطة files اليدوية في index.html كانت أقدم من app.py
(بلا core/palette.py ولا pharma_sdl/) وسير البناء كان ينسخ core/*.py
فقط — الحزم المنشورة لا تقلع. هذا السكربت:

1. ينسخ شجرة التطبيق الحقيقية إلى staged/ (app.py + core + pharma_sdl
   + بيانات CSV + بطاقة النموذج).
2. يولّد files.json من الشجرة المنسوخة فعلياً (لا أسماء مكتوبة يدوياً).
3. بوابة إقلاع: كل استيراد محلي (core/pharma_sdl) في أي ملف منسوخ
   يجب أن يوجد في staged — فشل صريح يسمّي الملف والوحدة.
4. يزامن إصدار package.json مع pyproject.toml (مصدر الحقيقة الواحد).

التشغيل: python gen_files.py   (المسارات نسبية لموقع السكربت)
"""

from __future__ import annotations

import json
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
STAGED = HERE / "staged"
MAP_SUFFIXES = {".py", ".csv", ".json"}
LOCAL_IMPORT = re.compile(
    r"^\s*(?:from\s+((?:core|pharma_sdl)(?:\.\w+)*)\s+import\s+([^\n#]+)"
    r"|import\s+((?:core|pharma_sdl)(?:\.\w+)*))",
    re.MULTILINE,
)


def _ignore(_dir: str, names: list[str]) -> list[str]:
    return [n for n in names if n == "__pycache__" or n.endswith(".pyc")]


def stage() -> None:
    if STAGED.exists():
        shutil.rmtree(STAGED)
    STAGED.mkdir()
    shutil.copy2(REPO / "app.py", STAGED / "app.py")
    for pkg in ("core", "pharma_sdl"):
        shutil.copytree(REPO / pkg, STAGED / pkg, ignore=_ignore)
    (STAGED / "data").mkdir()
    for csv in sorted((REPO / "data").glob("*.csv")):
        shutil.copy2(csv, STAGED / "data" / csv.name)
    shutil.copy2(
        REPO / "data" / "tibb-quality.json", STAGED / "data" / "tibb-quality.json"
    )
    audit = STAGED / "docs" / "audit"
    audit.mkdir(parents=True)
    shutil.copy2(
        REPO / "docs" / "audit" / "model-cards-p18-results.json",
        audit / "model-cards-p18-results.json",
    )
    # أيقونات electron-builder (خارج staged — موارد بناء لا ملفات تشغيل)
    (HERE / "static").mkdir(exist_ok=True)
    for png in (REPO / "static").glob("*.png"):
        shutil.copy2(png, HERE / "static" / png.name)


def _module_candidates(root: Path, module: str) -> list[Path]:
    parts = module.split(".")
    base = root.joinpath(*parts)
    return [base.with_suffix(".py"), base / "__init__.py"]


def _exists(root: Path, module: str) -> bool:
    return any(p.is_file() for p in _module_candidates(root, module))


def boot_import_gate() -> list[str]:
    """كل استيراد محلي في الشجرة المنسوخة يجب أن يُحل داخل staged."""
    failures: list[str] = []
    for py in sorted(STAGED.rglob("*.py")):
        text = py.read_text(encoding="utf-8")
        rel = py.relative_to(STAGED).as_posix()
        for m in LOCAL_IMPORT.finditer(text):
            module = m.group(1) or m.group(3)
            if not _exists(REPO, module):
                failures.append(f"{rel}: وحدة غير موجودة في المستودع: {module}")
                continue
            if not _exists(STAGED, module):
                failures.append(f"{rel}: استيراد بلا ملف في الحزمة: {module}")
            names = m.group(2)
            pkg_init = REPO.joinpath(*module.split(".")) / "__init__.py"
            if names and pkg_init.is_file():
                for raw in names.split(","):
                    name = raw.strip().strip("()").split(" as ")[0].strip()
                    if not name or name == "*" or not re.fullmatch(r"\w+", name):
                        continue
                    child = f"{module}.{name}"
                    if _exists(REPO, child) and not _exists(STAGED, child):
                        failures.append(f"{rel}: استيراد بلا ملف في الحزمة: {child}")
    return failures


def write_map() -> int:
    entries = {}
    for p in sorted(STAGED.rglob("*")):
        if p.is_file() and p.suffix in MAP_SUFFIXES:
            rel = p.relative_to(STAGED).as_posix()
            entries[rel] = {"url": f"./staged/{rel}"}
    if "app.py" not in entries:
        raise SystemExit("فشل: staged/app.py مفقود — نقطة الدخول غير موجودة")
    (HERE / "files.json").write_text(
        json.dumps(entries, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return len(entries)


def sync_version() -> str:
    m = re.search(
        r'^version\s*=\s*"([^"]+)"',
        (REPO / "pyproject.toml").read_text(encoding="utf-8"),
        re.MULTILINE,
    )
    if not m:
        raise SystemExit("فشل: لا إصدار في pyproject.toml")
    version = m.group(1)
    pkg_path = HERE / "package.json"
    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    if pkg.get("version") != version:
        pkg["version"] = version
        pkg_path.write_text(
            json.dumps(pkg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    return version


def _force_utf8_stdio() -> None:
    """طرفية ويندوز الافتراضية cp1252 لا ترمّز العربية — رسائل هذا
    السكربت عربية والبناء ينهار كاملاً بـUnicodeEncodeError بعد نجاح
    كل المنطق فعلياً (درس أول وسم v0.24.0: بوابة الإقلاع خضراء ثم
    print عربية تُسقط windows). ترميز قياسي واحد عبر المنصات — بلا
    اعتماد على إعداد الطرفية."""
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except (ValueError, OSError):  # تدفقات مخصصة في الاختبارات
                pass


def main() -> int:
    _force_utf8_stdio()
    stage()
    failures = boot_import_gate()
    if failures:
        print("بوابة استيرادات الإقلاع فشلت — الحزمة لن تقلع:")
        for f in failures:
            print("  -", f)
        return 1
    n = write_map()
    version = sync_version()
    print(
        f"staged OK — {n} ملفاً في files.json · "
        f"إصدار الحزمة {version} · البوابة خضراء"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
