/* EpiParam UX layer: tells people what the app is doing while they wait.
 *
 * Added to the first page by Nginx (deploy/nginx/*.conf) and served by the app
 * container (deploy/run_app.R); the app's own .Rmd is not changed. It adds:
 *   - a branded loading screen, with changing messages, in place of
 *     rmarkdown's "Please wait..." while the dashboard is built;
 *   - a thin progress bar at the top whenever Shiny is busy;
 *   - a status pill with messages that match the page in use and rotate,
 *     plus the time elapsed;
 *   - a spinner over any output that is recalculating (styles in the .css).
 * Remove the two tags Nginx adds to switch all of it off.
 */
(function () {
  "use strict";

  // ---- phones: keep flexdashboard's desktop layout ---------------------------
  // Below 768 px flexdashboard switches to its own phone layout, which breaks
  // this app (the sidebar, and with it the upload, vanishes; the page grows to
  // ~80,000 px wide). It decides with this one media query, so answer it with
  // "wide screen"; epiparam-mobile.css then reshapes the desktop layout for
  // small screens. Every other media query is answered normally.
  var FD_WIDE = "only screen and (min-width: 768px)";
  var realMatchMedia = window.matchMedia ? window.matchMedia.bind(window) : null;
  if (realMatchMedia) {
    window.matchMedia = function (q) {
      if (q === FD_WIDE) {
        return { matches: true, media: q, onchange: null,
                 addListener: function () {}, removeListener: function () {},
                 addEventListener: function () {}, removeEventListener: function () {},
                 dispatchEvent: function () { return false; } };
      }
      return realMatchMedia(q);
    };
  }
  function isPhone() { return !!(realMatchMedia && realMatchMedia("(max-width: 767.98px)").matches); }

  var LOADER = [
    "Starting your EpiParam session…",
    "Loading the R analysis engine…",
    "Preparing the six analysis pages…",
    "Setting up charts and tables…",
    "Almost ready…"
  ];

  // what each page actually computes (see the .Rmd), in the order it happens
  var STEPS = {
    "incubation-period": [
      "Reading your case data…",
      "Working out exposure-to-onset intervals…",
      "Fitting the distribution by maximum likelihood…",
      "Computing the mean, median and percentiles…",
      "Drawing the distribution plots…"
    ],
    "serial-interval": [
      "Reading the infector–infectee pairs…",
      "Working out onset-to-onset intervals…",
      "Fitting the distribution by maximum likelihood…",
      "Computing the mean, median and percentiles…",
      "Drawing the distribution plots…"
    ],
    // Bayesian pages: the app's own progress box names the real phase
    // ("initializing", "sampling chains", "extracting posteriors"); these follow it
    "bayes-init": [
      "Preparing the data for Stan…",
      "Loading the compiled model…"
    ],
    "bayes-sampling": [
      "Sampling 4 Markov chains…",
      "Exploring the posterior distribution…",
      "Still sampling: more iterations and larger datasets take longer…"
    ],
    "bayes-extract": [
      "Extracting the posterior draws…",
      "Checking convergence (R-hat, effective sample size)…",
      "Summarising medians and 95% credible intervals…"
    ],
    "bayes-draw": [
      "Drawing the posterior and trace plots…",
      "Filling in the results tables…"
    ],
    "r_t": [
      "Building the daily incidence curve…",
      "Estimating Rt with EpiEstim over sliding windows…",
      "Computing credible intervals for Rt…",
      "Drawing Rt over time…"
    ],
    "k": [
      "Reading the transmission chains…",
      "Counting secondary cases per case…",
      "Fitting a negative binomial for k (dispersion)…",
      "Drawing the transmission network…"
    ],
    "default": [
      "Working on it…",
      "Crunching the numbers…",
      "Updating the results…"
    ]
  };

  var ROTATE_MS = 2600, SHOW_AFTER_MS = 450;

  // offsetParent is null for position:fixed elements, so test layout boxes instead
  function visible(e) { return !!(e && e.getClientRects().length); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---- loading screen ------------------------------------------------------
  function enhanceLoader() {
    var box = document.getElementById("rmd_loader");
    if (!box || box.getAttribute("data-epx")) return;
    box.setAttribute("data-epx", "1");
    box.innerHTML = "";
    box.appendChild(el("div", "epx-brand", "EpiParam"));
    box.appendChild(el("div", "epx-spinner"));
    var msg = el("p", "epx-loader-msg", LOADER[0]);
    box.appendChild(msg);
    box.appendChild(el("p", "epx-loader-sub",
      "Epidemiological parameter estimation · usually ready in under 10 seconds"));
    box.style.display = "block"; // rmarkdown otherwise shows it after a delay
    var i = 0;
    var timer = setInterval(function () {
      if (!visible(box)) { clearInterval(timer); return; }
      i = Math.min(i + 1, LOADER.length - 1);
      msg.textContent = LOADER[i];
    }, 1800);
  }

  // ---- which page is in use ------------------------------------------------
  function pageKey() {
    var a = document.querySelector(".navbar a.nav-link.active, .navbar li.active > a");
    var h = ((a && a.getAttribute("href")) || location.hash || "").toLowerCase();
    var progress = document.querySelector(".shiny-progress-notification");
    var ptext = progress ? progress.textContent.toLowerCase() : "";
    if (/bayes/.test(ptext)) {
      if (/extract/.test(ptext)) return "bayes-extract";
      if (/sampling/.test(ptext)) return "bayes-sampling";
      return "bayes-init";
    }
    // a Bayesian page before the app's progress box appears = still preparing;
    // after it has gone = drawing the results
    if (/bayes/.test(h)) return started && Date.now() - started < 2500 ? "bayes-init" : "bayes-draw";
    if (/serial/.test(h)) return "serial-interval";
    if (/incubation/.test(h)) return "incubation-period";
    if (/r_t|section-r-t/.test(h)) return "r_t";
    if (/k-and|r_e/.test(h)) return "k";
    return "default";
  }

  // ---- busy bar and status pill --------------------------------------------
  var bar, pill, pillMsg, pillTime, showTimer, rotTimer, clockTimer, phaseTimer, started, step;

  function build() {
    if (bar) return;
    bar = el("div", "epx-bar");
    pill = el("div", "epx-pill");
    pill.setAttribute("role", "status");
    pill.setAttribute("aria-live", "polite");
    pill.appendChild(el("span", "epx-dot"));
    pillMsg = el("span", "epx-pill-msg");
    pillTime = el("span", "epx-pill-time");
    pill.appendChild(pillMsg);
    pill.appendChild(pillTime);
    document.body.appendChild(bar);
    document.body.appendChild(pill);
  }

  var lastKey;
  function setMessage() {
    var key = pageKey();
    if (key !== lastKey) { lastKey = key; step = 0; } // a new phase starts its own list
    var list = STEPS[key] || STEPS["default"];
    // Bayesian phases cycle until the phase changes; other pages stop on their last step
    var i = /^bayes/.test(key) ? step % list.length : Math.min(step, list.length - 1);
    pillMsg.textContent = list[i];
  }

  function onBusy() {
    build();
    if (started) return;
    started = Date.now();
    step = 0;
    bar.classList.add("epx-on");
    showTimer = setTimeout(function () {
      // the loading screen already speaks while the dashboard is being built
      var loader = document.getElementById("rmd_loader");
      if (visible(loader)) return;
      setMessage();
      pill.classList.add("epx-on");
      rotTimer = setInterval(function () { step++; setMessage(); }, ROTATE_MS);
      // follow phase changes promptly, between rotations
      phaseTimer = setInterval(function () { if (pageKey() !== lastKey) setMessage(); }, 400);
      clockTimer = setInterval(function () {
        var s = Math.round((Date.now() - started) / 1000);
        pillTime.textContent = s >= 3 ? " · " + s + " s" : "";
      }, 500);
    }, SHOW_AFTER_MS);
  }

  function onIdle() {
    if (!bar) return;
    clearTimeout(showTimer); clearInterval(rotTimer); clearInterval(clockTimer); clearInterval(phaseTimer);
    started = null; lastKey = null;
    bar.classList.remove("epx-on");
    pill.classList.remove("epx-on");
    pillTime.textContent = "";
  }

  // ---- empty panels: say what to do next ------------------------------------
  var HINT_NO_DATA_PHONE = "No data yet. Tap “Data & settings” to upload a CSV, " +
    "or to download the mock data and try an example.";
  var HINT_NO_DATA = "No data yet. Upload a CSV with “Choose CSV File” in the sidebar, " +
    "or click “Download Mock Data” to try a ready-made example.";
  var HINT_RUN = "Data loaded. Pick the model and iterations in the sidebar, " +
    "then click “Run Bayesian Model”.";

  function pageOf(node) { return node.closest(".section.level1") || document; }

  function hasFile(page) {
    var t = page.querySelector(".input-group input[type=text][readonly], .input-group input.form-control[type=text]");
    return !!(t && t.value && !/no file/i.test(t.value));
  }

  function isEmpty(stage) {
    if (stage.querySelector("svg, canvas, img, table, iframe")) return false;
    return stage.innerText.replace(/\s/g, "") === "";
  }

  // What each box will hold, by its title (or its tab's label). Every empty box
  // shows a skeleton of its kind and this line, so no box is ever blank.
  var BOXES = [
    [/^sample size/i,            "value", "Observations used in the analysis"],
    [/^cases$/i,                 "value", "Total cases in your incidence data"],
    [/^serial interval$/i,       "value", "Serial interval used to estimate Rt"],
    [/^latest r/i,               "value", "Most recent Rt estimate"],
    [/model fit statistics/i,    "table", "Goodness of fit: AIC, BIC, log-likelihood"],
    [/^model parameters/i,       "table", "Fitted parameters with their uncertainty"],
    [/model statistics/i,        "table", "Posterior medians and 95% credible intervals"],
    [/confidence interval/i,     "table", "95% confidence intervals for k and Re"],
    [/distribution plot/i,       "chart", "Fitted distribution drawn over your data"],
    [/posterior distribution/i,  "chart", "Posterior distribution with its median fit"],
    [/trace plot/i,              "chart", "MCMC chains over iterations, to check mixing"],
    [/convergence/i,             "table", "R-hat, effective sample size, divergences"],
    [/dataset preview/i,         "table", "Your data as the app reads it, row by row"],
    [/network|transmission/i,    "network", "Who infected whom, as a network"],
    [/./,                        "chart", "Results appear here"]
  ];

  function boxLabel(stage) {
    var w = stage.closest(".chart-wrapper");
    var t = w && w.querySelector(".chart-title");
    if (t && t.textContent.trim()) return t.textContent.trim();
    var pane = stage.closest(".tab-pane");
    var a = pane && pane.id && document.querySelector('a[href="#' + pane.id + '"]');
    return a ? a.textContent.trim() : "";
  }

  function boxKind(stage, label) {
    var out = stage.querySelector(".html-widget-output, .shiny-html-output");
    var cls = out ? out.className : "";
    for (var i = 0; i < BOXES.length; i++) if (BOXES[i][0].test(label)) {
      var kind = BOXES[i][1];
      // the widget type wins where the title says nothing about it
      if (i === BOXES.length - 1) kind = /datatables/.test(cls) ? "table" : /visNetwork/.test(cls) ? "network" : "chart";
      return { kind: kind, text: BOXES[i][2] };
    }
  }

  function clearBox(s) {
    ["data-epx-hint", "data-epx-kind", "data-epx-ph", "data-epx-label", "data-epx-title", "data-epx-loading"].forEach(function (a) { s.removeAttribute(a); });
  }

  // a Bayesian run is under way: the app disables its Run button meanwhile
  function running(page) {
    var b = page.querySelector("[id^=run_bayes]");
    return !!(b && b.disabled) || !!document.querySelector(".shiny-progress-notification");
  }

  function markNotes() {
    document.querySelectorAll(".section.sidebar span.value-output:not(.epx-note)").forEach(function (n) {
      if (/^\s*note\s*:/i.test(n.textContent) && !n.querySelector("a, button")) n.classList.add("epx-note");
    });
  }

  // A Bayesian page has run once its results are on screen. The other tabs of
  // that page then hold results too: Shiny only draws a hidden tab when it is
  // opened, so the tab is briefly empty, and must say "loading", never "run".
  // The mark is kept until a different file is uploaded.
  var RESULT_BOX = /model statistics|posterior|trace|convergence/i;

  function fileName(page) {
    var t = page.querySelector(".input-group input[type=text]");
    return t ? t.value : "";
  }

  function hasRun(page) {
    var b = page.querySelector("[id^=run_bayes]");
    if (!b) return false;
    if (page.getAttribute("data-epx-ran") && page.getAttribute("data-epx-ran") !== fileName(page))
      page.removeAttribute("data-epx-ran");
    if (!page.getAttribute("data-epx-ran")) {
      var done = [].some.call(page.querySelectorAll(".chart-stage"), function (s) {
        return RESULT_BOX.test(boxLabel(s)) && !isEmpty(s);
      });
      if (done) page.setAttribute("data-epx-ran", fileName(page));
    }
    return !!page.getAttribute("data-epx-ran");
  }

  function markEmpty() {
    markNotes();
    var pages = [];
    document.querySelectorAll("#__reactivedoc__ .chart-stage").forEach(function (s) {
      if (s.closest(".sidebar") || !visible(s)) return;
      if (!isEmpty(s)) { clearBox(s); return; }
      var page = pageOf(s), label = boxLabel(s), box = boxKind(s, label);
      var ran = hasRun(page);
      var state = !hasFile(page) ? "Waiting for your data"
        : running(page) ? "Being calculated…"
        : ran ? "Loading this view…"
        : page.querySelector("[id^=run_bayes]") ? "Appears after you run the model"
        : "Being calculated…";
      s.setAttribute("data-epx-ph", box.kind);
      s.setAttribute("data-epx-label", box.text + "\n" + state);
      // loading a view that already has results: shimmer, as while computing
      if (ran) s.setAttribute("data-epx-loading", ""); else s.removeAttribute("data-epx-loading");
      var r = s.getBoundingClientRect();
      var entry = pages.filter(function (p) { return p.page === page; })[0];
      if (!entry) pages.push(entry = { page: page, best: null, area: 0 });
      if (r.width * r.height > entry.area) { entry.area = r.width * r.height; entry.best = s; }
    });
    // the largest empty box on the page carries the instruction for the next step
    pages.forEach(function (p) {
      document.querySelectorAll("#__reactivedoc__ [data-epx-hint]").forEach(function (s) {
        if (s !== p.best && pageOf(s) === p.page) { s.removeAttribute("data-epx-hint"); s.removeAttribute("data-epx-kind"); }
      });
      var text = !hasFile(p.page) ? (isPhone() ? HINT_NO_DATA_PHONE : HINT_NO_DATA)
        : running(p.page) || hasRun(p.page) ? null
        : p.page.querySelector("[id^=run_bayes]") ? HINT_RUN : null;
      if (text && p.best && p.area > 20000) {
        p.best.setAttribute("data-epx-hint", text);
        p.best.setAttribute("data-epx-kind", text === HINT_RUN ? "run" : "upload");
      } else if (p.best) { p.best.removeAttribute("data-epx-hint"); p.best.removeAttribute("data-epx-kind"); }
    });
  }

  // ---- count-up for headline numbers (Sample Size, Cases, Latest Rt) ----------
  function countUp(root) {
    root.querySelectorAll("*").forEach(function (n) {
      if (n.children.length) return;
      var txt = n.textContent.trim();
      if (!/^-?\d+(\.\d+)?$/.test(txt) || parseFloat(getComputedStyle(n).fontSize) < 24) return;
      var target = parseFloat(txt), dec = (txt.split(".")[1] || "").length, t0 = null;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      function frame(ts) {
        if (!t0) t0 = ts;
        var k = Math.min(1, (ts - t0) / 700), ease = 1 - Math.pow(1 - k, 3);
        n.textContent = (target * ease).toFixed(dec);
        if (k < 1) requestAnimationFrame(frame); else n.textContent = txt;
      }
      requestAnimationFrame(frame);
    });
  }

  // ---- slow downloads: say they are being prepared ---------------------------
  // these three render a high-resolution image in a hidden browser first
  var SLOW_DOWNLOADS = /download_high_quality|download_full_network/;
  var toast, toastTimer, toastClock;

  function notifyDownload(id) {
    if (!toast) {
      toast = el("div", "epx-pill epx-toast");
      toast.setAttribute("role", "status");
      toast.appendChild(el("span", "epx-dot"));
      toast.appendChild(el("span", "epx-pill-msg"));
      toast.appendChild(el("span", "epx-pill-time"));
      document.body.appendChild(toast);
    }
    var what = /pdf/.test(id) ? "PDF" : "image";
    toast.children[1].textContent = "Preparing a high-resolution " + what +
      "… your download starts by itself, usually within 10–20 s";
    toast.children[2].textContent = "";
    toast.classList.add("epx-on");
    var t0 = Date.now();
    clearInterval(toastClock); clearTimeout(toastTimer);
    toastClock = setInterval(function () {
      toast.children[2].textContent = " · " + Math.round((Date.now() - t0) / 1000) + " s";
    }, 1000);
    toastTimer = setTimeout(function () { toast.classList.remove("epx-on"); clearInterval(toastClock); }, 25000);
  }

  // ---- phones: the sidebar becomes a slide-in panel ------------------------------
  // A floating button opens it; it closes on the backdrop, after a file is
  // chosen, after Run, and on a page switch. Wider screens are unaffected.
  var fab, backdrop;
  function drawer(open) {
    document.body.classList.toggle("epx-drawer-open", !!open);
    if (fab) {
      fab.setAttribute("aria-expanded", open ? "true" : "false");
      fab.lastChild.textContent = open ? "Close" : "Data & settings";
    }
  }
  function buildDrawer() {
    if (fab || !document.querySelector("#__reactivedoc__ .section.sidebar")) return;
    backdrop = el("div", "epx-backdrop");
    backdrop.addEventListener("click", function () { drawer(false); });
    fab = el("button", "epx-fab");
    fab.type = "button";
    fab.setAttribute("aria-label", "Data and settings");
    fab.setAttribute("aria-expanded", "false");
    fab.appendChild(el("span", "epx-fab-icon"));
    fab.appendChild(el("span", "epx-fab-text", "Data & settings"));
    fab.addEventListener("click", function () { drawer(!document.body.classList.contains("epx-drawer-open")); });
    document.body.appendChild(backdrop);
    document.body.appendChild(fab);
    document.addEventListener("change", function (e) {
      if (isPhone() && e.target.matches && e.target.matches(".section.sidebar input[type=file]"))
        setTimeout(function () { drawer(false); }, 700);
    }, true);
    document.addEventListener("click", function (e) {
      if (isPhone() && e.target.closest && e.target.closest("[id^=run_bayes]")) drawer(false);
    }, true);
    // widgets size themselves to the new card sizes
    window.dispatchEvent(new Event("resize"));
  }

  // each card says what it holds, so the phone layout can size it
  function tagCards() {
    document.querySelectorAll("#__reactivedoc__ .chart-wrapper:not([data-epx-card])").forEach(function (w) {
      var s = w.querySelector(".chart-stage");
      if (!s) return;
      var b = boxKind(s, boxLabel(s));
      w.setAttribute("data-epx-card", w.closest(".nav-tabs-custom") ? "tabbed" : b.kind);
    });
  }

  function hook() {
    var $ = window.jQuery;
    if (!$) return setTimeout(hook, 50);
    $(document).on("shiny:busy", onBusy).on("shiny:idle", onIdle);
    $(document).on("click", "a.shiny-download-link", function () {
      if (SLOW_DOWNLOADS.test(this.id || "")) notifyDownload(this.id);
    });
    // panels change on upload, on runs and on page switches; a light poll is enough
    setInterval(function () { markEmpty(); tagCards(); buildDrawer(); }, 1000);

    // motion: a result fades in when it arrives, and big numbers count up
    $(document).on("shiny:value", function (e) {
      var out = e.target;
      setTimeout(function () {
        out.classList.remove("epx-fresh"); void out.offsetWidth; out.classList.add("epx-fresh");
        countUp(out);
        var s = out.closest(".chart-stage"); if (s) clearBox(s);
      }, 0);
    });
    // motion: the cards of a page slide in, one after another, when it opens
    $(document).on("shown.bs.tab", ".navbar a", function () {
      var page = document.querySelector(this.getAttribute("href"));
      if (!page) return;
      page.classList.remove("epx-enter"); void page.offsetWidth; page.classList.add("epx-enter");
      drawer(false);
      if (isPhone()) window.scrollTo(0, 0);
      markEmpty();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { enhanceLoader(); hook(); });
  } else { enhanceLoader(); hook(); }
})();
