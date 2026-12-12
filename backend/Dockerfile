FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml ./
COPY app ./app
RUN pip install --no-cache-dir .
COPY alembic.ini docker-entrypoint.sh ./
COPY alembic ./alembic
RUN sed -i 's/\r$//' /app/docker-entrypoint.sh \
    && chmod +x /app/docker-entrypoint.sh \
    && useradd --system --uid 10001 stockapp \
    && mkdir -p /app/data/movement-photos \
    && chown -R stockapp:stockapp /app
USER stockapp
EXPOSE 8000
CMD ["/app/docker-entrypoint.sh"]

