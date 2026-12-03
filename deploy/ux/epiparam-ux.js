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
      "Estimating Rₜ with EpiEstim over sliding windows…",
      "Computing credible intervals for Rₜ…",
      "Drawing Rₜ over time…"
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

  function hook() {
    var $ = window.jQuery;
    if (!$) return setTimeout(hook, 50);
    $(document).on("shiny:busy", onBusy).on("shiny:idle", onIdle);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { enhanceLoader(); hook(); });
  } else { enhanceLoader(); hook(); }
})();
