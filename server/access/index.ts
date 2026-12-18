import type { NextFunction, Request, Response } from "express";
import type { ParsedIp } from "../visits/ip";
import { clientIp, formatIp } from "../visits/ip";
import type { Alerts } from "./alerts";
import type { BlockEntry } from "./blocklist";
import { describeBlocklist, findBlock, parseBlocklist } from "./blocklist";
import { hasOriginSecret } from "./origin";

export interface AccessConfig {
  behindHerokuRouter: boolean;
  originSecret: string | null;
  enforceOrigin: boolean;
  blocklist: BlockEntry[];
}

export interface ResolvedClient {
  ip: ParsedIp;
  viaCloudflare: boolean;
}

type Env = Record<string, string | undefined>;

export function readAccessConfig(env: Env, log: (message: string) => void): AccessConfig {
  const behindHerokuRouter = Boolean(env.DYNO);
  const originSecret = env.ORIGIN_AUTH_SECRET?.trim() || null;
  let enforceOrigin = env.ORIGIN_AUTH_ENFORCE === "true";
  if (enforceOrigin && !originSecret) {
    log("access: ORIGIN_AUTH_ENFORCE is set without ORIGIN_AUTH_SECRET; not enforcing");
    enforceOrigin = false;
  }
  const { entries, problems } = parseBlocklist(env.BLOCKED_IPS);
  for (const problem of problems) log(`access: BLOCKED_IPS ${problem}`);
  log(`access: ${describeBlocklist(entries)}`);
  return { behindHerokuRouter, originSecret, enforceOrigin, blocklist: entries };
}

function fromZone(request: Request, config: AccessConfig): boolean {
  return config.originSecret === null || hasOriginSecret(request.headers, config.originSecret);
}

export function resolveClient(request: Request, config: AccessConfig): ResolvedClient | null {
  return clientIp(request.headers, request.socket.remoteAddress, config.behindHerokuRouter, fromZone(request, config));
}

function refuse(response: Response) {
  response.status(403).set("Cache-Control", "no-store").type("text/plain").send("Forbidden");
}

export function accessControls(config: AccessConfig, alerts?: Alerts, now: () => Date = () => new Date()) {
  return (request: Request, response: Response, next: NextFunction) => {
    if (config.behindHerokuRouter && config.enforceOrigin && !fromZone(request, config)) {
      alerts?.note("origin");
      return refuse(response);
    }
    const client = resolveClient(request, config);
    if (client && findBlock(config.blocklist, client.ip, now())) {
      alerts?.note("blocked", formatIp(client.ip));
      return refuse(response);
    }
    response.locals.client = client;
    next();
  };
}
