# syntax=docker/dockerfile:1
FROM apache/airflow:3.3.1-python3.13 AS control

USER root
RUN mkdir -p /opt/dlt /opt/dbt \
    && chown 50000:0 /opt/dlt /opt/dbt
USER airflow

COPY --chown=50000:0 backend/airflow/dags/ /opt/airflow/dags/

FROM control AS worker

USER root
RUN apt-get \
        -o Dir::Etc::sourcelist="sources.list.d/debian.sources" \
        -o Dir::Etc::sourceparts="-" \
        update \
    && apt-get \
        -o Dir::Etc::sourcelist="sources.list.d/debian.sources" \
        -o Dir::Etc::sourceparts="-" \
        install -y --no-install-recommends \
        unixodbc \
        unixodbc-dev \
    && rm -rf /var/lib/apt/lists/*
USER airflow

# Tách dependency thành layer riêng: đổi pipeline/model không chạy lại pip install.
COPY --chown=50000:0 backend/dlt/requirements.txt /tmp/dlt-requirements.txt
COPY --chown=50000:0 backend/dbt/requirements.txt /tmp/dbt-requirements.txt
RUN python -m pip install --no-cache-dir \
        -r /tmp/dlt-requirements.txt \
        -r /tmp/dbt-requirements.txt \
    && dbt --version \
    && python -c "import importlib.metadata as m; print('dlt', m.version('dlt'))"

COPY --chown=50000:0 backend/dlt/ /opt/dlt/
COPY --chown=50000:0 backend/dbt/ /opt/dbt/
COPY --chown=50000:0 backend/dbt/profiles.yml.example /opt/dbt/profiles.yml
