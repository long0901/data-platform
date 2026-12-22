"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Database, Link2, Loader2, Lock, Plug, XCircle } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/overlays/Toast";
import {
  apiCreateConnection,
  apiTestConnection,
  apiUpdateConnection,
  type ConnectionItem,
  type ConnectionTestResult,
} from "@/lib/api";

type DbType = "postgres" | "mysql" | "mssql";

const DB_TYPES: Array<{ value: DbType; label: string; defaultPort: number }> = [
  { value: "postgres", label: "PostgreSQL", defaultPort: 5432 },
  { value: "mysql", label: "MySQL / MariaDB", defaultPort: 3306 },
  { value: "mssql", label: "SQL Server (MSSQL)", defaultPort: 1433 },
];

const CONN_NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/;

interface ParsedConnectionUri {
  dbType: DbType;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  ssl: boolean;
}

const CLOUD_SSL_HOSTS = [".tidbcloud.com", ".neon.tech", ".supabase.co", ".psdb.cloud", ".planetscale.com"];

function parseConnectionString(raw: string): ParsedConnectionUri | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(.*)$/.exec(trimmed);
  if (!schemeMatch) return null;

  const scheme = schemeMatch[1].toLowerCase();
  let dbType: DbType | null = null;
  let defaultPort = 5432;
  if (scheme === "postgres" || scheme === "postgresql" || scheme.startsWith("postgresql+")) {
    dbType = "postgres";
    defaultPort = 5432;
  } else if (scheme === "mysql" || scheme === "mariadb" || scheme.startsWith("mysql+")) {
    dbType = "mysql";
    defaultPort = 3306;
  } else if (scheme === "mssql" || scheme === "sqlserver" || scheme.startsWith("mssql+")) {
    dbType = "mssql";
    defaultPort = 1433;
  }
  if (!dbType) return null;

  try {
    // Normalize custom scheme to http:// so standard URL parser handles userinfo/host/port/path cleanly
    const parsed = new URL(`http://${schemeMatch[2]}`);
    const host = parsed.hostname;
    if (!host) return null;
    const port = parsed.port ? Number(parsed.port) : defaultPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
    const username = decodeURIComponent(parsed.username || "");
    const password = decodeURIComponent(parsed.password || "");
    const sslMode = (parsed.searchParams.get("sslmode") || parsed.searchParams.get("ssl-mode") || "").toLowerCase();
    const sslParam = (parsed.searchParams.get("ssl") || "").toLowerCase();
    const hasSslCa = parsed.searchParams.has("ssl_ca") || parsed.searchParams.has("sslca");
    const isCloudSslHost = CLOUD_SSL_HOSTS.some((suffix) => host.toLowerCase().endsWith(suffix));
    const ssl =
      sslParam === "true" ||
      sslParam === "1" ||
      ["require", "required", "verify-ca", "verify-full", "verify_ca", "verify_identity"].includes(sslMode) ||
      hasSslCa ||
      isCloudSslHost;
    return { dbType, host, port, database, username, password, ssl };
  } catch {
    return null;
  }
}

interface ConnectionFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialData?: ConnectionItem | null;
  existingNames?: string[];
}

export function ConnectionFormDialog(props: ConnectionFormDialogProps) {
  if (!props.isOpen) return null;
  const key = props.initialData ? `edit_${props.initialData.name}` : "new_conn";
  return <ConnectionFormDialogContent key={key} {...props} />;
}

