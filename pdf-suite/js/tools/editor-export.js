import {
  loadPdfLib,
  loadPdfJs,
  canvasToPdfRect,
  canvasPointToPdf,
  normalizeAngle,
  hexToRgb,
  safeDrawText,
} from "../pdfutil.js";

async function embedDataUrlImage(pdfDoc, dataUrl) {
  const res = await fetch(dataUrl);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg")) {
    return await pdfDoc.embedJpg(bytes);
  }
  return await pdfDoc.embedPng(bytes);
}

export async function exportEditedPdf(sourceBytes, itemsByPage, onWarn) {
  const pdfDoc = await loadPdfLib(sourceBytes);
  const jsDoc = await loadPdfJs(sourceBytes);
  const { StandardFonts, degrees, rgb } = window.PDFLib;

  const fonts = {
    Helvetica: await pdfDoc.embedFont(StandardFonts.Helvetica),
    TimesRoman: await pdfDoc.embedFont(StandardFonts.TimesRoman),
    Courier: await pdfDoc.embedFont(StandardFonts.Courier),
  };

  try {
    const pages = pdfDoc.getPages();
    for (const [pageKey, items] of Object.entries(itemsByPage)) {
      const pageNum = Number(pageKey);
      if (!items || !items.length || pageNum < 1 || pageNum > pages.length) continue;

      const pdfPage = pages[pageNum - 1];
      const jsPage = await jsDoc.getPage(pageNum);
      const vp1 = jsPage.getViewport({ scale: 1 });
      const rot = normalizeAngle(pdfPage.getRotation().angle || 0);

      for (const item of items) {
        if (item.type === "whiteout") {
          const r = canvasToPdfRect(item, vp1);
          pdfPage.drawRectangle({
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            color: rgb(1, 1, 1),
          });
        } else if (item.type === "textEdit") {
          const origRect = canvasToPdfRect(
            { x: item.origX, y: item.origY, width: item.origWidth, height: item.origHeight },
            vp1
          );
          pdfPage.drawRectangle({
            x: origRect.x - 1,
            y: origRect.y - 1,
            width: origRect.width + 2,
            height: origRect.height + 2,
            color: rgb(1, 1, 1),
          });
          const font = fonts[item.fontKey] || fonts.Helvetica;
          const pt = canvasPointToPdf(item.x, item.y + item.fontSize * 0.85, vp1);
          safeDrawText(
            pdfPage,
            item.text,
            {
              x: pt.x,
              y: pt.y,
              size: item.fontSize,
              font,
              color: hexToRgb(item.color || "#111827"),
              rotate: degrees(rot),
            },
            onWarn
          );
        } else if (item.type === "text") {
          const font = fonts.Helvetica;
          const lines = String(item.text || "").split("\n");
          const lineHeight = item.fontSize * 1.2;
          lines.forEach((line, idx) => {
            const pt = canvasPointToPdf(item.x, item.y + item.fontSize * 0.85 + idx * lineHeight, vp1);
            safeDrawText(
              pdfPage,
              line,
              {
                x: pt.x,
                y: pt.y,
                size: item.fontSize,
                font,
                color: hexToRgb(item.color || "#111827"),
                rotate: degrees(rot),
              },
              onWarn
            );
          });
        } else if (item.type === "draw" || item.type === "highlight") {
          const pts = item.points || [];
          const color = item.type === "highlight" ? rgb(1, 0.92, 0.23) : hexToRgb(item.color || "#2563eb");
          const opacity = item.type === "highlight" ? 0.4 : 1;
          const thickness = item.strokeWidth || (item.type === "highlight" ? 14 : 2.5);
          for (let i = 1; i < pts.length; i++) {
            const a = canvasPointToPdf(pts[i - 1].x, pts[i - 1].y, vp1);
            const b = canvasPointToPdf(pts[i].x, pts[i].y, vp1);
            pdfPage.drawLine({
              start: a,
              end: b,
              thickness,
              color,
              opacity,
            });
          }
        } else if (item.type === "image") {
          const embedded = await embedDataUrlImage(pdfDoc, item.dataUrl);
          const bl = canvasPointToPdf(item.x, item.y + item.height, vp1);
          pdfPage.drawImage(embedded, {
            x: bl.x,
            y: bl.y,
            width: item.width,
            height: item.height,
            rotate: degrees(rot),
          });
        }
      }
    }
    return await pdfDoc.save();
  } finally {
    try { jsDoc.destroy(); } catch { /* ignore */ }
  }
}
