.PHONY: quality-bootstrap-tools quality-bootstrap-postgres quality-install-hook quality quality-full quality-report quality-clean-stale gitleaks-history

PHASES ?= context,code-style,type-check,sql-quality,data-quality,api-quality,docker-quality,supply-chain,performance-quality,observability-quality,error-handling,idempotency-quality,security-quality,schema-contract-quality,maintainability-quality,architecture-quality,configuration-quality,compose-config,gitleaks,semgrep,shellcheck,frontend-check,dbt-parse,airflow-import,backend-unit,dataflow-integration,npm-audit,pip-audit

quality-bootstrap-postgres:
	python3 .quality/gate.py bootstrap-postgres

quality-bootstrap-tools:
	python3 -m venv .quality/.venv
	.quality/.venv/bin/python -m pip install --requirement .quality/requirements.txt

quality-install-hook:
	git config core.hooksPath .githooks
	chmod +x .githooks/pre-push

quality-uninstall-hook:
	git config --unset core.hooksPath || true

quality:
	python3 .quality/gate.py run --commit HEAD --working-tree --phases $(PHASES)

quality-full:
	python3 .quality/gate.py run --commit HEAD --working-tree --phases context,code-style,type-check,sql-quality,data-quality,api-quality,compose-config,gitleaks,semgrep,shellcheck,frontend-check,dbt-parse,airflow-import,backend-unit,dataflow-integration,npm-audit,pip-audit

quality-report:
	@if [ -f .quality/artifacts/report.md ]; then \
		cat .quality/artifacts/report.md; \
	else \
		echo "Chưa có báo cáo quality. Hãy chạy 'make quality' trước."; \
	fi

quality-clean-stale:
	python3 -c "import shutil, pathlib; [shutil.rmtree(p) for p in pathlib.Path('.quality/worktrees').glob('*') if p.is_dir()]"

gitleaks-history:
	mkdir -p .quality/artifacts
	docker run --rm \
		-v "$(CURDIR)/.git:$(CURDIR)/.git:ro" \
		-v "$(CURDIR):/candidate:ro" \
		-v "$(CURDIR)/.quality/artifacts:/reports" \
		zricethezav/gitleaks:latest@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f \
		git --config /candidate/.gitleaks.toml --log-opts="--all" --platform gitlab --redact=100 \
		--report-format sarif --report-path=/reports/gitleaks-history.sarif /candidate
