// Pure helpers for Pipeline YAML serialization, schedule badges, and cron evaluation.

export function formatSpecAsYaml(name: string, spec: Record<string, unknown>): string {
  const lines: string[] = [];
  if (spec.schedule) lines.push(`schedule: "${spec.schedule}"`);
  if (spec.start_date) lines.push(`start_date: "${spec.start_date}"`);
  if (spec.catchup !== undefined) lines.push(`catchup: ${spec.catchup}`);
  if (spec.sla_seconds) lines.push(`sla_seconds: ${spec.sla_seconds}`);
  if (spec.notify_command) lines.push(`notify_command: "${spec.notify_command}"`);
  if (spec.no_dbt !== undefined) lines.push(`no_dbt: ${spec.no_dbt}`);
  const sel = spec.dbt_selector || spec.downstream_selector;
  if (sel) lines.push(`dbt_selector: "${sel}"`);
  const sources = spec.dlt_sources || spec.sources;
  if (Array.isArray(sources) && sources.length > 0) {
    lines.push(`dlt_sources:`);
    sources.forEach((s) => lines.push(`  - ${s}`));
  }
  const refreshTargets = spec.refresh_targets;
  if (Array.isArray(refreshTargets) && refreshTargets.length > 0) {
    lines.push(`refresh_targets:`);
    refreshTargets.forEach((target) => lines.push(`  - ${target}`));
  }
  Object.keys(spec).forEach((k) => {
    if (!["schedule", "start_date", "catchup", "sla_seconds", "notify_command", "notify", "no_dbt", "dbt_selector", "downstream_selector", "dlt_sources", "sources", "refresh_targets", "name", "dag_id"].includes(k)) {
      lines.push(`${k}: ${JSON.stringify(spec[k])}`);
    }
  });
  return lines.join("\n");
}

