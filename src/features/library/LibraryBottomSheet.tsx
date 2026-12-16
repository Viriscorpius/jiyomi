import { ReactNode, TouchEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "lucide-react";

export function LibraryBottomSheet({ title, onClose, children, dark, returnFocus, reader, toolbar, footer, scrollKey }: { title: string; onClose: () => void; children: ReactNode; dark?: boolean; returnFocus?: HTMLElement | null; reader?: boolean; toolbar?: ReactNode; footer?: ReactNode; scrollKey?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const start = useRef<{ x: number; y: number } | null>(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => { if (content.current) content.current.scrollTop = 0; }, [scrollKey]);
  const close = () => {
    if (closing) return;
    setClosing(true);
    timer.current = window.setTimeout(onClose, 180);
  };
  useEffect(() => {
    const element = dialog.current!;
    const focused = returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const overflow = document.body.style.overflow;
    const rootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    element.showModal();
    return () => { window.clearTimeout(timer.current); element.close(); document.body.style.overflow = overflow; document.documentElement.style.overflow = rootOverflow; if (focused?.isConnected) focused.focus({ preventScroll: true }); };
  }, []);
  const touchStart = (event: TouchEvent) => {
    const target = event.target as Element;
    if ((!target.closest(".library-sheet-header") && content.current && content.current.scrollTop > 0) || target.closest("input, textarea, select")) { start.current = null; return; }
    start.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  };
  return createPortal(<dialog ref={dialog} className={`library-sheet${reader ? " reader-sheet" : ""}${dark ? " library-dark" : ""}${closing ? " closing" : ""}`} aria-label={title}
    onKeyDown={(event) => {
      if (event.key !== "Tab") return;
      const elements = [...dialog.current!.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]')].filter((element) => {
        if (element.tabIndex < 0) return false;
        if (!element.getClientRects().length) return false;
        if (element instanceof HTMLInputElement && element.type === "radio" && !element.checked) return false;
        return true;
      });
      const first = elements[0], last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === dialog.current) { const box = dialog.current.getBoundingClientRect(); if (event.clientY < box.top || event.clientX < box.left || event.clientX > box.right || event.clientY > box.bottom) close(); } }}
    onTouchStart={touchStart} onTouchEnd={(event) => {
      const point = event.changedTouches[0];
      if (start.current && point.clientY - start.current.y > 80 && point.clientY - start.current.y > Math.abs(point.clientX - start.current.x) * 1.5) close();
      start.current = null;
    }}>
    <header className="library-sheet-header">
      <button className="sheet-grabber" aria-label={`Close ${title}`} onClick={close}>{reader ? <ChevronDown size={24} /> : <span />}</button>
      {toolbar ?? <div><h2>{title}</h2><button className="library-icon" aria-label="Close sheet" onClick={close}><X size={22} /></button></div>}
    </header>
    <div ref={content} className="library-sheet-body">{children}</div>
    {footer}
  </dialog>, document.body);
}
