// The only bridge between the page and the desktop app. Keep it small: every
// function here is callable by the web app's JavaScript.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("clearagentDesktop", {
  info: () => ipcRenderer.invoke("ca:info"),
  printers: () => ipcRenderer.invoke("ca:printers"),
  // { silent?: boolean, deviceName?: string, copies?: number, printBackground?: boolean }
  print: (opts) => ipcRenderer.invoke("ca:print", opts),
  retry: () => ipcRenderer.invoke("ca:retry"),
  // { title: string, body?: string, url?: "/clearance-jobs/…" (own site only), silent?: boolean }
  notify: (n) => ipcRenderer.invoke("ca:notify", n),
});
