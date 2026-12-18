import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contentSecurityPolicy, inlineScriptHashes } from "./headers";

describe("content security policy", () => {
  it("hashes inline scripts and ignores external ones", () => {
    const html = '<script src="/assets/app.js"></script><script>a = 1</script><script type="module" src="/x.js"></script>';
    assert.deepEqual(inlineScriptHashes(html), ["'sha256-tbwf/ZCRL7GL7259gJCRksemSSiWMgFW1n+68QTGVEo='"]);
  });

  it("allows only same-origin and hashed scripts, and forbids framing", () => {
    const policy = contentSecurityPolicy(["'sha256-abc='"]);
    const directives = new Map(policy.split("; ").map((part) => [part.split(" ")[0], part] as const));
    assert.equal(directives.get("script-src"), "script-src 'self' https://static.cloudflareinsights.com 'sha256-abc='");
    assert.equal(directives.get("frame-ancestors"), "frame-ancestors 'none'");
    assert.equal(directives.get("object-src"), "object-src 'none'");
    assert.equal(directives.get("default-src"), "default-src 'self'");
    assert.doesNotMatch(policy, /unsafe-eval/);
  });
});
