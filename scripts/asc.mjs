// Minimal App Store Connect API client. The key never goes on a command line:
// it is read from the file named in ~/.appstoreconnect/clearagent.json (mode 600).
// Usage: node scripts/asc.mjs GET /v1/apps?limit=1
//        node scripts/asc.mjs POST /v1/bundleIds < body.json
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";

const cfg = JSON.parse(fs.readFileSync(process.env.ASC_CONFIG || `${os.homedir()}/.appstoreconnect/clearagent.json`, "utf8"));
const b64u = (b) => Buffer.from(b).toString("base64url");

export function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "ES256", kid: cfg.keyId, typ: "JWT" }));
  const body = b64u(JSON.stringify({ iss: cfg.issuerId, iat: now, exp: now + 15 * 60, aud: "appstoreconnect-v1" }));
  const sig = crypto.sign("sha256", Buffer.from(`${head}.${body}`), { key: fs.readFileSync(cfg.keyPath), dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64u(sig)}`;
}

export async function asc(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { authorization: `Bearer ${token()}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  return { status: r.status, json: text ? JSON.parse(text) : null };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [method, path] = process.argv.slice(2);
  const input = method === "GET" || method === "DELETE" ? null : JSON.parse(fs.readFileSync(0, "utf8"));
  const r = await asc(method, path, input);
  console.log(r.status);
  console.log(JSON.stringify(r.json, null, 1));
}
