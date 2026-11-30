// @ts-check
// "How Lock-In works": writes this server's own web address into the page, so the host sees
// the address their teams, display and console really use (the HTML carries a generic example).
(function () {
  "use strict";
  const host = location.host;
  if (!host) return;
  for (const el of document.querySelectorAll("[data-address]")) el.textContent = host;

  // The self-hosting guide lives with the source, so a changed copy (AGPL) links its own guide.
  const source = /** @type {any} */ (window).LockIn?.SOURCE_URL;
  if (typeof source === "string" && /^https:\/\/github\.com\//.test(source)) {
    for (const el of document.querySelectorAll("a[data-self-hosting]")) {
      el.setAttribute("href", source.replace(/\/$/, "") + "/blob/main/docs/SELF-HOSTING.md");
    }
  }
})();
