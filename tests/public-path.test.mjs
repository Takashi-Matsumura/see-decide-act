import assert from "node:assert/strict";
import test from "node:test";
import { isPublicPath } from "../scripts/public-path.mjs";

const ALLOW = [
  "/", "/eye", "/eye?_rsc=abc", "/favicon.ico",
  "/api/pair", "/api/events", "/api/look", "/api/preview", "/api/command", "/api/speak", "/api/voice",
  "/_next/static/chunks/a-b_c~1.js", "/_next/static/media/font.woff2?dpl=1",
];
const DENY = [
  undefined, "", "eye", "/console", "/eye/", "/eye/../console", "/eye%2f..%2fconsole",
  "/_next/mcp", "//_next/mcp", "/_next/hmr", "/_next/image?url=/x", "/_next/data/x.json",
  "/__nextjs_attach-nodejs-inspector", "/__nextjs_launch-editor", "/__nextjs_restart_dev",
  "/_next/static/", "/_next/static/../mcp", "/_next/static/%2e%2e/mcp", "/_next/static/a/../../mcp",
  "/_next/static/a\\..\\mcp", "/_next/static//a.js", "/_next/static/.env", "/api/", "/api/pair/x",
  "/API/pair", "http://127.0.0.1/eye", "/eye\n", "/eye#x",
];
for (const p of ALLOW) test(`通す: ${p}`, () => assert.equal(isPublicPath(p), true));
for (const p of DENY) test(`塞ぐ: ${JSON.stringify(p)}`, () => assert.equal(isPublicPath(p), false));