function ConnectionFormDialogContent({
  isOpen,
  onClose,
  onSuccess,
  initialData,
  existingNames = [],
}: ConnectionFormDialogProps) {
  const { showToast } = useToast();
  const isEdit = Boolean(initialData);

  const initialDbType: DbType =
    initialData?.db_type === "mysql" || initialData?.db_type === "mssql"
      ? initialData.db_type
      : "postgres";

  const [name, setName] = useState(initialData?.name ?? "");
  const [dbType, setDbType] = useState<DbType>(initialDbType);
  const [host, setHost] = useState(initialData?.host ?? "");
  const [port, setPort] = useState<string>(
    String(initialData?.port || DB_TYPES.find((t) => t.value === initialDbType)?.defaultPort || 5432),
  );
  const [database, setDatabase] = useState(initialData?.database ?? "");
  const [username, setUsername] = useState(initialData?.username ?? "");
  const [password, setPassword] = useState("");
  const [ssl, setSsl] = useState<boolean>(Boolean(initialData?.ssl));
  const [connString, setConnString] = useState("");
  const [connStringStatus, setConnStringStatus] = useState<"idle" | "parsed" | "invalid">("idle");
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  const handleConnStringChange = (value: string) => {
    setConnString(value);
    setTestResult(null);
    if (!value.trim()) {
      setConnStringStatus("idle");
      return;
    }
    const parsed = parseConnectionString(value);
    if (!parsed) {
      setConnStringStatus("invalid");
      return;
    }
    setConnStringStatus("parsed");
    setDbType(parsed.dbType);
    setHost(parsed.host);
    setPort(String(parsed.port));
    setSsl(parsed.ssl);
    if (parsed.database) setDatabase(parsed.database);
    if (parsed.username) setUsername(parsed.username);
    if (parsed.password) setPassword(parsed.password);
    if (!isEdit && !name.trim() && parsed.database) {
      const suggested = `${parsed.dbType}_${parsed.database}`
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 63);
      if (CONN_NAME_RE.test(suggested)) {
        setName(suggested);
      }
    }
  };

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [saving, setSaving] = useState(false);

  const handleDbTypeChange = (nextType: DbType) => {
    const prevDefault = DB_TYPES.find((t) => t.value === dbType)?.defaultPort;
    const nextDefault = DB_TYPES.find((t) => t.value === nextType)?.defaultPort ?? 5432;
    setDbType(nextType);
    if (!port.trim() || Number(port) === prevDefault) {
      setPort(String(nextDefault));
    }
    setTestResult(null);
  };

  const validation = useMemo(() => {
    const cleanName = name.trim().toLowerCase();
    const portNum = Number(port);
    let nameError: string | undefined;
    let hostError: string | undefined;
    let portError: string | undefined;
    let databaseError: string | undefined;
    let usernameError: string | undefined;
    let passwordError: string | undefined;

    if (!cleanName) {
      nameError = "Connection name is required.";
    } else if (!isEdit && !CONN_NAME_RE.test(cleanName)) {
      nameError = "Must be lowercase snake_case (a-z, 0-9, _), starting with a letter or '_'.";
    } else if (!isEdit && existingNames.some((n) => n.toLowerCase() === cleanName)) {
      nameError = `Connection '${cleanName}' already exists.`;
    }

    if (!host.trim()) hostError = "Host is required.";
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      portError = "Port must be an integer between 1 and 65535.";
    }
    if (!database.trim()) databaseError = "Database name is required.";
    if (!username.trim()) usernameError = "Username is required.";
    if (!isEdit && !password) passwordError = "Password is required.";

    const firstError =
      nameError ?? hostError ?? portError ?? databaseError ?? usernameError ?? passwordError ?? null;

    return {
      nameError,
      hostError,
      portError,
      databaseError,
      usernameError,
      passwordError,
      hasErrors: firstError !== null,
      firstError,
    };
  }, [name, host, port, database, username, password, isEdit, existingNames]);

  const handleTest = async () => {
    setAttemptedSubmit(true);
    if (validation.hostError || validation.portError || validation.databaseError || validation.usernameError || (!isEdit && !password)) {
      showToast(validation.firstError ?? "Please fill all connection fields before testing.", "error");
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiTestConnection({
        db_type: dbType,
        host: host.trim(),
        port: Number(port),
        database: database.trim(),
        username: username.trim(),
        password: password || undefined,
        ssl,
        existing_name: isEdit ? initialData?.name : undefined,
      });
      setTestResult(res);
      if (res.ok) {
        showToast(res.message, "success");
      } else {
        showToast(res.message, "error");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResult({ ok: false, latency_ms: 0, message: msg });
      showToast(msg, "error");
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    if (validation.hasErrors) {
      showToast(validation.firstError ?? "Please fix validation errors.", "error");
      return;
    }
    setSaving(true);
    try {
      if (isEdit && initialData) {
        await apiUpdateConnection(initialData.name, {
          db_type: dbType,
          host: host.trim(),
          port: Number(port),
          database: database.trim(),
          username: username.trim(),
          password: password || undefined,
          ssl,
        });
        showToast(`Connection '${initialData.name}' updated successfully.`, "success");
      } else {
        await apiCreateConnection({
          name: name.trim().toLowerCase(),
          db_type: dbType,
          host: host.trim(),
          port: Number(port),
          database: database.trim(),
          username: username.trim(),
          password,
          ssl,
        });
        showToast(`Connection '${name.trim().toLowerCase()}' created successfully.`, "success");
      }
      onSuccess();
      onClose();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? `Edit Connection: ${initialData?.name}` : "Add Database Connection"}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-lg border border-border bg-surface-light p-3 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
            <Link2 className="size-3.5 text-primary" aria-hidden="true" />
            <span>Connection string (optional)</span>
          </div>
          <Input
            type="text"
            value={connString}
            onChange={(e) => handleConnStringChange(e.target.value)}
            placeholder="postgresql://user:password@host:5432/database"
            className="font-mono text-xs"
          />
          {connStringStatus === "parsed" ? (
            <p className="text-2xs text-success">
              Parsed connection string and pre-filled the fields below.
            </p>
          ) : connStringStatus === "invalid" ? (
            <p className="text-2xs text-danger">
              Unsupported or invalid URI. Supported schemes: postgresql://, mysql://, mssql://.
            </p>
          ) : (
            <p className="text-2xs text-text-secondary">
              Paste a connection string (PostgreSQL, MySQL, MSSQL) to auto-fill the fields below.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label="Connection Name"
            required
            error={name.trim() || attemptedSubmit ? validation.nameError : undefined}
          >
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. erp_postgres"
              disabled={isEdit}
              className="font-mono text-xs"
            />
          </FormField>

          <FormField label="Database Type" required>
            <select
              value={dbType}
              onChange={(e) => handleDbTypeChange(e.target.value as DbType)}
              className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-text-primary"
            >
              {DB_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <FormField
              label="Host"
              required
              error={host.trim() || attemptedSubmit ? validation.hostError : undefined}
            >
              <Input
                value={host}
                onChange={(e) => {
                  const nextHost = e.target.value;
                  setHost(nextHost);
                  if (CLOUD_SSL_HOSTS.some((suffix) => nextHost.trim().toLowerCase().endsWith(suffix))) {
                    setSsl(true);
                  }
                  setTestResult(null);
                }}
                placeholder="e.g. 10.0.0.15 or db.company.internal"
                className="font-mono text-xs"
              />
            </FormField>
          </div>
          <FormField
            label="Port"
            required
            error={port.trim() || attemptedSubmit ? validation.portError : undefined}
          >
            <Input
              value={port}
              onChange={(e) => {
                setPort(e.target.value);
                setTestResult(null);
              }}
              placeholder="5432"
              className="font-mono text-xs"
            />
          </FormField>
        </div>

        <FormField
          label="Database Name"
          required
          error={database.trim() || attemptedSubmit ? validation.databaseError : undefined}
        >
          <Input
            value={database}
            onChange={(e) => {
              setDatabase(e.target.value);
              setTestResult(null);
            }}
            placeholder="e.g. sales_prod"
            className="font-mono text-xs"
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label="Username"
            required
            error={username.trim() || attemptedSubmit ? validation.usernameError : undefined}
          >
            <Input
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setTestResult(null);
              }}
              placeholder="e.g. readonly_etl"
              className="font-mono text-xs"
            />
          </FormField>

          <FormField
            label="Password"
            required={!isEdit}
            error={attemptedSubmit ? validation.passwordError : undefined}
          >
            <Input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setTestResult(null);
              }}
              placeholder={isEdit ? "Leave blank to keep existing" : "Enter password"}
              className="font-mono text-xs"
            />
          </FormField>
        </div>

        <label className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-text-primary cursor-pointer select-none">
          <input
            type="checkbox"
            checked={ssl}
            onChange={(e) => {
              setSsl(e.target.checked);
              setTestResult(null);
            }}
            className="rounded border-border text-primary focus:ring-primary size-4"
          />
          <Lock className="size-3.5 text-primary shrink-0" aria-hidden="true" />
          <div className="flex flex-col">
            <span className="font-medium">Use secure connection (SSL / TLS)</span>
            <span className="text-2xs text-text-secondary">
              Required for Cloud DBs (TiDB Cloud, Neon, Supabase, AWS RDS, Azure).
            </span>
          </div>
        </label>

        {testResult && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
              testResult.ok
                ? "border-success/40 bg-success/10 text-success"
                : "border-danger/40 bg-danger/10 text-danger"
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : (
              <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            )}
            <span className="break-words">{testResult.message}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <Button
            type="button"
            variant="secondary"
            onClick={handleTest}
            disabled={testing || saving}
            className="gap-1.5"
          >
            {testing ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Plug className="size-3.5" aria-hidden="true" />
            )}
            <span>{testing ? "Testing..." : "Test Connection"}</span>
          </Button>

          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving || validation.hasErrors} className="gap-1.5">
              <Database className="size-3.5" aria-hidden="true" />
              <span>{saving ? "Saving..." : isEdit ? "Update Connection" : "Save Connection"}</span>
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
