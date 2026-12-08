import { el, showAlert, showToast, createDisclosure, createProgressBar, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadText, baseName } from "../files.js";
import { loadPdfJs, renderPdfPage, releaseCanvas, parsePageRanges } from "../pdfutil.js";

export default {
  id: "ocr",
  title: "OCR Text Extract",
  group: "Convert",
  description: "Extract text from scanned PDFs or images locally using Tesseract.js.",
  accepts: ".pdf,application/pdf,image/*",

  mount(container, ctx) {
    let sourceFile = null;
    let sourceBytes = null;
    let isPdf = true;
    let pageCount = 0;

    const alertBox = el("div", { hidden: true });
    const infoBar = el("div", {
      className: "alert alert-info",
      text: "Note: OCR language data downloads on first use and requires an internet connection. Processing itself runs locally in your browser.",
    });
    const progress = createProgressBar();
    const workArea = el("div", { hidden: true });

    const langSelect = el(
      "select",
      { id: "ocr-lang", className: "input" },
      el("option", { value: "eng", text: "English (eng)", selected: true }),
      el("option", { value: "hin", text: "Hindi (hin)" }),
      el("option", { value: "tam", text: "Tamil (tam)" })
    );
    const rangeInput = el("input", {
      type: "text",
      id: "ocr-range",
      className: "input",
      placeholder: "All pages (e.g. 1-3,5)",
    });

    const opts = createDisclosure("Options", true);
    opts.body.append(
      el(
        "div",
        { className: "form-grid" },
        el("div", { className: "field" }, el("label", { for: "ocr-lang", text: "OCR Language" }), langSelect),
        el("div", { className: "field" }, el("label", { for: "ocr-range", text: "Page range (PDF only)" }), rangeInput)
      )
    );

    const runBtn = el("button", { type: "button", className: "btn btn-primary", text: "Run OCR" });
    const outputArea = el("textarea", {
      id: "ocr-output",
      className: "input",
      rows: "10",
      placeholder: "Recognized text will appear here...",
      readonly: true,
    });
    const copyBtn = el("button", { type: "button", className: "btn btn-secondary", text: "Copy text", disabled: true });
    const downloadBtn = el("button", { type: "button", className: "btn btn-secondary", text: "Download .txt", disabled: true });

    const dz = createDropzone({
      id: "ocr-dz",
      acceptAttr: ".pdf,application/pdf,image/*,.png,.jpg,.jpeg,.webp",
      acceptSpec: {
        extensions: [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".bmp"],
        mimes: ["application/pdf", "image/*"],
      },
      multiple: false,
      label: "Drop a scanned PDF or image here",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        const file = files[0];
        sourceFile = file;
        isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        outputArea.value = "";
        copyBtn.disabled = true;
        downloadBtn.disabled = true;

        if (isPdf) {
          const bytes = await readFileBytes(file);
          const doc = await loadPdfJs(bytes);
          pageCount = doc.numPages;
          try { doc.destroy(); } catch { /* ignore */ }
          sourceBytes = bytes;
          rangeInput.disabled = false;
        } else {
          sourceBytes = null;
          pageCount = 1;
          rangeInput.value = "";
          rangeInput.disabled = true;
        }
        workArea.hidden = false;
        ctx.setStep(3);
      },
    });

    runBtn.addEventListener("click", () => {
      runSafely(alertBox, runBtn, async () => {
        showAlert(alertBox, "");
        if (!sourceFile) return;

        let pagesToRun = [1];
        if (isPdf) {
          const parsed = parsePageRanges(rangeInput.value, pageCount);
          if (parsed.error) {
            showAlert(alertBox, parsed.error, "error");
            return;
          }
          pagesToRun = parsed.pages;
        }

        const lang = langSelect.value || "eng";
        let worker = null;
        let pdfDoc = null;
        const canvas = document.createElement("canvas");
        const texts = [];
        let pageIndex = 0;

        try {
          progress.set(2, `Loading Tesseract (${lang})`);
          worker = await window.Tesseract.createWorker(lang, 1, {
            logger: (m) => {
              if (!m) return;
              const pct = typeof m.progress === "number" ? m.progress : 0;
              const overall = ((pageIndex + pct) / pagesToRun.length) * 100;
              progress.set(overall, `${m.status || "Processing"} (item ${Math.min(pageIndex + 1, pagesToRun.length)}/${pagesToRun.length})`);
            },
          });

          if (isPdf) {
            pdfDoc = await loadPdfJs(sourceBytes);
            for (let i = 0; i < pagesToRun.length; i++) {
              pageIndex = i;
              const pageNum = pagesToRun[i];
              progress.set((i / pagesToRun.length) * 100, `Rendering page ${pageNum} at 2×`);
              await renderPdfPage(pdfDoc, pageNum, canvas, 2);
              const { data } = await worker.recognize(canvas);
              releaseCanvas(canvas);
              texts.push(`--- Page ${pageNum} ---\n${(data.text || "").trim()}`);
            }
          } else {
            pageIndex = 0;
            const { data } = await worker.recognize(sourceFile);
            texts.push((data.text || "").trim());
          }

          outputArea.value = texts.join("\n\n");
          const hasText = outputArea.value.trim().length > 0;
          copyBtn.disabled = !hasText;
          downloadBtn.disabled = !hasText;
          showToast("OCR finished.");
        } finally {
          releaseCanvas(canvas);
          progress.hide();
          if (pdfDoc) {
            try { pdfDoc.destroy(); } catch { /* ignore */ }
          }
          if (worker) {
            try { await worker.terminate(); } catch { /* ignore */ }
          }
        }
      });
    });

    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(outputArea.value);
        showToast("Copied OCR text to clipboard.");
      } catch {
        showAlert(alertBox, "Clipboard copy failed. Use Download .txt instead.", "warn");
      }
    });

    downloadBtn.addEventListener("click", () => {
      downloadText(outputArea.value, `${baseName(sourceFile ? sourceFile.name : "ocr")}-ocr.txt`);
    });

    ctx.onStepBack(() => {
      sourceFile = null;
      sourceBytes = null;
      dz.reset();
      outputArea.value = "";
      workArea.hidden = true;
      showAlert(alertBox, "");
    });

    workArea.append(
      opts.details,
      progress.root,
      el("div", { className: "row", style: "margin-bottom:12px;" }, runBtn, copyBtn, downloadBtn),
      el("div", { className: "field" }, el("label", { for: "ocr-output", text: "Extracted text" }), outputArea)
    );
    container.append(infoBar, alertBox, dz.wrapper, workArea);
  },
};
