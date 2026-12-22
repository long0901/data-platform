import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { LazyMonaco } from "@/components/LazyMonaco";
import { pgCreateView, describePgError } from "@/lib/pgApi";

export function CreateViewDialog({
  isOpen,
  schema,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  schema: string;
  onClose: () => void;
  onSuccess: (viewName: string) => void;
}) {
  const queryClient = useQueryClient();
  const [viewName, setViewName] = useState("");
  const [sql, setSql] = useState("SELECT 1 AS col;");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewName.trim() || !sql.trim()) return;
    setLoading(true);
    setError("");
    try {
      await pgCreateView(schema, viewName.trim(), sql);
      queryClient.invalidateQueries({ queryKey: ["pg", "tables", schema] });
      setViewName("");
      onSuccess(viewName.trim());
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Create View in schema "${schema}"`} size="lg">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="View Name" required error={error}>
          <Input
            value={viewName}
            onChange={(e) => setViewName(e.target.value.toLowerCase())}
            placeholder="e.g. active_customers_view"
            pattern="^[a-z_][a-z0-9_]*$"
          />
        </FormField>

        <FormField label="SQL Query (SELECT / WITH)" required>
          <div className="overflow-hidden rounded border border-border">
            <LazyMonaco value={sql} onChange={setSql} language="sql" height={220} />
          </div>
        </FormField>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={loading || !viewName.trim()}>
            {loading ? "Creating..." : "Create View"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