export function parseYamlOrJsonSpec(text: string): Record<string, unknown> {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    const lines = text.split("\n");
    let currentArrayKey: string | null = null;
    let inSpecBlock = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      if (trimmed === "spec:") {
        inSpecBlock = true;
        currentArrayKey = null;
        continue;
      }

      if (trimmed.startsWith("- ") && currentArrayKey) {
        if (!Array.isArray(parsed[currentArrayKey])) parsed[currentArrayKey] = [];
        (parsed[currentArrayKey] as string[]).push(trimmed.slice(2).trim().replace(/^['"]|['"]$/g, ""));
        continue;
      }

      const colonIdx = trimmed.indexOf(":");
      if (colonIdx > 0) {
        const key = trimmed.slice(0, colonIdx).trim();
        const rawVal = trimmed.slice(colonIdx + 1).trim();
        if (!inSpecBlock && (key === "apiVersion" || key === "kind" || key === "metadata" || key === "version" || key === "name")) {
          continue;
        }

        if (!rawVal) {
          currentArrayKey = key;
          parsed[key] = [];
        } else {
          currentArrayKey = null;
          let val: unknown = rawVal.replace(/^['"]|['"]$/g, "");
          if (val === "true") val = true;
          else if (val === "false") val = false;
          else if (!isNaN(Number(val)) && val !== "") val = Number(val);
          parsed[key] = val;
        }
      }
    }
  }

  if (parsed.spec && typeof parsed.spec === "object" && !Array.isArray(parsed.spec)) {
    parsed = parsed.spec as Record<string, unknown>;
  }

  delete parsed.name;
  delete parsed.kind;
  delete parsed.apiVersion;
  delete parsed.metadata;
  delete parsed.version;
  return parsed;
}

export function formatScheduleBadge(schedule: string): string {
  const s = schedule.trim();
  if (!s || s === "None" || s === "Manual") return "manual";
  if (s === "@daily" || s === "0 0 * * *") return "daily";
  if (s === "@hourly" || s === "0 * * * *") return "hourly";
  if (s === "@weekly") return "weekly";
  if (s === "@monthly") return "monthly";
  if (s.startsWith("*/") && s.endsWith("* * * *")) {
    const mins = s.split(" ")[0].replace("*/", "");
    return `${mins}m`;
  }
  if (s.startsWith("0 */") && s.endsWith("* * *")) {
    const hrs = s.split(" ")[1].replace("*/", "");
    return `${hrs}h`;
  }
  const parts = s.split(/\s+/);
  if (parts.length === 5) {
    const [min, hour, dom, mon, dow] = parts;
    if (dom === "*" && mon === "*" && dow === "*") {
      return `${hour.padStart(2, "0")}:${min.padStart(2, "0")}`;
    }
  }
  return s.length <= 8 ? s : "cron";
}


export function describeCronInEnglish(cron: string): string {
  const c = cron.trim();
  if (!c || c === "None") return "Manual execution only (no automated triggers)";
  if (c === "@hourly" || c === "0 * * * *") return "Runs at minute 0 of every hour";
  if (c === "@daily" || c === "0 0 * * *") return "Runs daily at 00:00 UTC";
  if (c === "@weekly" || c === "0 0 * * 0") return "Runs every Sunday at 00:00 UTC";
  if (c === "@monthly" || c === "0 0 1 * *") return "Runs on the 1st of every month at 00:00 UTC";
  if (c.startsWith("*/") && c.endsWith("* * * *")) {
    const mins = c.split(" ")[0].replace("*/", "");
    return `Runs every ${mins} minutes`;
  }
  if (c.startsWith("0 */") && c.endsWith("* * *")) {
    const hours = c.split(" ")[1].replace("*/", "");
    return `Runs every ${hours} hours`;
  }
  const parts = c.split(/\s+/);
  if (parts.length === 5) {
    const [min, hour, dom, mon, dow] = parts;
    if (dom === "*" && mon === "*" && dow === "*") {
      const padMin = min.padStart(2, "0");
      if (hour.includes(",")) {
        const formattedHours = hour
          .split(",")
          .map((h) => `${h.trim().padStart(2, "0")}:${padMin}`)
          .join(", ");
        return `Runs daily at ${formattedHours} UTC`;
      }
      const padHour = hour.padStart(2, "0");
      return `Runs daily at ${padHour}:${padMin} UTC`;
    }
    if (dom === "*" && mon === "*" && (dow === "1-5" || dow === "MON-FRI")) {
      const padMin = min.padStart(2, "0");
      const padHour = hour.padStart(2, "0");
      return `Runs at ${padHour}:${padMin} UTC, Monday through Friday`;
    }
    if (dom === "*" && mon === "*" && (dow === "0,6" || dow === "6,0" || dow === "SAT,SUN")) {
      const padMin = min.padStart(2, "0");
      const padHour = hour.padStart(2, "0");
      return `Runs at ${padHour}:${padMin} UTC on weekends`;
    }
  }
  return "Custom timetable expression evaluated by Airflow Scheduler";
}

export function parseCronField(field: string, min: number, max: number): number[] {
  const values = new Set<number>();
  const parts = field.split(",");
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed === "*") {
      for (let i = min; i <= max; i++) values.add(i);
    } else if (trimmed.startsWith("*/")) {
      const step = parseInt(trimmed.slice(2), 10);
      if (!isNaN(step) && step > 0) {
        for (let i = min; i <= max; i += step) values.add(i);
      }
    } else if (trimmed.includes("-")) {
      const [startStr, endStr] = trimmed.split("-");
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (!isNaN(start) && !isNaN(end)) {
        for (let i = start; i <= end && i <= max; i++) values.add(i);
      }
    } else {
      const num = parseInt(trimmed, 10);
      if (!isNaN(num)) {
        if (max === 6 && num === 7) values.add(0);
        else if (num >= min && num <= max) values.add(num);
      }
    }
  }
  return Array.from(values).sort((a, b) => a - b);
}

export function getNextCronRuns(cronExpr: string, count = 4): Date[] {
  let expr = cronExpr.trim();
  if (!expr || expr === "None") return [];

  if (expr === "@hourly") expr = "0 * * * *";
  else if (expr === "@daily") expr = "0 0 * * *";
  else if (expr === "@weekly") expr = "0 0 * * 0";
  else if (expr === "@monthly") expr = "0 0 1 * *";
  else if (expr === "@yearly" || expr === "@annually") expr = "0 0 1 1 *";

  const fields = expr.split(/\s+/);
  if (fields.length !== 5) return [];

  const validMins = parseCronField(fields[0], 0, 59);
  const validHours = parseCronField(fields[1], 0, 23);
  const validDoms = parseCronField(fields[2], 1, 31);
  const validMonths = parseCronField(fields[3], 1, 12);
  const validDows = parseCronField(fields[4], 0, 6);

  if (!validMins.length || !validHours.length || !validDoms.length || !validMonths.length || !validDows.length) {
    return [];
  }

  const domRestricted = fields[2] !== "*";
  const dowRestricted = fields[4] !== "*";

  const results: Date[] = [];
  const current = new Date();
  current.setUTCSeconds(0, 0);
  current.setUTCMinutes(current.getUTCMinutes() + 1);

  let iterations = 0;
  const maxIterations = 20000;

  while (results.length < count && iterations < maxIterations) {
    iterations++;

    const m = current.getUTCMonth() + 1;
    if (!validMonths.includes(m)) {
      current.setUTCMonth(current.getUTCMonth() + 1, 1);
      current.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const dom = current.getUTCDate();
    const dow = current.getUTCDay();

    let dayMatch = false;
    if (domRestricted && dowRestricted) {
      dayMatch = validDoms.includes(dom) || validDows.includes(dow);
    } else if (domRestricted) {
      dayMatch = validDoms.includes(dom);
    } else if (dowRestricted) {
      dayMatch = validDows.includes(dow);
    } else {
      dayMatch = true;
    }

    if (!dayMatch) {
      current.setUTCDate(current.getUTCDate() + 1);
      current.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const h = current.getUTCHours();
    if (!validHours.includes(h)) {
      const nextHour = validHours.find((hour) => hour > h);
      if (nextHour !== undefined) {
        current.setUTCHours(nextHour, 0, 0, 0);
      } else {
        current.setUTCDate(current.getUTCDate() + 1);
        current.setUTCHours(0, 0, 0, 0);
      }
      continue;
    }

    const min = current.getUTCMinutes();
    if (!validMins.includes(min)) {
      const nextMin = validMins.find((minute) => minute > min);
      if (nextMin !== undefined) {
        current.setUTCMinutes(nextMin, 0, 0);
      } else {
        current.setUTCHours(current.getUTCHours() + 1, 0, 0, 0);
      }
      continue;
    }

    results.push(new Date(current));
    current.setUTCMinutes(current.getUTCMinutes() + 1);
  }

  return results;
}

export const QUICK_CUSTOM_TEMPLATES = [
  { label: "Every 5m", cron: "*/5 * * * *", desc: "Every 5 minutes" },
  { label: "Every 15m", cron: "*/15 * * * *", desc: "Every 15 minutes" },
  { label: "Every 30m", cron: "*/30 * * * *", desc: "Every 30 minutes" },
  { label: "Every 2h", cron: "0 */2 * * *", desc: "Every 2 hours at minute 0" },
  { label: "Every 6h", cron: "0 */6 * * *", desc: "Every 6 hours" },
  { label: "Every 12h", cron: "0 */12 * * *", desc: "Every 12 hours" },
  { label: "Weekdays 09:00 UTC", cron: "0 9 * * 1-5", desc: "Mon-Fri at 09:00 UTC" },
  { label: "Weekends 00:00 UTC", cron: "0 0 * * 6,0", desc: "Sat & Sun midnight" },
];

