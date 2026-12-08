import { logDebug } from "./debug.js";

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === "className") node.className = val;
      else if (key === "text") node.textContent = String(val);
      else if (key === "dataset" && typeof val === "object") {
        for (const [dk, dv] of Object.entries(val)) node.dataset[dk] = String(dv);
      } else if (key.startsWith("on") && typeof val === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (val === true) {
        node.setAttribute(key, "");
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" || typeof child === "number"
      ? document.createTextNode(String(child))
      : child);
  }
  return node;
}

export function announce(msg) {
  const status = document.getElementById("aria-status");
  if (status) status.textContent = msg;
}

export function showToast(msg, durationMs = 2800) {
  const host = document.getElementById("toast-container");
  if (!host) return;
  const toast = el("div", { className: "toast", text: msg });
  host.appendChild(toast);
  announce(msg);
  setTimeout(() => {
    toast.remove();
  }, durationMs);
}

export function showAlert(target, msg, kind = "info") {
  if (!target) return;
  target.textContent = "";
  if (!msg) {
    target.hidden = true;
    return;
  }
  target.hidden = false;
  target.className = `alert alert-${kind}`;
  target.textContent = msg;
  announce(msg);
}

let activeModalClose = null;

export function isModalOpen() {
  const root = document.getElementById("modal-root");
  return Boolean(root && !root.hidden);
}

export function closeModal() {
  const root = document.getElementById("modal-root");
  if (!root || root.hidden) return;
  root.hidden = true;
  root.textContent = "";
  if (typeof activeModalClose === "function") {
    const fn = activeModalClose;
    activeModalClose = null;
    fn();
  }
}

export function openModal({ title, bodyNodes = [], onClose = null }) {
  const root = document.getElementById("modal-root");
  if (!root) return;
  root.textContent = "";
  activeModalClose = onClose;

  const closeBtn = el("button", {
    type: "button",
    className: "btn btn-sm btn-secondary",
    text: "Close",
    onClick: () => closeModal(),
  });

  const header = el(
    "div",
    { className: "row", style: "justify-content:space-between;margin-bottom:12px;" },
    el("h3", { style: "margin:0;", text: title }),
    closeBtn
  );

  const card = el("div", { className: "modal-card", role: "dialog", "aria-modal": "true" }, header, ...bodyNodes);
  root.appendChild(card);
  root.hidden = false;
  root.onclick = (e) => {
    if (e.target === root) closeModal();
  };
  closeBtn.focus();
}

export function createDisclosure(summaryText, open = false) {
  const body = el("div", { className: "disclosure-body" });
  const details = el(
    "details",
    { className: "disclosure", open: open ? true : false },
    el("summary", { text: summaryText }),
    body
  );
  return { details, body };
}

export function createProgressBar() {
  const fill = el("div", { className: "progress-bar" });
  const label = el("div", { className: "subtitle", style: "font-size:0.875rem;margin-bottom:4px;" });
  const root = el("div", { hidden: true, style: "margin:12px 0;" }, label, el("div", { className: "progress-wrap" }, fill));
  return {
    root,
    set(percent, text = "") {
      root.hidden = false;
      const pct = Math.max(0, Math.min(100, Math.round(percent)));
      fill.style.width = `${pct}%`;
      label.textContent = text ? `${text} (${pct}%)` : `${pct}%`;
    },
    hide() {
      root.hidden = true;
      fill.style.width = "0%";
      label.textContent = "";
    },
  };
}

export async function runSafely(alertEl, busyBtn, fn) {
  const prevText = busyBtn ? busyBtn.textContent : "";
  if (busyBtn) busyBtn.disabled = true;
  try {
    return await fn();
  } catch (err) {
    const msg = err && err.message ? err.message : "Something went wrong while processing.";
    showAlert(alertEl, msg, "error");
    logDebug(err instanceof Error ? err : new Error(msg), err && err.stack ? err.stack : "");
    return null;
  } finally {
    if (busyBtn) {
      busyBtn.disabled = false;
      if (prevText) busyBtn.textContent = prevText;
    }
  }
}
