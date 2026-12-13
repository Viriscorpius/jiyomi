import { BookOpen, FileSpreadsheet, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "../../db/database";
import { useAsyncValue } from "../../hooks/useLiveQuery";
import { ReadingDocument } from "../../types/domain";

interface LibraryViewProps {
  activeDocumentId: string;
  onSelect: (documentId: string) => void;
  onOpen: (documentId: string) => void;
  onAdd: () => void;
  onImport: () => void;
  onEdit: (documentId: string) => void;
  onDelete: (document: ReadingDocument) => void;
  refreshKey: number;
}

export function LibraryView({ activeDocumentId, onSelect, onOpen, onAdd, onImport, onEdit, onDelete, refreshKey }: LibraryViewProps) {
  const documents = useAsyncValue<ReadingDocument[]>(() => db.documents.orderBy("updatedAt").reverse().toArray(), [], [refreshKey]);
  const positions = useAsyncValue(() => db.readingPositions.toArray(), [], [refreshKey]);
  const vocabulary = useAsyncValue(() => db.vocabulary.toArray(), [], [refreshKey]);
  const annotations = useAsyncValue(() => db.annotations.toArray(), [], [refreshKey]);

  return (
    <section className="library-layout">
      <header className="page-header">
        <div>
          <p className="eyebrow">Library</p>
        </div>
        <div className="library-header-actions">
        <button className="ghost-button" onClick={onImport}><FileSpreadsheet size={18} /> Import spreadsheet</button>
        <button className="primary-action" onClick={onAdd}>
          <Plus size={18} />
          Add Reading
        </button>
        </div>
      </header>

      <div className="book-grid">
        {documents.map((document) => {
          const isSelected = document.id === activeDocumentId;
          const progress = positions.find((item) => item.documentId === document.id)?.progress ?? 0.32;
          const vocabCount = vocabulary.filter((item) => item.documentId === document.id).length;
          const annotationCount = annotations.filter((item) => item.documentId === document.id).length;
          return (
            <article className={isSelected ? "book-tile selected" : "book-tile"} key={document.id}>
              <button className="book-main" onClick={() => (isSelected ? onOpen(document.id) : onSelect(document.id))} aria-current={isSelected ? "true" : undefined}>
                <div className="book-cover" aria-hidden>
                  <strong>{coverMark(document.title)}</strong>
                  <small>{document.type.toUpperCase()}</small>
                </div>
                <div className="book-meta">
                  <h2>{document.title}</h2>
                  <p>{Math.round(progress * 100)}% read</p>
                  <p>{vocabCount} vocabulary · {annotationCount} annotations</p>
                </div>
                <BookOpen size={18} className="book-open" />
              </button>
              <div className="book-actions">
                <button className="book-edit" onClick={() => onEdit(document.id)}>
                  <Pencil size={15} />
                  Edit
                </button>
                <button className="book-delete" onClick={() => onDelete(document)} title="Delete story" aria-label={`Delete ${document.title}`}>
                  <Trash2 size={15} />
                  Delete
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {!documents.length && (
        <div className="empty-state library-empty">
          <BookOpen size={28} />
          <h2>No stories yet</h2>
          <p>Add a reading to start a fresh library.</p>
          <button className="primary-action" onClick={onAdd}>
            <Plus size={18} />
            Add Reading
          </button>
        </div>
      )}
    </section>
  );
}

function coverMark(title: string) {
  return Array.from(title.trim()).slice(0, 4).join("");
}
