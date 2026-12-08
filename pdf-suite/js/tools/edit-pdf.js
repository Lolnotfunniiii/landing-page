import { el, showAlert, showToast, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, baseName } from "../files.js";
import { loadPdfLib, loadPdfJs, renderPdfPage, releaseCanvas } from "../pdfutil.js";
import {
  extractTextBoxes,
  renderOverlaySvg,
  openTextInputModal,
  openSignaturePadModal,
  imageFileToDataUrl,
} from "./editor-overlay.js";
import { exportEditedPdf } from "./editor-export.js";

export default {
  id: "edit-pdf",
  title: "Edit PDF",
  group: "Edit",
  description: "Add text, whiteout, freehand draw/highlight, signatures, or edit existing text (Experimental).",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let pdfJsDoc = null;
    let totalPages = 0;
    let currentPage = 1;
    let zoom = 1.25;
    let actualScale = 1.25;
    let mode = "select";
    let itemsByPage = {};
    let textBoxesByPage = {};
    let selectedId = null;
    let undoStack = [];
    let redoStack = [];
    let interaction = null;
    let idSeq = 1;

    const alertBox = el("div", { hidden: true });
    const warnBox = el("div", { hidden: true });
    const workArea = el("div", { hidden: true });

    const prevBtn = el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Prev" });
    const nextBtn = el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Next" });
    const jumpInput = el("input", { type: "number", className: "input", min: "1", value: "1", style: "width:72px;min-height:36px;", "aria-label": "Jump to page" });
    const totalSpan = el("span", { text: "/ 1" });
    const zoomSelect = el(
      "select",
      { className: "input", style: "min-height:36px;", "aria-label": "Zoom level" },
      ...[0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3].map((z) =>
        el("option", { value: String(z), text: `${Math.round(z * 100)}%`, selected: z === 1.25 })
      )
    );

    const fontSizeInput = el("input", { type: "number", className: "input", value: "16", min: "8", max: "96", style: "width:72px;min-height:36px;", "aria-label": "Font size" });
    const colorInput = el("input", { type: "color", className: "input", value: "#111827", style: "width:48px;min-height:36px;padding:2px;", "aria-label": "Color" });

    const undoBtn = el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Undo", disabled: true });
    const redoBtn = el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Redo", disabled: true });
    const deleteBtn = el("button", { type: "button", className: "btn btn-sm btn-danger", text: "Delete item", disabled: true });
    const exportBtn = el("button", { type: "button", className: "btn btn-primary", text: "Export PDF" });

    const imgFileInput = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp", className: "sr-only" });

    const modeButtons = new Map();
    const modes = [
      ["select", "Select"],
      ["text", "Add Text"],
      ["whiteout", "Whiteout"],
      ["draw", "Draw"],
      ["highlight", "Highlight"],
      ["editText", "Edit Text (Experimental)"],
    ];

    function setMode(next) {
      mode = next;
      for (const [key, btn] of modeButtons.entries()) {
        btn.classList.toggle("btn-active", key === next);
      }
      redrawOverlay();
    }

    const pdfCanvas = el("canvas");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.style.position = "absolute";
    svg.style.left = "0";
    svg.style.top = "0";
    svg.style.touchAction = "none";
    const stage = el("div", { className: "canvas-stage" }, pdfCanvas, svg);
    const stageScroll = el("div", { className: "canvas-scroll" }, stage);

    function cloneState() {
      return JSON.stringify(itemsByPage);
    }

    function pushHistory() {
      undoStack.push(cloneState());
      if (undoStack.length > 50) undoStack.shift();
      redoStack = [];
      updateHistoryButtons();
    }

    function updateHistoryButtons() {
      undoBtn.disabled = undoStack.length === 0;
      redoBtn.disabled = redoStack.length === 0;
      deleteBtn.disabled = !selectedId;
    }

    function undo() {
      if (!undoStack.length) return;
      redoStack.push(cloneState());
      itemsByPage = JSON.parse(undoStack.pop());
      selectedId = null;
      updateHistoryButtons();
      redrawOverlay();
    }

    function redo() {
      if (!redoStack.length) return;
      undoStack.push(cloneState());
      itemsByPage = JSON.parse(redoStack.pop());
      selectedId = null;
      updateHistoryButtons();
      redrawOverlay();
    }

    function getPageItems(p = currentPage) {
      if (!itemsByPage[p]) itemsByPage[p] = [];
      return itemsByPage[p];
    }

    function deleteSelected() {
      if (!selectedId) return;
      const list = getPageItems();
      const idx = list.findIndex((i) => i.id === selectedId);
      if (idx >= 0) {
        pushHistory();
        list.splice(idx, 1);
        selectedId = null;
        updateHistoryButtons();
        redrawOverlay();
      }
    }

    function redrawOverlay() {
      renderOverlaySvg({
        svg,
        items: getPageItems(),
        textBoxes: textBoxesByPage[currentPage] || [],
        showTextBoxes: mode === "editText",
        selectedId,
        scale: actualScale,
        onSelectTextBox: (tb) => {
          openTextInputModal({
            title: "Edit Existing Text (Experimental)",
            initialText: tb.str,
            onSave: (newText) => {
              pushHistory();
              const item = {
                id: `item-${idSeq++}`,
                type: "textEdit",
                x: tb.x,
                y: tb.y,
                width: tb.width,
                height: tb.height,
                origX: tb.x,
                origY: tb.y,
                origWidth: tb.width,
                origHeight: tb.height,
                fontSize: tb.fontSize,
                fontKey: tb.fontKey,
                color: colorInput.value,
                text: newText,
              };
              getPageItems().push(item);
              selectedId = item.id;
              updateHistoryButtons();
              redrawOverlay();
            },
          });
        },
      });
    }

    function toBaseCoords(e) {
      const r = svg.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) / actualScale,
        y: (e.clientY - r.top) / actualScale,
      };
    }

    svg.addEventListener("pointerdown", (e) => {
      const pt = toBaseCoords(e);
      if (mode === "select") {
        const resizeId = e.target && e.target.dataset ? e.target.dataset.resizeId : null;
        const hitId = e.target && e.target.dataset ? e.target.dataset.itemId : null;
        if (resizeId) {
          const item = getPageItems().find((i) => i.id === resizeId);
          if (item) {
            pushHistory();
            interaction = { kind: "resize", item, startX: pt.x, startY: pt.y, origW: item.width, origH: item.height };
            svg.setPointerCapture(e.pointerId);
          }
          return;
        }
        selectedId = hitId || null;
        updateHistoryButtons();
        redrawOverlay();
        if (hitId) {
          const item = getPageItems().find((i) => i.id === hitId);
          if (item) {
            pushHistory();
            const snapshot = item.points ? item.points.map((p) => ({ ...p })) : null;
            interaction = { kind: "move", item, startX: pt.x, startY: pt.y, origX: item.x, origY: item.y, origPts: snapshot };
            svg.setPointerCapture(e.pointerId);
          }
        }
        return;
      }

      if (mode === "text") {
        openTextInputModal({
          title: "Add Text",
          onSave: (text) => {
            pushHistory();
            const item = {
              id: `item-${idSeq++}`,
              type: "text",
              x: pt.x,
              y: pt.y,
              fontSize: Math.max(8, Number(fontSizeInput.value) || 16),
              color: colorInput.value,
              text,
            };
            getPageItems().push(item);
            selectedId = item.id;
            updateHistoryButtons();
            setMode("select");
          },
        });
        return;
      }

      if (mode === "whiteout") {
        pushHistory();
        const item = { id: `item-${idSeq++}`, type: "whiteout", x: pt.x, y: pt.y, width: 4, height: 4 };
        getPageItems().push(item);
        selectedId = item.id;
        interaction = { kind: "newRect", item, startX: pt.x, startY: pt.y };
        svg.setPointerCapture(e.pointerId);
        redrawOverlay();
        return;
      }

      if (mode === "draw" || mode === "highlight") {
        pushHistory();
        const item = {
          id: `item-${idSeq++}`,
          type: mode,
          color: colorInput.value,
          strokeWidth: mode === "highlight" ? 14 : 2.5,
          points: [{ x: pt.x, y: pt.y }],
        };
        getPageItems().push(item);
        selectedId = item.id;
        interaction = { kind: "freehand", item };
        svg.setPointerCapture(e.pointerId);
        redrawOverlay();
      }
    });

    svg.addEventListener("pointermove", (e) => {
      if (!interaction) return;
      const pt = toBaseCoords(e);
      if (interaction.kind === "move") {
        const dx = pt.x - interaction.startX;
        const dy = pt.y - interaction.startY;
        if (interaction.origPts) {
          interaction.item.points = interaction.origPts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
        } else {
          interaction.item.x = interaction.origX + dx;
          interaction.item.y = interaction.origY + dy;
        }
      } else if (interaction.kind === "resize") {
        interaction.item.width = Math.max(12, interaction.origW + (pt.x - interaction.startX));
        interaction.item.height = Math.max(12, interaction.origH + (pt.y - interaction.startY));
      } else if (interaction.kind === "newRect") {
        interaction.item.x = Math.min(interaction.startX, pt.x);
        interaction.item.y = Math.min(interaction.startY, pt.y);
        interaction.item.width = Math.max(4, Math.abs(pt.x - interaction.startX));
        interaction.item.height = Math.max(4, Math.abs(pt.y - interaction.startY));
      } else if (interaction.kind === "freehand") {
        interaction.item.points.push({ x: pt.x, y: pt.y });
      }
      redrawOverlay();
    });

    svg.addEventListener("pointerup", () => { interaction = null; updateHistoryButtons(); });
    svg.addEventListener("pointercancel", () => { interaction = null; });

    function insertImageOnPage(dataUrl, natW, natH) {
      pushHistory();
      const maxDim = 220;
      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const item = {
        id: `item-${idSeq++}`,
        type: "image",
        x: 40,
        y: 40,
        width: Math.max(24, Math.round(natW * scale)),
        height: Math.max(24, Math.round(natH * scale)),
        dataUrl,
      };
      getPageItems().push(item);
      selectedId = item.id;
      updateHistoryButtons();
      setMode("select");
    }

    imgFileInput.addEventListener("change", async () => {
      if (!imgFileInput.files || !imgFileInput.files[0]) return;
      try {
        const { dataUrl, w, h } = await imageFileToDataUrl(imgFileInput.files[0]);
        insertImageOnPage(dataUrl, w, h);
      } catch (err) {
        showAlert(alertBox, err && err.message ? err.message : "Failed to load image.", "error");
      }
      imgFileInput.value = "";
    });

    async function showPage(num) {
      if (!pdfJsDoc) return;
      currentPage = Math.max(1, Math.min(totalPages, num));
      jumpInput.value = String(currentPage);
      prevBtn.disabled = currentPage <= 1;
      nextBtn.disabled = currentPage >= totalPages;

      const res = await renderPdfPage(pdfJsDoc, currentPage, pdfCanvas, zoom);
      actualScale = res.viewport.scale;
      svg.setAttribute("width", String(res.width));
      svg.setAttribute("height", String(res.height));
      svg.style.width = `${res.width}px`;
      svg.style.height = `${res.height}px`;

      if (!textBoxesByPage[currentPage]) {
        textBoxesByPage[currentPage] = await extractTextBoxes(res.page);
      }
      selectedId = null;
      updateHistoryButtons();
      redrawOverlay();
    }

    prevBtn.addEventListener("click", () => showPage(currentPage - 1));
    nextBtn.addEventListener("click", () => showPage(currentPage + 1));
    jumpInput.addEventListener("change", () => showPage(parseInt(jumpInput.value, 10) || 1));
    zoomSelect.addEventListener("change", () => {
      zoom = Number(zoomSelect.value) || 1.25;
      showPage(currentPage);
    });
    undoBtn.addEventListener("click", undo);
    redoBtn.addEventListener("click", redo);
    deleteBtn.addEventListener("click", deleteSelected);

    const onKeyDown = (e) => {
      if (!sourceBytes) return;
      const tag = (e.target && e.target.tagName ? e.target.tagName : "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && e.key.toLowerCase() === "z" && e.shiftKey) {
        e.preventDefault();
        redo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedId) {
          e.preventDefault();
          deleteSelected();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);

    function cleanup() {
      document.removeEventListener("keydown", onKeyDown);
      releaseCanvas(pdfCanvas);
      if (pdfJsDoc) {
        try { pdfJsDoc.destroy(); } catch { /* ignore */ }
        pdfJsDoc = null;
      }
    }

    const dz = createDropzone({
      id: "edit-dz",
      multiple: false,
      label: "Drop a PDF here or click to open the editor",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        showAlert(warnBox, "");
        if (pdfJsDoc) {
          try { pdfJsDoc.destroy(); } catch { /* ignore */ }
        }
        const bytes = await readFileBytes(files[0]);
        await loadPdfLib(bytes);
        pdfJsDoc = await loadPdfJs(bytes);
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);
        totalPages = pdfJsDoc.numPages;
        totalSpan.textContent = `/ ${totalPages}`;
        jumpInput.max = String(totalPages);
        itemsByPage = {};
        textBoxesByPage = {};
        undoStack = [];
        redoStack = [];
        selectedId = null;
        workArea.hidden = false;
        ctx.setStep(3);
        setMode("select");
        await showPage(1);
      },
    });

    exportBtn.addEventListener("click", () => {
      runSafely(alertBox, exportBtn, async () => {
        showAlert(alertBox, "");
        showAlert(warnBox, "");
        if (!sourceBytes) return;
        let warned = "";
        const outBytes = await exportEditedPdf(sourceBytes, itemsByPage, (msg) => { warned = msg; });
        if (warned) showAlert(warnBox, warned, "warn");
        downloadBytes(outBytes, `${sourceName}-edited.pdf`);
        showToast("Exported edited PDF.");
      });
    });

    ctx.onCleanup(cleanup);
    ctx.onStepBack(() => {
      releaseCanvas(pdfCanvas);
      if (pdfJsDoc) {
        try { pdfJsDoc.destroy(); } catch { /* ignore */ }
        pdfJsDoc = null;
      }
      sourceBytes = null;
      itemsByPage = {};
      textBoxesByPage = {};
      dz.reset();
      workArea.hidden = true;
      showAlert(alertBox, "");
      showAlert(warnBox, "");
    });

    const modeBar = el("div", { className: "toolbar" });
    modes.forEach(([key, label]) => {
      const btn = el("button", {
        type: "button",
        className: `btn btn-sm btn-secondary${key === mode ? " btn-active" : ""}`,
        text: label,
        onClick: () => setMode(key),
      });
      modeButtons.set(key, btn);
      modeBar.appendChild(btn);
    });
    modeBar.append(
      el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Add Image", onClick: () => imgFileInput.click() }),
      el("button", { type: "button", className: "btn btn-sm btn-secondary", text: "Sign", onClick: () => openSignaturePadModal(insertImageOnPage) }),
      imgFileInput
    );

    const navBar = el(
      "div",
      { className: "toolbar" },
      prevBtn,
      jumpInput,
      totalSpan,
      nextBtn,
      el("span", { text: "Zoom:" }),
      zoomSelect,
      el("span", { text: "Size:" }),
      fontSizeInput,
      colorInput,
      undoBtn,
      redoBtn,
      deleteBtn,
      exportBtn
    );

    workArea.append(modeBar, navBar, stageScroll);
    container.append(alertBox, warnBox, dz.wrapper, workArea);
  },
};
