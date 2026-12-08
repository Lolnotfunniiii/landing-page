# PDF Suite

A minimalistic, 100% client-side PDF toolkit built with pure HTML, CSS, and ES modules. Everything runs locally in your browser with zero server uploads.

## How to Run

Serve `pdf-suite/` over HTTP (ES modules require an HTTP origin, not `file://`):

```bash
cd pdf-suite
python -m http.server 8765
```

Then open `http://localhost:8765/` in your browser. To generate a 3-page test PDF (`sample.pdf`) with text and an AcroForm field, open `http://localhost:8765/test/make-sample.html`.

## Features by Group

### Organize
- **Merge PDF**: Combine multiple PDFs, drag or use arrow buttons to reorder, and remove files.
- **Split & Extract**: Split by page ranges (`1-3,5,8-`), every N pages, or extract selected pages. Multiple outputs download as a ZIP.
- **Rotate & Reorder**: View page thumbnails, drag to reorder, rotate individual pages or all pages left/right, and delete pages.
- **Page Numbers & Watermark**: Add customizable page numbers (`Page {n} of {N}`) in 6 positions and/or diagonal text watermarks across all pages or a page range.

### Edit
- **Edit PDF**: Interactive canvas editor with zoom (50%–300%), page navigation/jump, Select (move/resize/delete), Add Text, Whiteout, Freehand Draw & Highlight, Image upload (PNG/JPG/WebP), Signature pad, and Undo/Redo.
  - **Edit Text (Experimental)**: Overlays clickable text boxes from `pdf.js` `getTextContent()`, covers the original box with whiteout, and draws replacement text using the nearest standard font (`Helvetica`, `TimesRoman`, or `Courier`).
- **Crop PDF**: Interactive mouse/touch crop rectangle with numeric PDF-point fields, single-page or all-pages scope, and optional hard crop (updating MediaBox).
- **Edit Metadata**: View and update Title, Author, Subject, and comma-separated Keywords while keeping Producer and Creator read-only and preserving existing Producer/ModDate on load.
- **Flatten Forms**: Reports detected AcroForm fields, updates appearances, and flattens them into static page content.

### Convert
- **Images to PDF**: Combine JPG, PNG, WebP, GIF, or BMP images (converting non-JPG/PNG formats to PNG via canvas) with A4, Letter, or fit-to-image sizing, orientation, margins, and reordering.
- **PDF to JPG**: Render PDF pages at 1×–3× scale and chosen JPEG quality into a ZIP archive (`page-001.jpg`, etc.).
- **OCR Text Extract**: Run local OCR via `tesseract.js` at ~2× render scale with English (default), Hindi, or Tamil (loaded on demand), optional page ranges, Copy, and `.txt` download.

### Optimize
- **Light Compress**: Copies pages into a fresh PDF to strip unused objects (honestly warns and keeps the original if savings are ~0% or negative), plus an opt-in lossy image-based compression mode.
- **Grayscale PDF**: Rasterises pages in grayscale (`ctx.filter = "grayscale(1)"` with manual pixel-averaging fallback) into a new PDF at the original page dimensions.

## Keyboard Shortcuts

- `Esc`: Close open modal or step back one stage (`Edit & Download` → `Drop Files` → `Home`).
- `Ctrl/Cmd + Z`: Undo in Edit PDF (ignored while typing in inputs).
- `Ctrl/Cmd + Shift + Z`: Redo in Edit PDF (ignored while typing in inputs).
- `Delete` / `Backspace`: Remove the selected item in Edit PDF (ignored while typing in inputs).

## Privacy Note

All PDF parsing, rendering, editing, compression, and OCR execution happen locally in your browser. No file is uploaded to any server. The only external network requests are loading the static CDN libraries (`pdf-lib`, `pdf.js`, `tesseract.js`, `JSZip`) and downloading OCR traineddata language files on first use of a language.

## Browser Limitations

