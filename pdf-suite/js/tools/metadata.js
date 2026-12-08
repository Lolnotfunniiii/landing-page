import { el, showAlert, showToast, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, baseName } from "../files.js";
import { loadPdfLib } from "../pdfutil.js";

export default {
  id: "metadata",
  title: "Edit Metadata",
  group: "Edit",
  description: "Inspect and update PDF Title, Author, Subject, and Keywords.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";

    const alertBox = el("div", { hidden: true });
    const workArea = el("div", { className: "card", hidden: true });

    const titleInput = el("input", { type: "text", id: "meta-title", className: "input" });
    const authorInput = el("input", { type: "text", id: "meta-author", className: "input" });
    const subjectInput = el("input", { type: "text", id: "meta-subject", className: "input" });
    const keywordsInput = el("input", { type: "text", id: "meta-keywords", className: "input", placeholder: "comma, separated, keywords" });
    const creatorInput = el("input", { type: "text", id: "meta-creator", className: "input", readonly: true, disabled: true });
    const producerInput = el("input", { type: "text", id: "meta-producer", className: "input", readonly: true, disabled: true });

    const saveBtn = el("button", { type: "button", className: "btn btn-primary", text: "Save Metadata & Download" });

    const dz = createDropzone({
      id: "meta-dz",
      multiple: false,
      label: "Drop a PDF here or click to load metadata",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        const bytes = await readFileBytes(files[0]);
        const doc = await loadPdfLib(bytes, { updateMetadata: false });
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);

        titleInput.value = doc.getTitle() || "";
        authorInput.value = doc.getAuthor() || "";
        subjectInput.value = doc.getSubject() || "";
        const kw = doc.getKeywords();
        keywordsInput.value = Array.isArray(kw) ? kw.join(", ") : (kw || "");
        creatorInput.value = doc.getCreator() || "(none)";
        producerInput.value = doc.getProducer() || "(none)";

        workArea.hidden = false;
        ctx.setStep(3);
      },
    });

    saveBtn.addEventListener("click", () => {
      runSafely(alertBox, saveBtn, async () => {
        showAlert(alertBox, "");
        if (!sourceBytes) return;
        const doc = await loadPdfLib(sourceBytes, { updateMetadata: false });
        doc.setTitle(titleInput.value.trim());
        doc.setAuthor(authorInput.value.trim());
        doc.setSubject(subjectInput.value.trim());
        const kwArr = keywordsInput.value
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        doc.setKeywords(kwArr);

        const outBytes = await doc.save();
        downloadBytes(outBytes, `${sourceName}-metadata.pdf`);
        showToast("Metadata saved.");
      });
    });

    ctx.onStepBack(() => {
      sourceBytes = null;
      dz.reset();
      workArea.hidden = true;
      showAlert(alertBox, "");
    });

    workArea.append(
      el(
        "div",
        { className: "form-grid", style: "margin-bottom:16px;" },
        el("div", { className: "field" }, el("label", { for: "meta-title", text: "Title" }), titleInput),
        el("div", { className: "field" }, el("label", { for: "meta-author", text: "Author" }), authorInput),
        el("div", { className: "field" }, el("label", { for: "meta-subject", text: "Subject" }), subjectInput),
        el("div", { className: "field" }, el("label", { for: "meta-keywords", text: "Keywords (comma-separated)" }), keywordsInput),
        el("div", { className: "field" }, el("label", { for: "meta-creator", text: "Creator (read-only)" }), creatorInput),
        el("div", { className: "field" }, el("label", { for: "meta-producer", text: "Producer (read-only)" }), producerInput)
      ),
      el("div", { className: "row" }, saveBtn)
    );
    container.append(alertBox, dz.wrapper, workArea);
  },
};
