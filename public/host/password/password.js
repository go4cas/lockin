// @ts-check
// Change the host password from the console (Cas, 2026-11-29). POST /api/auth/password needs
// the current password; the server signs out every other session and keeps this one.
(function () {
  "use strict";
  const form = /** @type {HTMLFormElement | null} */ (document.getElementById("password-form"));
  if (!form) return;
  const errorBox = /** @type {HTMLElement} */ (document.getElementById("form-error"));
  const done = /** @type {HTMLElement} */ (document.getElementById("pw-done"));
  const setAt = /** @type {HTMLElement} */ (document.getElementById("pw-set-at"));

  /** @param {string | null} message */
  function showError(message) {
    errorBox.textContent = message || "";
    errorBox.hidden = !message;
  }

  /** "Last changed 3 days ago" from auth.json's setAt. @param {number | null} at */
  function showSetAt(at) {
    if (typeof at !== "number") { setAt.hidden = true; return; }
    setAt.textContent = "Last set " + new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) + ".";
    setAt.hidden = false;
  }

  fetch("/api/auth/password", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => showSetAt(d ? d.setAt : null))
    .catch(() => showSetAt(null));

  /** @param {string} name */
  const field = (name) => /** @type {HTMLInputElement} */ (form.elements.namedItem(name));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError(null);
    done.hidden = true;
    const current = field("current").value;
    const password = field("password").value;
    const password2 = field("password2").value;
    if (!current) return showError("Type your current password.");
    if ([...password].length < 8) return showError("The new password must be at least 8 characters. A passphrase of a few words is easiest to remember.");
    if (password !== password2) return showError("The two new passwords are not the same.");
    if (password === current) return showError("The new password is the same as the current one. Choose a different one.");
    const button = /** @type {HTMLButtonElement | null} */ (form.querySelector("button[type=submit]"));
    if (button) button.disabled = true;
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ current, password }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) { location.href = "/host/login?next=/host/password"; return; }
      if (!res.ok) { showError((data && data.error && data.error.message) || "That did not work. Try again."); return; }
      form.reset();
      const n = data && typeof data.signedOut === "number" ? data.signedOut : 0;
      done.textContent = n === 0
        ? "Password changed. No other browser was signed in."
        : `Password changed. ${n === 1 ? "1 other browser was" : `${n} other browsers were`} signed out.`;
      done.hidden = false;
      showSetAt(Date.now());
    } catch {
      showError("Lock-In could not be reached. Check the connection and try again.");
    } finally {
      if (button) button.disabled = false;
    }
  });
})();
