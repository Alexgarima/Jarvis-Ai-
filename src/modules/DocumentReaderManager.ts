// Gemini / maintainer note: extracts selectable PDF text and OCRs scanned pages. PDF.js/Tesseract assets are CDN-loaded; OCR requires internet and scan quality affects accuracy.
export interface DocumentReadResult {
  fileName: string;
  mimeType: string;
  text: string;
  characters: number;
  warnings: string[];
}

const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;
const MAX_EXTRACTED_CHARS = 45000;

function decodeXmlText(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const paragraphs = Array.from(doc.getElementsByTagName('w:p'));
  const text = paragraphs.map((p) =>
    Array.from(p.getElementsByTagName('w:t')).map((t) => t.textContent || '').join('')
  ).join('\n');
  return text.trim();
}

async function extractDocx(buffer: ArrayBuffer): Promise<string> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = Math.max(0, bytes.length - 65557); i <= bytes.length - 22; i++) {
    if (view.getUint32(i, true) === 0x06054b50) eocd = i;
  }
  if (eocd < 0) throw new Error('DOCX ZIP directory is missing or invalid.');
  const count = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  for (let i = 0; i < count && cursor + 46 <= bytes.length; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = new TextDecoder().decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));
    if (name === 'word/document.xml') {
      if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('DOCX document entry is invalid.');
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = bytes.slice(start, start + compressedSize);
      let xmlBytes: Uint8Array;
      if (method === 0) xmlBytes = compressed;
      else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const stream = new Blob([compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength) as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
        xmlBytes = new Uint8Array(await new Response(stream).arrayBuffer());
      } else throw new Error('This browser cannot decompress this DOCX format.');
      return decodeXmlText(new TextDecoder().decode(xmlBytes));
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error('Word document text was not found.');
}

type PdfJsModule = {
  getDocument: (options: any) => { promise: Promise<any> };
  GlobalWorkerOptions: { workerSrc: string };
};
type TesseractModule = {
  createWorker: (langs: string, oem?: number, options?: any) => Promise<any>;
};

async function loadPdfJs(): Promise<PdfJsModule> {
  // CDN-loaded ESM keeps the app bundle small. OCR is an online enhancement;
  // text-only formats remain fully offline.
  const url = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs';
  // @ts-ignore - runtime ESM URL import is intentionally resolved by the browser.
  const mod = await import(/* @vite-ignore */ url);
  mod.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
  return mod as PdfJsModule;
}

async function loadTesseract(): Promise<TesseractModule> {
  const url = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';
  // @ts-ignore - runtime ESM URL import is intentionally resolved by the browser.
  return await import(/* @vite-ignore */ url) as TesseractModule;
}

async function extractPdfWithOcr(file: File, warnings: string[]): Promise<string> {
  const pdfjs = await loadPdfJs();
  const bytes = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: bytes }).promise;
  let worker: any = null;
  const output: string[] = [];
  try {
    const maxPages = Math.min(Number(pdf.numPages) || 0, 40);
    if (pdf.numPages > maxPages) warnings.push(`PDF has ${pdf.numPages} pages; OCR was limited to the first ${maxPages} pages.`);
    for (let pageNo = 1; pageNo <= maxPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const textContent = await page.getTextContent();
      const nativeText = (textContent.items || []).map((item: any) => item.str || '').join(' ').trim();
      if (nativeText.length > 35) {
        output.push(nativeText);
        continue;
      }
      if (!worker) {
        const tesseract = await loadTesseract();
        worker = await tesseract.createWorker('eng+hin', 1, {
          logger: () => undefined,
          workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
          corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
          langPath: 'https://tessdata.projectnaptha.com/4.0.0',
        });
      }
      const baseViewport = page.getViewport({ scale: 1.45 });
      const pixelLimit = 4_000_000;
      const pixelScale = Math.min(1, Math.sqrt(pixelLimit / Math.max(1, baseViewport.width * baseViewport.height)));
      const viewport = page.getViewport({ scale: 1.45 * pixelScale });
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas is unavailable for PDF OCR.');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: context, viewport }).promise;
      const result = await worker.recognize(canvas);
      const pageText = String(result?.data?.text || '').trim();
      if (pageText) output.push(pageText);
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    if (worker) await worker.terminate();
    await pdf.destroy?.();
  }
  warnings.push('PDF.js text extraction and OCR (English + Hindi) were attempted. OCR accuracy depends on scan quality; please verify names, numbers and tables.');
  return output.join('\n\n');
}

