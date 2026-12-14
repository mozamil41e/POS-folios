import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/**
 * The one way the app prints (R4.6g, owner 2026-12-14): what is printed is
 * drawn by React in a sheet straight under <body>, and the page prints with
 * only that sheet shown (src/index.css, "has-print-sheet").
 *
 * There is no print frame any more. Android Chrome prints the page, not a
 * frame, so the till printed the on-screen receipt while a computer printed
 * a second copy with other wording, and a report came out blank on the till.
 * The sheet is the same on both, flows over as many pages as it needs (the
 * page's receipt, fixed in place, was repeated or cut at each page), and uses
 * the app's own fonts, so no font comes from Google.
 */
export interface PrintSheetControl {
  /** Whether the sheet is drawn: from a print until what it shows changes (see usePrintSheet). */
  open: boolean;
  /** True from the click until the browser's print opens. */
  preparing: boolean;
  /** Draws the sheet if needed, waits for its pictures and fonts, then prints the page. */
  print: () => void;
  ref: RefObject<HTMLDivElement | null>;
}

/** A picture still loading (the QR is drawn by a script) marks itself with this attribute. */
export const PRINT_PENDING_ATTR = 'data-print-pending';

const WAIT_LIMIT_MS = 3000;

let openSheets = 0;

function waitForImage(img: HTMLImageElement): Promise<void> {
  if (img.complete) return Promise.resolve();
  return new Promise((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  });
}

/** Resolves once the sheet's pictures and the page's fonts are in, or after WAIT_LIMIT_MS. */
async function sheetReady(sheet: HTMLElement | null): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  const limit = new Promise<void>((resolve) => setTimeout(resolve, WAIT_LIMIT_MS));
  while (sheet?.querySelector(`[${PRINT_PENDING_ATTR}]`) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const images = [...(sheet?.querySelectorAll('img') ?? [])].map(waitForImage);
  const fonts = typeof document.fonts?.ready?.then === 'function' ? document.fonts.ready.then(() => undefined) : Promise.resolve();
  await Promise.race([Promise.all([...images, fonts]), limit]);
}

/**
 * The sheet of one screen. `key` names what it prints (an invoice, a report
 * with its filters): once it changes, the sheet is no longer drawn, until the
 * next print. A report of thousands of rows is then not drawn twice for nothing.
 */
export function usePrintSheet(key = ''): PrintSheetControl {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [request, setRequest] = useState(0);
  const ref = useRef<HTMLDivElement | null>(null);
  const open = openKey === key;

  const print = useCallback(() => {
    setOpenKey(key);
    setPreparing(true);
    setRequest((n) => n + 1);
  }, [key]);

  // Printed once the sheet is drawn with what the screen shows now.
  useEffect(() => {
    if (request === 0) return;
    let cancelled = false;
    void sheetReady(ref.current).then(() => {
      if (cancelled) return;
      setPreparing(false);
      window.print();
    });
    return () => {
      cancelled = true;
    };
  }, [request]);

  // While a sheet is drawn, it is all the page prints (the browser's own Print included).
  useEffect(() => {
    if (!open) return;
    openSheets += 1;
    document.documentElement.classList.add('has-print-sheet');
    return () => {
      openSheets -= 1;
      if (openSheets === 0) document.documentElement.classList.remove('has-print-sheet');
    };
  }, [open]);

  return { open, preparing, print, ref };
}

interface PrintSheetProps {
  control: PrintSheetControl;
  /** The sheet's classes: what it is (a receipt, a report) and its paper. */
  className?: string;
  lang?: 'ar' | 'en';
  children: ReactNode;
}

/**
 * The sheet itself, hidden on the screen. It stays drawn after printing, so
 * a printer that asks the page again (another paper size on Android) still
 * finds it; React keeps it up to date with the screen.
 */
export function PrintSheet({ control, className = '', lang = 'ar', children }: PrintSheetProps) {
  if (!control.open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={control.ref}
      className={`print-sheet ${className}`}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      lang={lang}
      aria-hidden="true"
    >
      {children}
    </div>,
    document.body
  );
}
