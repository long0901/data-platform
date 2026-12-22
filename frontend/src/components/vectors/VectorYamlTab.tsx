"use client";

import { useMemo, useState } from "react";
import { FileCode, Copy, Check } from "lucide-react";
import { LazyMonaco } from "@/components/LazyMonaco";
import { VectorProfile } from "@/lib/api";
import { PgVectorRelation } from "@/lib/pgApi";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/overlays/Toast";

export function VectorYamlTab({
  activeRelation,
  matchingProfile,
}: {
  activeRelation: PgVectorRelation | null;
  matchingProfile: VectorProfile | undefined;
}) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  const yamlContent = useMemo(() => {
    if (matchingProfile) {
      const spec = matchingProfile.spec;
      const meta = (matchingProfile as any).metadata || {};
      const contentColsYaml = (spec.content_columns || []).map((c) => `    - "${c}"`).join("\n") || `    - "*"`;
      const resultColsYaml = (spec.result_columns || spec.content_columns || []).map((c) => `    - "${c}"`).join("\n") || `    - "*"`;
      const desc = meta.description || `Semantic vector search profile for ${spec.relation}`;
      const vectorType = spec.vector_type || "vector";
      const indexOpts = spec.index?.options || { m: 16, ef_construction: 64 };
      const mVal = (indexOpts as any).m ?? 16;
      const efVal = (indexOpts as any).ef_construction ?? 64;

      return `# Declarative Vector Profile
# Stored in workspace/vectors/${matchingProfile.name}.yaml
kind: vector_profile
version: 1
metadata:
  name: ${matchingProfile.name}
  description: "${desc}"
spec:
  mode: ${spec.mode || "inline"}
  relation: ${spec.relation}
  primary_key: ${spec.primary_key || "id"}
  embedding_column: ${spec.embedding_column || "embedding"}
  vector_type: ${vectorType}
  content_columns:
${contentColsYaml}
  result_columns:
${resultColsYaml}
  provider: ${spec.provider || "openai_compatible"}
  embedding_model: ${spec.embedding_model || "text-embedding-3-small"}
  dimensions: ${spec.dimensions || 1536}
  distance_metric: ${spec.distance_metric || "cosine"}
  index:
    method: ${spec.index?.method || "hnsw"}
    options:
      m: ${mVal}
      ef_construction: ${efVal}
  sync:
    strategy: ${spec.sync?.strategy || "incremental"}
    content_hash_column: ${spec.sync?.content_hash_column || "embedding_content_hash"}
    batch_size: ${spec.sync?.batch_size || 100}
  access:
    rls_mode: ${spec.access?.rls_mode || "inherit_relation"}
`;
    }

    const relSchema = activeRelation?.relation_schema || "raw";
    const relTable = activeRelation?.relation_name || "table";
    const embCol = activeRelation?.embedding_column || "embedding";
    const dims = activeRelation?.dimensions || 1536;

    return `# Declarative Vector Profile Template\n# Save as workspace/vectors/${relSchema}_${relTable}.yaml\nkind: vector_profile\nversion: 1\nmetadata:\n  name: ${relSchema}_${relTable}\n  description: Semantic vector profile for ${relSchema}.${relTable}\nspec:\n  mode: inline\n  relation: ${relSchema}.${relTable}\n  primary_key: ${activeRelation?.id_column || "id"}\n  embedding_column: ${embCol}\n  vector_type: vector\n  content_columns:\n    - "*"\n  result_columns:\n    - "*"\n  provider: openai_compatible\n  embedding_model: text-embedding-3-small\n  dimensions: ${dims}\n  distance_metric: cosine\n  index:\n    method: hnsw\n    options:\n      m: 16\n      ef_construction: 64\n  sync:\n    strategy: incremental\n    content_hash_column: embedding_content_hash\n    batch_size: 100\n  access:\n    rls_mode: inherit_relation\n`;
  }, [matchingProfile, activeRelation]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(yamlContent);
      setCopied(true);
      showToast("Copied YAML specification to clipboard", "success");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Failed to copy to clipboard", "error");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileCode className="h-4 w-4 text-text-secondary" />
          <h3 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
            Declarative Vector Profile YAML
          </h3>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={handleCopy}
          className="h-8 gap-1.5 text-xs font-mono"
        >
          {copied ? <Check size={12} className="text-success" /> : <Copy size={12} />}
          <span>{copied ? "Copied" : "Copy YAML"}</span>
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-2xs">
        <div className="h-preview-md">
          <LazyMonaco
            value={yamlContent}
            language="yaml"
            height="100%"
          />
        </div>
      </div>
    </div>
  );
}
