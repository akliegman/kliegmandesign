import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import type { ParsedIp } from "./ip";
import { parseIp } from "./ip";
import { classifyNetwork, createAsnTableBuilder, lookupNetwork, readAsnTable } from "./network";

describe("classifyNetwork", () => {
  it("labels shared networks by ASN and name", () => {
    assert.equal(classifyNetwork(7922, "COMCAST-7922"), "isp");
    assert.equal(classifyNetwork(22616, "ZSCALER-SJC1"), "security-proxy");
    assert.equal(classifyNetwork(21928, "T-MOBILE-AS21928"), "mobile");
    assert.equal(classifyNetwork(16509, "AMAZON-02"), "hosting");
    assert.equal(classifyNetwork(64501, "ACME CLOUD HOSTING LTD"), "hosting");
    assert.equal(classifyNetwork(64502, "EXAMPLE CORP"), "other");
    assert.equal(classifyNetwork(null, null), "unknown");
  });
});

describe("lookupNetwork", () => {
  const builder = createAsnTableBuilder();
  builder.add("198.51.100.0\t198.51.100.255\t7922\tUS\tCOMCAST-7922");
  builder.add("203.0.113.0\t203.0.113.127\t64500\tGB\tEXAMPLE-NET");
  builder.add("2001:db8::\t2001:db8:0:ffff:ffff:ffff:ffff:ffff\t64501\tDE\tEXAMPLE-V6");
  builder.add("not\ta\tvalid\tline");
  const table = builder.build();

  it("finds the range containing an address, for both families", () => {
    assert.deepEqual(lookupNetwork(table, parseIp("198.51.100.200")!), {
      asn: 7922,
      organization: "COMCAST-7922",
      registeredCountry: "US",
      type: "isp",
    });
    assert.equal(lookupNetwork(table, parseIp("2001:db8::42")!).asn, 64501);
    assert.equal(lookupNetwork(table, parseIp("2001:db8::42")!).registeredCountry, "DE");
  });

  it("returns unknown between and outside ranges", () => {
    assert.equal(lookupNetwork(table, parseIp("203.0.113.200")!).type, "unknown");
    assert.equal(lookupNetwork(table, parseIp("192.0.2.1")!).type, "unknown");
    assert.equal(lookupNetwork(null, parseIp("198.51.100.1")!).type, "unknown");
  });
});

describe("readAsnTable", () => {
  const rows = [
    "1.0.0.0\t1.0.0.255\t13335\tUS\tCLOUDFLARENET",
    "198.51.100.0\t198.51.100.255\t64500\tSE\tEXAMPLE-ÖRESUND-NÄT",
    "2001:db8::\t2001:db8:ffff:ffff:ffff:ffff:ffff:ffff\t64501\tDE\tEXAMPLE-EU-NET",
  ];
  const limits = { maxBytes: 10_000, maxRows: 10, minRows: 2 };
  const stream = (text: string) => {
    const data = gzipSync(Buffer.from(text, "utf8"));
    return Readable.from(Array.from({ length: Math.ceil(data.length / 7) }, (_, index) => data.subarray(index * 7, index * 7 + 7)));
  };

  it("parses a valid file, including non-ASCII network names", async () => {
    const table = await readAsnTable(stream(`${rows.join("\n")}\n`), limits);
    assert.equal(lookupNetwork(table, parseIp("198.51.100.9") as ParsedIp).organization, "EXAMPLE-ÖRESUND-NÄT");
    assert.equal(lookupNetwork(table, parseIp("2001:db8::1") as ParsedIp).asn, 64501);
  });

  it("rejects corrupt gzip data instead of crashing", async () => {
    await assert.rejects(readAsnTable(Readable.from([Buffer.from("not gzip at all")]), limits));
  });

  it("rejects a file that unpacks larger than the limit", async () => {
    await assert.rejects(readAsnTable(stream("x".repeat(20_000)), limits), /larger than expected/);
  });

  it("rejects too many rows, and too few to be the real dataset", async () => {
    await assert.rejects(readAsnTable(stream(`${rows[0]}\n`.repeat(11)), limits), /more rows/);
    await assert.rejects(readAsnTable(stream(`${rows[0]}\n`), limits), /fewer rows/);
  });
});
