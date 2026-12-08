import { el, showAlert, showToast, createDisclosure, createProgressBar, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, formatBytes, baseName } from "../files.js";
import { loadPdfLib, loadPdfJs, renderPdfPage, releaseCanvas } from "../pdfutil.js";

export default {
  id: "light-compress",
  title: "Light Compress",
  group: "Optimize",
  description: "Drop unused PDF objects or optionally re-encode pages as JPEG to shrink size.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let pageCount = 0;

    const alertBox = el("div", { hidden: true });
    const resultCard = el("div", { className: "card", hidden: true });
    const progress = createProgressBar();
    const workArea = el("div", { hidden: true });

    const imageModeCheck = el("input", { type: "checkbox", id: "lc-image-mode" });
    const imageWarn = el("div", {
      className: "alert alert-warn",
      hidden: true,
      text: "Warning: Image-based compression renders every page into a JPEG image. Text will no longer be selectable or searchable.",
    });

    const qualityVal = el("span", { text: "0.7" });
    const qualityInput = el("input", {
      type: "range",
      id: "lc-quality",
      min: "0.2",
      max: "0.95",
      step: "0.05",
      value: "0.7",
      onInput: () => { qualityVal.textContent = qualityInput.value; },
    });
    const scaleSelect = el(
      "select",
      { id: "lc-scale", className: "input" },
      el("option", { value: "1", text: "1× (Smallest size)" }),
      el("option", { value: "1.5", text: "1.5× (Balanced)", selected: true }),
      el("option", { value: "2", text: "2× (Sharper)" })
    );

    const imageOptsWrap = el(
      "div",
      { hidden: true, style: "margin-top:12px;" },
      imageWarn,
      el(
        "div",
        { className: "form-grid" },
        el("div", { className: "field" }, el("label", { for: "lc-quality", text: "JPEG Quality: " }, qualityVal), qualityInput),
        el("div", { className: "field" }, el("label", { for: "lc-scale", text: "Render scale" }), scaleSelect)
      )
    );

    imageModeCheck.addEventListener("change", () => {
      const on = imageModeCheck.checked;
      imageOptsWrap.hidden = !on;
      imageWarn.hidden = !on;
    });

    const opts = createDisclosure("Options", true);
    opts.body.append(
      el(
        "p",
        { className: "subtitle", style: "margin-bottom:12px;" },
        "Default mode copies all pages into a fresh PDF to strip unused objects without losing vector text."
      ),
      el(
        "label",
        { className: "row", style: "cursor:pointer;" },
        imageModeCheck,
        el("span", { text: "Image-based compress (lossy, makes text unselectable)" })
      ),
      imageOptsWrap
    );

    const compressBtn = el("button", { type: "button", className: "btn btn-primary", text: "Compress PDF" });

    const dz = createDropzone({
      id: "lc-dz",
      multiple: false,
      label: "Drop a PDF here or click to select",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        resultCard.hidden = true;
        const bytes = await readFileBytes(files[0]);
        const doc = await loadPdfLib(bytes);
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);
        pageCount = doc.getPageCount();
        workArea.hidden = false;
        ctx.setStep(3);
      },
    });

    compressBtn.addEventListener("click", () => {
      runSafely(alertBox, compressBtn, async () => {
        showAlert(alertBox, "");
        resultCard.hidden = true;
        resultCard.textContent = "";
        if (!sourceBytes) return;

        let outBytes;
        if (!imageModeCheck.checked) {
          progress.set(35, "Copying pages into fresh PDF");
          const srcDoc = await loadPdfLib(sourceBytes);
          const freshDoc = await window.PDFLib.PDFDocument.create();
          const copied = await freshDoc.copyPages(srcDoc, srcDoc.getPageIndices());
          copied.forEach((p) => freshDoc.addPage(p));
          progress.set(85, "Saving optimized PDF");
          outBytes = await freshDoc.save();
          progress.hide();
        } else {
          const jsDoc = await loadPdfJs(sourceBytes);
          const outDoc = await window.PDFLib.PDFDocument.create();
          const quality = Number(qualityInput.value) || 0.7;
          const scale = Number(scaleSelect.value) || 1.5;
          const canvas = document.createElement("canvas");
          try {
            for (let p = 1; p <= jsDoc.numPages; p++) {
              progress.set((p / jsDoc.numPages) * 90, `Compressing page ${p} of ${jsDoc.numPages}`);
              const page = await jsDoc.getPage(p);
              const origVp = page.getViewport({ scale: 1 });
              await renderPdfPage(jsDoc, p, canvas, scale);
              const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
              releaseCanvas(canvas);
              if (!blob) throw new Error(`Failed to JPEG-encode page ${p}.`);
              const jpgBytes = new Uint8Array(await blob.arrayBuffer());
              const jpgImage = await outDoc.embedJpg(jpgBytes);
              const newPage = outDoc.addPage([origVp.width, origVp.height]);
              newPage.drawImage(jpgImage, { x: 0, y: 0, width: origVp.width, height: origVp.height });
            }
            progress.set(95, "Saving PDF");
            outBytes = await outDoc.save();
          } finally {
            releaseCanvas(canvas);
            progress.hide();
            try { jsDoc.destroy(); } catch { /* ignore */ }
          }
        }

        const origSize = sourceBytes.length;
        const newSize = outBytes.length;
        const savedPct = origSize > 0 ? ((origSize - newSize) / origSize) * 100 : 0;
        const noSaving = savedPct <= 0.5;

        const chosenBytes = noSaving ? sourceBytes : outBytes;
        const chosenName = noSaving ? `${sourceName}.pdf` : `${sourceName}-compressed.pdf`;

        resultCard.hidden = false;
        resultCard.append(
          el("p", {
            style: "margin:0 0 8px 0;",
            text: `Original: ${formatBytes(origSize)} → New: ${formatBytes(newSize)} (${savedPct.toFixed(1)}% saved)`,
          }),
          el("p", {
            className: noSaving ? "alert alert-warn" : "alert alert-success",
            text: noSaving
              ? "Saving is about 0% or negative. Keeping the original PDF is recommended."
              : `Reduced size by ${savedPct.toFixed(1)}%.`,
          }),
          el(
            "div",
            { className: "row" },
            el("button", {
              type: "button",
              className: "btn btn-primary",
              text: noSaving ? "Download Original PDF" : "Download Compressed PDF",
              onClick: () => downloadBytes(chosenBytes, chosenName),
            }),
            noSaving
              ? el("button", {
                  type: "button",
                  className: "btn btn-secondary",
                  text: "Download New Output Anyway",
                  onClick: () => downloadBytes(outBytes, `${sourceName}-compressed.pdf`),
                })
              : null
          )
        );
        showToast(noSaving ? "No meaningful size reduction found." : `Saved ${savedPct.toFixed(1)}%.`);
      });
    });

    ctx.onStepBack(() => {
      sourceBytes = null;
      pageCount = 0;
      dz.reset();
      resultCard.hidden = true;
      workArea.hidden = true;
      showAlert(alertBox, "");
    });

    workArea.append(opts.details, progress.root, el("div", { className: "row", style: "margin-bottom:16px;" }, compressBtn), resultCard);
    container.append(alertBox, dz.wrapper, workArea);
  },
};
