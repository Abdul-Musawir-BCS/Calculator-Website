// =============================================================
// Calc Studio — script.js
// Handles: page navigation, basic & scientific calculator input
// building (no computation — backend hooks are marked below),
// GPA row management (placeholder calculation), and the bottom
// control bar (theme, key sound, copy, clear, session counter).
// =============================================================

(() => {
  "use strict";

  /* ----------------------------------------------------------
     Top banner dismiss
  ---------------------------------------------------------- */
  const topBanner = document.getElementById("topBanner");
  const bannerCloseBtn = document.getElementById("bannerCloseBtn");
  bannerCloseBtn.addEventListener("click", () => {
    topBanner.classList.add("hidden");
  });

  /* ----------------------------------------------------------
     Page metadata + navigation
  ---------------------------------------------------------- */
  const PAGES = {
    home: {
      title: "Calc Studio",
      subtitle: "every calculator you need, in one clean space",
      bb: "Home"
    },
    basic: {
      title: "Basic Calculator",
      subtitle: "quick everyday arithmetic",
      bb: "Basic Calculator"
    },
    gpa: {
      title: "GPA Calculator",
      subtitle: "track your semester grades",
      bb: "GPA Calculator"
    },
    scientific: {
      title: "Scientific Calculator",
      subtitle: "sin, cos, log, roots, powers & more",
      bb: "Scientific Calculator"
    }
  };

  const navButtons = document.querySelectorAll("[data-target]");
  const pages = document.querySelectorAll(".page");
  const pageTitle = document.getElementById("pageTitle");
  const pageSubtitle = document.getElementById("pageSubtitle");
  const bbSub = document.getElementById("bbSub");
  const backBtn = document.getElementById("backBtn");

  let currentPage = "home";
  let calculationCount = 0;

  function goToPage(target) {
    if (!PAGES[target]) return;
    currentPage = target;

    pages.forEach(p => p.classList.toggle("active", p.id === `page-${target}`));

    document.querySelectorAll(".nav-item").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.target === target);
    });

    pageTitle.textContent = PAGES[target].title;
    pageSubtitle.textContent = PAGES[target].subtitle;
    bbSub.textContent = PAGES[target].bb;
  }

  navButtons.forEach(btn => {
    btn.addEventListener("click", () => goToPage(btn.dataset.target));
  });

  backBtn.addEventListener("click", () => goToPage("home"));

  /* ----------------------------------------------------------
     Sound feedback (Web Audio) for button presses
  ---------------------------------------------------------- */
  let audioCtx = null;
  let soundEnabled = true;
  let keyVolume = 0.35;

  function playClick() {
    if (!soundEnabled) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = 720;
      gain.gain.value = keyVolume * 0.2;
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.08);
      osc.stop(audioCtx.currentTime + 0.09);
    } catch (e) {
      /* Web Audio unsupported — fail silently */
    }
  }

  const soundToggleBtn = document.getElementById("soundToggleBtn");
  const soundIcon = document.getElementById("soundIcon");
  soundToggleBtn.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    soundToggleBtn.classList.toggle("muted", !soundEnabled);
    soundIcon.style.opacity = soundEnabled ? "1" : "0.4";
    showToast(soundEnabled ? "Key sound on" : "Key sound off");
  });

  const volumeSlider = document.getElementById("volumeSlider");
  volumeSlider.addEventListener("input", e => {
    keyVolume = parseFloat(e.target.value);
  });

  /* ----------------------------------------------------------
     Toast helper
  ---------------------------------------------------------- */
  const toastEl = document.getElementById("toast");
  let toastTimer = null;

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }

  /* ----------------------------------------------------------
     Theme toggle
  ---------------------------------------------------------- */
  const themeToggle = document.getElementById("themeToggle");
  themeToggle.addEventListener("click", () => {
    document.body.classList.toggle("theme-light");
  });

  /* ----------------------------------------------------------
     Info button
  ---------------------------------------------------------- */
  document.getElementById("infoBtn").addEventListener("click", () => {
    showToast("Calc Studio — Basic, GPA & Scientific calculators in one workspace");
  });

  /* ----------------------------------------------------------
     Session counter (used by the "New Calculation" pill and
     whenever an equals button is pressed)
  ---------------------------------------------------------- */
  const sessionCount = document.getElementById("sessionCount");

  function bumpSessionCount() {
    calculationCount += 1;
    sessionCount.textContent = `${calculationCount} calculation${calculationCount === 1 ? "" : "s"}`;
  }

  document.getElementById("newCalcBtn").addEventListener("click", () => {
    goToPage("basic");
    clearBasic();
  });

  /* ----------------------------------------------------------
     Number formatting — trims floating-point noise like
     0.1 + 0.2 === 0.30000000000000004 down to something clean.
  ---------------------------------------------------------- */
  function formatNumber(num) {
    if (typeof num !== "number" || !isFinite(num)) return String(num);
    const rounded = parseFloat(num.toPrecision(12));
    return String(rounded);
  }

  /* ----------------------------------------------------------
     Generic calculator engine (shared shape/behaviour for
     Basic + Scientific calculators). Building the expression is
     handled here; pressing "=" sends it to the Flask backend
     at /calculate for evaluation.
  ---------------------------------------------------------- */
  function buildCalculator(gridEl, expressionEl, resultEl) {
    let expression = "";
    let showingResult = false;

    function render() {
      expressionEl.textContent = expression || "\u00A0";
      if (!showingResult) {
        resultEl.textContent = expression ? expression : "0";
        resultEl.classList.remove("calc-result-error");
      }
    }

    async function submitExpression() {
      if (!expression) return;

      resultEl.textContent = "…";
      resultEl.classList.remove("calc-result-error");

      try {
        const res = await fetch("/calculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expression })
        });
        const data = await res.json();

        if (!res.ok || data.error) {
          resultEl.textContent = data.error || "Invalid expression";
          resultEl.classList.add("calc-result-error");
          showingResult = true;
          return;
        }

        resultEl.textContent = formatNumber(data.answer);
        showingResult = true;
        bumpSessionCount();
      } catch (err) {
        resultEl.textContent = "Couldn't reach the server";
        resultEl.classList.add("calc-result-error");
        showingResult = true;
      }
    }

    gridEl.addEventListener("click", e => {
      const btn = e.target.closest(".calc-btn");
      if (!btn) return;
      playClick();

      const action = btn.dataset.action;
      const value = btn.dataset.value;

      if (action === "clear") {
        expression = "";
        showingResult = false;
        render();
        return;
      }

      if (action === "delete") {
        expression = expression.slice(0, -1);
        showingResult = false;
        render();
        return;
      }

      if (action === "equals") {
        submitExpression();
        return;
      }

      if (value !== undefined) {
        // Starting to type again right after a result clears the slate,
        // like a normal calculator.
        if (showingResult) {
          expression = "";
          showingResult = false;
        }
        expression += value;
        render();
      }
    });

    return {
      clear: () => { expression = ""; showingResult = false; render(); }
    };
  }

  const basicCalc = buildCalculator(
    document.getElementById("basicGrid"),
    document.getElementById("basicExpression"),
    document.getElementById("basicResult")
  );

  const sciCalc = buildCalculator(
    document.getElementById("sciGrid"),
    document.getElementById("sciExpression"),
    document.getElementById("sciResult")
  );

  function clearBasic() { basicCalc.clear(); }

  /* "Run" pill in the topbar triggers equals on whichever
     calculator page is currently open. */
  document.getElementById("runBtn").addEventListener("click", () => {
    const targetGrid = currentPage === "scientific"
      ? document.getElementById("sciGrid")
      : document.getElementById("basicGrid");
    const equalsBtn = targetGrid.querySelector('[data-action="equals"]');
    if (equalsBtn) equalsBtn.click();
  });

  /* ----------------------------------------------------------
     GPA Calculator — dynamic course rows
  ---------------------------------------------------------- */
  const gpaRows = document.getElementById("gpaRows");
  const gpaResultValue = document.getElementById("gpaResultValue");
  let rowId = 0;

  function addCourseRow() {
    rowId += 1;
    const row = document.createElement("div");
    row.className = "gpa-row";
    row.dataset.rowId = String(rowId);
    row.innerHTML = `
      <input type="text" class="course-name" placeholder="e.g. Data Structures" aria-label="Course name">
      <input type="number" class="course-credits" placeholder="3" min="0" step="0.5" aria-label="Credit hours">
      <select class="course-grade" aria-label="Grade">
        <option value="4">A</option>
        <option value="3.7">A-</option>
        <option value="3.3">B+</option>
        <option value="3">B</option>
        <option value="2.7">B-</option>
        <option value="2.3">C+</option>
        <option value="2">C</option>
        <option value="1.7">C-</option>
        <option value="1">D</option>
        <option value="0">F</option>
      </select>
      <button class="row-remove-btn" title="Remove this course" aria-label="Remove course">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      </button>
    `;
    gpaRows.appendChild(row);

    row.querySelector(".row-remove-btn").addEventListener("click", () => {
      if (gpaRows.children.length > 1) {
        row.remove();
      } else {
        showToast("At least one course row is required");
      }
    });
  }

  document.getElementById("addCourseBtn").addEventListener("click", () => {
    addCourseRow();
    playClick();
  });

  document.getElementById("removeCourseBtn").addEventListener("click", () => {
    if (gpaRows.children.length > 1) {
      gpaRows.removeChild(gpaRows.lastElementChild);
    } else {
      showToast("At least one course row is required");
    }
    playClick();
  });

  document.getElementById("calcGpaBtn").addEventListener("click", async () => {
    playClick();

    const courses = Array.from(gpaRows.children).map(row => ({
      name: row.querySelector(".course-name").value.trim(),
      credit: row.querySelector(".course-credits").value,
      grade: row.querySelector(".course-grade").value
    }));

    const hasEmptyCredit = courses.some(c => c.credit === "" || Number(c.credit) <= 0);
    if (hasEmptyCredit) {
      showToast("Enter credit hours (greater than 0) for every course");
      return;
    }

    gpaResultValue.textContent = "…";

    try {
      const res = await fetch("/gpa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courses })
      });
      const data = await res.json();

      if (!res.ok || data.error) {
        gpaResultValue.textContent = "—";
        showToast(data.error || "Couldn't calculate GPA");
        return;
      }

      gpaResultValue.textContent = data.gpa;
      bumpSessionCount();
      showToast("GPA calculated");
    } catch (err) {
      gpaResultValue.textContent = "—";
      showToast("Couldn't reach the server");
    }
  });

  // Start the GPA table with a single row
  addCourseRow();

  /* ----------------------------------------------------------
     Home page feature cards double as navigation (data-target
     is already wired up above via navButtons, since feature
     cards and sidebar quick-access items share the same
     [data-target] attribute).
  ---------------------------------------------------------- */

  /* ----------------------------------------------------------
     Bottom bar: clear + copy
  ---------------------------------------------------------- */
  document.getElementById("clearHistoryBtn").addEventListener("click", () => {
    basicCalc.clear();
    sciCalc.clear();
    showToast("All calculator fields cleared");
  });

  document.getElementById("copyResultBtn").addEventListener("click", () => {
    const resultEl = currentPage === "scientific"
      ? document.getElementById("sciResult")
      : document.getElementById("basicResult");
    const text = resultEl ? resultEl.textContent : "";

    if (navigator.clipboard && text) {
      navigator.clipboard.writeText(text)
        .then(() => showToast("Copied to clipboard"))
        .catch(() => showToast("Could not copy — try selecting manually"));
    } else {
      showToast("Nothing to copy yet");
    }
  });

  /* ----------------------------------------------------------
     Init
  ---------------------------------------------------------- */
  goToPage("home");
})();