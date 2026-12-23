"use strict";
// Our own site is the brand's host AND its subdomains: on the main domain each
// organisation lives on <slug>.clearagent.io, and login moves the window there.
// Same scheme and port; subdomains only for a real domain (not localhost or an IP).
function makeOwnSite(startUrl) {
  const base = new URL(startUrl);
  const subdomainsAllowed =
    base.hostname.includes(".") && !/^[\d.]+$/.test(base.hostname) && !base.hostname.startsWith("[");
  return function isOwnSite(u) {
    try {
      const x = new URL(u);
      if (x.protocol !== base.protocol || x.port !== base.port) return false;
      return x.hostname === base.hostname || (subdomainsAllowed && x.hostname.endsWith("." + base.hostname));
    } catch {
      return false;
    }
  };
}
module.exports = { makeOwnSite };
