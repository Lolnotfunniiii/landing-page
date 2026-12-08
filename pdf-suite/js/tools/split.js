import { el, showAlert, showToast, createDisclosure, createProgressBar, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, downloadBlob, baseName } from "../files.js";
import { loadPdfLib, parsePageRanges } from "../pdfutil.js";

export default {
  id: "split",
  title: "Split & Extract",
  group: "Organize",
  description: "Split a PDF by page ranges, every N pages, or extract selected pages.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let pageCount = 0;
    const selectedPages = new Set();

    const alertBox = el("div", { hidden: true });
    const progress = createProgressBar();
    const infoBar = el("div", { className: "alert alert-info", hidden: true });
    const workArea = el("div", { hidden: true });

    const modeSelect = el(
      "select",
      { id: "split-mode", className: "input" },
      el("option", { value: "ranges", text: "Page ranges (e.g. 1-3,5,8-)" }),
      el("option", { value: "every", text: "Split every N pages" }),
      el("option", { value: "extract", text: "Extract selected pages" })
    );

    const rangesInput = el("input", {
      type: "text",
      id: "split-ranges",
      className: "input",
      placeholder: "e.g. 1-3, 5, 8-",
    });
    const rangesGroup = el(
      "div",
      { className: "field" },
      el("label", { for: "split-ranges", text: "Page ranges (each comma segment becomes one PDF if multiple, or check combine)" }),
      rangesInput
    );

    const combineRangesCheck = el("input", { type: "checkbox", id: "split-combine" });
    const combineWrap = el(
      "label",
      { className: "row", style: "cursor:pointer;" },
      combineRangesCheck,
      el("span", { text: "Combine all ranges into a single PDF" })
    );

    const everyInput = el("input", {
      type: "number",
      id: "split-every",
      className: "input",
      min: "1",
      value: "1",
    });
    const everyGroup = el(
      "div",
      { className: "field", hidden: true },
      el("label", { for: "split-every", text: "Pages per split file (N)" }),
      everyInput
    );

    const pageChipsHost = el("div", { className: "row", style: "gap:6px;margin-top:8px;" });
    const extractGroup = el(
      "div",
      { className: "field", hidden: true },
      el(
        "div",
        { className: "row" },
        el("span", { style: "font-weight:600;font-size:0.875rem;", text: "Select pages to extract:" }),
        el("button", {
          type: "button",
          className: "btn btn-sm btn-secondary",
          text: "Select all",
          onClick: () => {
            for (let i = 1; i <= pageCount; i++) selectedPages.add(i);
            renderPageChips();
          },
        }),
        el("button", {
          type: "button",
          className: "btn btn-sm btn-secondary",
          text: "Clear",
          onClick: () => {
            selectedPages.clear();
            renderPageChips();
          },
        })
      ),
      pageChipsHost
    );

    const opts = createDisclosure("Options", true);
    opts.body.append(
      el("div", { className: "field", style: "margin-bottom:12px;" }, el("label", { for: "split-mode", text: "Split mode" }), modeSelect),
      rangesGroup,
      combineWrap,
      everyGroup,
      extractGroup
    );

    const runBtn = el("button", { type: "button", className: "btn btn-primary", text: "Split & Download" });

    function renderPageChips() {
      pageChipsHost.textContent = "";
      for (let i = 1; i <= pageCount; i++) {
        const active = selectedPages.has(i);
        pageChipsHost.appendChild(
          el("button", {
            type: "button",
            className: `btn btn-sm ${active ? "btn-active" : "btn-secondary"}`,
            text: String(i),
            "aria-pressed": active ? "true" : "false",
            onClick: () => {
              if (selectedPages.has(i)) selectedPages.delete(i);
              else selectedPages.add(i);
              renderPageChips();
            },
          })
        );
      }
    }

    function updateModeUI() {
      const m = modeSelect.value;
      rangesGroup.hidden = m !== "ranges";
      combineWrap.hidden = m !== "ranges";
      everyGroup.hidden = m !== "every";
      extractGroup.hidden = m !== "extract";
    }
    modeSelect.addEventListener("change", updateModeUI);

    const dz = createDropzone({
      id: "split-dz",
      multiple: false,
      label: "Drop a PDF here or click to select",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        const bytes = await readFileBytes(files[0]);
        const doc = await loadPdfLib(bytes);
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);
        pageCount = doc.getPageCount();
        selectedPages.clear();
        for (let i = 1; i <= Math.min(pageCount, 1); i++) selectedPages.add(i);
        rangesInput.value = `1-${pageCount}`;
        everyInput.max = String(pageCount);
        infoBar.hidden = false;
        infoBar.textContent = `Loaded "${files[0].name}" — ${pageCount} page(s).`;
        renderPageChips();
        workArea.hidden = false;
        ctx.setStep(3);
      },
    });

    async function buildChunkPdf(srcDoc, oneBasedPages) {
      const out = await window.PDFLib.PDFDocument.create();
      const copied = await out.copyPages(srcDoc, oneBasedPages.map((p) => p - 1));
      copied.forEach((p) => out.addPage(p));
      return await out.save();
    }

    runBtn.addEventListener("click", () => {
      runSafely(alertBox, runBtn, async () => {
        showAlert(alertBox, "");
        if (!sourceBytes) return;
        const srcDoc = await loadPdfLib(sourceBytes);
        const mode = modeSelect.value;
        const chunks = [];

        if (mode === "ranges") {
          const raw = rangesInput.value.trim();
          if (!raw) {
            showAlert(alertBox, "Enter page ranges like 1-3,5,8-.", "error");
            return;
          }
          if (combineRangesCheck.checked) {
            const parsed = parsePageRanges(raw, pageCount);
            if (parsed.error) {
              showAlert(alertBox, parsed.error, "error");
              return;
            }
            chunks.push({ name: `${sourceName}-extracted.pdf`, pages: parsed.pages });
          } else {
            const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
            for (let i = 0; i < parts.length; i++) {
              const parsed = parsePageRanges(parts[i], pageCount);
              if (parsed.error) {
                showAlert(alertBox, parsed.error, "error");
                return;
              }
              chunks.push({ name: `${sourceName}-part-${i + 1}.pdf`, pages: parsed.pages });
            }
          }
        } else if (mode === "every") {
          const n = parseInt(everyInput.value, 10);
          if (!Number.isFinite(n) || n < 1) {
            showAlert(alertBox, "Enter a valid number of pages (>= 1).", "error");
            return;
          }
          for (let start = 1; start <= pageCount; start += n) {
            const pages = [];
            for (let p = start; p < start + n && p <= pageCount; p++) pages.push(p);
            chunks.push({ name: `${sourceName}-pages-${pages[0]}-${pages[pages.length - 1]}.pdf`, pages });
          }
        } else {
          const pages = Array.from(selectedPages).sort((a, b) => a - b);
          if (!pages.length) {
            showAlert(alertBox, "Select at least one page to extract.", "error");
            return;
          }
          chunks.push({ name: `${sourceName}-selected.pdf`, pages });
        }

        if (chunks.length === 1) {
          progress.set(50, "Creating PDF");
          const outBytes = await buildChunkPdf(srcDoc, chunks[0].pages);
          downloadBytes(outBytes, chunks[0].name);
          progress.hide();
          showToast(`Created ${chunks[0].name} (${chunks[0].pages.length} page(s)).`);
          return;
        }

        const zip = new window.JSZip();
        for (let i = 0; i < chunks.length; i++) {
          progress.set(((i + 1) / chunks.length) * 90, `Building ${chunks[i].name}`);
          const bytes = await buildChunkPdf(srcDoc, chunks[i].pages);
          zip.file(chunks[i].name, bytes);
        }
        progress.set(95, "Compressing ZIP");
        const zipBlob = await zip.generateAsync({ type: "blob" });
        downloadBlob(zipBlob, `${sourceName}-split.zip`);
        progress.hide();
        showToast(`Created ZIP with ${chunks.length} PDF files.`);
      });
    });

    ctx.onStepBack(() => {
      sourceBytes = null;
      pageCount = 0;
      selectedPages.clear();
      dz.reset();
      infoBar.hidden = true;
      workArea.hidden = true;
      showAlert(alertBox, "");
    });

    workArea.append(infoBar, opts.details, progress.root, el("div", { className: "row" }, runBtn));
    container.append(alertBox, dz.wrapper, workArea);
  },
};
