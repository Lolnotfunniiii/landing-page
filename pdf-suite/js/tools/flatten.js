import { el, showAlert, showToast, runSafely } from "../ui.js";
import { createDropzone, readFileBytes, downloadBytes, baseName } from "../files.js";
import { loadPdfLib } from "../pdfutil.js";

export default {
  id: "flatten",
  title: "Flatten Forms",
  group: "Edit",
  description: "Bake AcroForm fields into static page content so they can no longer be edited.",
  accepts: ".pdf,application/pdf",

  mount(container, ctx) {
    let sourceBytes = null;
    let sourceName = "document";
    let fieldCount = 0;

    const alertBox = el("div", { hidden: true });
    const noteBanner = el("div", {
      className: "alert alert-info",
      text: "Supports standard AcroForm fields only (not XFA forms).",
    });
    const statusCard = el("div", { className: "card", hidden: true });
    const flattenBtn = el("button", { type: "button", className: "btn btn-primary", text: "Flatten & Download" });
    const workArea = el("div", { hidden: true });

    const dz = createDropzone({
      id: "flatten-dz",
      multiple: false,
      label: "Drop a PDF with form fields here",
      onFiles: async (files) => {
        showAlert(alertBox, "");
        const bytes = await readFileBytes(files[0]);
        const doc = await loadPdfLib(bytes);
        const form = doc.getForm();
        const fields = form.getFields();
        sourceBytes = bytes;
        sourceName = baseName(files[0].name);
        fieldCount = fields.length;

        statusCard.hidden = false;
        statusCard.textContent = "";
        if (fieldCount === 0) {
          statusCard.appendChild(
            el("p", {
              style: "margin:0;",
              text: `Loaded "${files[0].name}": 0 AcroForm fields detected. There are no form fields to flatten.`,
            })
          );
          flattenBtn.disabled = true;
        } else {
          statusCard.appendChild(
            el("p", {
              style: "margin:0;",
              text: `Loaded "${files[0].name}": ${fieldCount} AcroForm field(s) detected and ready to flatten.`,
            })
          );
          flattenBtn.disabled = false;
        }
        workArea.hidden = false;
        ctx.setStep(3);
      },
    });

    flattenBtn.addEventListener("click", () => {
      runSafely(alertBox, flattenBtn, async () => {
        showAlert(alertBox, "");
        if (!sourceBytes) return;
        const doc = await loadPdfLib(sourceBytes);
        const form = doc.getForm();
        const fields = form.getFields();
        if (fields.length === 0) {
          showAlert(alertBox, "No AcroForm fields found to flatten.", "warn");
          return;
        }
        form.updateFieldAppearances();
        form.flatten();
        const outBytes = await doc.save();
        downloadBytes(outBytes, `${sourceName}-flattened.pdf`);
        showAlert(alertBox, `Successfully flattened ${fields.length} AcroForm field(s).`, "success");
        showToast(`Flattened ${fields.length} field(s).`);
      });
    });

    ctx.onStepBack(() => {
      sourceBytes = null;
      fieldCount = 0;
      dz.reset();
      statusCard.hidden = true;
      workArea.hidden = true;
      showAlert(alertBox, "");
    });

    workArea.append(statusCard, el("div", { className: "row" }, flattenBtn));
    container.append(noteBanner, alertBox, dz.wrapper, workArea);
  },
};
