export interface PrintExportOptions {
  style: 'standard' | 'handwritten';
  mode: 'detailed' | 'revision';
  chapterOnly: boolean;
  chapterPageBreak: boolean;
}

const PRINT_STYLE_ID = 'ng-print-page-style';

function cssString(value: string): string {
  return JSON.stringify(value.replace(/[\r\n]+/g, ' ').trim());
}

/** Inject a dedicated @page footer rule carrying the exact lecture title during print. */
export function setPrintPageMeta(lectureTitle: string): void {
  let styleEl = document.getElementById(PRINT_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = PRINT_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  const footer = `NotesGen AI · ${lectureTitle || 'Study Notes'}`;
  styleEl.textContent = `
    @page {
      size: A4;
      margin: 14mm 12mm 16mm 12mm;
      @bottom-left {
        content: ${cssString(footer)};
        font-family: 'Inter', sans-serif;
        font-size: 8.5pt;
        color: #71717A;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: 'JetBrains Mono', monospace;
        font-size: 8pt;
        color: #71717A;
      }
    }
  `;
}

export function clearPrintPageMeta(): void {
  document.getElementById(PRINT_STYLE_ID)?.remove();
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Wait until web fonts, roughjs Sketch SVGs, and Mermaid images finish laying out
 * after switching into Warm Editorial print mode. Bounded so printing never hangs.
 */
export async function waitForPrintReady(containerId = 'ws-main-scroll', timeoutMs = 3500): Promise<void> {
  if (document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }
  await nextFrame();
  await nextFrame();

  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const root = document.getElementById(containerId);
    if (!root) break;
    const pendingDiagrams = Array.from(root.querySelectorAll('[role="status"]')).some((el) =>
      /drawing diagram/i.test(el.textContent || '')
    );
    const pendingImages = Array.from(root.querySelectorAll('img')).some((img) => !img.complete);
    if (!pendingDiagrams && !pendingImages) break;
    await new Promise((r) => setTimeout(r, 80));
  }
  await nextFrame();
}
