// Lock-In product site: small, dependency-free interactions.
// Everything works without this file; it adds motion and the playable night.
(function () {
  "use strict";
  var doc = document.documentElement;
  doc.classList.add("js");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* ---------------------------------------------------------------- header */
  var top = $("#top"), bar = $("#progress");
  var navLinks = $$(".top-nav a");
  function onScroll() {
    var y = window.scrollY, h = document.body.scrollHeight - window.innerHeight;
    top.classList.toggle("scrolled", y > 12);
    bar.style.setProperty("--p", h > 0 ? Math.min(1, y / h).toFixed(4) : 0);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  if ("IntersectionObserver" in window) {
    var sections = navLinks.map(function (a) { return $(a.getAttribute("href")); }).filter(Boolean);
    var navIO = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        navLinks.forEach(function (a) { a.classList.toggle("on", a.getAttribute("href") === "#" + e.target.id); });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach(function (s) { navIO.observe(s); });
  }

  /* ---------------------------------------------------------------- reveal on view */
  var revealables = $$(".reveal, .hero-title, .hero-art, .spec");
  $$(".hero-copy .reveal").forEach(function (el, i) { el.style.setProperty("--d", (0.25 + i * 0.1) + "s"); });
  if ("IntersectionObserver" in window && !reduce.matches) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px" });
    revealables.forEach(function (el) { io.observe(el); });
  } else {
    revealables.forEach(function (el) { el.classList.add("in"); });
  }

  // pause the hero art when it is off screen (saves battery on phones)
  var art = $("#art");
  if (art && "IntersectionObserver" in window) {
    new IntersectionObserver(function (es) { art.classList.toggle("paused", !es[0].isIntersecting); }).observe(art);
  }

  /* ---------------------------------------------------------------- a decorative QR code */
  (function drawQr() {
    var svg = $("#qr"); if (!svg) return;
    var n = 29, seed = 7, out = "";
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    function finder(x, y) {
      return '<rect x="' + x + '" y="' + y + '" width="7" height="7"/><rect x="' + (x + 1) + '" y="' + (y + 1) + '" width="5" height="5" style="fill:#edede8"/><rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="3" height="3"/>';
    }
    function inFinder(x, y) { return (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9); }
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      if (inFinder(x, y)) continue;
      if (y === 6 || x === 6 ? (x + y) % 2 === 0 : rnd() > 0.52) out += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>';
    }
    svg.innerHTML = out + finder(0, 0) + finder(n - 7, 0) + finder(0, n - 7);
  })();

  /* ---------------------------------------------------------------- the night simulator */
  var sim = $("#sim");
  if (sim) (function () {
    var tabs = $$(".sim-steps button", sim);
    var playBtn = $("#sim-play");
    var DUR = [6500, 9000, 5000, 5500, 7000];
    var VOICE = [
      "Warming up the questions. Warm up your brain.",
      "Round 3. Heads together.",
      "Locked. No take-backs.",
      "Moment of truth.",
      "One point in it.",
    ];
    var phase = 0, playing = !reduce.matches, started = 0, raf = 0, visible = false, picked = null;
    var timers = [];
    function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
    function clearLater() { timers.forEach(clearTimeout); timers = []; }

    var typed = $("#ph-typed"), arc = $("#tv-arc"), secs = $("#tv-secs"), phArc = $("#ph-arc"), phSecs = $("#ph-secs");
    var dots = $$("#tv-dots i"), ans = $("#tv-ans"), strip = $("#ph-strip"), yours = $("#ph-yours"), voice = $("#tv-foot-voice");
    var opts = $$(".ph-opts button", sim);

    function setCount(s) {
      secs.textContent = s; phSecs.textContent = s;
      arc.style.strokeDashoffset = (276.5 * (1 - s / 20)).toFixed(1);
      phArc.style.strokeDashoffset = (263.9 * (1 - s / 20)).toFixed(1);
      var hot = s <= 10 && s > 0;
      [arc, secs, phArc].forEach(function (el) { el.classList.toggle("hot", hot); });
    }
    function setIn(k) {
      dots.forEach(function (d, i) { d.classList.toggle("on", i < k); });
      ans.textContent = k;
    }
    function pick(btn, byUser) {
      opts.forEach(function (b) { b.setAttribute("aria-checked", b === btn ? "true" : "false"); });
      picked = btn.getAttribute("data-a");
      strip.classList.add("sent");
      strip.innerHTML = "Your answer is in: <b></b>";
      strip.querySelector("b").textContent = picked;
      yours.textContent = picked;
      if (byUser && dots[1] && !dots[1].classList.contains("on")) { dots[1].classList.add("on"); ans.textContent = String(Math.max(+ans.textContent, 2)); }
    }
    function resetAsk() {
      opts.forEach(function (b) { b.setAttribute("aria-checked", "false"); });
      picked = null;
      strip.classList.remove("sent");
      strip.textContent = "Tap an answer to send it.";
      setCount(20); setIn(0);
    }

    function enter(p) {
      clearLater();
      voice.style.opacity = 0;
      later(function () { voice.textContent = VOICE[p]; voice.style.opacity = 1; }, 250);
      if (p === 0) {
        typed.textContent = "";
        var name = "Les Quizérables", i = 0;
        (function type() { if (i <= name.length) { typed.textContent = name.slice(0, i++); later(type, i === 1 ? 700 : 75 + Math.random() * 70); } })();
      }
      if (p === 1) {
        resetAsk();
        var s = 20;
        var order = [800, 1700, 2600, 3900, 5200, 6600];
        order.forEach(function (ms, k) {
          later(function () {
            if (k === 1 && !picked) pick(opts[1], false);
            if (!dots[k].classList.contains("on")) { dots[k].classList.add("on"); }
            ans.textContent = dots.filter(function (d) { return d.classList.contains("on"); }).length;
          }, ms);
        });
        var step = DUR[1] / 20;
        (function tick() { if (s > 0) { later(function () { s--; setCount(s); tick(); }, step); } })();
      }
      if (p === 2 && !picked) { yours.textContent = "Saturn"; }
    }

    function go(p, fromUser) {
      phase = (p + 5) % 5;
      sim.setAttribute("data-phase", phase);
      tabs.forEach(function (t, i) {
        var on = i === phase;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
        t.classList.toggle("done", i < phase);
      });
      $$(".ph-scene", sim).forEach(function (el) { el.setAttribute("aria-hidden", el.getAttribute("data-p") == phase ? "false" : "true"); });
      opts.forEach(function (b) { b.tabIndex = phase === 1 ? 0 : -1; });
      enter(phase);
      started = performance.now();
      if (fromUser && phase !== 1) setPlaying(false);
    }

    function frame(now) {
      raf = requestAnimationFrame(frame);
      var t = Math.min(1, (now - started) / DUR[phase]);
      var cur = tabs[phase].querySelector("i");
      cur.parentNode.style.setProperty("--t", playing ? t.toFixed(3) : 1);
      if (playing && visible && t >= 1) go(phase + 1);
    }
    function setPlaying(v) {
      playing = v;
      playBtn.setAttribute("aria-pressed", v ? "true" : "false");
      if (v) started = performance.now();
    }

    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { go(i, true); });
      t.addEventListener("keydown", function (e) {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          go(phase + (e.key === "ArrowRight" ? 1 : -1), true);
          tabs[phase].focus();
        }
      });
    });
    $("#sim-prev").addEventListener("click", function () { go(phase - 1, true); });
    $("#sim-next").addEventListener("click", function () { go(phase + 1, true); });
    playBtn.addEventListener("click", function () { setPlaying(!playing); });
    opts.forEach(function (b) {
      b.addEventListener("click", function () {
        pick(b, true);
        // the visitor is playing: give them the rest of the countdown, then lock
        setPlaying(false);
        clearLater();
        var s = +secs.textContent;
        var step = Math.min(500, DUR[1] / 20);
        dots.forEach(function (d, k) { later(function () { d.classList.add("on"); setIn(Math.max(k + 1, +ans.textContent)); }, 300 + k * 250); });
        (function tick() { if (s > 0) later(function () { s--; setCount(s); tick(); }, step); else later(function () { go(2); setPlaying(true); }, 500); })();
      });
    });

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) {
        var was = visible; visible = es[0].isIntersecting;
        if (visible && !was) started = performance.now();
      }, { threshold: 0.35 }).observe(sim);
    } else { visible = true; }

    if (reduce.matches) setPlaying(false);
    go(0);
    raf = requestAnimationFrame(frame);
  })();

  /* ---------------------------------------------------------------- feature index: the sticky screenshot */
  var rows = $$(".row");
  var frameEl = $("#shot-frame"), img = $("#shot-img"), cap = $("#shot-cap");
  var cache = {};
  function preload(src) { if (!cache[src]) { cache[src] = new Image(); cache[src].src = src; } return cache[src]; }
  var current = null, swapT = 0;
  function show(row) {
    if (row === current) return;
    current = row;
    rows.forEach(function (r) { r.classList.toggle("on", r === row); });
    var src = row.getAttribute("data-shot");
    if (!img || img.getAttribute("src") === src) return;
    img.classList.add("out");
    clearTimeout(swapT);
    var pre = preload(src);
    swapT = setTimeout(function () {
      function put() {
        img.src = src;
        frameEl.setAttribute("data-kind", row.getAttribute("data-kind"));
        cap.textContent = row.getAttribute("data-cap");
        requestAnimationFrame(function () { img.classList.remove("out"); });
      }
      if (pre.complete) put(); else { pre.onload = put; pre.onerror = put; }
    }, reduce.matches ? 0 : 200);
  }
  // inline pictures for narrow screens, where the sticky frame is hidden
  rows.forEach(function (r) {
    var im = document.createElement("img");
    im.className = "row-shot" + (r.getAttribute("data-kind") === "phone" ? " phone-shot" : "");
    im.loading = "lazy"; im.decoding = "async"; im.alt = r.getAttribute("data-cap");
    im.src = r.getAttribute("data-shot");
    r.querySelector("div").appendChild(im);
    r.addEventListener("mouseenter", function () { show(r); });
  });
  if (rows.length && "IntersectionObserver" in window) {
    var rowIO = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) show(e.target); });
    }, { rootMargin: "-40% 0px -55% 0px" });
    rows.forEach(function (r) { rowIO.observe(r); });
    rows.slice(0, 4).forEach(function (r) { preload(r.getAttribute("data-shot")); });
  }

  /* ---------------------------------------------------------------- the venue colour */
  // The same maths as the product's Branding page (src/server/branding/derive.ts):
  // tint = 16% venue over Ink; text on the colour is Ink, or Bone when Ink is under 4.5:1.
  var INK = [11, 11, 12], BONE = [237, 237, 232];
  function hexRgb(h) { h = h.replace("#", ""); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function rgbHex(c) { return "#" + c.map(function (v) { return ("0" + Math.round(v).toString(16)).slice(-2); }).join(""); }
  function lum(c) { var a = c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  var note = $("#colour-note"), swBtns = $$(".swatches button"), own = $("#own-colour"), ownLbl = own && own.parentNode;
  function applyColour(hex, name, save) {
    var c = hexRgb(hex);
    if (c.some(isNaN)) return;
    var tint = INK.map(function (v, i) { return v + (c[i] - v) * 0.16; });
    var onInk = contrast(c, INK);
    var r = doc.style;
    r.setProperty("--venue", hex);
    r.setProperty("--venue-tint", rgbHex(tint));
    r.setProperty("--on-venue", onInk >= 4.5 ? "#0b0b0c" : "#edede8");
    var meta = $('meta[name="theme-color"]');
    if (note) {
      var msg = (name || hex.toUpperCase()) + ": ";
      if (onInk < 3) note.innerHTML = msg + "<b>hard to see on the dark screens.</b> The Branding page would warn you, but it's your call.";
      else if (onInk < 4.5) note.innerHTML = msg + "readable, though small labels on it will be white instead of black.";
      else note.textContent = msg + "easy to read on the dark screens.";
    }
    swBtns.forEach(function (b) { b.setAttribute("aria-checked", b.getAttribute("data-c") === hex ? "true" : "false"); });
    if (ownLbl) ownLbl.classList.toggle("on", !swBtns.some(function (b) { return b.getAttribute("data-c") === hex; }));
    if (own) own.value = hex;
    if (save) store.set("lockin-site-colour", hex);
  }
  // A sample pub (the sample themes that ship with Lock-In) also swaps the simulator's
  // venue logo, name and TV picture. A plain colour puts The Crown back.
  var pubBtns = $$(".pub"), locks = $$(".tv-lock, .ph-lock"), tvScreen = $(".tv-screen");
  var crown = locks.map(function (l) { return l.innerHTML; });
  function applyPub(btn, save) {
    pubBtns.forEach(function (b) { b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
    locks.forEach(function (l, i) {
      if (!btn) { l.innerHTML = crown[i]; return; }
      var img = document.createElement("img"), name = document.createElement("span");
      img.className = "pub-logo"; img.src = btn.getAttribute("data-logo"); img.alt = "";
      name.textContent = btn.getAttribute("data-name");
      l.textContent = "";
      l.appendChild(img); l.appendChild(name);
    });
    if (tvScreen) {
      tvScreen.classList.toggle("has-pub", !!btn);
      tvScreen.style.setProperty("--pub-bg", btn ? 'url("' + btn.getAttribute("data-bg") + '")' : "none");
    }
    if (btn && ownLbl) ownLbl.classList.remove("on");
    if (save) store.set("lockin-site-pub", btn ? btn.getAttribute("data-logo") : "");
  }
  pubBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.getAttribute("aria-pressed") === "true") { applyPub(null, true); applyColour("#7df0c3", "Mint", true); return; }
      applyColour(b.getAttribute("data-c"), b.getAttribute("data-name"), true);
      applyPub(b, true);
      if (note) note.textContent = b.getAttribute("data-name") + ": one of the sample themes. Scroll up to the night to see it on the TV and the phone.";
    });
  });
  swBtns.forEach(function (b) {
    b.addEventListener("click", function () { applyColour(b.getAttribute("data-c"), b.textContent.trim(), true); applyPub(null, true); });
    b.addEventListener("keydown", function (e) {
      var i = swBtns.indexOf(b), d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      var nb = swBtns[(i + d + swBtns.length) % swBtns.length];
      nb.focus(); nb.click();
    });
  });
  if (own) own.addEventListener("input", function () { applyColour(own.value, null, true); applyPub(null, true); });
  var saved = store.get("lockin-site-colour");
  if (saved && /^#[0-9a-f]{6}$/i.test(saved)) {
    var sb = swBtns.filter(function (b) { return b.getAttribute("data-c") === saved; })[0];
    applyColour(saved, sb ? sb.textContent.trim() : null, false);
  }
  var savedPub = store.get("lockin-site-pub");
  var pb = savedPub ? pubBtns.filter(function (b) { return b.getAttribute("data-logo") === savedPub; })[0] : null;
  if (pb) { applyColour(pb.getAttribute("data-c"), pb.getAttribute("data-name"), false); applyPub(pb, false); }

  /* ---------------------------------------------------------------- the Regular types a line */
  var typer = $(".spec-reg .type");
  if (typer) (function () {
    var lines = typer.getAttribute("data-lines").split("|"), li = 0, ci = 0, t = 0, running = false;
    if (reduce.matches) { typer.textContent = lines[0]; return; }
    function step() {
      var line = lines[li];
      if (ci <= line.length) { typer.textContent = line.slice(0, ci++); t = setTimeout(step, 28 + Math.random() * 40); }
      else { t = setTimeout(function () { ci = 0; li = (li + 1) % lines.length; step(); }, 2600); }
    }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) {
        if (es[0].isIntersecting && !running) { running = true; step(); }
        else if (!es[0].isIntersecting && running) { running = false; clearTimeout(t); }
      }).observe(typer);
    } else step();
  })();

  /* ---------------------------------------------------------------- numbers count up */
  var nums = $$("[data-count]");
  if (nums.length && "IntersectionObserver" in window && !reduce.matches) {
    var numIO = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        numIO.unobserve(e.target);
        var el = e.target, to = +el.getAttribute("data-count"), t0 = performance.now(), d = 1200;
        if (to === 0) { el.textContent = "0"; return; }
        (function f(now) { var p = Math.min(1, (now - t0) / d); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); })(t0);
      });
    }, { threshold: 0.6 });
    nums.forEach(function (n) { n.textContent = n.getAttribute("data-count") === "0" ? "0" : "0"; numIO.observe(n); });
  }
})();
