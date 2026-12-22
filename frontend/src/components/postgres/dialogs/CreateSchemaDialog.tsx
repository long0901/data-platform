import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { pgCreateSchema, describePgError } from "@/lib/pgApi";

export function CreateSchemaDialog({
  isOpen,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (name: string) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setLoading(true);
    setError("");
    try {
      await pgCreateSchema(name.trim());
      queryClient.invalidateQueries({ queryKey: ["pg", "schemas"] });
      setName("");
      onSuccess(name.trim());
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Create New Schema">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField
          label="Schema Name"
          required
          error={error}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase())}
            placeholder="e.g. analytics_dev"
            pattern="^[a-z_][a-z0-9_]*$"
            title="Start with lowercase or _, only contain a-z, 0-9, _"
          />
        </FormField>
        <p className="text-xs text-text-secondary">
          Naming rules: lowercase letters, numbers, and underscores (regex: ^[a-z_][a-z0-9_]*$).
        </p>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={loading || !name.trim()}>
            {loading ? "Creating..." : "Create Schema"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
