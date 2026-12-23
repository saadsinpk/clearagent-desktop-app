// ClearAgent desktop: the web app in its own window (plan: docs/roadmap/apps-platform-plan.md).
"use strict";
const { app, BrowserWindow, session, shell, ipcMain, screen, Menu, Notification, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { makeOwnSite } = require("./own-site");

const brandId = process.env.CLEARAGENT_BRAND || "clearagent";
if (!/^[a-z0-9-]+$/.test(brandId)) throw new Error(`bad brand id: ${brandId}`);
const brand = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "brand", `${brandId}.json`), "utf8"));
const startUrl = process.env.CLEARAGENT_URL || brand.url;
const origin = new URL(startUrl).origin;
const SMOKE_OUT = process.env.CLEARAGENT_SMOKE_OUT || null; // test mode: report and quit

app.setName(brand.appName);
// Test mode must never ask macOS for a keychain password: a prompt would sit
// on the user's screen and block the run.
if (SMOKE_OUT) {
  app.commandLine.appendSwitch("password-store", "basic");
  app.commandLine.appendSwitch("use-mock-keychain");
  // On the dev Mac the app runs from the external disk, where the sandboxed
  // network-service helper crashes and never recovers (22 Dec 2026), so no page
  // ever loads. Running it inside the main process avoids that. Test mode only:
  // an installed build must be checked on its own, without this switch.
  app.commandLine.appendSwitch("enable-features", "NetworkServiceInProcess2");
}
if (process.env.CLEARAGENT_USER_DATA) app.setPath("userData", process.env.CLEARAGENT_USER_DATA);

const sameOrigin = makeOwnSite(startUrl); // own site: the brand host and its subdomains (src/own-site.js)
/** The own-site origin the window is on now (an org subdomain after login), else the brand's. */
const currentOrigin = () => {
  const u = mainWindow?.webContents.getURL();
  return u && sameOrigin(u) ? new URL(u).origin : origin;
};
const isWeb = (u) => /^https?:\/\//i.test(u);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
}

// A random id per installation, kept in the app's data folder. It identifies
// the device to the server (device registry, plan section 1); it is not a
// hardware fingerprint.
function deviceId() {
  const file = path.join(app.getPath("userData"), "device.json");
  let d = readJson(file, null);
  if (!d || typeof d.id !== "string") {
    d = { id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    writeJson(file, d);
  }
  return d.id;
}

function clientHeaders() {
  return {
    "X-Client-Platform": "desktop",
    "X-Client-Version": app.getVersion(),
    "X-Client-Brand": brand.id,
    "X-Device-Id": DEVICE_ID,
  };
}

let DEVICE_ID = null;
let mainWindow = null;

function windowBounds() {
  const saved = readJson(path.join(app.getPath("userData"), "window-state.json"), {});
  const b = { width: saved.width || 1366, height: saved.height || 850 };
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    // Only reuse a position that is still on a connected screen.
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      saved.x >= a.x - 50 && saved.y >= a.y - 50 && saved.x < a.x + a.width - 100 && saved.y < a.y + a.height - 100);
    if (visible) Object.assign(b, { x: saved.x, y: saved.y });
  }
  return { bounds: b, maximized: !!saved.maximized };
}

function createWindow() {
  const { bounds, maximized } = windowBounds();
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 1024,
    minHeight: 640,
    title: brand.appName,
    backgroundColor: brand.backgroundColor,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  mainWindow = win;
  if (maximized && !SMOKE_OUT) win.maximize();
  if (!SMOKE_OUT) win.once("ready-to-show", () => win.show());
  // Test mode: a hidden window may never paint, so capturePage() would wait
  // forever. Show it fully transparent and without taking focus instead.
  else {
    win.setOpacity(0);
    win.showInactive();
  }

  win.on("close", () => {
    const b = win.getNormalBounds();
    writeJson(path.join(app.getPath("userData"), "window-state.json"), { ...b, maximized: win.isMaximized() });
  });

  // Pop-ups on our own site (e.g. a print view) open as app windows; any
  // other site opens in the user's normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (sameOrigin(url)) return { action: "allow" };
    if (isWeb(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (sameOrigin(url)) return;
    e.preventDefault();
    if (isWeb(url)) shell.openExternal(url);
  });

  win.webContents.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* aborted, e.g. a redirect */) return;
    win.loadFile(path.join(__dirname, "offline.html"), { query: { reason: desc, url: sameOrigin(url) ? url : startUrl } });
  });

  if (SMOKE_OUT) win.webContents.once("did-finish-load", () => setTimeout(() => smokeReport(win), 300));
  win.loadURL(startUrl);
}

// ── IPC: only our own origin (or the local offline page) may call these ──
function trusted(e) {
  const u = e.senderFrame?.url || "";
  return sameOrigin(u) || u.startsWith("file://");
}

ipcMain.handle("ca:info", (e) => {
  if (!trusted(e)) throw new Error("not allowed");
  return { platform: "desktop", version: app.getVersion(), brand: brand.id, appName: brand.appName };
});

ipcMain.handle("ca:printers", async (e) => {
  if (!trusted(e)) throw new Error("not allowed");
  const list = await e.sender.getPrintersAsync();
  return list.map((p) => ({ name: p.name, displayName: p.displayName, isDefault: !!p.isDefault }));
});

