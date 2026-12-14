import getStroke from "perfect-freehand";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Check,
  CircleOff,
  Eraser,
  Highlighter,
  Languages,
  ListPlus,
  MessageSquareText,
  MoreHorizontal,
  Pen,
  Save,
  Settings2,
  Star,
  Underline,
  X,
} from "lucide-react";
import { MouseEvent, PointerEvent, TouchEvent, useEffect, useMemo, useRef, useState } from "react";
import { db, uid } from "../../db/database";
import { sampleDocument, sampleParagraphs } from "../../db/sampleData";
import { dictionaryProvider } from "../../services/dictionary/localDictionary";
import { tokenizerProvider } from "../../services/tokenizer/localTokenizer";
import { translationProvider } from "../../services/translation/localTranslation";
import { Annotation, DictionaryEntry, Paragraph, PenStroke, ReaderSettings, Token, VocabularyItem } from "../../types/domain";
import { ContextJump } from "../../app/App";

interface ReaderViewProps {
  controlsVisible: boolean;
  onControlsChange: (visible: boolean) => void;
  documentId: string;
  refreshKey: number;
  settings: ReaderSettings;
  jump?: ContextJump;
  onBack: () => void;
  onChange: () => void;
  onEditParsing: (expression: string) => void;
  onEditDefinition: (expression: string) => void;
}

interface LookupState {
  expression: string;
  paragraph: Paragraph;
  start: number;
  end: number;
  x: number;
  y: number;
  maxHeight: number;
  placement: "above" | "below";
  entries: DictionaryEntry[];
  translation?: string;
  mode: "word" | "selection";
}

