const entries = [];
let drawerRefs = null;
const origConsoleError = console.error.bind(console);

function formatEntry(errOrMsg, stack = "") {
  const ts = new Date().toISOString();
  let message = "";
  let trace = stack;
  if (errOrMsg instanceof Error) {
    message = errOrMsg.message || String(errOrMsg);
    trace = trace || errOrMsg.stack || "";
  } else {
    message = typeof errOrMsg === "string" ? errOrMsg : JSON.stringify(errOrMsg);
  }
  return { ts, message, stack: trace };
}

function renderEntries() {
  if (!drawerRefs) return;
  drawerRefs.countEl.textContent = String(entries.length);
  drawerRefs.entriesEl.textContent = "";
  for (const item of entries) {
    const row = document.createElement("div");
    row.className = "debug-entry";
    const head = document.createElement("div");
    head.textContent = `[${item.ts}] ${item.message}`;
    row.appendChild(head);
    if (item.stack) {
      const pre = document.createElement("div");
      pre.textContent = item.stack;
      row.appendChild(pre);
    }
    drawerRefs.entriesEl.appendChild(row);
  }
}

export function setDebugOpen(open) {
  if (!drawerRefs) return;
  drawerRefs.panelEl.hidden = !open;
  drawerRefs.actionsEl.hidden = !open;
  drawerRefs.toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
}

export function logDebug(errOrMsg, stack = "", autoOpen = false) {
  entries.push(formatEntry(errOrMsg, stack));
  if (entries.length > 200) entries.shift();
  renderEntries();
  if (autoOpen) setDebugOpen(true);
}

export function clearDebug() {
  entries.length = 0;
  renderEntries();
}

export function initDebug() {
  drawerRefs = {
    toggleBtn: document.getElementById("debug-toggle-btn"),
    countEl: document.getElementById("debug-count"),
    actionsEl: document.getElementById("debug-actions"),
    panelEl: document.getElementById("debug-panel"),
    entriesEl: document.getElementById("debug-entries"),
    copyBtn: document.getElementById("debug-copy-btn"),
    clearBtn: document.getElementById("debug-clear-btn"),
    closeBtn: document.getElementById("debug-close-btn"),
  };

  drawerRefs.toggleBtn.addEventListener("click", () => {
    setDebugOpen(drawerRefs.panelEl.hidden);
  });
  drawerRefs.closeBtn.addEventListener("click", () => setDebugOpen(false));
  drawerRefs.clearBtn.addEventListener("click", () => clearDebug());
  drawerRefs.copyBtn.addEventListener("click", async () => {
    const text = entries
      .map((e) => `[${e.ts}] ${e.message}${e.stack ? "\n" + e.stack : ""}`)
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text || "(empty)");
      drawerRefs.copyBtn.textContent = "Copied";
      setTimeout(() => {
        drawerRefs.copyBtn.textContent = "Copy all";
      }, 1500);
    } catch {
      logDebug("Clipboard copy failed in this browser context.");
    }
  });

  window.addEventListener("error", (event) => {
    const stack = event.error && event.error.stack
      ? event.error.stack
      : `${event.filename || ""}:${event.lineno || 0}:${event.colno || 0}`;
    logDebug(event.message || "Unhandled script error", stack, true);
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || "Unhandled promise rejection");
    const stack = reason instanceof Error ? reason.stack || "" : "";
    logDebug(msg, stack, true);
  });

  console.error = (...args) => {
    origConsoleError(...args);
    const firstErr = args.find((a) => a instanceof Error);
    const msg = args.map((a) => (a instanceof Error ? a.message : String(a))).join(" ");
    logDebug(msg, firstErr ? firstErr.stack || "" : "", false);
  };
}
