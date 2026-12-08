import { el, showAlert, showToast, createDisclosure, createProgressBar, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBlob, baseName } from "../files.js";
import { loadPdfJs, renderPdfPage, releaseCanvas } from "../pdfutil.js";

export default {
  id: "pdf-to-jpg",
  title: "PDF to JPG",
  group: "Convert",
  description: "Render each PDF page to a JPEG image and download as a ZIP archive.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let pageCount = 0;

    const alertBox = el("div", { hidden: true });
    const infoBar = el("div", { className: "alert alert-info", hidden: true });
    const progress = createProgressBar();
    const workArea = el("div", { hidden: true });

    const qualityVal = el("span", { text: "0.85" });
    const qualityInput = el("input", {
      type: "range",
      id: "p2j-quality",
      min: "0.2",
      max: "1.0",
      step: "0.05",
      value: "0.85",
      onInput: () => { qualityVal.textContent = qualityInput.value; },
    });

    const scaleSelect = el(
      "select",
      { id: "p2j-scale", className: "input" },
      el("option", { value: "1", text: "1× (72 DPI)" }),
      el("option", { value: "1.5", text: "1.5× (Standard)" }),
      el("option", { value: "2", text: "2× (High quality)", selected: true }),
      el("option", { value: "3", text: "3× (Extra sharp, capped at 4096px)" })
    );

    const opts = createDisclosure("Options", true);
    opts.body.appendChild(
      el(
        "div",
        { className: "form-grid" },
        el(
          "div",
          { className: "field" },
          el("label", { for: "p2j-quality", text: "JPEG Quality: " }, qualityVal),
          qualityInput
        ),
        el(
          "div",
          { className: "field" },
          el("label", { for: "p2j-scale", text: "Render scale" }),
          scaleSelect
        )
      )
    );

    const convertBtn = el("button", { type: "button", className: "btn btn-primary", text: "Convert to JPG ZIP" });

    const dz = createDropzone({
      id: "p2j-dz",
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

    convertBtn.addEventListener("click", () => {
      runSafely(alertBox, convertBtn, async () => {
        showAlert(alertBox, "");
        if (!sourceBytes) return;
        const doc = await loadPdfJs(sourceBytes);
        const zip = new window.JSZip();
        const quality = Number(qualityInput.value) || 0.85;
        const scale = Number(scaleSelect.value) || 2;
        const canvas = document.createElement("canvas");

        try {
          for (let p = 1; p <= doc.numPages; p++) {
            progress.set((p / doc.numPages) * 90, `Rendering page ${p} of ${doc.numPages}`);
            await renderPdfPage(doc, p, canvas, scale);
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
            releaseCanvas(canvas);
            if (!blob) throw new Error(`Failed to encode page ${p} as JPEG.`);
            const num = String(p).padStart(3, "0");
            zip.file(`page-${num}.jpg`, blob);
          }
          progress.set(95, "Building ZIP archive");
          const zipBlob = await zip.generateAsync({ type: "blob" });
          downloadBlob(zipBlob, `${sourceName}-images.zip`);
          showToast(`Exported ${doc.numPages} JPEG image(s).`);
        } finally {
          releaseCanvas(canvas);
          progress.hide();
          try { doc.destroy(); } catch { /* ignore */ }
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

    workArea.append(infoBar, opts.details, progress.root, el("div", { className: "row" }, convertBtn));
    container.append(alertBox, dz.wrapper, workArea);
  },
};
