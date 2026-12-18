import { createHash } from "crypto";
import type { NextFunction, Request, Response } from "express";

export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = match[1] ?? "";
    if (body.trim()) hashes.push(`'sha256-${createHash("sha256").update(body).digest("base64")}'`);
  }
  return hashes;
}

export function contentSecurityPolicy(scriptHashes: readonly string[]): string {
  return [
    "default-src 'self'",
    // Cloudflare injects its Web Analytics beacon at the edge.
    `script-src 'self' https://static.cloudflareinsights.com${scriptHashes.length ? ` ${scriptHashes.join(" ")}` : ""}`,
    // Radix injects <style> elements for scroll locking.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self' https://cloudflareinsights.com",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function securityHeaders(request: Request, response: Response, next: NextFunction) {
  response.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  });
  if (request.headers["x-forwarded-proto"] === "https") {
    response.set("Strict-Transport-Security", "max-age=31536000");
  }
  next();
}

export function htmlHeaders(response: Response, policy: string) {
  response.set("Content-Security-Policy", policy);
}
