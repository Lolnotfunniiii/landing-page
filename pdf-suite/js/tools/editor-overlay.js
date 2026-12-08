import { el, openModal, closeModal } from "../ui.js";
import { releaseCanvas } from "../pdfutil.js";

export function imageFileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const mime = (file.type || "").toLowerCase();
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || 200;
        const h = img.naturalHeight || 200;
        if (mime === "image/png" || mime === "image/jpeg" || mime === "image/jpg") {
          const reader = new FileReader();
          reader.onload = () => { URL.revokeObjectURL(url); resolve({ dataUrl: reader.result, w, h }); };
          reader.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read image file.")); };
          reader.readAsDataURL(file);
          return;
        }
        const c = document.createElement("canvas");
        const scale = Math.max(w, h) > 2048 ? 2048 / Math.max(w, h) : 1;
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL("image/png");
        releaseCanvas(c);
        URL.revokeObjectURL(url);
        resolve({ dataUrl, w: c.width, h: c.height });
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not load image.")); };
    img.src = url;
  });
}

function guessStandardFont(fontName, styles) {
  const fam = String((styles && styles[fontName] && styles[fontName].fontFamily) || fontName || "").toLowerCase();
  if (fam.includes("mono") || fam.includes("courier")) return "Courier";
  if ((fam.includes("serif") && !fam.includes("sans")) || fam.includes("times")) return "TimesRoman";
  return "Helvetica";
}

export async function extractTextBoxes(jsPage) {
  const vp1 = jsPage.getViewport({ scale: 1 });
  const content = await jsPage.getTextContent();
  const boxes = [];

  for (const item of content.items || []) {
    if (!item.str || !item.str.trim()) continue;
    const tx = window.pdfjsLib.Util.transform(vp1.transform, item.transform);
    const fontSize = Math.max(6, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12);
    const width = Math.max(8, item.width || fontSize * item.str.length * 0.5);
    const height = Math.max(10, fontSize * 1.15);
    const x = tx[4];
    const y = tx[5] - fontSize * 0.88;
    boxes.push({
      str: item.str,
      x,
      y,
      width,
      height,
      fontSize: Math.round(fontSize * 10) / 10,
      fontKey: guessStandardFont(item.fontName, content.styles),
    });
  }
  return boxes;
}

export function getItemBounds(item) {
  if (item.type === "draw" || item.type === "highlight") {
    const pts = item.points || [];
    if (!pts.length) return { x: 0, y: 0, width: 10, height: 10 };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, width: Math.max(12, maxX - minX), height: Math.max(12, maxY - minY) };
  }
  if (item.type === "text" || item.type === "textEdit") {
    const lines = String(item.text || "").split("\n");
    const maxLen = Math.max(1, ...lines.map((l) => l.length));
    const w = item.width || Math.max(24, maxLen * item.fontSize * 0.55);
    const h = item.height || Math.max(14, lines.length * item.fontSize * 1.25);
    return { x: item.x, y: item.y, width: w, height: h };
  }
  return { x: item.x, y: item.y, width: item.width, height: item.height };
}

