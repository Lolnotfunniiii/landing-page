import { initTheme } from "./theme.js";
import { initDebug, logDebug } from "./debug.js";
import { el, openModal, closeModal, isModalOpen, announce } from "./ui.js";

const TOOL_MODULES = [
  "./tools/merge.js",
  "./tools/split.js",
  "./tools/rotate-reorder.js",
  "./tools/numbers-watermark.js",
  "./tools/images-to-pdf.js",
  "./tools/pdf-to-jpg.js",
  "./tools/light-compress.js",
  "./tools/ocr.js",
  "./tools/crop.js",
  "./tools/metadata.js",
  "./tools/grayscale.js",
  "./tools/flatten.js",
  "./tools/edit-pdf.js",
];

const GROUP_ORDER = ["Organize", "Edit", "Convert", "Optimize"];

let loadedTools = [];
let currentStep = 1;
let activeTool = null;
let activeCleanup = null;
let activeStepBack = null;

function checkGlobals() {
  const required = [
    { name: "PDFLib", label: "pdf-lib (PDFLib)" },
    { name: "pdfjsLib", label: "pdf.js (pdfjsLib)" },
    { name: "Tesseract", label: "tesseract.js (Tesseract)" },
    { name: "JSZip", label: "JSZip" },
  ];
  const missing = required.filter((lib) => typeof window[lib.name] === "undefined");
  if (typeof window.pdfjsLib !== "undefined") {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }
  if (missing.length > 0) {
    const names = missing.map((m) => m.label).join(", ");
    const msg = `Failed to load required libraries: ${names}. Check your internet connection or CDN access.`;
    const banner = document.getElementById("startup-banner");
    if (banner) {
      banner.textContent = msg;
      banner.hidden = false;
    }
    logDebug(msg);
    console.error(msg);
  }
}

function setStep(step) {
  currentStep = step;
  document.querySelectorAll(".step-pill").forEach((pill) => {
    const s = Number(pill.dataset.step);
    pill.classList.toggle("active", s === step);
    pill.classList.toggle("done", s < step);
  });
}

function showHome() {
  if (typeof activeCleanup === "function") {
    try { activeCleanup(); } catch { /* ignore */ }
  }
  activeCleanup = null;
  activeStepBack = null;
  activeTool = null;
  document.getElementById("tool-workspace").textContent = "";
  document.getElementById("tool-view").hidden = true;
  document.getElementById("home-view").hidden = false;
  setStep(1);
  announce("Returned to tool list");
}

function openTool(tool) {
  if (typeof activeCleanup === "function") {
    try { activeCleanup(); } catch { /* ignore */ }
  }
  activeCleanup = null;
  activeStepBack = null;
  activeTool = tool;

  document.getElementById("home-view").hidden = true;
  document.getElementById("tool-view").hidden = false;
  document.getElementById("active-tool-title").textContent = tool.title;
  document.getElementById("active-tool-desc").textContent = tool.description;
  setStep(2);

  const workspace = document.getElementById("tool-workspace");
  workspace.textContent = "";

  const ctx = {
    setStep,
    onCleanup(fn) { activeCleanup = fn; },
    onStepBack(fn) { activeStepBack = fn; },
    goHome: showHome,
  };

  try {
    tool.mount(workspace, ctx);
    announce(`Opened ${tool.title}`);
  } catch (err) {
    logDebug(err instanceof Error ? err : new Error(String(err)), err && err.stack ? err.stack : "");
    workspace.appendChild(
      el("div", {
        className: "alert alert-error",
        text: `Could not open ${tool.title}: ${err && err.message ? err.message : "Unknown error"}`,
      })
    );
  }
}

function handleBack() {
  if (isModalOpen()) {
    closeModal();
    return;
  }
  if (!activeTool) return;
  if (currentStep === 3 && typeof activeStepBack === "function") {
    activeStepBack();
    setStep(2);
    return;
  }
  showHome();
}

function renderToolGrid(query = "") {
  const groupsHost = document.getElementById("tool-groups");
  const emptyMsg = document.getElementById("no-tools-msg");
  groupsHost.textContent = "";
  const q = query.trim().toLowerCase();

  let totalShown = 0;
  for (const groupName of GROUP_ORDER) {
    const items = loadedTools.filter((t) => {
      if (t.group !== groupName) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.group.toLowerCase().includes(q)
      );
    });
    if (!items.length) continue;

    totalShown += items.length;
    const grid = el(
      "div",
      { className: "tool-grid" },
      items.map((tool) =>
        el(
          "button",
          {
            type: "button",
            className: "tool-card",
            onClick: () => openTool(tool),
          },
          el("span", { className: "tool-card-title", text: tool.title }),
          el("span", { className: "tool-card-desc", text: tool.description })
        )
      )
    );
    groupsHost.appendChild(
      el(
        "section",
        { className: "tool-group" },
        el("h2", { className: "tool-group-title", text: groupName }),
        grid
      )
    );
  }
  emptyMsg.hidden = totalShown > 0;
}

async function loadTools() {
  const results = [];
  for (const modPath of TOOL_MODULES) {
    try {
      const mod = await import(modPath);
      const tool = mod.default;
      if (tool && tool.id && typeof tool.mount === "function") {
        results.push(tool);
      }
    } catch (err) {
      // Tools not yet created or broken fail gracefully without breaking other tools
      logDebug(`Skipped tool module ${modPath}: ${err && err.message ? err.message : err}`);
    }
  }
  loadedTools = results;
  renderToolGrid("");
}

function showPrivacyModal() {
  openModal({
    title: "Privacy Note",
    bodyNodes: [
      el("p", {
        text: "All PDF editing, merging, splitting, compression, and metadata operations run 100% locally in your browser using JavaScript. Your files never leave your device and are never uploaded to any server.",
      }),
      el("p", {
        text: "Exception for OCR language downloads: Tesseract.js runs OCR locally on your device, but the first time you use a language (English, Hindi, or Tamil), it downloads that language's traineddata file from the public CDN.",
      }),
      el("p", {
        className: "subtitle",
        text: "No analytics, cookies, or tracking scripts are used. Theme preference is stored locally in localStorage.",
      }),
    ],
  });
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = (target.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function bootstrap() {
  initDebug();
  initTheme(document.getElementById("theme-select"));
  checkGlobals();
  setStep(1);

  document.getElementById("brand-home-btn").addEventListener("click", showHome);
  document.getElementById("back-btn").addEventListener("click", handleBack);
  document.getElementById("privacy-note-btn").addEventListener("click", showPrivacyModal);

  const searchInput = document.getElementById("tool-search");
  searchInput.addEventListener("input", () => renderToolGrid(searchInput.value));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (isModalOpen()) {
        closeModal();
        return;
      }
      if (!isTypingTarget(e.target) && activeTool) {
        handleBack();
      }
    }
  });

  loadTools();
}

bootstrap();