- **Deep compression**: Browser-side `pdf-lib` cannot recompress embedded streams or subset fonts aggressively. Default compression only drops unused objects; opt-in image-based compression rasterises pages.
- **True content-stream redaction**: Whiteout only places an opaque white rectangle over existing content; underlying text remains selectable/extractable in the PDF stream.
- **Password encryption / decryption**: Opening encrypted PDFs and adding password protection are not supported in the browser; password-protected PDFs show an explanatory message.
- **Rasterising tools**: **Grayscale PDF** and **Image-based Compress** rasterise pages to JPEG images, making text unselectable.
- **Experimental inline text editing**: Uses whiteout + nearest standard WinAnsi font (`Helvetica`, `TimesRoman`, or `Courier`) at the detected font size without background-color sampling or custom font embedding. Non-WinAnsi characters are replaced with `?` with a warning.
- **Large-file memory limits**: Default file limit is 100 MB, and page canvases are capped at 4096 px per side to avoid browser tab memory crashes.
- **OCR internet requirement on first use**: Tesseract language models (`eng`, `hin`, `tam`) are never preloaded and download from the CDN on first use of each language.

## Not Supported

- Word / Excel / PowerPoint / HTML ↔ PDF conversion
- PDF/A archival compliance conversion
- Corrupt PDF repair
- Password protection / unlocking
- AI Summarizer or Translation
- True content-stream redaction
- XFA forms (AcroForm only)

## Known Issues

- **Merge PDF / Images to PDF**: After a minor post-test polish to the sequential dropzone counter text and `js/files.js` error logging, re-verification in the browser was skipped at the user's request (`"skip all"`).
- **Debug Log auto-open on unhandled error**: Automatic opening via an injected `window.onerror` / `unhandledrejection` could not be triggered because arbitrary JS execution is blocked in the automated browser sandbox, and the malformed-file upload re-test was skipped per user instruction. Manual open, Copy, Clear, and Close were verified.

## Tested

- [x] Sample PDF generator (`test/make-sample.html` → `sample.pdf`, 3 pages, 1 form field)
- [x] Initial page load, all 13 tool cards across 4 groups, zero console errors, `#startup-banner` hidden
- [x] Search filter (`#tool-search`)
- [x] Dark/System theme persistence across page reload (`localStorage`)
- [x] Privacy note modal open & close
- [x] Debug log drawer manual open, Clear, Close (auto-open on unhandled error not verified)
- [x] Merge PDF (sequential PDFs → `merged.pdf`)*
- [x] Split & Extract (`sample.pdf` ranges → `sample-split.zip`)
- [x] Rotate & Reorder (`sample.pdf` thumbnails, rotate all right → `sample-organized.pdf`)
- [x] Page Numbers & Watermark (`sample.pdf` → `sample-numbered.pdf`)
- [x] Images to PDF (`test.png` → `images.pdf`)*
- [x] PDF to JPG (`sample.pdf` → `sample-images.zip`)
- [x] Light Compress (`sample.pdf` → `sample-compressed.pdf`, size stats verified)
- [x] OCR Text Extract (`sample.pdf` page 1, English → extracted expected text)
- [x] Crop PDF (`sample.pdf` canvas + SVG crop box → `sample-cropped.pdf`)
- [x] Edit Metadata (`sample.pdf` read/edit/read-only Producer → `sample-metadata.pdf`)
- [x] Grayscale PDF (`sample.pdf` → `sample-grayscale.pdf`)
- [x] Flatten Forms (`sample.pdf`, detected 1 AcroForm field → `sample-flattened.pdf`)
- [x] Edit PDF (`sample.pdf`, Add Text + Experimental Edit Text + Export → `sample-edited.pdf`)

*\*Note: Tested end-to-end in Chromium prior to the final 1-line dropzone status/logging polish in `js/files.js`, `js/tools/merge.js`, and `js/tools/images-to-pdf.js`.*
