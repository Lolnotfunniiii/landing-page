import { el, showAlert, showToast, createProgressBar, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, baseName } from "../files.js";
import { loadPdfLib, loadPdfJs, renderPdfPage, releaseCanvas, normalizeAngle } from "../pdfutil.js";

export default {
  id: "rotate-reorder",
  title: "Rotate & Reorder",
  group: "Organize",
  description: "Preview page thumbnails, drag to reorder, rotate left/right, or delete pages.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let pdfJsDoc = null;
    let pages = []; // { origIndex: 0-based, extraRotation: 0|90|180|270, canvas }
    let dragPos = -1;
    let cancelled = false;

    const alertBox = el("div", { hidden: true });
    const progress = createProgressBar();
    const grid = el("div", { className: "thumb-grid" });
    const workArea = el("div", { hidden: true });

    const rotateAllLeftBtn = el("button", {
      type: "button",
      className: "btn btn-sm btn-secondary",
      text: "Rotate all Left",
    });
    const rotateAllRightBtn = el("button", {
      type: "button",
      className: "btn btn-sm btn-secondary",
      text: "Rotate all Right",
    });
    const saveBtn = el("button", {
      type: "button",
      className: "btn btn-primary",
      text: "Save PDF",
    });

    function cleanupCanvases() {
      cancelled = true;
      for (const p of pages) releaseCanvas(p.canvas);
      pages = [];
      if (pdfJsDoc) {
        try { pdfJsDoc.destroy(); } catch { /* ignore */ }
        pdfJsDoc = null;
      }
    }

    async function renderThumb(item) {
      if (!pdfJsDoc || cancelled) return;
      const pageNum = item.origIndex + 1;
      const pdfPage = await pdfJsDoc.getPage(pageNum);
      const totalRot = normalizeAngle((pdfPage.rotate || 0) + item.extraRotation);
      const baseVp = pdfPage.getViewport({ scale: 1, rotation: totalRot });
      const targetWidth = 220;
      const scale = Math.min(1.2, targetWidth / Math.max(1, baseVp.width));
      const viewport = pdfPage.getViewport({ scale, rotation: totalRot });
      const canvas = item.canvas;
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx2d = canvas.getContext("2d", { alpha: false });
      ctx2d.fillStyle = "#ffffff";
      ctx2d.fillRect(0, 0, canvas.width, canvas.height);
      await pdfPage.render({ canvasContext: ctx2d, viewport }).promise;
    }

    function movePage(from, to) {
      if (to < 0 || to >= pages.length || from === to) return;
      const [moved] = pages.splice(from, 1);
      pages.splice(to, 0, moved);
      drawGrid();
    }

    function drawGrid() {
      grid.textContent = "";
      saveBtn.disabled = pages.length === 0;
      pages.forEach((item, idx) => {
        const card = el(
          "div",
          { className: "thumb-card", draggable: "true" },
          el(
            "div",
            { className: "row", style: "justify-content:space-between;" },
            el("strong", { text: `Page ${idx + 1}`, style: "font-size:0.875rem;" }),
            el("span", { className: "subtitle", style: "font-size:0.75rem;", text: `Orig #${item.origIndex + 1}` })
          ),
          item.canvas,
          el(
            "div",
            { className: "row", style: "gap:4px;justify-content:center;" },
            el("button", {
              type: "button",
              className: "btn btn-sm btn-secondary",
              text: "↺",
              title: "Rotate left 90°",
              "aria-label": `Rotate page ${idx + 1} left`,
              onClick: async () => {
                item.extraRotation = normalizeAngle(item.extraRotation - 90);
                await renderThumb(item);
              },
            }),
            el("button", {
              type: "button",
              className: "btn btn-sm btn-secondary",
              text: "↻",
              title: "Rotate right 90°",
              "aria-label": `Rotate page ${idx + 1} right`,
              onClick: async () => {
                item.extraRotation = normalizeAngle(item.extraRotation + 90);
                await renderThumb(item);
              },
            }),
            el("button", {
              type: "button",
              className: "btn btn-sm btn-secondary",
              text: "←",
              disabled: idx === 0,
              "aria-label": `Move page ${idx + 1} earlier`,
              onClick: () => movePage(idx, idx - 1),
            }),
            el("button", {
              type: "button",
              className: "btn btn-sm btn-secondary",
              text: "→",
              disabled: idx === pages.length - 1,
              "aria-label": `Move page ${idx + 1} later`,
              onClick: () => movePage(idx, idx + 1),
            }),
            el("button", {
              type: "button",
              className: "btn btn-sm btn-danger",
              text: "✕",
              title: "Delete page",
              "aria-label": `Delete page ${idx + 1}`,
              onClick: () => {
                if (pages.length <= 1) {
                  showAlert(alertBox, "Cannot delete the last remaining page.", "warn");
                  return;
                }
                releaseCanvas(item.canvas);
                pages.splice(idx, 1);
                drawGrid();
              },
            })
          )
        );

        card.addEventListener("dragstart", () => {
          dragPos = idx;
          card.classList.add("dragging");
        });
        card.addEventListener("dragend", () => {
          dragPos = -1;
          card.classList.remove("dragging");
        });
        card.addEventListener("dragover", (e) => e.preventDefault());
        card.addEventListener("drop", (e) => {
          e.preventDefault();
          if (dragPos >= 0 && dragPos !== idx) movePage(dragPos, idx);
        });

        grid.appendChild(card);
      });
    }

    const dz = createDropzone({
      id: "rotate-dz",
      multiple: false,
      label: "Drop a PDF here or click to load pages",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        cleanupCanvases();
        cancelled = false;

        const bytes = await readFileBytes(files[0]);
        const libDoc = await loadPdfLib(bytes);
        const count = libDoc.getPageCount();
        pdfJsDoc = await loadPdfJs(bytes);
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);

        pages = Array.from({ length: count }, (_, i) => ({
          origIndex: i,
          extraRotation: 0,
          canvas: document.createElement("canvas"),
        }));

        workArea.hidden = false;
        ctx.setStep(3);
        drawGrid();

        for (let i = 0; i < pages.length; i++) {
          if (cancelled) break;
          if (pages.length > 10) {
            progress.set(((i + 1) / pages.length) * 100, `Rendering thumbnail ${i + 1} of ${pages.length}`);
          }
          await renderThumb(pages[i]);
        }
        progress.hide();
      },
    });

    rotateAllLeftBtn.addEventListener("click", async () => {
      for (let i = 0; i < pages.length; i++) {
        pages[i].extraRotation = normalizeAngle(pages[i].extraRotation - 90);
        if (pages.length > 10) progress.set(((i + 1) / pages.length) * 100, "Rotating thumbnails");
        await renderThumb(pages[i]);
      }
      progress.hide();
    });

    rotateAllRightBtn.addEventListener("click", async () => {
      for (let i = 0; i < pages.length; i++) {
        pages[i].extraRotation = normalizeAngle(pages[i].extraRotation + 90);
        if (pages.length > 10) progress.set(((i + 1) / pages.length) * 100, "Rotating thumbnails");
        await renderThumb(pages[i]);
      }
      progress.hide();
    });

    saveBtn.addEventListener("click", () => {
      runSafely(alertBox, saveBtn, async () => {
        showAlert(alertBox, "");
        if (!sourceBytes || !pages.length) return;
        const srcDoc = await loadPdfLib(sourceBytes);
        const outDoc = await window.PDFLib.PDFDocument.create();
        const indices = pages.map((p) => p.origIndex);
        const copied = await outDoc.copyPages(srcDoc, indices);

        copied.forEach((page, idx) => {
          const cur = page.getRotation().angle || 0;
          const next = normalizeAngle(cur + pages[idx].extraRotation);
          page.setRotation(window.PDFLib.degrees(next));
          outDoc.addPage(page);
        });

        const outBytes = await outDoc.save();
        downloadBytes(outBytes, `${sourceName}-organized.pdf`);
        showToast(`Saved ${pages.length} page(s).`);
      });
    });

    ctx.onCleanup(cleanupCanvases);
    ctx.onStepBack(() => {
      cleanupCanvases();
      sourceBytes = null;
      dz.reset();
      grid.textContent = "";
      workArea.hidden = true;
      showAlert(alertBox, "");
    });

    const toolbar = el("div", { className: "toolbar" }, rotateAllLeftBtn, rotateAllRightBtn, saveBtn);
    workArea.append(toolbar, progress.root, grid);
    container.append(alertBox, dz.wrapper, workArea);
  },
};
