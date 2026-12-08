import { el, showAlert, showToast, createDisclosure, createProgressBar, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, formatBytes } from "../files.js";
import { loadPdfLib } from "../pdfutil.js";

export default {
  id: "merge",
  title: "Merge PDF",
  group: "Organize",
  description: "Combine multiple PDF files into one document and reorder them.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    const items = [];
    let dragIndex = -1;

    const alertBox = el("div", { hidden: true });
    const progress = createProgressBar();
    const listWrap = el("div", { className: "file-list" });
    const workArea = el("div", { hidden: true });

    const outNameInput = el("input", {
      type: "text",
      className: "input",
      id: "merge-out-name",
      value: "merged.pdf",
    });
    const opts = createDisclosure("Options", false);
    opts.body.appendChild(
      el(
        "div",
        { className: "form-grid" },
        el(
          "div",
          { className: "field" },
          el("label", { for: "merge-out-name", text: "Output filename" }),
          outNameInput
        )
      )
    );

    const mergeBtn = el("button", {
      type: "button",
      className: "btn btn-primary",
      text: "Merge PDFs & Download",
    });

    function moveItem(from, to) {
      if (to < 0 || to >= items.length || from === to) return;
      const [moved] = items.splice(from, 1);
      items.splice(to, 0, moved);
      renderList();
    }

    function renderList() {
      listWrap.textContent = "";
      workArea.hidden = items.length === 0;
      mergeBtn.disabled = items.length < 2;
      if (items.length > 0) ctx.setStep(3);
      else ctx.setStep(2);

      items.forEach((item, idx) => {
        const row = el(
          "div",
          { className: "file-item", draggable: "true" },
          el(
            "div",
            {},
            el("strong", { text: `${idx + 1}. ${item.name}` }),
            el("div", {
              className: "subtitle",
              style: "font-size:0.875rem;",
              text: `${item.pageCount} page(s) · ${formatBytes(item.bytes.length)}`,
            })
          ),
          el(
            "div",
            { className: "row" },
            el("button", {
              type: "button",
              className: "btn btn-sm btn-secondary",
              text: "↑",
              disabled: idx === 0,
              "aria-label": `Move ${item.name} up`,
              onClick: () => moveItem(idx, idx - 1),
            }),
            el("button", {
              type: "button",
              className: "btn btn-sm btn-secondary",
              text: "↓",
              disabled: idx === items.length - 1,
              "aria-label": `Move ${item.name} down`,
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
          dragIndex = idx;
          row.classList.add("dragging");
        });
        row.addEventListener("dragend", () => {
          dragIndex = -1;
          row.classList.remove("dragging");
        });
        row.addEventListener("dragover", (e) => e.preventDefault());
        row.addEventListener("drop", (e) => {
          e.preventDefault();
          if (dragIndex >= 0 && dragIndex !== idx) {
            moveItem(dragIndex, idx);
          }
        });

        listWrap.appendChild(row);
      });
    }

    const dz = createDropzone({
      id: "merge-dz",
      multiple: true,
      label: "Drop PDF files here or click to add",
      hint: "Add two or more PDFs (up to 100 MB each). Drag items to reorder.",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        for (const f of files) {
          const bytes = await readFileBytes(f);
          const doc = await loadPdfLib(bytes);
          items.push({
            name: f.name,
            bytes,
            pageCount: doc.getPageCount(),
          });
        }
        renderList();
        queueMicrotask(() => dz.setState("success", `${items.length} file(s) ready — drop more to append`));
      },
    });

    mergeBtn.addEventListener("click", () => {
      runSafely(alertBox, mergeBtn, async () => {
        showAlert(alertBox, "");
        if (items.length < 2) {
          showAlert(alertBox, "Add at least two PDFs to merge.", "warn");
          return;
        }
        const outDoc = await window.PDFLib.PDFDocument.create();
        for (let i = 0; i < items.length; i++) {
          progress.set(((i + 1) / items.length) * 90, `Copying ${items[i].name}`);
          const src = await loadPdfLib(items[i].bytes);
          const copied = await outDoc.copyPages(src, src.getPageIndices());
          copied.forEach((p) => outDoc.addPage(p));
        }
        progress.set(96, "Saving merged PDF");
        const outBytes = await outDoc.save();
        const rawName = (outNameInput.value || "merged.pdf").trim();
        const filename = rawName.toLowerCase().endsWith(".pdf") ? rawName : `${rawName}.pdf`;
        downloadBytes(outBytes, filename);
        progress.hide();
        showToast(`Merged ${items.length} files (${outDoc.getPageCount()} pages).`);
      });
    });

    ctx.onStepBack(() => {
      items.length = 0;
      dz.reset();
      showAlert(alertBox, "");
      renderList();
    });

    workArea.append(listWrap, opts.details, progress.root, el("div", { className: "row" }, mergeBtn));
    container.append(alertBox, dz.wrapper, workArea);
  },
};
