import { el, showAlert, showToast, createDisclosure, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, baseName } from "../files.js";
import { loadPdfLib, loadPdfJs, renderPdfPage, releaseCanvas, canvasToPdfRect, pdfToCanvasRect } from "../pdfutil.js";

export default {
  id: "crop",
  title: "Crop PDF",
  group: "Edit",
  description: "Draw or resize a crop rectangle on the page and apply to one or all pages.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let pdfJsDoc = null;
    let totalPages = 0;
    let currentPage = 1;
    let currentViewport = null;
    let cropCanvasRect = { x: 20, y: 20, width: 200, height: 200 };
    let dragState = null;

    const alertBox = el("div", { hidden: true });
    const workArea = el("div", { hidden: true });
    const pageLabel = el("span", { style: "font-weight:600;", text: "Page 1 / 1" });
    const prevBtn = el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Prev" });
    const nextBtn = el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Next" });
    const resetBoxBtn = el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Reset box" });

    const numX = el("input", { type: "number", id: "crop-x", className: "input", step: "1" });
    const numY = el("input", { type: "number", id: "crop-y", className: "input", step: "1" });
    const numW = el("input", { type: "number", id: "crop-w", className: "input", step: "1", min: "1" });
    const numH = el("input", { type: "number", id: "crop-h", className: "input", step: "1", min: "1" });

    const applyScope = el(
      "select",
      { id: "crop-scope", className: "input" },
      el("option", { value: "current", text: "Current page only" }),
      el("option", { value: "all", text: "All pages" })
    );
    const hardCropCheck = el("input", { type: "checkbox", id: "crop-hard" });

    const opts = createDisclosure("Numeric Crop & Advanced Options", false);
    opts.body.append(
      el(
        "div",
        { className: "form-grid", style: "margin-bottom:12px;" },
        el("div", { className: "field" }, el("label", { for: "crop-x", text: "X (PDF pt)" }), numX),
        el("div", { className: "field" }, el("label", { for: "crop-y", text: "Y (PDF pt)" }), numY),
        el("div", { className: "field" }, el("label", { for: "crop-w", text: "Width (PDF pt)" }), numW),
        el("div", { className: "field" }, el("label", { for: "crop-h", text: "Height (PDF pt)" }), numH)
      ),
      el(
        "div",
        { className: "form-grid" },
        el("div", { className: "field" }, el("label", { for: "crop-scope", text: "Apply to" }), applyScope),
        el(
          "label",
          { className: "row", style: "cursor:pointer;align-self:end;min-height:44px;" },
          hardCropCheck,
          el("span", { text: "Hard crop (also update MediaBox)" })
        )
      )
    );

    const pdfCanvas = el("canvas");
    const overlaySvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    overlaySvg.style.position = "absolute";
    overlaySvg.style.left = "0";
    overlaySvg.style.top = "0";
    overlaySvg.style.touchAction = "none";

    const boxRectEl = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    boxRectEl.setAttribute("fill", "rgba(37, 99, 235, 0.14)");
    boxRectEl.setAttribute("stroke", "#2563eb");
    boxRectEl.setAttribute("stroke-width", "2");
    boxRectEl.style.cursor = "move";

    const handles = ["nw", "ne", "sw", "se"].map((dir) => {
      const h = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      h.setAttribute("width", "14");
      h.setAttribute("height", "14");
      h.setAttribute("rx", "2");
      h.setAttribute("fill", "#2563eb");
      h.setAttribute("stroke", "#ffffff");
      h.setAttribute("stroke-width", "1.5");
      h.dataset.handle = dir;
      h.style.cursor = `${dir}-resize`;
      return h;
    });
    overlaySvg.append(boxRectEl, ...handles);

    const stage = el("div", { className: "canvas-stage" }, pdfCanvas, overlaySvg);
    const stageScroll = el("div", { className: "canvas-scroll" }, stage);
    const applyBtn = el("button", { type: "button", className: "btn btn-primary", text: "Crop & Download" });

    function clampCanvasRect(r) {
      const maxW = pdfCanvas.width || 1;
      const maxH = pdfCanvas.height || 1;
      const minSize = 16;
      const w = Math.max(minSize, Math.min(maxW, r.width));
      const h = Math.max(minSize, Math.min(maxH, r.height));
      const x = Math.max(0, Math.min(maxW - w, r.x));
      const y = Math.max(0, Math.min(maxH - h, r.y));
      return { x, y, width: w, height: h };
    }

    function syncOverlayAndInputs() {
      cropCanvasRect = clampCanvasRect(cropCanvasRect);
      const { x, y, width, height } = cropCanvasRect;
      boxRectEl.setAttribute("x", String(x));
      boxRectEl.setAttribute("y", String(y));
      boxRectEl.setAttribute("width", String(width));
      boxRectEl.setAttribute("height", String(height));

      const coords = {
        nw: [x - 7, y - 7],
        ne: [x + width - 7, y - 7],
        sw: [x - 7, y + height - 7],
        se: [x + width - 7, y + height - 7],
      };
      handles.forEach((h) => {
        const [hx, hy] = coords[h.dataset.handle];
        h.setAttribute("x", String(hx));
        h.setAttribute("y", String(hy));
      });

      if (currentViewport) {
        const pdfRect = canvasToPdfRect(cropCanvasRect, currentViewport);
        numX.value = String(Math.round(pdfRect.x));
        numY.value = String(Math.round(pdfRect.y));
        numW.value = String(Math.round(pdfRect.width));
        numH.value = String(Math.round(pdfRect.height));
      }
    }

    function syncFromNumeric() {
      if (!currentViewport) return;
      const r = {
        x: Number(numX.value) || 0,
        y: Number(numY.value) || 0,
        width: Math.max(10, Number(numW.value) || 10),
        height: Math.max(10, Number(numH.value) || 10),
      };
      cropCanvasRect = pdfToCanvasRect(r, currentViewport);
      syncOverlayAndInputs();
    }
    [numX, numY, numW, numH].forEach((inp) => inp.addEventListener("change", syncFromNumeric));

    overlaySvg.addEventListener("pointerdown", (e) => {
      const rect = overlaySvg.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const handle = e.target && e.target.dataset ? e.target.dataset.handle : "";
      if (handle) {
        dragState = { mode: handle, startX: px, startY: py, orig: { ...cropCanvasRect } };
      } else if (e.target === boxRectEl) {
        dragState = { mode: "move", startX: px, startY: py, orig: { ...cropCanvasRect } };
      } else {
        return;
      }
      overlaySvg.setPointerCapture(e.pointerId);
    });

    overlaySvg.addEventListener("pointermove", (e) => {
      if (!dragState) return;
      const rect = overlaySvg.getBoundingClientRect();
      const dx = (e.clientX - rect.left) - dragState.startX;
      const dy = (e.clientY - rect.top) - dragState.startY;
      const o = dragState.orig;

      if (dragState.mode === "move") {
        cropCanvasRect = { x: o.x + dx, y: o.y + dy, width: o.width, height: o.height };
      } else {
        let left = o.x;
        let top = o.y;
        let right = o.x + o.width;
        let bottom = o.y + o.height;
        if (dragState.mode.includes("w")) left = Math.min(right - 16, o.x + dx);
        if (dragState.mode.includes("e")) right = Math.max(left + 16, o.x + o.width + dx);
        if (dragState.mode.includes("n")) top = Math.min(bottom - 16, o.y + dy);
        if (dragState.mode.includes("s")) bottom = Math.max(top + 16, o.y + o.height + dy);
        cropCanvasRect = { x: left, y: top, width: right - left, height: bottom - top };
      }
      syncOverlayAndInputs();
    });

    overlaySvg.addEventListener("pointerup", () => { dragState = null; });
    overlaySvg.addEventListener("pointercancel", () => { dragState = null; });

    async function showPage(num) {
      if (!pdfJsDoc) return;
      currentPage = Math.max(1, Math.min(totalPages, num));
      pageLabel.textContent = `Page ${currentPage} / ${totalPages}`;
      prevBtn.disabled = currentPage <= 1;
      nextBtn.disabled = currentPage >= totalPages;

      const res = await renderPdfPage(pdfJsDoc, currentPage, pdfCanvas, 1.35);
      currentViewport = res.viewport;
      overlaySvg.setAttribute("width", String(res.width));
      overlaySvg.setAttribute("height", String(res.height));
      overlaySvg.style.width = `${res.width}px`;
      overlaySvg.style.height = `${res.height}px`;
      cropCanvasRect = {
        x: Math.round(res.width * 0.08),
        y: Math.round(res.height * 0.08),
        width: Math.round(res.width * 0.84),
        height: Math.round(res.height * 0.84),
      };
      syncOverlayAndInputs();
    }

    prevBtn.addEventListener("click", () => showPage(currentPage - 1));
    nextBtn.addEventListener("click", () => showPage(currentPage + 1));
    resetBoxBtn.addEventListener("click", () => {
      cropCanvasRect = { x: 0, y: 0, width: pdfCanvas.width, height: pdfCanvas.height };
      syncOverlayAndInputs();
    });

    function cleanup() {
      releaseCanvas(pdfCanvas);
      if (pdfJsDoc) {
        try { pdfJsDoc.destroy(); } catch { /* ignore */ }
        pdfJsDoc = null;
      }
    }

    const dz = createDropzone({
      id: "crop-dz",
      multiple: false,
      label: "Drop a PDF here or click to select",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        cleanup();
        const bytes = await readFileBytes(files[0]);
        await loadPdfLib(bytes);
        pdfJsDoc = await loadPdfJs(bytes);
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);
        totalPages = pdfJsDoc.numPages;
        workArea.hidden = false;
        ctx.setStep(3);
        await showPage(1);
      },
    });

    applyBtn.addEventListener("click", () => {
      runSafely(alertBox, applyBtn, async () => {
        showAlert(alertBox, "");
        if (!sourceBytes || !currentViewport) return;
        const pdfRect = canvasToPdfRect(cropCanvasRect, currentViewport);
        const doc = await loadPdfLib(sourceBytes);
        const pages = doc.getPages();
        const targetIndices = applyScope.value === "all"
          ? pages.map((_, i) => i)
          : [currentPage - 1];

        for (const idx of targetIndices) {
          const page = pages[idx];
          const mb = page.getMediaBox();
          const cx = Math.max(mb.x, Math.min(mb.x + mb.width - 1, pdfRect.x));
          const cy = Math.max(mb.y, Math.min(mb.y + mb.height - 1, pdfRect.y));
          const cw = Math.max(1, Math.min(mb.x + mb.width - cx, pdfRect.width));
          const ch = Math.max(1, Math.min(mb.y + mb.height - cy, pdfRect.height));
          page.setCropBox(cx, cy, cw, ch);
          if (hardCropCheck.checked) {
            page.setMediaBox(cx, cy, cw, ch);
          }
        }

        const outBytes = await doc.save();
        downloadBytes(outBytes, `${sourceName}-cropped.pdf`);
        showToast(`Cropped ${targetIndices.length} page(s).`);
      });
    });

    ctx.onCleanup(cleanup);
    ctx.onStepBack(() => {
      cleanup();
      sourceBytes = null;
      dz.reset();
      workArea.hidden = true;
      showAlert(alertBox, "");
    });

    const toolbar = el("div", { className: "toolbar" }, prevBtn, pageLabel, nextBtn, resetBoxBtn, applyBtn);
    workArea.append(toolbar, opts.details, stageScroll);
    container.append(alertBox, dz.wrapper, workArea);
  },
};