ipcMain.handle("ca:print", (e, opts = {}) => {
  if (!trusted(e)) throw new Error("not allowed");
  const o = {
    silent: !!opts.silent,
    printBackground: !!opts.printBackground,
    ...(typeof opts.deviceName === "string" && opts.deviceName ? { deviceName: opts.deviceName } : {}),
    ...(Number.isInteger(opts.copies) && opts.copies > 0 && opts.copies <= 20 ? { copies: opts.copies } : {}),
  };
  return new Promise((resolve) => e.sender.print(o, (ok, reason) => resolve({ ok, reason: ok ? null : reason })));
});

ipcMain.handle("ca:retry", (e) => {
  if (!trusted(e)) throw new Error("not allowed");
  const target = new URL(e.senderFrame.url).searchParams.get("url");
  mainWindow?.loadURL(target && sameOrigin(target) ? target : startUrl);
});

ipcMain.handle("ca:notify", (e, n = {}) => {
  if (!trusted(e)) throw new Error("not allowed");
  if (!Notification.isSupported()) return { ok: false };
  const title = String(n.title ?? "").slice(0, 120);
  const body = String(n.body ?? "").slice(0, 400);
  if (!title) return { ok: false };
  const note = new Notification({ title, body, silent: !!n.silent });
  // Clicking a notification brings the app forward and, if given, opens one of our own pages.
  note.on("click", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    if (typeof n.url === "string") {
      try {
        const u = new URL(n.url, currentOrigin());
        if (sameOrigin(u.href)) mainWindow.loadURL(u.href);
      } catch {}
    }
  });
  note.show();
  return { ok: true };
});

// ── Native menu: standard shortcuts, plus Print (direct) and Reload ──
function buildMenu() {
  const isMac = process.platform === "darwin";
  const focused = () => BrowserWindow.getFocusedWindow() || mainWindow;
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "Print…", accelerator: "CmdOrCtrl+P", click: () => focused()?.webContents.print({ printBackground: true }) },
        { type: "separator" },
        { label: "Home", accelerator: "CmdOrCtrl+Shift+H", click: () => mainWindow?.loadURL(new URL("/home", currentOrigin()).href) },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { label: "Back", accelerator: isMac ? "Cmd+[" : "Alt+Left", click: () => focused()?.webContents.navigationHistory.goBack() },
        { label: "Forward", accelerator: isMac ? "Cmd+]" : "Alt+Right", click: () => focused()?.webContents.navigationHistory.goForward() },
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: `Contact ${brand.appName}`, click: () => shell.openExternal(new URL("/contact", brand.url).href) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Files the site sends (invoice PDFs, Excel exports) go through a native Save
// dialog, defaulting to Downloads, instead of a silent drop.
function handleDownloads(ses) {
  ses.on("will-download", (_e, item) => {
    if (SMOKE_OUT) {
      item.setSavePath(path.join(app.getPath("userData"), "smoke-download-" + path.basename(item.getFilename())));
      return;
    }
    const target = dialog.showSaveDialogSync(mainWindow, {
      defaultPath: path.join(app.getPath("downloads"), item.getFilename()),
    });
    if (!target) return item.cancel();
    item.setSavePath(target);
    item.once("done", (_ev, state) => {
      if (state === "completed" && Notification.isSupported()) {
        const n = new Notification({ title: "Download complete", body: path.basename(target) });
        n.on("click", () => shell.showItemInFolder(target));
        n.show();
      }
    });
  });
}

// ── Test mode: write what the page and server saw, then quit ──
async function smokeReport(win) {
  console.error("[smoke] page loaded:", win.webContents.getURL());
  let page = null;
  try {
    page = await win.webContents.executeJavaScript(`(async () => ({
      href: location.href,
      title: document.title,
      hasApi: typeof window.clearagentDesktop === "object",
      nodeInPage: typeof require !== "undefined" || typeof process !== "undefined",
      info: window.clearagentDesktop ? await window.clearagentDesktop.info() : null,
      printersIsArray: window.clearagentDesktop ? Array.isArray(await window.clearagentDesktop.printers()) : null,
      notifyType: window.clearagentDesktop ? typeof window.clearagentDesktop.notify : null,
      notifyEmptyRefused: window.clearagentDesktop ? (await window.clearagentDesktop.notify({})).ok === false : null,
    }))()`);
  } catch (err) {
    page = { error: String(err) };
  }
  console.error("[smoke] page checked");
  // The screenshot is best effort: with the screen locked or asleep there is no
  // surface to capture, and that must not hide the page checks above.
  let screenshotBytes = 0, screenshotError = null;
  try {
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(SMOKE_OUT.replace(/\.json$/, ".png"), png);
    screenshotBytes = png.length;
  } catch (err) {
    screenshotError = String(err.message || err);
  }
  const menu = Menu.getApplicationMenu();
  const menuLabels = menu ? menu.items.map((i) => i.label) : [];
  const printItem = menu?.items.find((i) => i.label === "File")?.submenu?.items.find((i) => i.label === "Print…");
  writeJson(SMOKE_OUT, { page, deviceId: DEVICE_ID, screenshotBytes, screenshotError, menuLabels, printAccel: printItem?.accelerator ?? null });
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    if (SMOKE_OUT && process.platform === "darwin") app.dock?.hide();
    DEVICE_ID = deviceId();
    buildMenu();
    handleDownloads(session.defaultSession);
    session.defaultSession.webRequest.onBeforeSendHeaders((details, cb) => {
      if (sameOrigin(details.url)) Object.assign(details.requestHeaders, clientHeaders());
      cb({ requestHeaders: details.requestHeaders });
    });
    // The page never gets camera/mic/location etc. unless a feature asks for it later.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "clipboard-sanitized-write"));
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" || SMOKE_OUT) app.quit();
  });
}