export class DocumentReaderManager {
  async extractImageOcrText(
    source: Blob | File | string,
    fileName: string = 'photo.jpg'
  ): Promise<DocumentReadResult> {
    if (!source) throw new Error('No image provided for OCR.');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Photo OCR ke liye internet connection chahiye.');
    }
    if (typeof source !== 'string' && source.size > MAX_DOCUMENT_BYTES) {
      throw new Error('Image is larger than 12 MB. Please choose a smaller image.');
    }

    const warnings: string[] = [];
    let worker: any = null;
    try {
      const tesseract = await loadTesseract();
      worker = await tesseract.createWorker('eng+hin', 1, {
        logger: () => undefined,
        workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
        corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
        langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      });

      const result = await worker.recognize(source);
      let text = String(result?.data?.text || '').replace(/\u0000/g, '').trim();
      if (!text) {
        throw new Error('Is photo mein koi saaf padhne layak text nahi mila.');
      }
      if (text.length > MAX_EXTRACTED_CHARS) {
        text = text.slice(0, MAX_EXTRACTED_CHARS);
        warnings.push(`Text was limited to the first ${MAX_EXTRACTED_CHARS.toLocaleString()} characters.`);
      }
      warnings.push('Image OCR (English + Hindi) accuracy photo ki clarity par depend karti hai; names aur numbers verify zaroor karein.');
      return {
        fileName,
        mimeType: typeof source !== 'string' ? source.type || 'image/jpeg' : 'image/jpeg',
        text,
        characters: text.length,
        warnings,
      };
    } catch (error: any) {
      const message = String(error?.message || 'Unknown image OCR error');
      if (message.includes('padhne layak text nahi mila')) {
        throw error;
      }
      throw new Error(`Photo OCR failed: ${message}`);
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch {}
      }
    }
  }

  async readFile(file: File): Promise<DocumentReadResult> {
    if (!file) throw new Error('No document selected.');
    if (file.size > MAX_DOCUMENT_BYTES) throw new Error('Document is larger than 12 MB. Please choose a smaller file.');
    const ext = file.name.toLowerCase().split('.').pop() || '';
    let text = '';
    const warnings: string[] = [];
    if (['txt', 'md', 'csv', 'json', 'html', 'htm', 'xml'].includes(ext)) {
      text = await file.text();
      if (ext === 'html' || ext === 'htm' || ext === 'xml') {
        const doc = new DOMParser().parseFromString(text, ext === 'xml' ? 'application/xml' : 'text/html');
        text = doc.body?.textContent || doc.documentElement?.textContent || '';
      }
      if (ext === 'json') {
        try { text = JSON.stringify(JSON.parse(text), null, 2); }
        catch { warnings.push('JSON parse failed; raw text is shown.'); }
      }
    } else if (ext === 'docx') {
      text = await extractDocx(await file.arrayBuffer());
    } else if (ext === 'pdf') {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('PDF OCR ke liye internet connection chahiye.');
      }
      try {
        text = await extractPdfWithOcr(file, warnings);
      } catch (error: any) {
        const message = String(error?.message || 'Unknown PDF OCR error');
        throw new Error(`PDF read/OCR failed. Internet connection is required for the OCR engine. ${message}`);
      }
    } else if (['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext)) {
      return this.extractImageOcrText(file, file.name);
    } else {
      throw new Error('Supported formats: PDF, DOCX, TXT, MD, CSV, JSON, HTML, XML, JPG, PNG and WEBP.');
    }
    text = String(text || '').replace(/\u0000/g, '').trim();
    if (!text) throw new Error('No readable text found in this document.');
    if (text.length > MAX_EXTRACTED_CHARS) {
      text = text.slice(0, MAX_EXTRACTED_CHARS);
      warnings.push(`Text was limited to the first ${MAX_EXTRACTED_CHARS.toLocaleString()} characters.`);
    }
    return { fileName: file.name, mimeType: file.type || 'application/octet-stream', text, characters: text.length, warnings };
  }
}

export const documentReaderManager = new DocumentReaderManager();
