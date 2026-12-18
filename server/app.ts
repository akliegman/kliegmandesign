import express, { Application, Request, Response } from "express";
import { existsSync, readFileSync } from "fs";
import path from "path";
import type { AccessConfig, ResolvedClient } from "./access";
import { accessControls } from "./access";
import type { Alerts } from "./access/alerts";
import { isProbe } from "./access/alerts";
import { contentSecurityPolicy, htmlHeaders, inlineScriptHashes, securityHeaders } from "./access/headers";
import type { VisitsConfig } from "./visits/config";
import { formatIp } from "./visits/ip";
import { visitRoutes } from "./visits/routes";
import type { VisitStore } from "./visits/store";

export interface AppOptions {
  access: AccessConfig;
  visits: VisitsConfig;
  store: VisitStore;
  clientBuild: string;
  log: (message: string) => void;
  alerts?: Alerts;
}

export function createApp({ access, visits, store, clientBuild, log, alerts }: AppOptions): Application {
  const app = express();
  const indexHtml = path.join(clientBuild, "index.html");
  const policy = contentSecurityPolicy(existsSync(indexHtml) ? inlineScriptHashes(readFileSync(indexHtml, "utf8")) : []);

  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(accessControls(access, alerts));

  const clientOf = (request: Request) => (request.res?.locals.client as ResolvedClient | null | undefined) ?? null;
  if (alerts) {
    app.use((request: Request, _response: Response, next) => {
      const client = clientOf(request);
      if (isProbe(request.method, request.path)) alerts.note("probe", client ? formatIp(client.ip) : "unknown", request.path);
      next();
    });
  }
  app.use("/api/visits", visitRoutes({ store, config: visits, log, clientOf, onLimit: (outcome) => alerts?.note(outcome) }));

  // The résumé was renamed; links already sent out still resolve.
  app.get("/resume_kliegman_adam_2026.pdf", (_request: Request, response: Response) => {
    response.redirect(301, "/adamkliegman_resume_2026.pdf");
  });

  app.use(
    express.static(clientBuild, {
      setHeaders: (response, file) => {
        if (file.endsWith(".html")) htmlHeaders(response, policy);
      },
    }),
  );

  app.all("/api/*", (_request: Request, response: Response) => {
    response.status(404).send({ message: "404: Not Found" });
  });
  app.get("*", (_request: Request, response: Response) => {
    htmlHeaders(response, policy);
    response.sendFile(indexHtml);
  });

  return app;
}
