// Smoke test: start a local server that records request headers, run the real
// Electron app against it in test mode (hidden window), and check what the
// server and the page saw. Three runs: first start, restart (same device id),
// and an unreachable URL (offline page).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const tmp = path.join(here, ".tmp");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
// SMOKE_APP=dist/mac-arm64/ClearAgent.app/Contents/MacOS/ClearAgent tests a packaged build instead.
const packaged = process.env.SMOKE_APP ? path.resolve(process.env.SMOKE_APP) : null;
const electron = packaged ?? (await import(path.join(root, "node_modules", "electron", "index.js"))).default;

const seen = [];
const server = http.createServer((req, res) => {
  seen.push({ url: req.url, headers: req.headers });
  res.setHeader("content-type", "text/html");
  res.end(`<!doctype html><title>Smoke page</title><h1>ClearAgent smoke</h1><a href="https://example.com/">out</a>`);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

function run(name, url) {
  const out = path.join(tmp, `${name}.json`);
  return new Promise((resolve, reject) => {
    const child = spawn(electron, packaged ? [] : [root], {
      env: { ...process.env, CLEARAGENT_URL: url, CLEARAGENT_SMOKE_OUT: out, CLEARAGENT_USER_DATA: path.join(tmp, "userData") },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    const t = setTimeout(() => { child.kill(); reject(new Error(`${name}: timed out\n${err}`)); }, Number(process.env.SMOKE_TIMEOUT_MS || 60000));
    child.on("exit", () => {
      clearTimeout(t);
      try { resolve(JSON.parse(fs.readFileSync(out, "utf8"))); } catch { reject(new Error(`${name}: no report\n${err}`)); }
    });
  });
}

const results = [];
const check = (label, ok, detail = "") => results.push({ label, ok, detail });

const first = await run("first", `${base}/login`);
const h = seen.find((s) => s.url === "/login")?.headers ?? {};
check("server got X-Client-Platform: desktop", h["x-client-platform"] === "desktop", h["x-client-platform"]);
check("server got a version", /^\d+\.\d+\.\d+/.test(h["x-client-version"] ?? ""), h["x-client-version"]);
check("server got the brand", h["x-client-brand"] === "clearagent", h["x-client-brand"]);
check("server got a device id (uuid)", /^[0-9a-f-]{36}$/.test(h["x-device-id"] ?? ""), h["x-device-id"]);
check("device id matches the app's", h["x-device-id"] === first.deviceId);
check("page loaded", first.page?.title === "Smoke page", first.page?.title);
check("desktop API visible to the page", first.page?.hasApi === true);
check("info() answers", first.page?.info?.platform === "desktop", JSON.stringify(first.page?.info));
check("printers() returns a list", first.page?.printersIsArray === true);
check("notify() is exposed", first.page?.notifyType === "function");
check("notify() refuses an empty title", first.page?.notifyEmptyRefused === true);
check("native menu has File/Edit/View", ["File", "Edit", "View"].every((l) => first.menuLabels?.includes(l)), JSON.stringify(first.menuLabels));
check("File > Print has Cmd/Ctrl+P", first.printAccel === "CmdOrCtrl+P", first.printAccel);
check("no Node.js inside the page", first.page?.nodeInPage === false);
// A locked or sleeping screen has nothing to capture; say so rather than fail.
if (first.screenshotError) console.log(`NOTE  no screenshot: ${first.screenshotError}`);
else check("screenshot taken", first.screenshotBytes > 1000, `${first.screenshotBytes} bytes`);

seen.length = 0;
const second = await run("second", `${base}/login`);
check("device id survives a restart", second.deviceId === first.deviceId && seen[0]?.headers["x-device-id"] === first.deviceId);

server.close();
const off = await run("offline", `http://127.0.0.1:9/login`);
check("unreachable site shows the offline page", (off.page?.href ?? "").startsWith("file://") && off.page?.href.includes("offline.html"), off.page?.href);
check("offline page can still reach the desktop API", off.page?.hasApi === true);

let ok = true;
for (const r of results) {
  ok &&= r.ok;
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.label}${r.detail ? `  (${r.detail})` : ""}`);
}
console.log(ok ? "\nALL PASS" : "\nFAILED");
process.exit(ok ? 0 : 1);
