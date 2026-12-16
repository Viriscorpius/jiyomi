import { ChevronLeft, List, MoreVertical, Notebook, Search } from "lucide-react";

export type ReaderPanel = "settings" | "contents" | "search" | "notebook" | "actions";

export function ReaderToolbar({ visible, title, onBack, onPanel }: {
  visible: boolean;
  title: string;
  onBack: () => void;
  onPanel: (panel: ReaderPanel, opener: HTMLElement) => void;
}) {
  return <header className="reader-topbar" hidden={!visible}>
    <div className="reader-toolbar-row" role="toolbar" aria-label="Reading controls">
      <button type="button" aria-label="Back to Library" onClick={onBack}><ChevronLeft size={23} /></button>
      <button type="button" aria-label="Table of contents" onClick={(event) => onPanel("contents", event.currentTarget)}><List size={22} /></button>
      <span className="reader-toolbar-spacer" />
      <button type="button" aria-label="Search document" onClick={(event) => onPanel("search", event.currentTarget)}><Search size={21} /></button>
      <button type="button" aria-label="Notebook" onClick={(event) => onPanel("notebook", event.currentTarget)}><Notebook size={21} /></button>
      <button type="button" aria-label="Reading settings" onClick={(event) => onPanel("settings", event.currentTarget)}><span className="reader-aa">Aa</span></button>
      <button type="button" aria-label="More reader options" onClick={(event) => onPanel("actions", event.currentTarget)}><MoreVertical size={23} /></button>
    </div>
    <div className="reader-toolbar-title" title={title}>{title}</div>
  </header>;
}
