FROM python:3.12-slim

# Produção é o padrão: sem isso a API assumiria desenvolvimento e criaria contas de demonstração.
ENV ENVIRONMENT=production PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt requirements.lock ./
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt -c requirements.lock

COPY app ./app
COPY scripts ./scripts
RUN useradd --system --uid 10001 --no-create-home arenago
USER 10001

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=8s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/v1/health/ready', timeout=7)"]

# Um processo: limite de tentativas, travas e eventos ficam em memória. Mais processos exigem Redis.
# Sem log de acesso: as URLs de OAuth e webhook carregam códigos.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header", "--timeout-graceful-shutdown", "20"]
