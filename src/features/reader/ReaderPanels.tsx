import { Bookmark, Highlighter, NotebookPen, Pen, Volume2 } from "lucide-react";
import { useState } from "react";
import { Annotation, Chapter, Paragraph } from "../../types/domain";
import { LibraryBottomSheet } from "../library/LibraryBottomSheet";
import { ReaderPanel } from "./ReaderToolbar";

const titles = { contents: "Table of contents", search: "Search document", notebook: "Notebook", actions: "Reader options" };

export function ReaderPanels({ panel, dark, opener, onClose, chapters, paragraphs, annotations, bookmarks, currentId, onGo, onBookmark, onPen, onRead, penMode }: {
  panel: Exclude<ReaderPanel, "settings">;
  dark: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  chapters: Chapter[];
  paragraphs: Paragraph[];
  annotations: Annotation[];
  bookmarks: string[];
  currentId: string | undefined;
  onGo: (paragraphId: string, offset?: number) => void;
  onBookmark: (paragraphId: string) => void;
  onPen: () => void;
  onRead?: () => void;
  penMode: boolean;
}) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLocaleLowerCase();
  const hits: { paragraph: Paragraph; offset: number }[] = [];
  if (panel === "search" && term) {
    for (const paragraph of paragraphs) {
      const text = paragraph.text.toLocaleLowerCase();
      for (let index = text.indexOf(term); index >= 0 && hits.length < 100; index = text.indexOf(term, index + term.length)) hits.push({ paragraph, offset: index });
      if (hits.length === 100) break;
    }
  }
  return <LibraryBottomSheet reader title={titles[panel]} dark={dark} returnFocus={opener} onClose={onClose}>
    <div className="reader-panel-content">
      {panel === "contents" && <>
        {paragraphs.length > 0 && <button className="reader-panel-row" onClick={() => onGo(paragraphs[0].id)}>Beginning</button>}
        {chapters.map((chapter) => {
          const first = paragraphs.find((paragraph) => paragraph.chapterId === chapter.id);
          return first && <button className="reader-panel-row" key={chapter.id} onClick={() => onGo(first.id)}>{chapter.title}</button>;
        })}
      </>}
      {panel === "search" && <>
        <input autoFocus type="search" aria-label="Search this document" placeholder="Search this document" value={query} onChange={(event) => setQuery(event.target.value)} />
        {term && <p role="status">{hits.length === 100 ? "First 100 matches" : `${hits.length} ${hits.length === 1 ? "match" : "matches"}`}</p>}
        {hits.map(({ paragraph, offset }) => <button key={`${paragraph.id}:${offset}`} className="reader-panel-row" onClick={() => onGo(paragraph.id, offset)}>
          <small>Paragraph {paragraphs.indexOf(paragraph) + 1}</small><span>{offset > 22 ? "…" : ""}{paragraph.text.slice(Math.max(0, offset - 22), offset)}<mark>{paragraph.text.slice(offset, offset + query.trim().length)}</mark>{paragraph.text.slice(offset + query.trim().length, offset + query.trim().length + 44)}{offset + query.trim().length + 44 < paragraph.text.length ? "…" : ""}</span>
        </button>)}
      </>}
      {panel === "notebook" && <>
        {currentId && <button className="reader-panel-row" onClick={() => onBookmark(currentId)}><Bookmark size={19} />{bookmarks.includes(currentId) ? "Remove bookmark here" : "Bookmark this location"}</button>}
        <h3>Bookmarks</h3>
        {paragraphs.filter((paragraph) => bookmarks.includes(paragraph.id)).map((paragraph) => <button key={paragraph.id} className="reader-panel-row" onClick={() => onGo(paragraph.id)}>{paragraph.text.slice(0, 64)}</button>)}
        {!bookmarks.some((id) => paragraphs.some((paragraph) => paragraph.id === id)) && <p>No bookmarks yet.</p>}
        <h3>Highlights and notes</h3>
        {annotations.map((annotation) => <button key={annotation.id} className="reader-panel-row" onClick={() => onGo(annotation.paragraphId, annotation.characterStart)}>{annotation.kind === "note" ? <NotebookPen size={18} /> : <Highlighter size={18} />}<span>{annotation.text}{annotation.note && <small>{annotation.note}</small>}</span></button>)}
        {!annotations.length && <p>No highlights or notes yet.</p>}
      </>}
      {panel === "actions" && <>
        <button className="reader-panel-row" onClick={onPen}><Pen size={19} />{penMode ? "Finish pen mode" : "Pen mode"}</button>
        {currentId && <button className="reader-panel-row" onClick={() => onBookmark(currentId)}><Bookmark size={19} />{bookmarks.includes(currentId) ? "Remove bookmark here" : "Bookmark this location"}</button>}
        {onRead && <button className="reader-panel-row" onClick={onRead}><Volume2 size={19} />Read aloud</button>}
      </>}
    </div>
  </LibraryBottomSheet>;
}