export function ReaderView({ controlsVisible, onControlsChange, documentId, refreshKey, settings, jump, onBack, onChange, onEditParsing, onEditDefinition }: ReaderViewProps) {
  const [documentTitle, setDocumentTitle] = useState("");
  const [paragraphs, setParagraphs] = useState<Paragraph[]>([]);
  const [tokens, setTokens] = useState<Record<string, Token[]>>({});
  const [titleTokens, setTitleTokens] = useState<Token[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [savedFlashcards, setSavedFlashcards] = useState<VocabularyItem[]>([]);
  const [penStrokes, setPenStrokes] = useState<PenStroke[]>([]);
  const [lookup, setLookup] = useState<LookupState | null>(null);
  const [translationParagraph, setTranslationParagraph] = useState<string | null>(null);
  const [romajiParagraph, setRomajiParagraph] = useState<string | null>(null);
  const [penMode, setPenMode] = useState(false);
  const [penTool, setPenTool] = useState<"pen" | "highlighter">("pen");
  const [draftStroke, setDraftStroke] = useState<number[][]>([]);
  const [activeParagraphId, setActiveParagraphId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [showNoteComposer, setShowNoteComposer] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const paragraphRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const assistanceTouch = useRef<{ id: number; x: number; y: number; started: number } | null>(null);
  const ignoreLookupUntil = useRef(0);
  const blankTap = useRef<{ x: number; y: number; blocked: boolean; moved: boolean } | null>(null);
  const scrollIntentUntil = useRef(0);
  const [showControlsHint, setShowControlsHint] = useState(() => {
    try { return localStorage.getItem("yomi-reader-controls-hint-seen") !== "true"; }
    catch { return true; }
  });

  useEffect(() => { onControlsChange(false); }, [documentId, onControlsChange]);
  useEffect(() => { if (controlsVisible) scrollIntentUntil.current = 0; }, [controlsVisible]);

  useEffect(() => {
    if (!showControlsHint) return;
    try { localStorage.setItem("yomi-reader-controls-hint-seen", "true"); } catch { /* Storage can be unavailable in private browsing. */ }
    const timer = window.setTimeout(() => setShowControlsHint(false), 5000);
    return () => window.clearTimeout(timer);
  }, [showControlsHint]);

  useEffect(() => {
    const onScroll = (event: Event) => {
      if (blankTap.current) blankTap.current.moved = true;
      const target = event.target;
      if (target instanceof Element && target.closest(".lookup-popover, .note-modal, .pen-toolbar, .shell-nav")) return;
      if (penMode || showNoteComposer || lookup) return;
      // Ignore scrolls caused by layout, focus, or restoring reading position.
      if (Date.now() > scrollIntentUntil.current) return;
      if (document.activeElement instanceof HTMLElement && document.activeElement.closest(".reader-controls-access")) document.activeElement.blur();
      onControlsChange(false);
      setShowControlsHint(false);
    };
    const onWheel = () => { scrollIntentUntil.current = Date.now() + 1500; };
    const onTouchMove = (event: globalThis.TouchEvent) => {
      const start = blankTap.current, touch = event.touches[0];
      if (start && touch && Math.abs(touch.clientY - start.y) > 12 && Math.abs(touch.clientY - start.y) > Math.abs(touch.clientX - start.x)) scrollIntentUntil.current = Date.now() + 1500;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.isComposing || (target instanceof Element && target.closest("input, textarea, select, [contenteditable='true']") && event.key !== "Escape")) return;
      if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(event.key) && !(target instanceof Element && target.closest("button, a, [role='button']"))) scrollIntentUntil.current = Date.now() + 1500;
      if (event.key === "Tab") {
        onControlsChange(true);
        setShowControlsHint(false);
      } else if (event.key === "Escape" && !event.repeat) {
        if (showNoteComposer) setShowNoteComposer(false);
        else if (lookup) setLookup(null);
        else if (penMode) setPenMode(false);
        else {
          if (controlsVisible && target instanceof HTMLElement) target.blur();
          onControlsChange(!controlsVisible);
        }
        setShowControlsHint(false);
      }
    };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("scroll", onScroll, true); window.removeEventListener("wheel", onWheel); window.removeEventListener("touchmove", onTouchMove); window.removeEventListener("keydown", onKeyDown); };
  }, [controlsVisible, onControlsChange, penMode, showNoteComposer, lookup]);

  const toggleControlsOnBlankTap = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as Element;
    const start = blankTap.current;
    blankTap.current = null;
    if (penMode || showNoteComposer || start?.blocked || start?.moved || Date.now() < ignoreLookupUntil.current || window.getSelection()?.toString()) return;
    if (start && (Math.abs(event.clientX - start.x) > 12 || Math.abs(event.clientY - start.y) > 12)) return;
    if (target.closest("button, a, input, textarea, select, summary, .reader-token, .lookup-popover, .note-modal, .pen-toolbar, .paragraph-translation, .paragraph-romaji")) return;
    onControlsChange(!controlsVisible);
    setShowControlsHint(false);
  };

  useEffect(() => {
    let alive = true;
    async function load() {
      const [doc, paras, marks, cards, strokes] = await Promise.all([
        db.documents.get(documentId),
        db.paragraphs.where("documentId").equals(documentId).sortBy("order"),
        db.annotations.where("documentId").equals(documentId).toArray(),
        db.vocabulary.where("documentId").equals(documentId).toArray(),
        db.penStrokes.where("documentId").equals(documentId).toArray(),
      ]);
      if (!alive) return;
      const fallbackParagraphs =
        documentId === sampleDocument.id
          ? (paras.length ? paras : sampleParagraphs).map((paragraph) => {
              const seeded = sampleParagraphs.find((sample) => sample.id === paragraph.id);
              return {
                ...paragraph,
                referenceTranslation: paragraph.referenceTranslation ?? seeded?.referenceTranslation,
                referenceRomaji: paragraph.referenceRomaji ?? seeded?.referenceRomaji,
              };
            })
          : paras;
      const resolvedTitle = doc?.title ?? (documentId === sampleDocument.id ? sampleDocument.title : "");
      setDocumentTitle(resolvedTitle);
      setParagraphs(fallbackParagraphs);
      setAnnotations(marks);
      setSavedFlashcards(cards);
      setPenStrokes(strokes);
      const [tokenPairs, nextTitleTokens] = await Promise.all([
        Promise.all(fallbackParagraphs.map(async (paragraph) => [paragraph.id, await tokenizerProvider.tokenize(paragraph.text, documentId)] as const)),
        tokenizerProvider.tokenize(resolvedTitle, documentId),
      ]);
      if (!alive) return;
      setTokens(Object.fromEntries(tokenPairs));
      setTitleTokens(nextTitleTokens);
    }
    load();
    return () => {
      alive = false;
    };
  }, [documentId, refreshKey]);

  const pages = useMemo(() => paginateParagraphs(paragraphs, settings.fontSize, settings.lineHeight, settings.readingWidth), [paragraphs, settings.fontSize, settings.lineHeight, settings.readingWidth]);
  const pageCount = Math.max(pages.length, 1);
  const safePageIndex = Math.min(pageIndex, pageCount - 1);
  const visibleParagraphs = pages[safePageIndex] ?? [];
  const assistOpen = Boolean(translationParagraph || romajiParagraph);
  const titleParagraph = useMemo<Paragraph>(
    () => ({
      id: `${documentId}:title`,
      documentId,
      chapterId: `${documentId}:title`,
      order: 0,
      text: documentTitle,
    }),
    [documentId, documentTitle],
  );

  useEffect(() => {
    setPageIndex(0);
    setLookup(null);
    setTranslationParagraph(null);
    setRomajiParagraph(null);
  }, [documentId]);

  useEffect(() => {
    if (pageIndex >= pageCount) setPageIndex(pageCount - 1);
  }, [pageCount, pageIndex]);

  useEffect(() => {
    if (!jump?.paragraphId) return;
    if (jump.paragraphId === titleParagraph.id) {
      setPageIndex(0);
      return;
    }
    const targetPageIndex = pages.findIndex((page) => page.some((paragraph) => paragraph.id === jump.paragraphId));
    if (targetPageIndex >= 0 && targetPageIndex !== safePageIndex) {
      setPageIndex(targetPageIndex);
      return;
    }
    const element = paragraphRefs.current[jump.paragraphId];
    element?.scrollIntoView({ block: "center", behavior: "smooth" });
    if (jump.characterStart !== undefined && jump.characterEnd !== undefined) {
      const timer = window.setTimeout(() => {
        element?.classList.remove("context-pulse");
        void element?.offsetWidth;
        element?.classList.add("context-pulse");
      }, 180);
      return () => window.clearTimeout(timer);
    }
  }, [jump, pages, safePageIndex, titleParagraph.id]);

  useEffect(() => {
    if (!lookup) return;

    const closeOnOutsidePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (target.closest(".lookup-popover") || target.closest(".note-modal")) return;
      setLookup(null);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointerDown, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointerDown, true);
  }, [lookup]);

  useEffect(() => {
    const closeLookup = () => setLookup(null);
    window.addEventListener("resize", closeLookup);
    window.visualViewport?.addEventListener("resize", closeLookup);
    return () => {
      window.removeEventListener("resize", closeLookup);
      window.visualViewport?.removeEventListener("resize", closeLookup);
    };
  }, []);

  const progress = useMemo(() => {
    if (!pageCount) return 0;
    return (safePageIndex + 1) / pageCount;
  }, [pageCount, safePageIndex]);

  const savePosition = async (paragraphId: string) => {
    await db.readingPositions.put({
      documentId,
      paragraphId,
      progress,
      updatedAt: new Date().toISOString(),
    });
    onChange();
  };

  const openWordLookup = async (event: MouseEvent<HTMLSpanElement>, paragraph: Paragraph, token: Token) => {
    event.stopPropagation();
    if (Date.now() < ignoreLookupUntil.current) return;
    if (penMode || token.surface.length === 1 && !/[一-龯ぁ-んァ-ン]/.test(token.surface)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const entries = await dictionaryProvider.lookup(token.surface, documentId);
    const position = getLookupPosition(rect, 8);
    setLookup({
      expression: token.surface,
      paragraph,
      start: token.start,
      end: token.end,
      x: position.x,
      y: position.y,
      maxHeight: position.maxHeight,
      placement: position.placement,
      entries,
      mode: "word",
    });
    await savePosition(paragraph.id);
  };

  const handleSelection = async () => {
    if (penMode) return;
    const selection = window.getSelection();
    const selected = selection?.toString().trim();
    if (!selection || !selected || selection.rangeCount === 0) return;
    const node = selection.anchorNode?.parentElement?.closest("[data-paragraph-id]") as HTMLElement | null;
    const paragraph = node?.dataset.paragraphId === titleParagraph.id ? titleParagraph : paragraphs.find((item) => item.id === node?.dataset.paragraphId);
    if (!paragraph) return;
    const start = paragraph.text.indexOf(selected);
    if (start < 0) return;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    const entries = await dictionaryProvider.lookup(selected, documentId);
    const position = getLookupPosition(rect, 10);
    setLookup({
      expression: selected,
      paragraph,
      start,
      end: start + selected.length,
      x: position.x,
      y: position.y,
      maxHeight: position.maxHeight,
      placement: position.placement,
      entries,
      mode: "selection",
    });
    await savePosition(paragraph.id);
  };

  const addFlashcard = async (state = lookup) => {
    if (!state) return;
    const main = state.entries[0];
    const existing = await db.vocabulary.get(`${documentId}:${state.expression}`);
    const item: VocabularyItem = {
      id: `${documentId}:${state.expression}`,
      expression: state.expression,
      baseForm: main?.expression,
      reading: main?.reading,
      romaji: main?.romaji,
      dictionaryMeanings: main?.meanings,
      selectedMeaning: main?.meanings?.[0],
      contextualMeaning: state.translation ?? contextualHint(state.expression),
      partOfSpeech: main?.partOfSpeech,
      sourceSentence: extractSentence(state.paragraph.text, state.start),
      documentId,
      chapterId: state.paragraph.chapterId,
      paragraphId: state.paragraph.id,
      characterStart: state.start,
      characterEnd: state.end,
      deckId: `deck-${documentId}`,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      reviewCount: existing?.reviewCount ?? 0,
      correctCount: existing?.correctCount ?? 0,
      incorrectCount: existing?.incorrectCount ?? 0,
      lastReviewed: existing?.lastReviewed,
      nextReview: existing?.nextReview,
    };
    await db.vocabulary.put(item);
    setSavedFlashcards(await db.vocabulary.where("documentId").equals(documentId).toArray());
    onChange();
    setLookup((current) => current ? { ...current, translation: current.translation ?? contextualHint(current.expression) } : current);
  };

  const matchingAnnotation = (kind: "highlight" | "underline" | "note") => {
    if (!lookup) return undefined;
    return annotations.find(
      (annotation) =>
        annotation.kind === kind &&
        annotation.documentId === documentId &&
        annotation.paragraphId === lookup.paragraph.id &&
        annotation.characterStart === lookup.start &&
        annotation.characterEnd === lookup.end,
    );
  };

  const toggleAnnotation = async (kind: "highlight" | "underline" | "note", note?: string) => {
    if (!lookup) return;
    const existing = matchingAnnotation(kind);
    if (existing) {
      await db.annotations.delete(existing.id);
      setAnnotations(await db.annotations.where("documentId").equals(documentId).toArray());
      onChange();
      return;
    }

    await db.annotations.put({
      id: uid("annotation"),
      documentId,
      chapterId: lookup.paragraph.chapterId,
      paragraphId: lookup.paragraph.id,
      kind,
      text: lookup.expression,
      characterStart: lookup.start,
      characterEnd: lookup.end,
      color: kind === "underline" ? "ink" : "tea",
      note,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    setAnnotations(await db.annotations.where("documentId").equals(documentId).toArray());
    onChange();
  };

  const handleNoteToggle = async () => {
    if (matchingAnnotation("note")) {
      await toggleAnnotation("note");
      return;
    }
    setShowNoteComposer(true);
  };

  const translateLookup = async () => {
    if (!lookup) return;
    const result = await translationProvider.translate(lookup.expression, "ja", "en");
    setLookup({ ...lookup, translation: result.translation });
    onChange();
  };

  const revealParagraphTranslation = async (paragraph: Paragraph) => {
    if (translationParagraph === paragraph.id) {
      setTranslationParagraph(null);
      return;
    }
    await translationProvider.translate(paragraph.text, "ja", "en");
    setTranslationParagraph(paragraph.id);
    await savePosition(paragraph.id);
  };

  const startAssistanceSwipe = (event: TouchEvent<HTMLDivElement>) => {
    assistanceTouch.current = null;
    if (penMode || event.touches.length !== 1 || !window.matchMedia("(hover: none) and (pointer: coarse)").matches) return;
    if (!(event.target as Element).closest(".japanese-paragraph")) return;
    const touch = event.touches[0];
    assistanceTouch.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY, started: Date.now() };
  };

  const moveAssistanceSwipe = (event: TouchEvent<HTMLDivElement>) => {
    const start = assistanceTouch.current;
    if (!start) return;
    const touch = Array.from(event.touches).find((touch) => touch.identifier === start.id);
    // Once the user starts scrolling vertically, do not interpret the ending
    // motion as a reading gesture. Multi-touch remains available for zooming.
    if (event.touches.length !== 1 || !touch || (Math.abs(touch.clientY - start.y) > 20 && Math.abs(touch.clientY - start.y) > Math.abs(touch.clientX - start.x))) {
      assistanceTouch.current = null;
    }
  };

  const endAssistanceSwipe = (event: TouchEvent<HTMLDivElement>, paragraph: Paragraph) => {
    const start = assistanceTouch.current;
    assistanceTouch.current = null;
    if (!start || penMode || event.touches.length || Date.now() - start.started > 700 || window.getSelection()?.toString()) return;
    const touch = Array.from(event.changedTouches).find((touch) => touch.identifier === start.id);
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (dx < 64 || dx < Math.abs(dy) * 1.8) return;
    event.stopPropagation();
    ignoreLookupUntil.current = Date.now() + 500;
    setLookup(null);
    if (romajiParagraph === paragraph.id) {
      setRomajiParagraph(null);
      setTranslationParagraph(paragraph.id);
    } else if (translationParagraph === paragraph.id) {
      setRomajiParagraph(null);
      setTranslationParagraph(null);
    } else {
      setTranslationParagraph(null);
      setRomajiParagraph(paragraph.id);
      void savePosition(paragraph.id);
    }
  };

  const turnPage = (direction: number) => {
    setLookup(null);
    setTranslationParagraph(null);
    setRomajiParagraph(null);
    setPageIndex((index) => Math.max(0, Math.min(index + direction, pageCount - 1)));
  };

  const pointerDown = (event: PointerEvent<HTMLDivElement>, paragraph: Paragraph) => {
    if (!penMode) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setActiveParagraphId(paragraph.id);
    setDraftStroke([[event.clientX - rect.left, event.clientY - rect.top, event.pressure || 0.5]]);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!penMode || !activeParagraphId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setDraftStroke((stroke) => [...stroke, [event.clientX - rect.left, event.clientY - rect.top, event.pressure || 0.5]]);
  };

  const pointerUp = async () => {
    if (!penMode || !activeParagraphId || draftStroke.length < 2) {
      setDraftStroke([]);
      setActiveParagraphId(null);
      return;
    }
    const paragraph = paragraphs.find((item) => item.id === activeParagraphId);
    if (!paragraph) return;
    const stroke: PenStroke = {
      id: uid("stroke"),
      documentId,
      chapterId: paragraph.chapterId,
      paragraphId: paragraph.id,
      points: draftStroke,
      color: penTool === "highlighter" ? "rgba(210, 161, 58, 0.35)" : "rgba(44, 38, 30, 0.78)",
      size: penTool === "highlighter" ? 18 : 3,
      tool: penTool,
      createdAt: new Date().toISOString(),
    };
    await db.penStrokes.put(stroke);
    setPenStrokes((strokes) => [...strokes, stroke]);
    setDraftStroke([]);
    setActiveParagraphId(null);
    onChange();
  };

  const undoStroke = async () => {
    const latest = [...penStrokes].reverse().find((stroke) => stroke.documentId === documentId);
    if (!latest) return;
    await db.penStrokes.delete(latest.id);
    setPenStrokes((strokes) => strokes.filter((stroke) => stroke.id !== latest.id));
    onChange();
  };

  const articleStyle = {
    "--reader-size": `${settings.fontSize}px`,
    "--reader-line": settings.lineHeight,
    "--reader-width": `${settings.readingWidth}px`,
    "--paragraph-space": `${settings.paragraphSpacing}em`,
    "--paper-texture": settings.paperTexture,
    fontFamily: settings.fontFamily,
  } as React.CSSProperties;

  return (
    <section className={penMode ? "reader-shell pen-active" : "reader-shell"} onClick={toggleControlsOnBlankTap}
      onPointerDownCapture={(event) => { blankTap.current = { x: event.clientX, y: event.clientY, blocked: Boolean(lookup || showNoteComposer || penMode), moved: false }; }}
      onPointerMoveCapture={(event) => { if (blankTap.current && (Math.abs(event.clientX - blankTap.current.x) > 12 || Math.abs(event.clientY - blankTap.current.y) > 12)) blankTap.current.moved = true; }}
      onPointerCancelCapture={() => { if (blankTap.current) blankTap.current.moved = true; }}
      onMouseUp={handleSelection} onTouchEnd={() => { window.setTimeout(() => { if (Date.now() >= ignoreLookupUntil.current) void handleSelection(); }, 300); }}>
      <button className="reader-controls-access" aria-expanded={controlsVisible} onClick={(event) => { event.stopPropagation(); if (controlsVisible) event.currentTarget.blur(); onControlsChange(!controlsVisible); setShowControlsHint(false); }}>{controlsVisible ? "Hide reading controls" : "Show reading controls"}</button>
      {showControlsHint && !controlsVisible && <p className="reader-controls-hint" role="status">Tap blank space to show controls</p>}
      <header className="reader-topbar" hidden={!controlsVisible}>
        <button className="reader-link" onClick={onBack}>
          <ArrowLeft size={18} />
          Library
        </button>
        <div className="reader-tools">
          <button title="Reader settings" className="icon-button">
            <Settings2 size={18} />
          </button>
          <button title="Pen mode" className={penMode ? "icon-button active" : "icon-button"} onClick={() => { setPenMode((value) => !value); onControlsChange(true); }}>
            <Pen size={18} />
          </button>
          <button title="More" className="icon-button">
            <MoreHorizontal size={18} />
          </button>
        </div>
      </header>

      {penMode && (
        <div className="pen-toolbar">
          <button className={penTool === "pen" ? "active" : ""} onClick={() => setPenTool("pen")}><Pen size={16} /> Pen</button>
          <button className={penTool === "highlighter" ? "active" : ""} onClick={() => setPenTool("highlighter")}><Highlighter size={16} /> Highlighter</button>
          <button onClick={undoStroke}><Eraser size={16} /> Undo</button>
          <button onClick={() => setPenMode(false)}><Check size={16} /> Done</button>
        </div>
      )}

      <article className={assistOpen ? "reader-article assist-open" : "reader-article"} style={articleStyle}>
        {pageCount > 1 && (
          <>
            <button className="page-turn page-turn-prev" title="Previous page" hidden={!controlsVisible} onClick={() => turnPage(-1)} disabled={safePageIndex === 0}>
              <ChevronLeft size={22} />
            </button>
            <button className="page-turn page-turn-next" title="Next page" hidden={!controlsVisible} onClick={() => turnPage(1)} disabled={safePageIndex >= pageCount - 1}>
              <ChevronRight size={22} />
            </button>
            <div className="page-count-indicator" hidden={!controlsVisible}>{safePageIndex + 1} / {pageCount}</div>
          </>
        )}
        {safePageIndex === 0 && (
          <h1 className="reader-title" data-paragraph-id={titleParagraph.id}>
            {renderTokenRuns({
              annotations,
              documentId,
              jump,
              onLookup: openWordLookup,
              paragraph: titleParagraph,
              tokens: titleTokens.length ? titleTokens : [{ surface: documentTitle, start: 0, end: documentTitle.length }],
            })}
          </h1>
        )}
        {visibleParagraphs.map((paragraph) => (
          <div
            key={paragraph.id}
            data-paragraph-id={paragraph.id}
            ref={(element) => (paragraphRefs.current[paragraph.id] = element)}
            className="paragraph-wrap"
            onTouchStart={startAssistanceSwipe}
            onTouchMove={moveAssistanceSwipe}
            onTouchEnd={(event) => endAssistanceSwipe(event, paragraph)}
            onTouchCancel={() => { assistanceTouch.current = null; }}
            onPointerDown={(event) => pointerDown(event, paragraph)}
            onPointerMove={pointerMove}
            onPointerUp={pointerUp}
            onPointerCancel={() => { setDraftStroke([]); setActiveParagraphId(null); }}
          >
            <p className="japanese-paragraph">
              {renderTokenRuns({
                annotations,
                documentId,
                jump,
                onLookup: openWordLookup,
                paragraph,
                tokens: tokens[paragraph.id] ?? [{ surface: paragraph.text, start: 0, end: paragraph.text.length }],
              })}
            </p>
            <div className="assist-peek" hidden={!controlsVisible}>
              <button className="assist-peek-button" title="Show translation" aria-label="Show translation" aria-expanded={translationParagraph === paragraph.id} onClick={() => revealParagraphTranslation(paragraph)}>
                <Languages size={15} />
              </button>
              <button
                className="assist-peek-button romaji-peek-button"
                title="Show romaji"
                aria-label="Show romaji"
                aria-expanded={romajiParagraph === paragraph.id}
                onClick={() => setRomajiParagraph((active) => (active === paragraph.id ? null : paragraph.id))}
              >
                Rō
              </button>
            </div>
            {translationParagraph === paragraph.id && <div className="paragraph-translation">{paragraph.referenceTranslation}</div>}
            {romajiParagraph === paragraph.id && <div className="paragraph-romaji">{paragraph.referenceRomaji || paragraphRomaji(tokens[paragraph.id] ?? [])}</div>}
            <StrokeLayer
              strokes={penStrokes.filter((stroke) => stroke.paragraphId === paragraph.id)}
              draft={activeParagraphId === paragraph.id ? draftStroke : []}
              draftColor={penTool === "highlighter" ? "rgba(210, 161, 58, 0.35)" : "rgba(44, 38, 30, 0.78)"}
              draftSize={penTool === "highlighter" ? 18 : 3}
            />
          </div>
        ))}
        <footer className="reader-progress" hidden={!controlsVisible}>{pageCount > 1 ? `Page ${safePageIndex + 1} of ${pageCount}` : "Article 1"} · {Math.round(progress * 100)}%</footer>
      </article>

      {lookup && (
        <LookupPopover
          lookup={lookup}
          flashcardSaved={savedFlashcards.some((item) => item.documentId === documentId && item.expression === lookup.expression)}
          onClose={() => setLookup(null)}
          onTranslate={translateLookup}
          onFlashcard={addFlashcard}
          onHighlight={() => toggleAnnotation("highlight")}
          onUnderline={() => toggleAnnotation("underline")}
          onNote={handleNoteToggle}
          onEditParsing={() => {
            onEditParsing(lookup.expression);
            setLookup(null);
          }}
          onEditDefinition={() => {
            onEditDefinition(lookup.expression);
            setLookup(null);
          }}
          annotationState={{
            highlight: Boolean(matchingAnnotation("highlight")),
            underline: Boolean(matchingAnnotation("underline")),
            note: Boolean(matchingAnnotation("note")),
          }}
        />
      )}

      {showNoteComposer && (
        <div className="modal-scrim">
          <form
            className="note-modal"
            onSubmit={async (event) => {
              event.preventDefault();
              await toggleAnnotation("note", noteText);
              setNoteText("");
              setShowNoteComposer(false);
            }}
          >
            <button className="modal-close" type="button" onClick={() => setShowNoteComposer(false)}>
              <X size={18} />
            </button>
            <p className="eyebrow">Margin Note</p>
            <h2>{lookup?.expression}</h2>
            <textarea value={noteText} onChange={(event) => setNoteText(event.target.value)} autoFocus />
            <button className="primary-action" type="submit">
              <Save size={17} />
              Save Note
            </button>
          </form>
        </div>
      )}
    </section>
  );
}

function LookupPopover({
  lookup,
  flashcardSaved,
  onClose,
  onTranslate,
  onFlashcard,
  onHighlight,
  onUnderline,
  onNote,
  onEditParsing,
  onEditDefinition,
  annotationState,
}: {
  lookup: LookupState;
  flashcardSaved: boolean;
  onClose: () => void;
  onTranslate: () => void;
  onFlashcard: () => void;
  onHighlight: () => void;
  onUnderline: () => void;
  onNote: () => void;
  onEditParsing: () => void;
  onEditDefinition: () => void;
  annotationState: {
    highlight: boolean;
    underline: boolean;
    note: boolean;
  };
}) {
  const main = lookup.entries[0];
  const alternateEntries = lookup.entries.slice(1);
  const [clickedAction, setClickedAction] = useState<string | null>(null);
  const confirmAction = async (action: string, handler: () => void | Promise<void>) => {
    setClickedAction(action);
    await handler();
    window.setTimeout(() => {
      setClickedAction((current) => (current === action ? null : current));
    }, 850);
  };
  const actionClass = (action: string, active = false) => [active ? "active" : "", clickedAction === action ? "clicked" : ""].filter(Boolean).join(" ");

  return (
    <div
      className={`lookup-popover ${lookup.placement === "above" ? "open-above" : "open-below"}`}
      style={{ left: lookup.x, top: lookup.y, maxHeight: lookup.maxHeight }}
    >
      <button className="popover-close" aria-label="Close lookup" onClick={onClose}><CircleOff size={16} /></button>
      <h2>{lookup.expression}</h2>
      {main ? (
        <>
          <p className="reading-line">{main.reading}</p>
          <p className="romaji-line">{main.romaji}</p>
          <p className="meaning-line">{main.meanings.join("; ")}</p>
          {alternateEntries.length > 0 && (
            <div className="alternate-entries">
              <span>Also matched</span>
              {alternateEntries.map((entry) => (
                <div className="alternate-entry" key={entry.id}>
                  <strong>{entry.expression}</strong>
                  <small>{[entry.reading, entry.romaji].filter(Boolean).join(" · ")}</small>
                  <p>{entry.meanings.join("; ")}</p>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="meaning-line">No exact local entry yet. Save it as a phrase or request translation.</p>
      )}
      {lookup.translation && <p className="translation-result">{lookup.translation}</p>}
      <div className="popover-actions">
        <button className={actionClass("translate")} onClick={() => confirmAction("translate", onTranslate)}>
          <Languages size={15} />
          {clickedAction === "translate" ? "Translated" : "Translate"}
        </button>
        <button className={actionClass("flashcard", flashcardSaved)} disabled={flashcardSaved} onClick={() => confirmAction("flashcard", onFlashcard)}>
          <ListPlus size={15} />
          {flashcardSaved || clickedAction === "flashcard" ? "Card saved" : "Make card"}
        </button>
        <button className={actionClass("definition")} onClick={() => confirmAction("definition", onEditDefinition)}>
          <Save size={15} />
          Edit definition
        </button>
        <button className={actionClass("parsing")} onClick={() => confirmAction("parsing", onEditParsing)}>
          <Settings2 size={15} />
          Edit parsing
        </button>
        <button className={actionClass("highlight", annotationState.highlight)} onClick={() => confirmAction("highlight", onHighlight)}>
          <Highlighter size={15} />
          {clickedAction === "highlight" ? "Updated" : annotationState.highlight ? "Remove highlight" : "Highlight"}
        </button>
        <button className={actionClass("underline", annotationState.underline)} onClick={() => confirmAction("underline", onUnderline)}>
          <Underline size={15} />
          {clickedAction === "underline" ? "Updated" : annotationState.underline ? "Remove underline" : "Underline"}
        </button>
        <button className={actionClass("note", annotationState.note)} onClick={() => confirmAction("note", onNote)}>
          <MessageSquareText size={15} />
          {clickedAction === "note" ? "Updated" : annotationState.note ? "Remove note" : "Note"}
        </button>
        <button className={actionClass("save-word", flashcardSaved)} disabled={flashcardSaved} onClick={() => confirmAction("save-word", onFlashcard)}>
          <Star size={15} />
          {flashcardSaved || clickedAction === "save-word" ? "Saved" : "Save word"}
        </button>
      </div>
    </div>
  );
}

function getLookupPosition(rect: DOMRect, gap: number) {
  const edgeGap = 12;
  const minComfortableHeight = 360;
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? window.innerWidth;
  const bottom = top + (viewport?.height ?? window.innerHeight) - (width <= 820 ? 100 : 12);
  const halfWidth = Math.min(170, (width - edgeGap * 2) / 2);
  const x = Math.min(Math.max(rect.left + rect.width / 2, left + edgeGap + halfWidth), left + width - edgeGap - halfWidth);
  const aboveSpace = Math.max(0, rect.top - gap - top - edgeGap);
  const belowSpace = Math.max(0, bottom - rect.bottom - gap);
  const openAbove = belowSpace < minComfortableHeight && aboveSpace > belowSpace;
  const maxHeight = Math.max(0, Math.min(openAbove ? aboveSpace : belowSpace, bottom - top - edgeGap));
  return {
    x,
    y: openAbove ? rect.top - gap : rect.bottom + gap,
    maxHeight,
    placement: openAbove ? "above" as const : "below" as const,
  };
}

function StrokeLayer({ strokes, draft, draftColor, draftSize }: { strokes: PenStroke[]; draft: number[][]; draftColor: string; draftSize: number }) {
  const all = draft.length ? [...strokes, { id: "draft", points: draft, color: draftColor, size: draftSize, tool: "pen" as const, documentId: "", chapterId: "", paragraphId: "", createdAt: "" }] : strokes;
  return (
    <svg className="stroke-layer">
      {all.map((stroke) => (
        <path key={stroke.id} d={pointsToPath(getStroke(stroke.points, { size: stroke.size, thinning: 0.45, smoothing: 0.62 }))} fill={stroke.color} />
      ))}
    </svg>
  );
}

function pointsToPath(points: number[][]) {
  if (!points.length) return "";
  const commands = points.reduce(
    (path, point, index, array) => {
      const [x0, y0] = point;
      const [x1, y1] = array[(index + 1) % array.length];
      path.push(`${x0},${y0} ${((x0 + x1) / 2).toFixed(2)},${((y0 + y1) / 2).toFixed(2)}`);
      return path;
    },
    [`M ${points[0][0]},${points[0][1]} Q`],
  );
  return `${commands.join(" ")} Z`;
}

function tokenClass(surface: string, annotations: Annotation[], pulse: boolean) {
  const classes = ["reader-token"];
  if (surface.length > 12) classes.push("long-token");
  if (annotations.some((mark) => mark.kind === "highlight")) classes.push("marked-highlight");
  if (annotations.some((mark) => mark.kind === "underline")) classes.push("marked-underline");
  if (annotations.some((mark) => mark.kind === "note")) classes.push("marked-note");
  if (pulse) classes.push("context-target");
  return classes.join(" ");
}

function renderTokenRuns({
  annotations,
  documentId,
  jump,
  onLookup,
  paragraph,
  tokens,
}: {
  annotations: Annotation[];
  documentId: string;
  jump?: ContextJump;
  onLookup: (event: MouseEvent<HTMLSpanElement>, paragraph: Paragraph, token: Token) => void;
  paragraph: Paragraph;
  tokens: Token[];
}) {
  return readerTokenRuns(tokens).map((run, runIndex) => (
    <span className={run.noBreak ? "reader-run no-break-run" : "reader-run"} key={`${paragraph.id}-run-${runIndex}`}>
      {run.items.map(({ token, prefix, suffix }, tokenIndex) => {
        const tokenAnnotations = annotations.filter(
          (mark) =>
            mark.documentId === documentId &&
            mark.paragraphId === paragraph.id &&
            token.start < mark.characterEnd &&
            token.end > mark.characterStart,
        );
        const pulse =
          jump?.paragraphId === paragraph.id &&
          jump.characterStart !== undefined &&
          token.start < jump.characterEnd! &&
          token.end > jump.characterStart;
        return (
          <span
            key={`${token.surface}-${runIndex}-${tokenIndex}-${token.start}`}
            className={tokenClass(token.surface, tokenAnnotations, pulse)}
            onClick={(event) => onLookup(event, paragraph, token)}
            onContextMenu={(event) => {
              event.preventDefault();
              onLookup(event, paragraph, token);
            }}
          >
            {prefix}{token.surface}{suffix}
          </span>
        );
      })}
    </span>
  ));
}

interface ReaderTokenRun {
  noBreak: boolean;
  items: Array<{ token: Token; prefix: string; suffix: string }>;
}

function readerTokenRuns(tokens: Token[]) {
  let nextPrefix = "";

  return tokens.reduce<ReaderTokenRun[]>((runs, token) => {
    if (isClosingPunctuation(token.surface) && runs.length) {
      const currentRun = runs[runs.length - 1];
      const currentItem = currentRun.items[currentRun.items.length - 1];
      currentItem.suffix += token.surface;
      if (isJapaneseComma(token.surface)) {
        currentRun.noBreak = true;
        nextPrefix = "\u2060";
      }
      return runs;
    }

    if (nextPrefix && runs.length) {
      runs[runs.length - 1].items.push({ token, prefix: nextPrefix, suffix: "" });
      nextPrefix = "";
      return runs;
    }

    runs.push({ noBreak: false, items: [{ token, prefix: "", suffix: "" }] });
    return runs;
  }, []);
}

function isClosingPunctuation(value: string) {
  return /^[、。！？!?）」』）】〕〉》]+$/.test(value);
}

function isJapaneseComma(value: string) {
  return /、$/.test(value);
}

function contextualHint(expression: string) {
  const hints: Record<string, string> = {
    集積地: "a major hub for the semiconductor industry",
    滞りかねない: "could be disrupted, with an undesirable result possible",
    供給が滞りかねない: "the supply could be disrupted",
    工場の稼働停止が長引くと: "if factory shutdowns drag on",
  };
  return hints[expression] ?? "Meaning depends on the surrounding sentence.";
}

function extractSentence(text: string, start: number) {
  const before = text.lastIndexOf("。", start - 1) + 1;
  const afterIndex = text.indexOf("。", start);
  const after = afterIndex >= 0 ? afterIndex + 1 : text.length;
  return text.slice(before, after);
}

function paginateParagraphs(paragraphs: Paragraph[], fontSize: number, lineHeight: number, readingWidth: number) {
  const innerWidth = Math.max(300, readingWidth - 120);
  const charactersPerLine = Math.max(14, Math.floor(innerWidth / fontSize));
  const availableLines = 14;
  const firstPageBudget = Math.max(220, charactersPerLine * availableLines);
  const pageBudget = Math.max(220, charactersPerLine * availableLines);
  const pages: Paragraph[][] = [];
  let current: Paragraph[] = [];
  let remaining = firstPageBudget;

  for (const paragraph of paragraphs) {
    const paragraphCost = Math.ceil(paragraph.text.length * 1.06) + 22;
    const currentBudget = pages.length === 0 ? firstPageBudget : pageBudget;

    if (current.length && paragraphCost > remaining) {
      pages.push(current);
      current = [];
      remaining = pageBudget;
    }

    current.push(paragraph);
    remaining -= Math.min(paragraphCost, currentBudget);
  }

  if (current.length) pages.push(current);
  return pages;
}

function paragraphRomaji(tokens: Token[]) {
  return tokens.reduce((line, token) => {
    const value = token.romaji ?? token.surface;
    if (!value.trim()) return line;
    if (/^[、。！？）」）]$/.test(value)) return `${line}${value}`;
    if (/^[「（]$/.test(value)) return `${line}${line ? " " : ""}${value}`;
    return `${line}${line && !line.endsWith("「") && !line.endsWith("（") ? " " : ""}${value}`;
  }, "");
}
