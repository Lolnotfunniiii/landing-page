export function isEncryptedError(err) {
  const msg = String(err && (err.message || err.name || err) || "").toLowerCase();
  return msg.includes("encrypt") || msg.includes("password");
}

export async function loadPdfLib(bytes, options = {}) {
  try {
    return await window.PDFLib.PDFDocument.load(bytes, options);
  } catch (err) {
    if (isEncryptedError(err)) {
      throw new Error("This PDF is password-protected. Unlocking is not supported in the browser.");
    }
    throw err;
  }
}

export async function loadPdfJs(bytes) {
  try {
    const task = window.pdfjsLib.getDocument({ data: bytes.slice(0) });
    return await task.promise;
  } catch (err) {
    if (isEncryptedError(err)) {
      throw new Error("This PDF is password-protected. Unlocking is not supported in the browser.");
    }
    throw err;
  }
}

export function getClampedViewport(page, desiredScale = 1.5, maxDim = 4096) {
  let viewport = page.getViewport({ scale: desiredScale });
  const maxSide = Math.max(viewport.width, viewport.height);
  if (maxSide > maxDim && maxSide > 0) {
    const clampedScale = desiredScale * (maxDim / maxSide);
    viewport = page.getViewport({ scale: clampedScale });
  }
  return viewport;
}

export async function renderPdfPage(pdfJsDoc, pageNumber, canvas, desiredScale = 1.5) {
  const page = await pdfJsDoc.getPage(pageNumber);
  const viewport = getClampedViewport(page, desiredScale, 4096);
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { page, viewport, width: canvas.width, height: canvas.height };
}

export function releaseCanvas(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

export function canvasToPdfRect(rect, viewport) {
  const p1 = viewport.convertToPdfPoint(rect.x, rect.y);
  const p2 = viewport.convertToPdfPoint(rect.x + rect.width, rect.y + rect.height);
  return {
    x: Math.min(p1[0], p2[0]),
    y: Math.min(p1[1], p2[1]),
    width: Math.abs(p2[0] - p1[0]),
    height: Math.abs(p2[1] - p1[1]),
  };
}

export function canvasPointToPdf(x, y, viewport) {
  const pt = viewport.convertToPdfPoint(x, y);
  return { x: pt[0], y: pt[1] };
}

export function pdfToCanvasRect(pdfRect, viewport) {
  const p1 = viewport.convertToViewportPoint(pdfRect.x, pdfRect.y);
  const p2 = viewport.convertToViewportPoint(pdfRect.x + pdfRect.width, pdfRect.y + pdfRect.height);
  return {
    x: Math.min(p1[0], p2[0]),
    y: Math.min(p1[1], p2[1]),
    width: Math.abs(p2[0] - p1[0]),
    height: Math.abs(p2[1] - p1[1]),
  };
}

export function normalizeAngle(deg) {
  return ((Math.round(deg) % 360) + 360) % 360;
}

export function sanitizeWinAnsi(text, font) {
  let out = "";
  let replaced = false;
  for (const ch of String(text || "")) {
    if (ch === "\n" || ch === "\r" || ch === "\t") {
      out += ch;
      continue;
    }
    if (font && typeof font.encodeText === "function") {
      try {
        font.encodeText(ch);
        out += ch;
        continue;
      } catch {
        out += "?";
        replaced = true;
        continue;
      }
    }
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0xff) out += ch;
    else {
      out += "?";
      replaced = true;
    }
  }
  return { text: out, replaced };
}

export function safeDrawText(page, text, options, onWarn) {
  const str = String(text ?? "");
  try {
    page.drawText(str, options);
    return false;
  } catch {
    const { text: clean, replaced } = sanitizeWinAnsi(str, options && options.font);
    const fallback = replaced ? clean : str.replace(/[^\x20-\x7E\n]/g, "?");
    page.drawText(fallback, options);
    if (typeof onWarn === "function") {
      onWarn("Some characters are not supported by standard PDF WinAnsi fonts and were replaced with '?'.");
    }
    return true;
  }
}

export function hexToRgb(hex) {
  const clean = String(hex || "#000000").replace("#", "");
  const full = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean.padEnd(6, "0").slice(0, 6);
  const num = parseInt(full, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return window.PDFLib.rgb(r, g, b);
}

export async function embedImageFile(pdfDoc, file) {
  const mime = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (mime === "image/jpeg" || mime === "image/jpg" || name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return await pdfDoc.embedJpg(bytes);
  }
  if (mime === "image/png" || name.endsWith(".png")) {
    return await pdfDoc.embedPng(bytes);
  }

  const blobUrl = URL.createObjectURL(file);
  const canvas = document.createElement("canvas");
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error(`Could not decode image "${file.name}".`));
      i.src = blobUrl;
    });
    const maxSide = Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
    const scale = maxSide > 4096 ? 4096 / maxSide : 1;
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!pngBlob) throw new Error(`Failed to convert "${file.name}" to PNG.`);
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    return await pdfDoc.embedPng(pngBytes);
  } finally {
    URL.revokeObjectURL(blobUrl);
    releaseCanvas(canvas);
  }
}

export function parsePageRanges(spec, maxPages) {
  const raw = String(spec || "").trim();
  if (!raw) {
    return { pages: Array.from({ length: maxPages }, (_, i) => i + 1), error: null };
  }
  const tokens = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (!tokens.length) return { pages: [], error: "Enter at least one page or range." };
  const result = [];
  const seen = new Set();

  for (const tok of tokens) {
    if (/^\d+$/.test(tok)) {
      const p = Number(tok);
      if (p < 1 || p > maxPages) return { pages: [], error: `Page ${p} is out of range (1-${maxPages}).` };
      if (!seen.has(p)) { seen.add(p); result.push(p); }
    } else if (/^(\d+)-(\d*)$/.test(tok)) {
      const m = tok.match(/^(\d+)-(\d*)$/);
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : maxPages;
      if (start < 1 || end > maxPages || start > end) {
        return { pages: [], error: `Invalid range "${tok}" for ${maxPages} pages.` };
      }
      for (let p = start; p <= end; p++) {
        if (!seen.has(p)) { seen.add(p); result.push(p); }
      }
    } else if (/^-(\d+)$/.test(tok)) {
      const end = Number(tok.slice(1));
      if (end < 1 || end > maxPages) return { pages: [], error: `Invalid range "${tok}" for ${maxPages} pages.` };
      for (let p = 1; p <= end; p++) {
        if (!seen.has(p)) { seen.add(p); result.push(p); }
      }
    } else {
      return { pages: [], error: `Unrecognized range token "${tok}". Use formats like 1-3,5,8-.` };
    }
  }
  return { pages: result, error: null };
}
