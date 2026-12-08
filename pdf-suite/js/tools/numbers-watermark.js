import { el, showAlert, showToast, createDisclosure, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, baseName } from "../files.js";
import { loadPdfLib, parsePageRanges, hexToRgb, safeDrawText } from "../pdfutil.js";

export default {
  id: "numbers-watermark",
  title: "Page Numbers & Watermark",
  group: "Organize",
  description: "Add customizable page numbers and/or a diagonal text watermark to PDF pages.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let pageCount = 0;

    const alertBox = el("div", { hidden: true });
    const warnBox = el("div", { hidden: true });
    const infoBar = el("div", { className: "alert alert-info", hidden: true });
    const workArea = el("div", { hidden: true });

    const enableNumbers = el("input", { type: "checkbox", id: "nw-enable-num", checked: true });
    const posSelect = el(
      "select",
      { id: "nw-pos", className: "input" },
      el("option", { value: "bottom-center", text: "Bottom Center" }),
      el("option", { value: "bottom-right", text: "Bottom Right" }),
      el("option", { value: "bottom-left", text: "Bottom Left" }),
      el("option", { value: "top-left", text: "Top Left" }),
      el("option", { value: "top-center", text: "Top Center" }),
      el("option", { value: "top-right", text: "Top Right" })
    );
    const formatInput = el("input", { type: "text", id: "nw-format", className: "input", value: "Page {n} of {N}" });
    const startNumInput = el("input", { type: "number", id: "nw-start", className: "input", value: "1", min: "0" });
    const numSizeInput = el("input", { type: "number", id: "nw-num-size", className: "input", value: "11", min: "6", max: "72" });
    const numColorInput = el("input", { type: "color", id: "nw-num-color", className: "input", value: "#333333" });
    const marginInput = el("input", { type: "number", id: "nw-margin", className: "input", value: "24", min: "4", max: "200" });

    const enableWm = el("input", { type: "checkbox", id: "nw-enable-wm" });
    const wmTextInput = el("input", { type: "text", id: "nw-wm-text", className: "input", value: "CONFIDENTIAL" });
    const wmOpacityInput = el("input", { type: "range", id: "nw-wm-opacity", min: "0.05", max: "0.9", step: "0.05", value: "0.2" });
    const wmSizeInput = el("input", { type: "number", id: "nw-wm-size", className: "input", value: "54", min: "12", max: "200" });
    const wmAngleInput = el("input", { type: "number", id: "nw-wm-angle", className: "input", value: "45", min: "-180", max: "180" });
    const wmColorInput = el("input", { type: "color", id: "nw-wm-color", className: "input", value: "#2563eb" });

    const rangeInput = el("input", {
      type: "text",
      id: "nw-range",
      className: "input",
      placeholder: "Leave blank for all pages (e.g. 1-3,5,8-)",
    });

    const numOpts = createDisclosure("Page Numbers Options", true);
    numOpts.body.append(
      el("label", { className: "row", style: "margin-bottom:12px;cursor:pointer;" }, enableNumbers, el("span", { text: "Add page numbers" })),
      el(
        "div",
        { className: "form-grid" },
        el("div", { className: "field" }, el("label", { for: "nw-pos", text: "Position" }), posSelect),
        el("div", { className: "field" }, el("label", { for: "nw-format", text: "Format ({n} = page, {N} = total)" }), formatInput),
        el("div", { className: "field" }, el("label", { for: "nw-start", text: "Start number" }), startNumInput),
        el("div", { className: "field" }, el("label", { for: "nw-num-size", text: "Font size (pt)" }), numSizeInput),
        el("div", { className: "field" }, el("label", { for: "nw-num-color", text: "Colour" }), numColorInput),
        el("div", { className: "field" }, el("label", { for: "nw-margin", text: "Margin (pt)" }), marginInput)
      )
    );

    const wmOpts = createDisclosure("Text Watermark Options", false);
    wmOpts.body.append(
      el("label", { className: "row", style: "margin-bottom:12px;cursor:pointer;" }, enableWm, el("span", { text: "Add text watermark" })),
      el(
        "div",
        { className: "form-grid" },
        el("div", { className: "field" }, el("label", { for: "nw-wm-text", text: "Watermark text" }), wmTextInput),
        el("div", { className: "field" }, el("label", { for: "nw-wm-size", text: "Font size (pt)" }), wmSizeInput),
        el("div", { className: "field" }, el("label", { for: "nw-wm-angle", text: "Rotation (degrees)" }), wmAngleInput),
        el("div", { className: "field" }, el("label", { for: "nw-wm-opacity", text: "Opacity" }), wmOpacityInput),
        el("div", { className: "field" }, el("label", { for: "nw-wm-color", text: "Colour" }), wmColorInput)
      )
    );

    const advOpts = createDisclosure("Advanced (Page Range)", false);
    advOpts.body.append(
      el("div", { className: "field" }, el("label", { for: "nw-range", text: "Apply to pages" }), rangeInput)
    );

    const applyBtn = el("button", { type: "button", className: "btn btn-primary", text: "Apply & Download" });

    const dz = createDropzone({
      id: "nw-dz",
      multiple: false,
      label: "Drop a PDF here or click to select",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        showAlert(warnBox, "");
        const bytes = await readFileBytes(files[0]);
        const doc = await loadPdfLib(bytes);
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);
        pageCount = doc.getPageCount();
        infoBar.hidden = false;
        infoBar.textContent = `Loaded "${files[0].name}" — ${pageCount} page(s).`;
        workArea.hidden = false;
        ctx.setStep(3);
      },
    });

    applyBtn.addEventListener("click", () => {
      runSafely(alertBox, applyBtn, async () => {
        showAlert(alertBox, "");
        showAlert(warnBox, "");
        if (!sourceBytes) return;
        if (!enableNumbers.checked && !enableWm.checked) {
          showAlert(alertBox, "Enable page numbers, watermark, or both.", "warn");
          return;
        }

        const parsed = parsePageRanges(rangeInput.value, pageCount);
        if (parsed.error) {
          showAlert(alertBox, parsed.error, "error");
          return;
        }

        const doc = await loadPdfLib(sourceBytes);
        const font = await doc.embedFont(window.PDFLib.StandardFonts.Helvetica);
        const boldFont = await doc.embedFont(window.PDFLib.StandardFonts.HelveticaBold);
        const pdfPages = doc.getPages();
        let warnedMsg = "";
        const onWarn = (msg) => { warnedMsg = msg; };

        const startNum = parseInt(startNumInput.value, 10) || 1;
        const numSize = Math.max(6, Math.min(72, Number(numSizeInput.value) || 11));
        const margin = Math.max(4, Number(marginInput.value) || 24);
        const numColor = hexToRgb(numColorInput.value);
        const pos = posSelect.value;
        const fmt = formatInput.value || "Page {n} of {N}";

        const wmText = wmTextInput.value || "";
        const wmSize = Math.max(12, Math.min(200, Number(wmSizeInput.value) || 54));
        const wmAngle = Number(wmAngleInput.value) || 45;
        const wmOpacity = Math.max(0.05, Math.min(1, Number(wmOpacityInput.value) || 0.2));
        const wmColor = hexToRgb(wmColorInput.value);

        const totalApplied = parsed.pages.length;
        parsed.pages.forEach((oneBased, idx) => {
          const page = pdfPages[oneBased - 1];
          const box = page.getCropBox ? page.getCropBox() : page.getMediaBox();

          if (enableNumbers.checked) {
            const label = fmt
              .replace(/\{n\}/g, String(startNum + idx))
              .replace(/\{N\}/g, String(startNum + totalApplied - 1));
            const textWidth = font.widthOfTextAtSize(label.replace(/[^\x20-\xFF]/g, "?"), numSize);
            let x = box.x + box.width / 2 - textWidth / 2;
            if (pos.endsWith("left")) x = box.x + margin;
            else if (pos.endsWith("right")) x = box.x + box.width - margin - textWidth;

            const y = pos.startsWith("top")
              ? box.y + box.height - margin - numSize
              : box.y + margin;

            safeDrawText(page, label, { x, y, size: numSize, font, color: numColor }, onWarn);
          }

          if (enableWm.checked && wmText.trim()) {
            const safeW = boldFont.widthOfTextAtSize(wmText.replace(/[^\x20-\xFF]/g, "?"), wmSize);
            const cx = box.x + box.width / 2;
            const cy = box.y + box.height / 2;
            const rad = (wmAngle * Math.PI) / 180;
            const x = cx - (safeW / 2) * Math.cos(rad);
            const y = cy - (safeW / 2) * Math.sin(rad);
            safeDrawText(
              page,
              wmText,
              {
                x,
                y,
                size: wmSize,
                font: boldFont,
                color: wmColor,
                opacity: wmOpacity,
                rotate: window.PDFLib.degrees(wmAngle),
              },
              onWarn
            );
          }
        });

        if (warnedMsg) showAlert(warnBox, warnedMsg, "warn");
        const outBytes = await doc.save();
        downloadBytes(outBytes, `${sourceName}-numbered.pdf`);
        showToast(`Updated ${parsed.pages.length} page(s).`);
      });
    });

    ctx.onStepBack(() => {
      sourceBytes = null;
      pageCount = 0;
      dz.reset();
      infoBar.hidden = true;
      workArea.hidden = true;
      showAlert(alertBox, "");
      showAlert(warnBox, "");
    });

    workArea.append(infoBar, warnBox, numOpts.details, wmOpts.details, advOpts.details, el("div", { className: "row" }, applyBtn));
    container.append(alertBox, dz.wrapper, workArea);
  },
};
