import { BookOpen, ChevronLeft, ChevronRight, ListPlus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ContextJump } from "../../app/App";
import { db, uid } from "../../db/database";
import { useAsyncValue } from "../../hooks/useLiveQuery";
import { DictionaryEntry, Paragraph, ReadingDocument, VocabularyItem } from "../../types/domain";

export function FlashcardsView({
  documentId,
  refreshKey,
  onViewContext,
  onChange,
}: {
  documentId: string;
  refreshKey: number;
  onViewContext: (id: string, jump?: ContextJump) => void;
  onChange: () => void;
}) {
  const vocabulary = useAsyncValue<VocabularyItem[]>(
    () => db.vocabulary.where("documentId").equals(documentId).toArray().then((items) => items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
    [],
    [documentId, refreshKey],
  );
  const definitions = useAsyncValue<DictionaryEntry[]>(
    () => db.dictionary.where("documentId").equals(documentId).toArray().then((items) => items.sort((a, b) => a.expression.localeCompare(b.expression))),
    [],
    [documentId, refreshKey],
  );
  const paragraphs = useAsyncValue<Paragraph[]>(() => db.paragraphs.where("documentId").equals(documentId).sortBy("order"), [], [documentId, refreshKey]);
  const document = useAsyncValue<ReadingDocument | undefined>(() => db.documents.get(documentId), undefined, [documentId, refreshKey]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const cardIndex = Math.min(index, Math.max(vocabulary.length - 1, 0));
  const card = vocabulary[cardIndex];

  useEffect(() => {
    setIndex(0);
    setRevealed(false);
  }, [documentId]);

  useEffect(() => {
    if (index >= vocabulary.length) setIndex(Math.max(vocabulary.length - 1, 0));
  }, [index, vocabulary.length]);

  const dueText = useMemo(() => (vocabulary.length ? `${cardIndex + 1} of ${vocabulary.length}` : "No cards yet"), [cardIndex, vocabulary.length]);
  const missingDefinitions = useMemo(
    () => definitions.filter((entry) => !vocabulary.some((item) => item.expression === entry.expression)),
    [definitions, vocabulary],
  );

  const cardFromDefinition = (entry: DictionaryEntry): VocabularyItem => {
    const paragraph = paragraphs.find((item) => item.text.includes(entry.expression));
    const characterStart = paragraph?.text.indexOf(entry.expression);
    return {
      id: uid("vocab"),
      expression: entry.expression,
      baseForm: entry.expression,
      reading: entry.reading,
      romaji: entry.romaji,
      dictionaryMeanings: entry.meanings,
      selectedMeaning: entry.meanings[0],
      contextualMeaning: entry.meanings[0],
      partOfSpeech: entry.partOfSpeech,
      sourceSentence: paragraph ? extractSentence(paragraph.text, characterStart ?? 0) : undefined,
      documentId,
      chapterId: paragraph?.chapterId,
      paragraphId: paragraph?.id,
      characterStart: characterStart === undefined || characterStart < 0 ? undefined : characterStart,
      characterEnd: characterStart === undefined || characterStart < 0 ? undefined : characterStart + entry.expression.length,
      deckId: `deck-${documentId}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      reviewCount: 0,
      correctCount: 0,
      incorrectCount: 0,
    };
  };

  const addCardsFromDefinitions = async () => {
    if (!missingDefinitions.length) return;
    await db.vocabulary.bulkPut(missingDefinitions.map(cardFromDefinition));
    setIndex(0);
    setRevealed(false);
    onChange();
  };

  const move = (direction: -1 | 1) => {
    if (!vocabulary.length) return;
    setRevealed(false);
    setIndex((value) => (value + direction + vocabulary.length) % vocabulary.length);
  };

  const deleteCard = async () => {
    if (!card) return;
    const confirmed = window.confirm(`Delete the flashcard for "${card.expression}"?`);
    if (!confirmed) return;
    await db.vocabulary.delete(card.id);
    setRevealed(false);
    setIndex((value) => Math.max(0, Math.min(value, vocabulary.length - 2)));
    onChange();
  };

  if (!card) {
    return (
      <section className="review-page empty-state">
        <p className="eyebrow">Flashcards</p>
        <h1>No cards for {document?.title ?? "this story"} yet.</h1>
        {definitions.length ? (
          <>
            <p className="small-print">Build cards from this story's definition list, or make individual cards from word popups in Reader.</p>
            <button className="primary-action" onClick={addCardsFromDefinitions}>
              <ListPlus size={17} />
              Create {missingDefinitions.length} Cards
            </button>
          </>
        ) : (
          <p className="small-print">Add definitions for this story first, then cards can be created here.</p>
        )}
      </section>
    );
  }

  return (
    <section className="review-page">
      <header className="page-header compact">
        <div>
          <p className="eyebrow">Flashcards</p>
          <h1>{dueText}</h1>
        </div>
        <div className="flashcard-header-actions">
          {missingDefinitions.length > 0 && (
            <button className="ghost-button" onClick={addCardsFromDefinitions}>
              <ListPlus size={17} />
              Add {missingDefinitions.length}
            </button>
          )}
          <button className="danger-button" onClick={deleteCard}>
            <Trash2 size={17} />
            Delete
          </button>
        </div>
      </header>

      <button className={revealed ? "flashcard revealed" : "flashcard"} onClick={() => setRevealed((value) => !value)}>
        {!revealed ? (
          <span>{card.expression}</span>
        ) : (
          <div className="flashcard-answer">
            {card.reading && <p lang="ja">{card.reading}</p>}
            {card.romaji && <p>{card.romaji}</p>}
            <strong>{card.dictionaryMeanings?.join("; ") || card.selectedMeaning || "No definition saved yet."}</strong>
            {(card.sourceSentence || card.studyNote) && <div className="flashcard-context">
              {card.sourceSentence && <p lang="ja">{card.sourceSentence}</p>}
              {card.sourceSentenceRomaji && <p>{card.sourceSentenceRomaji}</p>}
              {card.sourceSentenceTranslation && <p>{card.sourceSentenceTranslation}</p>}
              {card.studyNote && <p>{card.studyNote}</p>}
            </div>}
          </div>
        )}
      </button>

      <div className="flashcard-controls">
        <button className="ghost-button" onClick={() => move(-1)}>
          <ChevronLeft size={17} />
          Previous
        </button>
        <button className="ghost-button" onClick={() => move(1)}>
          Next
          <ChevronRight size={17} />
        </button>
      </div>

      {card.documentId && (
        <button
          className="context-button"
          onClick={() =>
            onViewContext(card.documentId!, {
              documentId: card.documentId!,
              paragraphId: card.paragraphId,
              characterStart: card.characterStart,
              characterEnd: card.characterEnd,
            })
          }
        >
          <BookOpen size={17} />
          View in Context
        </button>
      )}
    </section>
  );
}

function extractSentence(text: string, start: number) {
  const before = text.lastIndexOf("。", start - 1) + 1;
  const afterIndex = text.indexOf("。", start);
  const after = afterIndex >= 0 ? afterIndex + 1 : text.length;
  return text.slice(before, after);
}
