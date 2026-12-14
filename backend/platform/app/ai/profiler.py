"""Platform-Side Deterministic Data Profiler.

Computes column-level metadata metrics, uniqueness ratios, candidate keys, and PII flags
strictly on the platform side without sending or exposing raw row-level data.
"""

from __future__ import annotations

import logging
from typing import Any, ClassVar

from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)


class ColumnProfileSummary(BaseModel):
    name: str
    inferred_type: str = "text"
    non_null_count: int = 0
    distinct_count: int = 0
    uniqueness_ratio: float = 0.0
    is_candidate_key: bool = False
    is_datetime: bool = False
    pii_flag: str | None = None


class MetadataProfileSummary(BaseModel):
    table_name: str
    schema_name: str
    total_rows: int
    columns: list[ColumnProfileSummary] = Field(default_factory=list)
    recommended_primary_key: str | None = None
    recommended_cursor: str | None = None
    recommended_disposition: str = "append"
    pii_flags: list[dict[str, str]] = Field(default_factory=list)
    sample_available: bool = False
    reasoning: str = ""


class PlatformDataProfiler:
    """Platform-side statistics engine for metadata-only profiling."""

    PII_DETAILS: ClassVar[dict[str, tuple[str, str]]] = {
        "email": ("high", "Mask or hash customer email"),
        "phone": ("medium", "Mask phone digits"),
        "id_number": ("high", "Strictly protect national ID numbers"),
    }

    @classmethod
    def profile_from_column_stats(
        cls,
        schema_name: str,
        table_name: str,
        total_rows: int,
        column_stats: list[dict[str, Any]],
    ) -> MetadataProfileSummary:
        """Processes column-level aggregate statistics without raw rows."""
        profiles: list[ColumnProfileSummary] = []
        pii_flags: list[dict[str, str]] = []

        pk_candidates: list[str] = []
        datetime_candidates: list[tuple[str, int]] = []

        metric_keywords = (
            "amount",
            "price",
            "stock",
            "qty",
            "quantity",
            "revenue",
            "balance",
            "total",
            "count",
            "score",
            "rate",
            "cost",
        )

        for col in column_stats:
            name = col.get("name", "")
            data_type = col.get("data_type", "text").lower()
            non_null = col.get("non_null_count", 0)
            if "uniqueness_ratio" in col:
                uniqueness = float(col["uniqueness_ratio"])
                distinct = col.get("distinct_count", int(uniqueness * total_rows))
            else:
                distinct = col.get("distinct_count", 0)
                uniqueness = (distinct / total_rows) if total_rows > 0 else 0.0

            name_lower = name.lower()
            is_id_like = any(k in name_lower for k in ("id", "code", "key", "uuid", "pk")) or name_lower.endswith("_id")
            is_metric = any(m in name_lower for m in metric_keywords) and not is_id_like

            # Check datetime
            is_datetime = bool(col.get("is_datetime"))
            if "timestamp" in data_type or "date" in data_type:
                is_datetime = True
            elif any(k in name_lower for k in ("date", "time", "updated", "created", "modified")):
                is_datetime = True

            # Candidate key
            is_candidate = False
            if uniqueness >= 0.999 and not is_metric and not is_datetime:
                is_candidate = True
                pk_candidates.append(name)

            # PII check based only on trusted metadata flags and column names.
            trusted_pii_flag = col.get("pii_flag")
            pii_type = trusted_pii_flag if trusted_pii_flag in cls.PII_DETAILS else None
            if pii_type is None and "email" in name_lower:
                pii_type = "email"
            elif pii_type is None and any(k in name_lower for k in ("phone", "tel", "mobile", "sdt")):
                pii_type = "phone"
            elif pii_type is None and any(k in name_lower for k in ("cccd", "cmnd", "ssn", "tax_id", "national_id")):
                pii_type = "id_number"

            if pii_type:
                severity, suggestion = cls.PII_DETAILS[pii_type]
                pii_flags.append(
                    {
                        "column": name,
                        "pii_type": pii_type,
                        "severity": severity,
                        "suggestion": suggestion,
                    }
                )

            if is_datetime:
                # Rank datetime cursor candidates
                score = 1
                if "updated" in name_lower or "modified" in name_lower:
                    score = 5
                elif "created" in name_lower:
                    score = 3
                elif "date" in name_lower or "time" in name_lower:
                    score = 2
                datetime_candidates.append((name, score))

            profiles.append(
                ColumnProfileSummary(
                    name=name,
                    inferred_type=data_type,
                    non_null_count=non_null,
                    distinct_count=distinct,
                    uniqueness_ratio=round(uniqueness, 4),
                    is_candidate_key=is_candidate,
                    is_datetime=is_datetime,
                    pii_flag=pii_type,
                )
            )

        # Pick best PK
        recommended_pk = None
        if pk_candidates:
            # Sort: prioritize exact 'id' or ending with '_id'
            pk_candidates.sort(key=lambda x: (0 if x.lower() == "id" else 1, len(x)))
            recommended_pk = pk_candidates[0]

        # Pick best cursor
        recommended_cursor = None
        if datetime_candidates:
            datetime_candidates.sort(key=lambda x: x[1], reverse=True)
            recommended_cursor = datetime_candidates[0][0]

        # Disposition
        if recommended_pk:
            recommended_disposition = "merge"
            reasoning = f"Phát hiện khóa chính '{recommended_pk}' có tỷ lệ duy nhất 100%. Khuyến nghị chế độ 'merge' để khử trùng lặp bản ghi."
        else:
            recommended_disposition = "append"
            reasoning = "Không tìm thấy cột định danh duy nhất. Khuyến nghị nạp dạng nhật ký 'append'."

        return MetadataProfileSummary(
            table_name=table_name,
            schema_name=schema_name,
            total_rows=total_rows,
            columns=profiles,
            recommended_primary_key=recommended_pk,
            recommended_cursor=recommended_cursor,
            recommended_disposition=recommended_disposition,
            pii_flags=pii_flags,
            sample_available=False,
            reasoning=reasoning,
        )
