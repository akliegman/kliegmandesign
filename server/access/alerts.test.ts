import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createApp } from "../app";
import { readVisitsConfig } from "../visits/config";
import type { VisitStore } from "../visits/store";
import { parseBlocklist } from "./blocklist";
import { createAlerts, isProbe } from "./alerts";

describe("isProbe", () => {
  it("flags common probe paths and unexpected methods", () => {
    for (const path of ["/.env", "/.git/config", "/wp-login.php", "/wp-content/x", "/xmlrpc.php", "/admin.php", "/_ignition/execute-solution", "/a/../../etc/passwd", "/backup.sql", "/default.aspx"]) {
      assert.equal(isProbe("GET", path), true, path);
    }
    assert.equal(isProbe("POST", "/"), true);
    assert.equal(isProbe("PUT", "/work"), true);
  });

  it("leaves the site's own paths alone", () => {
    for (const path of ["/", "/work/spellbook", "/about", "/assets/index-abc.js", "/adamkliegman_resume_2026.pdf", "/.well-known/security.txt", "/favicon.ico", "/robots.txt"]) {
      assert.equal(isProbe("GET", path), false, path);
    }
    assert.equal(isProbe("POST", "/api/visits/events"), false);
    assert.equal(isProbe("HEAD", "/"), false);
  });
});

describe("createAlerts", () => {
  const thresholds = { probesPerAddress: 3, totalProbes: 10, refused: 5 };

  it("posts nothing for a quiet window", async () => {
    const posted: string[] = [];
    const alerts = createAlerts(async (text) => posted.push(text), thresholds);
    alerts.note("probe", "198.51.100.1", "/.env");
    alerts.note("probe", "198.51.100.2", "/wp-login.php");
    assert.equal(await alerts.flush(30), null);
    assert.deepEqual(posted, []);
  });

  it("reports a heavy prober once, then starts a new window", async () => {
    const posted: string[] = [];
    const alerts = createAlerts(async (text) => posted.push(text), thresholds);
    for (const path of ["/.env", "/.git/config", "/wp-login.php", "/<b>&x"]) alerts.note("probe", "198.51.100.7", path);
    await alerts.flush(30);
    assert.equal(posted.length, 1);
    assert.match(posted[0] ?? "", /\*Possible risky activity\* \(last 30 min\)/);
    assert.match(posted[0] ?? "", /`198\.51\.100\.7`: 4/);
    assert.match(posted[0] ?? "", /&lt;b&gt;&amp;x/);
    assert.equal(await alerts.flush(30), null);
  });

  it("reports analytics limits and refusals past the threshold", async () => {
    const posted: string[] = [];
    const alerts = createAlerts(async (text) => posted.push(text), thresholds);
    alerts.note("visit-limit");
    await alerts.flush(30);
    assert.match(posted[0] ?? "", /Analytics limits reached: visit-limit/);
    for (let index = 0; index < 5; index++) alerts.note("origin");
    await alerts.flush(30);
    assert.match(posted[1] ?? "", /Refused, missing origin secret: 5/);
  });
});

describe("alerts through the app", () => {
  it("counts probes and blocked requests, but not ordinary page views", async () => {
    const clientBuild = mkdtempSync(join(tmpdir(), "kd-alerts-"));
    writeFileSync(join(clientBuild, "index.html"), "<!doctype html><title>test</title>");
    const posted: string[] = [];
    const alerts = createAlerts(async (text) => posted.push(text), { probesPerAddress: 3, totalProbes: 100, refused: 100 });
    const blocklist = parseBlocklist(JSON.stringify([{ id: "T", ip: "198.51.100.66", expires: new Date(Date.now() + 86_400_000).toISOString() }])).entries;
    const app = createApp({
      access: { behindHerokuRouter: true, originSecret: null, enforceOrigin: false, blocklist },
      visits: readVisitsConfig({}),
      store: {} as VisitStore,
      clientBuild,
      log: () => undefined,
      alerts,
    });
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const get = (path: string, ip: string) =>
      fetch(`${base}${path}`, { headers: { "x-forwarded-for": "172.70.1.1", "cf-connecting-ip": ip } });
    try {
      for (const path of ["/", "/work/spellbook", "/about"]) assert.equal((await get(path, "198.51.100.5")).status, 200);
      for (const path of ["/.env", "/.git/config", "/wp-login.php"]) assert.equal((await get(path, "198.51.100.9")).status, 200);
      assert.equal((await get("/", "198.51.100.66")).status, 403);
      await alerts.flush(30);
    } finally {
      server.close();
    }
    assert.equal(posted.length, 1);
    assert.match(posted[0] ?? "", /Probe requests: 3 from 1 address\n/);
    assert.match(posted[0] ?? "", /`198\.51\.100\.9`: 3/);
    assert.match(posted[0] ?? "", /Refused, blocklisted address: 1/);
    assert.doesNotMatch(posted[0] ?? "", /198\.51\.100\.5/);
  });
});
