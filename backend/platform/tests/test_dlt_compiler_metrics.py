from app.compiler.dlt_compiler import compile_dlt_source
from app.bundle.schema import SourceSpec

def test_compiled_source_includes_metrics_saver():
    spec = SourceSpec(
        source_type="sql",
        connection="mysql_analytics",
        table="orders",
        dest_table="orders_raw",
        primary_key="id",
        write_disposition="merge",
    )
    code = compile_dlt_source(spec, "test_orders_metrics")
    assert "_save_load_metrics" in code
    assert "last_trace" in code
    assert "raw._dlt_load_metrics" in code
