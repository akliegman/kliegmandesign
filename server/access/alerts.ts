import { escapeSlack } from "../visits/notify";

export type AlertKind = "probe" | "blocked" | "origin" | "visit-limit" | "event-limit";

const PROBE = new RegExp(
  [
    "^/\\.(?!well-known/)",
    "/\\.(env|git|aws|ssh|kube|docker|npmrc|netrc|htpasswd|htaccess|DS_Store)",
    "\\.(php|aspx?|jsp|cgi|sql|bak|old|swp|save)(\\b|$)",
    "wp-(admin|login|content|includes|config|json)",
    "^/(xmlrpc|phpmyadmin|adminer|cgi-bin|vendor/phpunit|_ignition|_profiler|actuator|server-status|debug|console|boaform)\\b",
    "\\.\\./|%2e%2e|/etc/passwd|win\\.ini",
  ].join("|"),
  "i",
);

export function isProbe(method: string, path: string): boolean {
  if (PROBE.test(path)) return true;
  return method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && !path.startsWith("/api/visits/");
}

export interface AlertThresholds {
  probesPerAddress: number;
  totalProbes: number;
  refused: number;
}

export const DEFAULT_THRESHOLDS: AlertThresholds = { probesPerAddress: 10, totalProbes: 50, refused: 25 };

/**
 * Counts suspicious requests in memory and posts one Slack summary per window when something
 * crosses a threshold. Quiet windows post nothing.
 */
export function createAlerts(post: (text: string) => Promise<unknown>, thresholds = DEFAULT_THRESHOLDS) {
  let counts = new Map<AlertKind, number>();
  let probes = new Map<string, { count: number; paths: Set<string> }>();

  const note = (kind: AlertKind, address?: string, path?: string) => {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (kind !== "probe" || !address) return;
    const entry = probes.get(address) ?? { count: 0, paths: new Set<string>() };
    entry.count += 1;
    if (path && entry.paths.size < 4) entry.paths.add(path.replace(/`/g, "").slice(0, 60));
    if (probes.size < 1000 || probes.has(address)) probes.set(address, entry);
  };

  const summary = (windowMinutes: number): string | null => {
    const total = counts.get("probe") ?? 0;
    const refused = (counts.get("blocked") ?? 0) + (counts.get("origin") ?? 0);
    const limits = (["visit-limit", "event-limit"] as const).filter((kind) => counts.has(kind));
    const heavy = [...probes].filter(([, entry]) => entry.count >= thresholds.probesPerAddress).sort((a, b) => b[1].count - a[1].count);
    if (!heavy.length && total < thresholds.totalProbes && refused < thresholds.refused && !limits.length) return null;

    const lines = [`*Possible risky activity* (last ${windowMinutes} min)`];
    if (total) lines.push(`Probe requests: ${total} from ${probes.size} address${probes.size === 1 ? "" : "es"}`);
    for (const [address, entry] of heavy.slice(0, 5)) {
      lines.push(`• \`${address}\`: ${entry.count} (${[...entry.paths].map((path) => `\`${path}\``).join(", ")})`);
    }
    if (counts.get("blocked")) lines.push(`Refused, blocklisted address: ${counts.get("blocked")}`);
    if (counts.get("origin")) lines.push(`Refused, missing origin secret: ${counts.get("origin")}`);
    if (limits.length) lines.push(`Analytics limits reached: ${limits.join(", ")}`);
    return lines.map(escapeSlack).join("\n");
  };

  return {
    note,
    /** Posts the window's summary if it's notable, then starts a new window. */
    async flush(windowMinutes: number) {
      const text = summary(windowMinutes);
      counts = new Map();
      probes = new Map();
      if (text) await post(text);
      return text;
    },
  };
}

export type Alerts = ReturnType<typeof createAlerts>;