export function renderOverlaySvg({
  svg,
  items,
  textBoxes,
  showTextBoxes,
  selectedId,
  scale,
  onSelectTextBox,
}) {
  svg.textContent = "";
  const ns = "http://www.w3.org/2000/svg";

  for (const item of items) {
    if (item.type === "whiteout") {
      const r = document.createElementNS(ns, "rect");
      r.setAttribute("x", String(item.x * scale));
      r.setAttribute("y", String(item.y * scale));
      r.setAttribute("width", String(item.width * scale));
      r.setAttribute("height", String(item.height * scale));
      r.setAttribute("fill", "#ffffff");
      r.setAttribute("stroke", "#d1d5db");
      r.setAttribute("stroke-dasharray", "3 2");
      r.dataset.itemId = item.id;
      svg.appendChild(r);
    } else if (item.type === "textEdit") {
      const cover = document.createElementNS(ns, "rect");
      cover.setAttribute("x", String(item.origX * scale));
      cover.setAttribute("y", String(item.origY * scale));
      cover.setAttribute("width", String(item.origWidth * scale));
      cover.setAttribute("height", String(item.origHeight * scale));
      cover.setAttribute("fill", "#ffffff");
      cover.dataset.itemId = item.id;
      svg.appendChild(cover);

      const t = document.createElementNS(ns, "text");
      t.setAttribute("x", String(item.x * scale));
      t.setAttribute("y", String((item.y + item.fontSize * 0.85) * scale));
      t.setAttribute("font-size", String(item.fontSize * scale));
      t.setAttribute("fill", item.color || "#111827");
      t.setAttribute("font-family", item.fontKey === "TimesRoman" ? "serif" : item.fontKey === "Courier" ? "monospace" : "sans-serif");
      t.textContent = item.text;
      t.dataset.itemId = item.id;
      svg.appendChild(t);
    } else if (item.type === "text") {
      const lines = String(item.text || "").split("\n");
      lines.forEach((line, idx) => {
        const t = document.createElementNS(ns, "text");
        t.setAttribute("x", String(item.x * scale));
        t.setAttribute("y", String((item.y + item.fontSize * 0.85 + idx * item.fontSize * 1.2) * scale));
        t.setAttribute("font-size", String(item.fontSize * scale));
        t.setAttribute("fill", item.color || "#111827");
        t.setAttribute("font-family", "sans-serif");
        t.textContent = line;
        t.dataset.itemId = item.id;
        svg.appendChild(t);
      });
    } else if (item.type === "draw" || item.type === "highlight") {
      const pts = (item.points || []).map((p) => `${p.x * scale},${p.y * scale}`).join(" ");
      const poly = document.createElementNS(ns, "polyline");
      poly.setAttribute("points", pts);
      poly.setAttribute("fill", "none");
      poly.setAttribute("stroke", item.type === "highlight" ? "#fde047" : item.color || "#2563eb");
      poly.setAttribute("stroke-opacity", item.type === "highlight" ? "0.45" : "1");
      poly.setAttribute("stroke-width", String((item.strokeWidth || (item.type === "highlight" ? 14 : 2.5)) * scale));
      poly.setAttribute("stroke-linecap", "round");
      poly.setAttribute("stroke-linejoin", "round");
      poly.dataset.itemId = item.id;
      svg.appendChild(poly);
    } else if (item.type === "image") {
      const img = document.createElementNS(ns, "image");
      img.setAttribute("href", item.dataUrl);
      img.setAttribute("x", String(item.x * scale));
      img.setAttribute("y", String(item.y * scale));
      img.setAttribute("width", String(item.width * scale));
      img.setAttribute("height", String(item.height * scale));
      img.setAttribute("preserveAspectRatio", "none");
      img.dataset.itemId = item.id;
      svg.appendChild(img);
    }

    if (item.id === selectedId) {
      const b = getItemBounds(item);
      const sel = document.createElementNS(ns, "rect");
      sel.setAttribute("x", String(b.x * scale - 2));
      sel.setAttribute("y", String(b.y * scale - 2));
      sel.setAttribute("width", String(b.width * scale + 4));
      sel.setAttribute("height", String(b.height * scale + 4));
      sel.setAttribute("fill", "none");
      sel.setAttribute("stroke", "#2563eb");
      sel.setAttribute("stroke-width", "1.5");
      sel.setAttribute("stroke-dasharray", "4 2");
      sel.dataset.itemId = item.id;
      svg.appendChild(sel);

      if (item.type === "whiteout" || item.type === "image") {
        const h = document.createElementNS(ns, "rect");
        h.setAttribute("x", String((b.x + b.width) * scale - 6));
        h.setAttribute("y", String((b.y + b.height) * scale - 6));
        h.setAttribute("width", "12");
        h.setAttribute("height", "12");
        h.setAttribute("fill", "#2563eb");
        h.setAttribute("stroke", "#ffffff");
        h.dataset.resizeId = item.id;
        h.style.cursor = "se-resize";
        svg.appendChild(h);
      }
    }
  }

  if (showTextBoxes) {
    textBoxes.forEach((tb, idx) => {
      const box = document.createElementNS(ns, "rect");
      box.setAttribute("x", String(tb.x * scale));
      box.setAttribute("y", String(tb.y * scale));
      box.setAttribute("width", String(tb.width * scale));
      box.setAttribute("height", String(tb.height * scale));
      box.setAttribute("fill", "rgba(37, 99, 235, 0.08)");
      box.setAttribute("stroke", "#2563eb");
      box.setAttribute("stroke-width", "1");
      box.style.cursor = "pointer";
      box.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelectTextBox(tb, idx);
      });
      svg.appendChild(box);
    });
  }
}

