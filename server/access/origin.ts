import { createHash, timingSafeEqual } from "crypto";
import type { ClientIpHeaders } from "../visits/ip";

export const ORIGIN_AUTH_HEADER = "x-origin-auth";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function hasOriginSecret(headers: ClientIpHeaders, secret: string): boolean {
  const value = headers[ORIGIN_AUTH_HEADER];
  if (typeof value !== "string") return false;
  return timingSafeEqual(digest(value), digest(secret));
}
