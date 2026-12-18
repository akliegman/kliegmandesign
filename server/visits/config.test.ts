import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readVisitsConfig } from "./config";

describe("readVisitsConfig", () => {
  it("keeps valid ignore networks, counts the rest, and never widens a bad one", () => {
    const config = readVisitsConfig({ VISITS_IGNORE_NETWORKS: "198.51.100.0/24, ,2001:db8::/48,10.0.0.0/33,nonsense,/8" });
    assert.equal(config.ignoreNetworks.length, 2);
    assert.equal(config.invalidIgnoreNetworks, 3);
    assert.deepEqual(
      config.ignoreNetworks.map((cidr) => cidr.prefix),
      [24, 48],
    );
  });

  it("defaults the analytics limits", () => {
    const config = readVisitsConfig({});
    assert.equal(config.maxNewVisitsPerHour, 300);
    assert.equal(config.maxNewVisitsPerNetworkPerHour, 20);
    assert.equal(config.maxEventsPerVisit, 200);
  });
});
