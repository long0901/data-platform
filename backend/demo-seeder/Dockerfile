FROM python:3.13.15-slim-bookworm
WORKDIR /app
RUN addgroup --system --gid 10001 demo \
    && adduser --system --uid 10001 --ingroup demo demo \
    && chown -R demo:demo /app
COPY backend/demo-seeder/seed_demo.py .
USER demo
ENTRYPOINT ["python", "seed_demo.py"]
