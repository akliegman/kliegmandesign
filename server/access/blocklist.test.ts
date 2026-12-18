import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseIp } from "../visits/ip";
import { MAX_BLOCK_DAYS, describeBlocklist, findBlock, parseBlocklist } from "./blocklist";

const NOW = new Date("2026-12-18T12:00:00Z");
const SOON = "2027-01-15T00:00:00Z";
const ip = (text: string) => {
  const parsed = parseIp(text);
  assert.ok(parsed, text);
  return parsed;
};
const list = (entries: unknown) => parseBlocklist(JSON.stringify(entries), NOW);

describe("parseBlocklist", () => {
  it("accepts exact IPv4 and IPv6 addresses, bare or with a single-host prefix", () => {
    const { entries, problems } = list([
      { id: "a", ip: "198.51.100.7", expires: SOON },
      { id: "b", ip: "198.51.100.8/32", expires: SOON },
      { id: "c", ip: "2001:db8::7", expires: SOON },
      { id: "d", ip: "2001:db8::8/128", expires: SOON },
    ]);
    assert.deepEqual(problems, []);
    assert.deepEqual(entries.map((entry) => entry.id), ["a", "b", "c", "d"]);
  });

  it("rejects ranges and malformed addresses", () => {
    const { entries, problems } = list([
      { id: "net4", ip: "198.51.100.0/24", expires: SOON },
      { id: "net6", ip: "2001:db8::/64", expires: SOON },
      { id: "zero", ip: "0.0.0.0/0", expires: SOON },
      { id: "bad-prefix", ip: "198.51.100.7/33", expires: SOON },
      { id: "double", ip: "198.51.100.7/32/32", expires: SOON },
      { id: "empty", ip: "", expires: SOON },
      { id: "word", ip: "example.com", expires: SOON },
      { id: "octets", ip: "198.51.100", expires: SOON },
      { id: "range", ip: "198.51.100.7-198.51.100.9", expires: SOON },
    ]);
    assert.deepEqual(entries, []);
    assert.equal(problems.length, 9);
    for (const problem of problems) assert.doesNotMatch(problem, /198\.51|2001:db8/);
  });

  it("requires an id and an expiry no more than the maximum away", () => {
    const tooLate = new Date(NOW.getTime() + (MAX_BLOCK_DAYS + 1) * 86_400_000).toISOString();
    const { entries, problems } = list([
      { ip: "198.51.100.7", expires: SOON },
      { id: "no-expiry", ip: "198.51.100.7" },
      { id: "garbage-expiry", ip: "198.51.100.7", expires: "next week" },
      { id: "too-late", ip: "198.51.100.7", expires: tooLate },
      { id: "has space", ip: "198.51.100.7", expires: SOON },
    ]);
    assert.deepEqual(entries, []);
    assert.equal(problems.length, 5);
  });

  it("blocks nothing when the setting is unset, malformed, or not a list", () => {
    assert.deepEqual(parseBlocklist(undefined, NOW), { entries: [], problems: [] });
    assert.deepEqual(parseBlocklist("  ", NOW), { entries: [], problems: [] });
    assert.equal(parseBlocklist("[{", NOW).entries.length, 0);
    assert.equal(parseBlocklist("[{", NOW).problems.length, 1);
    assert.equal(parseBlocklist('{"ip":"198.51.100.7"}', NOW).entries.length, 0);
    assert.equal(parseBlocklist("198.51.100.7", NOW).entries.length, 0);
  });

  it("keeps good entries when a neighbor is bad", () => {
    const { entries, problems } = list([
      { id: "good", ip: "198.51.100.7", expires: SOON },
      { id: "bad", ip: "198.51.100.0/24", expires: SOON },
    ]);
    assert.deepEqual(entries.map((entry) => entry.id), ["good"]);
    assert.equal(problems.length, 1);
  });
});

describe("findBlock", () => {
  const { entries } = list([
    { id: "v4", ip: "198.51.100.7", expires: SOON },
    { id: "v6", ip: "2001:db8:0:0:0:0:0:7", expires: SOON },
    { id: "old", ip: "198.51.100.9", expires: "2026-12-01T00:00:00Z" },
  ]);

  it("matches the exact address only, across equivalent spellings", () => {
    assert.equal(findBlock(entries, ip("198.51.100.7"), NOW)?.id, "v4");
    assert.equal(findBlock(entries, ip("::ffff:198.51.100.7"), NOW)?.id, "v4");
    assert.equal(findBlock(entries, ip("2001:db8::7"), NOW)?.id, "v6");
    assert.equal(findBlock(entries, ip("2001:DB8:0::7"), NOW)?.id, "v6");
    assert.equal(findBlock(entries, ip("198.51.100.6"), NOW), null);
    assert.equal(findBlock(entries, ip("198.51.100.8"), NOW), null);
    assert.equal(findBlock(entries, ip("2001:db8::8"), NOW), null);
  });

  it("stops matching once an entry expires", () => {
    assert.equal(findBlock(entries, ip("198.51.100.9"), NOW), null);
    assert.equal(findBlock(entries, ip("198.51.100.7"), new Date("2027-01-15T00:00:00Z")), null);
    assert.equal(findBlock(entries, ip("198.51.100.7"), new Date("2027-01-14T23:59:59Z"))?.id, "v4");
  });

  it("reports expired entries by id for removal", () => {
    assert.equal(describeBlocklist(entries, NOW), "blocklist: 2 active, expired and ready to remove: old");
  });
});
