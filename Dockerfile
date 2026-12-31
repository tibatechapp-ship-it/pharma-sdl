# Pharma SDL v0.24.0 — صورة واحدة للمنصة: بوابة API + لوحة Streamlit
# (P16: الحاوية تعمل بمستخدم غير root — أي اختراق الحاوية يصطدم بصلاحيات محدودة)
# Python 3.12 مقصود: vina==1.2.7 (أحدث منشور) بلا عجلات فوق cp312 — ADR-0018.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PHARMA_SDL_DATA_DIR=/app/data

WORKDIR /app

# الاعتماديات أولاً — طبقة كاش مستقرة (تفعيل INSTALL_PG=1 يضيف psycopg لخدمة api-pg)
ARG INSTALL_PG=0
COPY requirements.txt ./
RUN pip install -r requirements.txt \
    && if [ "$INSTALL_PG" = "1" ]; then pip install "psycopg[binary]==3.3.11"; fi

# الكود والأصول المُتحقق منها (مستقبلات PDBQT + بيانات العرض)
COPY core/ ./core/
COPY pharma_sdl/ ./pharma_sdl/
COPY data/ ./data/
COPY deploy/ ./deploy/
COPY app.py ./

# مستخدم تشغيل غير root + ملكية مجلد البيانات الدائم (الأحجام المركبة ترثها)
RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /app/data \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

# بوابة الـAPI-First — OpenAPI التفاعلي على /docs
CMD ["uvicorn", "pharma_sdl.api.app:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