export function openTextInputModal({ title, initialText = "", onSave }) {
  const input = el("textarea", { className: "input", rows: "3" });
  input.value = initialText;
  const saveBtn = el("button", {
    type: "button",
    className: "btn btn-primary",
    text: "Apply",
    onClick: () => {
      const val = input.value;
      closeModal();
      if (val.trim()) onSave(val);
    },
  });
  openModal({
    title,
    bodyNodes: [
      el("div", { className: "field", style: "margin-bottom:12px;" }, input),
      el("div", { className: "row", style: "justify-content:flex-end;" }, saveBtn),
    ],
  });
  setTimeout(() => input.focus(), 20);
}

export function openSignaturePadModal(onSaveDataUrl) {
  const pad = el("canvas", {
    width: "420",
    height: "160",
    style: "width:100%;height:160px;background:#ffffff;border:1px solid var(--border);border-radius:8px;touch-action:none;cursor:crosshair;",
  });
  const ctx2d = pad.getContext("2d");
  ctx2d.strokeStyle = "#111827";
  ctx2d.lineWidth = 2.5;
  ctx2d.lineCap = "round";
  ctx2d.lineJoin = "round";
  let drawing = false;
  let hasInk = false;

  const getPos = (e) => {
    const r = pad.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * pad.width,
      y: ((e.clientY - r.top) / r.height) * pad.height,
    };
  };

  pad.addEventListener("pointerdown", (e) => {
    drawing = true;
    hasInk = true;
    pad.setPointerCapture(e.pointerId);
    const p = getPos(e);
    ctx2d.beginPath();
    ctx2d.moveTo(p.x, p.y);
  });
  pad.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = getPos(e);
    ctx2d.lineTo(p.x, p.y);
    ctx2d.stroke();
  });
  pad.addEventListener("pointerup", () => { drawing = false; });
  pad.addEventListener("pointercancel", () => { drawing = false; });

  const clearBtn = el("button", {
    type: "button",
    className: "btn btn-secondary",
    text: "Clear",
    onClick: () => {
      ctx2d.clearRect(0, 0, pad.width, pad.height);
      hasInk = false;
    },
  });
  const insertBtn = el("button", {
    type: "button",
    className: "btn btn-primary",
    text: "Insert Signature",
    onClick: () => {
      if (!hasInk) return;
      const url = pad.toDataURL("image/png");
      releaseCanvas(pad);
      closeModal();
      onSaveDataUrl(url, 180, 70);
    },
  });

  openModal({
    title: "Draw Signature",
    bodyNodes: [
      el("p", { className: "subtitle", style: "margin-bottom:8px;", text: "Sign in the box below using mouse or touch." }),
      pad,
      el("div", { className: "row", style: "justify-content:flex-end;margin-top:12px;" }, clearBtn, insertBtn),
    ],
    onClose: () => releaseCanvas(pad),
  });
}
