import type { Cidr } from "./ip";
import { parseCidrList } from "./ip";

export interface VisitsConfig {
  enabled: boolean;
  allowedHosts: string[];
  ignoreNetworks: Cidr[];
  invalidIgnoreNetworks: number;
  ipRetentionDays: number;
  visitRetentionDays: number;
  startDelaySeconds: number;
  inactivityMinutes: number;
  startCooldownMinutes: number;
  maxNotificationsPerHour: number;
  maxNewVisitsPerHour: number;
  maxNewVisitsPerNetworkPerHour: number;
  maxEventsPerVisit: number;
  /** Full addresses go to Slack unless this is set; masked ones are /24 (IPv4) or /48 (IPv6). */
  maskIp: boolean;
  timeZone: string;
  slack: { token: string; channel: string } | null;
}

type Env = Record<string, string | undefined>;

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function readVisitsConfig(env: Env = process.env): VisitsConfig {
  const token = env.VISITS_SLACK_BOT_TOKEN;
  const channel = env.VISITS_SLACK_CHANNEL_ID;
  const ignored = list(env.VISITS_IGNORE_NETWORKS);
  const ignoreNetworks = parseCidrList(ignored);
  return {
    enabled: env.VISITS_ENABLED === "true",
    allowedHosts: list(env.VISITS_ALLOWED_HOSTS ?? "adamkliegman.com,www.adamkliegman.com"),
    ignoreNetworks,
    invalidIgnoreNetworks: ignored.length - ignoreNetworks.length,
    ipRetentionDays: positiveNumber(env.VISITS_IP_RETENTION_DAYS, 7),
    visitRetentionDays: positiveNumber(env.VISITS_RETENTION_DAYS, 30),
    startDelaySeconds: positiveNumber(env.VISITS_START_DELAY_SECONDS, 20),
    inactivityMinutes: positiveNumber(env.VISITS_INACTIVITY_MINUTES, 30),
    startCooldownMinutes: positiveNumber(env.VISITS_START_COOLDOWN_MINUTES, 30),
    maxNotificationsPerHour: positiveNumber(env.VISITS_MAX_NOTIFICATIONS_PER_HOUR, 20),
    maxNewVisitsPerHour: positiveNumber(env.VISITS_MAX_NEW_VISITS_PER_HOUR, 300),
    maxNewVisitsPerNetworkPerHour: positiveNumber(env.VISITS_MAX_NEW_VISITS_PER_NETWORK_PER_HOUR, 20),
    maxEventsPerVisit: positiveNumber(env.VISITS_MAX_EVENTS_PER_VISIT, 200),
    maskIp: env.VISITS_MASK_IP === "true",
    timeZone: env.VISITS_TIME_ZONE ?? "America/New_York",
    slack: token && channel ? { token, channel } : null,
  };
}
