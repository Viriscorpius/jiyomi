import { BookOpen, ChevronLeft, ChevronRight, ListPlus, MoreVertical, Trash2 } from "lucide-react";
import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  const actionsRef = useRef<HTMLDetailsElement>(null);
  const swipeRef = useRef<{ pointerId: number; x: number; y: number; vertical: boolean } | null>(null);
  const suppressFlipRef = useRef(false);
  const dragOffsetRef = useRef(0);
  const slidingRef = useRef(false);
  const [sliding, setSliding] = useState(false);
  const slideControls = useAnimationControls();
  const reduceMotion = useReducedMotion();
  const cardIndex = Math.min(index, Math.max(vocabulary.length - 1, 0));
  const card = vocabulary[cardIndex];
  const hasCard = Boolean(card);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [documentId, hasCard]);

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !actionsRef.current?.contains(event.target) && actionsRef.current) {
        actionsRef.current.open = false;
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && actionsRef.current?.open) {
        actionsRef.current.open = false;
        actionsRef.current.querySelector("summary")?.focus();
      }
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", escape);
    };
  }, []);

  useEffect(() => {
    if (actionsRef.current) actionsRef.current.open = false;
  }, [card?.id]);

  useEffect(() => {
    setIndex(0);
    setRevealed(false);
  }, [documentId]);

  useEffect(() => {
    if (index >= vocabulary.length) setIndex(Math.max(vocabulary.length - 1, 0));
  }, [index, vocabulary.length]);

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

  const resetDrag = async () => {
    if (!dragOffsetRef.current || slidingRef.current) return;
    dragOffsetRef.current = 0;
    if (reduceMotion) {
      slideControls.set({ x: 0, opacity: 1 });
      return;
    }
    slidingRef.current = true;
    setSliding(true);
    await slideControls.start({ x: 0, opacity: 1, transition: { type: "spring", stiffness: 420, damping: 36 } });
    slidingRef.current = false;
    setSliding(false);
  };

  const move = async (direction: -1 | 1, distance = 80) => {
    if (!vocabulary.length || slidingRef.current) return;
    if (vocabulary.length === 1 && dragOffsetRef.current) {
      await resetDrag();
      return;
    }
    if (vocabulary.length > 1 && !reduceMotion) {
      slidingRef.current = true;
      setSliding(true);
      await slideControls.start({ x: -direction * distance, opacity: 0, transition: { duration: 0.14, ease: "easeIn" } });
    }
    dragOffsetRef.current = 0;
    setRevealed(false);
    setIndex((value) => (value + direction + vocabulary.length) % vocabulary.length);
    if (slidingRef.current) {
      slideControls.set({ x: direction * distance, opacity: 0 });
      await slideControls.start({ x: 0, opacity: 1, transition: { duration: 0.22, ease: "easeOut" } });
      slidingRef.current = false;
      setSliding(false);
    } else {
      slideControls.set({ x: 0, opacity: 1 });
    }
  };

  const deleteCard = async () => {
    if (!card) return;
    if (actionsRef.current) actionsRef.current.open = false;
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
      <header className="page-header compact flashcard-header">
        <h1 className="flashcard-title">Flashcards</h1>
        <div className="flashcard-header-actions">
          {missingDefinitions.length > 0 && (
            <button className="ghost-button" onClick={addCardsFromDefinitions}>
              <ListPlus size={17} />
              Add {missingDefinitions.length}
            </button>
          )}
          <details className="flashcard-actions" ref={actionsRef}>
            <summary className="flashcard-icon-button" aria-label="Flashcard options" title="Flashcard options">
              <MoreVertical size={20} />
            </summary>
            <div className="flashcard-actions-popover">
              {card.documentId && (
                <button onClick={() => {
                  if (actionsRef.current) actionsRef.current.open = false;
                  onViewContext(card.documentId!, {
                    documentId: card.documentId!,
                    paragraphId: card.paragraphId,
                    characterStart: card.characterStart,
                    characterEnd: card.characterEnd,
                  });
                }}>
                  <BookOpen size={17} />
                  View in context
                </button>
              )}
              <button className="flashcard-delete" onClick={deleteCard}>
                <Trash2 size={17} />
                Delete
              </button>
            </div>
          </details>
        </div>
      </header>

      <div className="flashcard-stage">
      <motion.button
        className={revealed ? "flashcard revealed" : "flashcard"}
        animate={slideControls}
        initial={false}
        data-sliding={sliding || undefined}
        onPointerDown={(event) => {
          if (slidingRef.current) return;
          suppressFlipRef.current = false;
          if (!event.isPrimary) {
            swipeRef.current = null;
            suppressFlipRef.current = true;
            void resetDrag();
            return;
          }
          if (event.pointerType === "mouse") return;
          swipeRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, vertical: false };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const swipe = swipeRef.current;
          if (!swipe || swipe.pointerId !== event.pointerId) return;
          const dx = event.clientX - swipe.x;
          const dy = Math.abs(event.clientY - swipe.y);
          if (Math.max(Math.abs(dx), dy) > 10) suppressFlipRef.current = true;
          if (dy > 10 && dy > Math.abs(dx)) swipe.vertical = true;
          if (swipe.vertical) {
            void resetDrag();
          } else if (Math.abs(dx) > 10 || dragOffsetRef.current) {
            dragOffsetRef.current = dx;
            slideControls.set({ x: dx, opacity: 1 });
          }
        }}
        onPointerUp={(event) => {
          const swipe = swipeRef.current;
          if (!swipe || swipe.pointerId !== event.pointerId) return;
          swipeRef.current = null;
          const dx = event.clientX - swipe.x;
          const dy = event.clientY - swipe.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) > 10) suppressFlipRef.current = true;
          if (!swipe.vertical && Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            void move(dx < 0 ? 1 : -1, Math.max(event.currentTarget.offsetWidth + 24, Math.abs(dx)));
          } else {
            void resetDrag();
          }
        }}
        onPointerCancel={() => {
          swipeRef.current = null;
          suppressFlipRef.current = true;
          void resetDrag();
        }}
        onLostPointerCapture={() => {
          if (!swipeRef.current) return;
          swipeRef.current = null;
          suppressFlipRef.current = true;
          void resetDrag();
        }}
        onClick={(event) => {
          if (slidingRef.current) return;
          if (event.detail !== 0 && suppressFlipRef.current) {
            suppressFlipRef.current = false;
            return;
          }
          setRevealed((value) => !value);
        }}
      >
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
      </motion.button>
      </div>

      <div className="flashcard-controls">
        <button className="flashcard-icon-button" aria-label="Previous card" title="Previous card" onClick={() => move(-1)}>
          <ChevronLeft size={22} />
        </button>
        <span className="flashcard-count" aria-live="polite" aria-atomic="true" aria-label={`Card ${cardIndex + 1} of ${vocabulary.length}`}>
          {cardIndex + 1} / {vocabulary.length}
        </span>
        <button className="flashcard-icon-button" aria-label="Next card" title="Next card" onClick={() => move(1)}>
          <ChevronRight size={22} />
        </button>
      </div>
    </section>
  );
}

function extractSentence(text: string, start: number) {
  const before = text.lastIndexOf("。", start - 1) + 1;
  const afterIndex = text.indexOf("。", start);
  const after = afterIndex >= 0 ? afterIndex + 1 : text.length;
  return text.slice(before, after);
}
