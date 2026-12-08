import { el } from "./ui.js";
import { logDebug } from "./debug.js";

export const MAX_FILE_BYTES = 100 * 1024 * 1024;

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function readFileBytes(file) {
  const buf = await file.arrayBuffer();
  return new Uint8Array(buf);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBytes(bytes, filename, mime = "application/pdf") {
  const blob = new Blob([bytes], { type: mime });
  downloadBlob(blob, filename);
}

export function downloadText(text, filename) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  downloadBlob(blob, filename);
}

export function baseName(filename) {
  const name = String(filename || "document").replace(/\.[^/.]+$/, "");
  return name || "document";
}

export function validateFiles(fileList, acceptSpec = {}, maxBytes = MAX_FILE_BYTES) {
  const files = Array.from(fileList || []);
  const exts = (acceptSpec.extensions || []).map((e) => e.toLowerCase());
  const mimes = (acceptSpec.mimes || []).map((m) => m.toLowerCase());
  const accepted = [];
  const rejected = [];

  for (const file of files) {
    const ext = file.name.includes(".")
      ? `.${file.name.split(".").pop().toLowerCase()}`
      : "";
    const mime = (file.type || "").toLowerCase();

    const extOk = exts.length === 0 || exts.includes(ext);
    const mimeOk =
      mimes.length === 0 ||
      !mime ||
      mimes.some((m) => (m.endsWith("/*") ? mime.startsWith(m.slice(0, -1)) : mime === m));

    if (!extOk || !mimeOk) {
      rejected.push({
        name: file.name,
        reason: `Unsupported type (${ext || mime || "unknown"}). Allowed: ${exts.join(", ") || mimes.join(", ")}`,
      });
      continue;
    }
    if (file.size === 0) {
      rejected.push({ name: file.name, reason: "File is empty (0 bytes)." });
      continue;
    }
    if (file.size > maxBytes) {
      rejected.push({
        name: file.name,
        reason: `File size ${formatBytes(file.size)} exceeds the ${formatBytes(maxBytes)} limit.`,
      });
      continue;
    }
    accepted.push(file);
  }
  return { accepted, rejected };
}

export function createDropzone({
  id = "dropzone",
  acceptAttr = ".pdf,application/pdf",
  acceptSpec = { extensions: [".pdf"], mimes: ["application/pdf"] },
  multiple = false,
  label = "Drop PDF here or click to browse",
  hint = "Maximum file size: 100 MB. Files stay on your device.",
  onFiles,
}) {
  const input = el("input", {
    type: "file",
    accept: acceptAttr,
    multiple: multiple ? true : false,
    className: "sr-only",
    id: `${id}-input`,
  });

  const titleEl = el("strong", { text: label });
  const hintEl = el("span", { className: "subtitle", text: hint });
  const rejectedEl = el("div", { className: "alert alert-error", hidden: true });

  const zone = el(
    "div",
    {
      className: "dropzone empty",
      role: "button",
      tabindex: "0",
      "aria-label": label,
    },
    titleEl,
    hintEl,
    input
  );

  function setState(state, message) {
    zone.className = `dropzone ${state}`;
    if (message) titleEl.textContent = message;
  }

  function showRejected(rejected) {
    rejectedEl.textContent = "";
    if (!rejected.length) {
      rejectedEl.hidden = true;
      return;
    }
    rejectedEl.hidden = false;
    rejectedEl.appendChild(el("div", { text: "Some files were rejected:" }));
    const ul = el("ul", { style: "margin:4px 0 0 18px;padding:0;text-align:left;" });
    for (const r of rejected) {
      ul.appendChild(el("li", { text: `${r.name}: ${r.reason}` }));
    }
    rejectedEl.appendChild(ul);
  }

  async function handleIncoming(fileList) {
    const { accepted, rejected } = validateFiles(fileList, acceptSpec);
    showRejected(rejected);
    if (!accepted.length) {
      if (rejected.length) setState("error", "No valid files selected");
      return;
    }
    const chosen = multiple ? accepted : [accepted[0]];
    setState("loading", "Loading file...");
    try {
      await onFiles(chosen);
      setState("success", multiple ? `${chosen.length} file(s) ready` : `${chosen[0].name} ready`);
    } catch (err) {
      setState("error", err && err.message ? err.message : "Failed to load file");
      logDebug(err instanceof Error ? err : new Error(String(err)), err && err.stack ? err.stack : "");
    }
  }

  zone.addEventListener("click", (e) => {
    if (e.target !== input) input.click();
  });
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      input.click();
    }
  });
  input.addEventListener("change", async () => {
    if (input.files && input.files.length) {
      await handleIncoming(input.files);
      input.value = "";
    }
  });
  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("drag-over");
  });
  zone.addEventListener("dragleave", () => {
    zone.classList.remove("drag-over");
  });
  zone.addEventListener("drop", async (e) => {
    e.preventDefault();
    zone.classList.remove("drag-over");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      await handleIncoming(e.dataTransfer.files);
    }
  });

  const wrapper = el("div", {}, zone, rejectedEl);
  return { wrapper, zone, setState, reset: () => setState("empty", label) };
}
