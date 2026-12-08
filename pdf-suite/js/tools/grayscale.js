import { el, showAlert, showToast, createDisclosure, createProgressBar, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, baseName } from "../files.js";
import { loadPdfJs, renderPdfPage, releaseCanvas } from "../pdfutil.js";

function toGrayscaleManual(canvas) {
  const ctx = canvas.getContext("2d");
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const avg = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = avg;
    d[i + 1] = avg;
    d[i + 2] = avg;
  }
  ctx.putImageData(imgData, 0, 0);
}

export default {
  id: "grayscale",
  title: "Grayscale PDF",
  group: "Optimize",
  description: "Convert PDF pages to black-and-white / grayscale at original page sizes.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let pageCount = 0;

    const alertBox = el("div", { hidden: true });
    const warnBanner = el("div", {
      className: "alert alert-warn",
      text: "Note: Grayscale conversion rasterises each page into a JPEG image. Text will no longer be selectable.",
    });
    const infoBar = el("div", { className: "alert alert-info", hidden: true });
    const progress = createProgressBar();
    const workArea = el("div", { hidden: true });

    const qualityVal = el("span", { text: "0.85" });
    const qualityInput = el("input", {
      type: "range",
      id: "gs-quality",
      min: "0.3",
      max: "1.0",
      step: "0.05",
      value: "0.85",
      onInput: () => { qualityVal.textContent = qualityInput.value; },
    });
    const scaleSelect = el(
      "select",
      { id: "gs-scale", className: "input" },
      el("option", { value: "1", text: "1× (72 DPI)" }),
      el("option", { value: "1.5", text: "1.5× (Balanced)", selected: true }),
      el("option", { value: "2", text: "2× (High quality)" })
    );

    const opts = createDisclosure("Options", false);
    opts.body.appendChild(
      el(
        "div",
        { className: "form-grid" },
        el("div", { className: "field" }, el("label", { for: "gs-quality", text: "JPEG Quality: " }, qualityVal), qualityInput),
        el("div", { className: "field" }, el("label", { for: "gs-scale", text: "Render scale" }), scaleSelect)
      )
    );

    const runBtn = el("button", { type: "button", className: "btn btn-primary", text: "Convert to Grayscale & Download" });

    const dz = createDropzone({
      id: "gs-dz",
      multiple: false,
      label: "Drop a PDF here or click to select",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        const bytes = await readFileBytes(files[0]);
        const doc = await loadPdfJs(bytes);
        pageCount = doc.numPages;
        try { doc.destroy(); } catch { /* ignore */ }
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);
        infoBar.hidden = false;
        infoBar.textContent = `Loaded "${files[0].name}" — ${pageCount} page(s).`;
        workArea.hidden = false;
        ctx.setStep(3);
      },
    });

    runBtn.addEventListener("click", () => {
      runSafely(alertBox, runBtn, async () => {
        showAlert(alertBox, "");
        if (!sourceBytes) return;
        const jsDoc = await loadPdfJs(sourceBytes);
        const outDoc = await window.PDFLib.PDFDocument.create();
        const quality = Number(qualityInput.value) || 0.85;
        const scale = Number(scaleSelect.value) || 1.5;

        const srcCanvas = document.createElement("canvas");
        const dstCanvas = document.createElement("canvas");

        try {
          for (let p = 1; p <= jsDoc.numPages; p++) {
            progress.set((p / jsDoc.numPages) * 90, `Converting page ${p} of ${jsDoc.numPages}`);
            const page = await jsDoc.getPage(p);
            const origVp = page.getViewport({ scale: 1 });
            await renderPdfPage(jsDoc, p, srcCanvas, scale);

            dstCanvas.width = srcCanvas.width;
            dstCanvas.height = srcCanvas.height;
            const dctx = dstCanvas.getContext("2d", { alpha: false });
            let usedFilter = false;
            if ("filter" in dctx) {
              dctx.filter = "grayscale(1)";
              if (dctx.filter === "grayscale(1)") {
                dctx.drawImage(srcCanvas, 0, 0);
                usedFilter = true;
              }
            }
            if (!usedFilter) {
              dctx.filter = "none";
              dctx.drawImage(srcCanvas, 0, 0);
              toGrayscaleManual(dstCanvas);
            }

            releaseCanvas(srcCanvas);
            const blob = await new Promise((resolve) => dstCanvas.toBlob(resolve, "image/jpeg", quality));
            releaseCanvas(dstCanvas);
            if (!blob) throw new Error(`Failed to encode grayscale page ${p}.`);
            const jpgBytes = new Uint8Array(await blob.arrayBuffer());
            const img = await outDoc.embedJpg(jpgBytes);
            const newPage = outDoc.addPage([origVp.width, origVp.height]);
            newPage.drawImage(img, { x: 0, y: 0, width: origVp.width, height: origVp.height });
          }

          progress.set(96, "Saving grayscale PDF");
          const outBytes = await outDoc.save();
          downloadBytes(outBytes, `${sourceName}-grayscale.pdf`);
          showToast(`Converted ${jsDoc.numPages} page(s) to grayscale.`);
        } finally {
          releaseCanvas(srcCanvas);
          releaseCanvas(dstCanvas);
          progress.hide();
          try { jsDoc.destroy(); } catch { /* ignore */ }
        }
      });
    });

    ctx.onStepBack(() => {
      sourceBytes = null;
      pageCount = 0;
      dz.reset();
      infoBar.hidden = true;
      workArea.hidden = true;
      showAlert(alertBox, "");
    });

    workArea.append(infoBar, opts.details, progress.root, el("div", { className: "row" }, runBtn));
    container.append(warnBanner, alertBox, dz.wrapper, workArea);
  },
};
