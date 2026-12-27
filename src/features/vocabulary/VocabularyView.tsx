import { BookOpen, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { ContextJump } from "../../app/App";
import { db } from "../../db/database";
import { useAsyncValue } from "../../hooks/useLiveQuery";
import { VocabularyItem } from "../../types/domain";

export function VocabularyView({ documentId, refreshKey, onViewContext }: { documentId: string; refreshKey: number; onViewContext: (id: string, jump?: ContextJump) => void }) {
  const [query, setQuery] = useState("");
  const vocabulary = useAsyncValue<VocabularyItem[]>(
    () => db.vocabulary.where("documentId").equals(documentId).toArray().then((items) => items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
    [],
    [documentId, refreshKey],
  );
  const filtered = useMemo(
    () => vocabulary.filter((item) => [item.expression, item.reading, item.romaji, item.selectedMeaning, item.studyNote].join(" ").toLowerCase().includes(query.toLowerCase())),
    [query, vocabulary],
  );

  return (
    <section className="collection-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Vocabulary</p>
          <h1>Vocabulary</h1>
        </div>
        <label className="search-box">
          <Search size={17} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" />
        </label>
      </header>
      <div className="collection-list">
        {filtered.map((item) => (
          <article className="vocab-row" key={item.id}>
            <div>
              <h2>{item.expression}</h2>
              <p>{item.reading} · {item.romaji}</p>
              <p>{item.dictionaryMeanings?.join("; ")}</p>
              <blockquote>{item.sourceSentence}</blockquote>
              {item.sourceSentenceTranslation && <p>{item.sourceSentenceTranslation}</p>}
              {item.studyNote && <p>{item.studyNote}</p>}
            </div>
            {item.documentId && (
              <button
                className="ghost-button"
                onClick={() =>
                  onViewContext(item.documentId!, {
                    documentId: item.documentId!,
                    paragraphId: item.paragraphId,
                    characterStart: item.characterStart,
                    characterEnd: item.characterEnd,
                  })
                }
              >
                <BookOpen size={17} />
                Context
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
