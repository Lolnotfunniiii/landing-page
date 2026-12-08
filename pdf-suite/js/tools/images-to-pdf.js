import { el, showAlert, showToast, createDisclosure, createProgressBar, runSafely } from "../ui.js";
import { createDropzone, downloadBytes, formatBytes } from "../files.js";
import { embedImageFile } from "../pdfutil.js";

const PAGE_SIZES = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
};

export default {
  id: "images-to-pdf",
  title: "Images to PDF",
  group: "Convert",
  description: "Combine JPG, PNG, WebP, or GIF images into a single PDF with custom sizing.",
  accepts: "image/*",

  mount(container, ctx) {
    const items = [];
    let dragIdx = -1;

    const alertBox = el("div", { hidden: true });
    const progress = createProgressBar();
    const listWrap = el("div", { className: "file-list" });
    const workArea = el("div", { hidden: true });

    const sizeSelect = el(
      "select",
      { id: "i2p-size", className: "input" },
      el("option", { value: "A4", text: "A4 (595 × 842 pt)" }),
      el("option", { value: "Letter", text: "Letter (612 × 792 pt)" }),
      el("option", { value: "fit", text: "Fit to image dimensions" })
    );
    const orientSelect = el(
      "select",
      { id: "i2p-orient", className: "input" },
      el("option", { value: "auto", text: "Auto (match image)" }),
      el("option", { value: "portrait", text: "Portrait" }),
      el("option", { value: "landscape", text: "Landscape" })
    );
    const marginInput = el("input", {
      type: "number",
      id: "i2p-margin",
      className: "input",
      value: "24",
      min: "0",
      max: "200",
    });

    const opts = createDisclosure("Options", true);
    opts.body.appendChild(
      el(
        "div",
        { className: "form-grid" },
        el("div", { className: "field" }, el("label", { for: "i2p-size", text: "Page size" }), sizeSelect),
        el("div", { className: "field" }, el("label", { for: "i2p-orient", text: "Orientation" }), orientSelect),
        el("div", { className: "field" }, el("label", { for: "i2p-margin", text: "Margin (pt)" }), marginInput)
      )
    );

    const buildBtn = el("button", { type: "button", className: "btn btn-primary", text: "Create PDF & Download" });

    function moveItem(from, to) {
      if (to < 0 || to >= items.length || from === to) return;
      const [moved] = items.splice(from, 1);
      items.splice(to, 0, moved);
      renderList();
    }

    function renderList() {
      listWrap.textContent = "";
      workArea.hidden = items.length === 0;
      buildBtn.disabled = items.length === 0;
      ctx.setStep(items.length ? 3 : 2);

      items.forEach((item, idx) => {
        const row = el(
          "div",
          { className: "file-item", draggable: "true" },
          el(
            "div",
            {},
            el("strong", { text: `${idx + 1}. ${item.file.name}` }),
            el("div", { className: "subtitle", style: "font-size:0.875rem;", text: formatBytes(item.file.size) })
          ),
          el(
            "div",
            { className: "row" },
            el("button", {
              type: "button",
              className: "btn btn-sm btn-secondary",
              text: "↑",
              disabled: idx === 0,
              onClick: () => moveItem(idx, idx - 1),
            }),
            el("button", {
              type: "button",
              className: "btn btn-sm btn-secondary",
              text: "↓",
              disabled: idx === items.length - 1,
              onClick: () => moveItem(idx, idx + 1),
            }),
            el("button", {
              type: "button",
              className: "btn btn-sm btn-danger",
              text: "Remove",
              onClick: () => {
                items.splice(idx, 1);
                renderList();
              },
            })
          )
        );

        row.addEventListener("dragstart", () => {
          dragIdx = idx;
          row.classList.add("dragging");
        });
        row.addEventListener("dragend", () => {
          dragIdx = -1;
          row.classList.remove("dragging");
        });
        row.addEventListener("dragover", (e) => e.preventDefault());
        row.addEventListener("drop", (e) => {
          e.preventDefault();
          if (dragIdx >= 0 && dragIdx !== idx) moveItem(dragIdx, idx);
        });
        listWrap.appendChild(row);
      });
    }

    const dz = createDropzone({
      id: "i2p-dz",
      acceptAttr: "image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp",
      acceptSpec: {
        extensions: [".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"],
        mimes: ["image/*"],
      },
      multiple: true,
      label: "Drop images here or click to add",
      hint: "Supports JPG, PNG, WebP, GIF, BMP (other formats converted to PNG automatically).",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        files.forEach((file) => items.push({ file }));
        renderList();
        queueMicrotask(() => dz.setState("success", `${items.length} image(s) ready — drop more to append`));
      },
    });

    buildBtn.addEventListener("click", () => {
      runSafely(alertBox, buildBtn, async () => {
        showAlert(alertBox, "");
        if (!items.length) return;
        const pdfDoc = await window.PDFLib.PDFDocument.create();
        const sizeMode = sizeSelect.value;
        const orientMode = orientSelect.value;
        const margin = Math.max(0, Number(marginInput.value) || 0);

        for (let i = 0; i < items.length; i++) {
          progress.set(((i + 1) / items.length) * 90, `Embedding ${items[i].file.name}`);
          const embedded = await embedImageFile(pdfDoc, items[i].file);
          const iw = embedded.width;
          const ih = embedded.height;

          let pageW;
          let pageH;
          if (sizeMode === "fit") {
            pageW = iw + margin * 2;
            pageH = ih + margin * 2;
          } else {
            const [baseW, baseH] = PAGE_SIZES[sizeMode];
            const wantLandscape =
              orientMode === "landscape" || (orientMode === "auto" && iw > ih);
            pageW = wantLandscape ? baseH : baseW;
            pageH = wantLandscape ? baseW : baseH;
          }

          const page = pdfDoc.addPage([pageW, pageH]);
          const availW = Math.max(1, pageW - margin * 2);
          const availH = Math.max(1, pageH - margin * 2);
          const scale = Math.min(availW / iw, availH / ih);
          const drawW = iw * scale;
          const drawH = ih * scale;
          const x = (pageW - drawW) / 2;
          const y = (pageH - drawH) / 2;
          page.drawImage(embedded, { x, y, width: drawW, height: drawH });
        }

        progress.set(96, "Saving PDF");
        const bytes = await pdfDoc.save();
        downloadBytes(bytes, "images.pdf");
        progress.hide();
        showToast(`Created PDF with ${items.length} page(s).`);
      });
    });

    ctx.onStepBack(() => {
      items.length = 0;
      dz.reset();
      showAlert(alertBox, "");
      renderList();
    });

    workArea.append(listWrap, opts.details, progress.root, el("div", { className: "row" }, buildBtn));
    container.append(alertBox, dz.wrapper, workArea);
  },
};
