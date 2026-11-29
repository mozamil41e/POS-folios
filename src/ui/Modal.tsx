import { useEffect, useId, useRef, type ReactNode } from 'react';

/** The usual overlay: dimmed page, the window centred, room around it. */
export const MODAL_OVERLAY = 'fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4';

/**
 * The windows open now, the top one last: Escape and Tab belong to it only.
 * A window inside another is above it even when both open in the same render
 * (React runs the inner one's effect first).
 */
const openModals: HTMLElement[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  onClose: () => void;
  /** The overlay's classes; the window inside keeps its own look. */
  className?: string;
  children: ReactNode;
}

/**
 * Every pop-up window of the app (R4.4): a dialog for screen readers, named
 * by the first heading inside it; Escape closes it; Tab stays inside it; and
 * when it closes the focus goes back to what opened it.
 *
 * The focus goes to the window itself, not to its first field: on the till's
 * touch screen a focused field would open the on-screen keyboard at once.
 */
export function Modal({ onClose, className = MODAL_OVERLAY, children }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const fallbackTitleId = useId();

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const inner = openModals.findIndex((el) => root.contains(el));
    if (inner === -1) openModals.push(root);
    else openModals.splice(inner, 0, root);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const heading = root.querySelector('h1, h2, h3');
    if (heading) {
      if (!heading.id) heading.id = fallbackTitleId;
      root.setAttribute('aria-labelledby', heading.id);
    }
    // A window that opened with one inside it leaves the focus to the inner one.
    if (inner === -1) root.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== root) return;
      if (event.key === 'Escape') {
        // Ours alone: the till's own Escape (leave full screen) must not fire too.
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === root || !root.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !root.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    // Capture: before any listener of the page underneath.
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      openModals.splice(openModals.indexOf(root), 1);
      if (opener?.isConnected) opener.focus();
    };
  }, [fallbackTitleId]);

  return (
    <div ref={ref} role="dialog" aria-modal="true" tabIndex={-1} className={`${className} outline-none`}>
      {children}
    </div>
  );
}
