import type { ParsedIp } from "../visits/ip";
import { parseIp } from "../visits/ip";

export interface BlockEntry {
  id: string;
  ip: ParsedIp;
  expires: Date;
}

export interface Blocklist {
  entries: BlockEntry[];
  problems: string[];
}

export const MAX_BLOCK_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;
const ID = /^[A-Za-z0-9._-]{1,40}$/;

function exactAddress(text: string): ParsedIp | null {
  const [address = "", prefix, extra] = text.split("/");
  if (extra !== undefined) return null;
  const ip = parseIp(address);
  if (!ip) return null;
  if (prefix === undefined) return ip;
  return prefix === (ip.version === 4 ? "32" : "128") ? ip : null;
}

/** A JSON array of {id, ip, expires}. Bad entries are dropped and reported; invalid JSON blocks nothing. */
export function parseBlocklist(text: string | undefined, now: Date = new Date()): Blocklist {
  const problems: string[] = [];
  if (!text?.trim()) return { entries: [], problems };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { entries: [], problems: ["BLOCKED_IPS is not valid JSON; nothing is blocked"] };
  }
  if (!Array.isArray(raw)) return { entries: [], problems: ["BLOCKED_IPS must be a JSON array; nothing is blocked"] };

  const entries: BlockEntry[] = [];
  const latest = now.getTime() + MAX_BLOCK_DAYS * DAY_MS;
  raw.forEach((item: unknown, index) => {
    const record = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
    const label = typeof record.id === "string" && ID.test(record.id) ? record.id : null;
    const where = `entry ${index}${label ? ` (${label})` : ""}`;
    const ip = typeof record.ip === "string" ? exactAddress(record.ip.trim()) : null;
    const expires = typeof record.expires === "string" ? new Date(record.expires) : null;
    if (!label) problems.push(`${where}: id must be 1-40 letters, digits, dots, dashes, or underscores`);
    else if (!ip) problems.push(`${where}: ip must be one IPv4 or IPv6 address, optionally /32 or /128`);
    else if (!expires || Number.isNaN(expires.getTime())) problems.push(`${where}: expires must be an ISO date`);
    else if (expires.getTime() > latest) problems.push(`${where}: expires is more than ${MAX_BLOCK_DAYS} days away`);
    else entries.push({ id: label, ip, expires });
  });
  return { entries, problems };
}

export function findBlock(entries: readonly BlockEntry[], ip: ParsedIp, now: Date = new Date()): BlockEntry | null {
  return (
    entries.find(
      (entry) => entry.ip.version === ip.version && entry.ip.value === ip.value && entry.expires.getTime() > now.getTime(),
    ) ?? null
  );
}

export function describeBlocklist(entries: readonly BlockEntry[], now: Date = new Date()): string {
  const active = entries.filter((entry) => entry.expires.getTime() > now.getTime());
  const expired = entries.filter((entry) => entry.expires.getTime() <= now.getTime()).map((entry) => entry.id);
  return `blocklist: ${active.length} active${expired.length ? `, expired and ready to remove: ${expired.join(", ")}` : ""}`;
}
