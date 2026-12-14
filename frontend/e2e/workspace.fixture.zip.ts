import JSZip from "jszip";

const fixtureEntries: Record<string, string> = {
  "system.yaml": `kind: system
version: 1
metadata: { name: workspace_e2e }
spec: {}
`,
  "data/example.csv": `id,region,amount
1,vn,100
2,th,200
`,
  "seeds/regions.yaml": `kind: dbt_seed
version: 1
metadata: { name: regions }
spec: { schema_name: dwh, csv_file: seeds/regions.csv }
`,
  "seeds/regions.csv": `code,name
VN,Vietnam
TH,Thailand
`,
  "sources/example_files.yaml": `kind: dlt_source
version: 1
metadata: { name: example_files }
spec:
  source_type: filesystem
  table: example
  dest_table: example
  file_format: csv
  file_glob: example.csv
  primary_key: id
  write_disposition: merge
`,
  "models/staging/stg_example.yaml": `kind: dbt_model
version: 1
metadata: { name: stg_example }
spec:
  layer: staging
  sql: |
    select id, region, amount
    from {{ source('raw', 'example') }}
`,
  "tests/assert_example_positive.sql": `select id
from {{ ref('stg_example') }}
where amount <= 0
`,
  "dag.yaml": `kind: dag
version: 1
metadata: { name: workspace_e2e_daily }
spec:
  dag_id: workspace_e2e_daily
  schedule: '@daily'
  catchup: false
  dlt_sources: [example_files]
`,
};

export async function createWorkspaceFixtureZip(): Promise<Buffer> {
  const archive = new JSZip();
  for (const [path, content] of Object.entries(fixtureEntries)) archive.file(path, content);
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
