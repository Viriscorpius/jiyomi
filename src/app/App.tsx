import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, Highlighter, Library, ListPlus, NotebookPen, PenLine, Settings, Sparkles } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { db, deleteReadingDocument, initializeDatabase, uid } from "../db/database";
import { sampleDocument } from "../db/sampleData";
import { AddReading } from "../features/library/AddReading";
import { ImportSpreadsheet } from "../features/library/ImportSpreadsheet";
import { ImportStudy } from "../features/library/ImportStudy";
import { LibraryView } from "../features/library/LibraryView";
import { ReaderView } from "../features/reader/ReaderView";
import { VocabularyView } from "../features/vocabulary/VocabularyView";
import { FlashcardsView } from "../features/flashcards/FlashcardsView";
import { AnnotationsView } from "../features/annotations/AnnotationsView";
import { SettingsView } from "../features/settings/SettingsView";
import { useAsyncValue } from "../hooks/useLiveQuery";
import { ReaderSettings } from "../types/domain";
import { defaultSettings } from "../db/sampleData";
import { effectivePageColor, pageColors, useSystemDark } from "../features/reader/readingPreferences";

export type Screen = "library" | "add" | "import" | "import-study" | "edit" | "reader" | "vocabulary" | "flashcards" | "annotations" | "settings";

export interface ContextJump {
  documentId: string;
  paragraphId?: string;
  characterStart?: number;
  characterEnd?: number;
}

export function App() {
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<Screen>("library");
  const [readerControlsVisible, setReaderControlsVisible] = useState(false);
  const [activeDocumentId, setActiveDocumentId] = useState(sampleDocument.id);
  const [editingDocumentId, setEditingDocumentId] = useState<string | undefined>();
  const [contextJump, setContextJump] = useState<ContextJump | undefined>();
  const [parsingDraft, setParsingDraft] = useState("");
  const [definitionDraft, setDefinitionDraft] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [readerPreview, setReaderPreview] = useState<Partial<ReaderSettings>>();
  const appRef = useRef<HTMLDivElement>(null);
  const storedSettings = useAsyncValue<ReaderSettings | undefined>(() => db.settings.get("reader"), undefined, [refreshKey, settingsRevision, ready]);
  const reading = screen === "reader";
  const settings = reading && readerPreview ? { ...(storedSettings ?? defaultSettings), ...readerPreview } : storedSettings ?? defaultSettings;
  const systemDark = useSystemDark();
  const pageColor = reading ? effectivePageColor(settings, systemDark) : undefined;
  const visualTheme = pageColor ? pageColor === "black" ? "dark" : "white" : settings.theme === "paper" || settings.theme === "sepia" ? "old" : settings.theme;
  const brightness = settings.reading?.brightness ?? 1;
  const readerStyle = reading ? {
    "--reading-page": pageColor ? pageColors[pageColor].background : undefined,
    "--ink": pageColor ? pageColors[pageColor].ink : undefined,
    "--paper-texture": settings.paperTexture,
    "--reading-canvas": brightness < 1 ? `color-mix(in srgb, var(--reading-page, var(--paper)) ${brightness * 100}%, black)` : undefined,
  } as CSSProperties : undefined;

  useLayoutEffect(() => {
    const dark = visualTheme === "dark";
    const root = document.documentElement;
    root.dataset.shellTheme = dark ? "dark" : "light";
    const surface = reading && appRef.current ? getComputedStyle(appRef.current).backgroundColor : "";
    root.style.backgroundColor = surface;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", surface || (dark ? "#17191c" : "#ffffff"));
  }, [ready, reading, visualTheme, pageColor, brightness]);

  useEffect(() => {
    if (!reading) setReaderPreview(undefined);
  }, [reading]);

  useEffect(() => {
    let settled = false;
    const startupTimer = window.setTimeout(() => {
      if (!settled) setReady(true);
    }, 1400);

    initializeDatabase()
      .then(() => {
        settled = true;
        window.clearTimeout(startupTimer);
        setReady(true);
        invalidate();
      })
      .catch((error: unknown) => {
        settled = true;
        window.clearTimeout(startupTimer);
        setStartupError(error instanceof Error ? error.message : String(error));
      });

    return () => {
      settled = true;
      window.clearTimeout(startupTimer);
    };
  }, []);

  const navigation = useMemo(
    () => [
      { id: "library" as const, label: "Library", icon: Library },
      { id: "reader" as const, label: "Reader", icon: BookOpen },
      { id: "vocabulary" as const, label: "Vocabulary", icon: Sparkles },
      { id: "flashcards" as const, label: "Flashcards", icon: ListPlus },
      { id: "annotations" as const, label: "Annotations", icon: Highlighter },
      { id: "settings" as const, label: "Settings", icon: Settings },
    ],
    [],
  );

  const openReader = (documentId: string, jump?: ContextJump) => {
    setReaderControlsVisible(false);
    setActiveDocumentId(documentId);
    setContextJump(jump);
    setScreen("reader");
  };

  const deleteDocument = async (documentId: string) => {
    await deleteReadingDocument(documentId);
    const remaining = await db.documents.orderBy("updatedAt").reverse().toArray();
    if (activeDocumentId === documentId) {
      setActiveDocumentId(remaining[0]?.id ?? "");
      setContextJump(undefined);
    }
    if (editingDocumentId === documentId) {
      setEditingDocumentId(undefined);
    }
    setScreen("library");
    invalidate();
  };

  const invalidate = () => setRefreshKey((key) => key + 1);

  if (startupError) {
    return (
      <main className="boot-screen">
        <PenLine size={32} />
        <p>Jiyomi could not initialize local storage.</p>
        <small>{startupError}</small>
      </main>
    );
  }

  if (!ready) {
    return (
      <main className="boot-screen">
        <PenLine size={32} />
        <p>Preparing your reading room...</p>
      </main>
    );
  }

  return (
    <div ref={appRef} style={readerStyle} className={`app theme-${visualTheme}${screen === "library" ? " library-mode" : ""}${reading ? ` reading-mode reading-controls-${readerControlsVisible ? "visible" : "hidden"}${pageColor ? " reader-solid-canvas" : ""}` : ""}`}>
      <nav className="shell-nav" aria-label="Primary" hidden={screen === "reader" && !readerControlsVisible}>
        <button className="brand" onClick={() => setScreen("library")}>
          <NotebookPen size={22} />
          <span>Jiyomi</span>
        </button>
        <div className="nav-links">
          {navigation.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={screen === item.id ? "nav-link active" : "nav-link"}
                onClick={() => {
                  if (item.id === "reader" && screen !== "reader") setReaderControlsVisible(false);
                  if (item.id === "settings") {
                    setParsingDraft("");
                    setDefinitionDraft("");
                  }
                  setScreen(item.id);
                }}
                title={item.label}
                aria-label={item.label}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AnimatePresence mode="wait">
        <motion.main
          key={screen}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18 }}
          className="screen"
        >
          {screen === "library" && (
            <LibraryView
              activeDocumentId={activeDocumentId}
              settings={settings}
              settingsReady={Boolean(storedSettings)}
              onChange={invalidate}
              onOpen={(id) => openReader(id)}
              onAdd={() => setScreen("add")}
              onImport={() => setScreen("import")}
              onStudyImport={() => setScreen("import-study")}
              onEdit={(id) => {
                setEditingDocumentId(id);
                setScreen("edit");
              }}
              onDelete={(document) => {
                const confirmed = window.confirm(`Delete "${document.title}"?\n\nThis will also delete its definitions, parsing edits, flashcards, annotations, and reading progress.`);
                if (confirmed) void deleteDocument(document.id);
              }}
              refreshKey={refreshKey}
            />
          )}
          {screen === "import" && <ImportSpreadsheet onCancel={() => setScreen("library")} onImported={() => { invalidate(); setScreen("library"); }} />}
          {screen === "import-study" && <ImportStudy onCancel={() => setScreen("library")} onImported={(ids) => { invalidate(); if (ids[0]) openReader(ids[0]); else setScreen("library"); }} />}
          {screen === "add" && (
            <AddReading
              onAdded={(id) => {
                invalidate();
                openReader(id);
              }}
              onCancel={() => setScreen("library")}
            />
          )}
          {screen === "edit" && editingDocumentId && (
            <AddReading
              documentId={editingDocumentId}
              onAdded={(id) => {
                invalidate();
                openReader(id);
              }}
              onCancel={() => setScreen("library")}
            />
          )}
          {screen === "reader" && (
            <ReaderView
              controlsVisible={readerControlsVisible}
              onControlsChange={setReaderControlsVisible}
              documentId={activeDocumentId}
              refreshKey={refreshKey}
              settings={settings}
              jump={contextJump}
              onBack={() => setScreen("library")}
              onChange={invalidate}
              onSettingsChange={() => setSettingsRevision((value) => value + 1)}
              onSettingsPreview={(patch) => setReaderPreview((current) => ({ ...current, ...patch }))}
              onEditParsing={(expression) => {
                setParsingDraft(expression);
                setDefinitionDraft("");
                setScreen("settings");
              }}
              onEditDefinition={(expression) => {
                setParsingDraft("");
                setDefinitionDraft(expression);
                setScreen("settings");
              }}
            />
          )}
          {screen === "vocabulary" && <VocabularyView documentId={activeDocumentId} refreshKey={refreshKey} onViewContext={openReader} />}
          {screen === "flashcards" && <FlashcardsView documentId={activeDocumentId} refreshKey={refreshKey} onViewContext={openReader} onChange={invalidate} />}
          {screen === "annotations" && <AnnotationsView documentId={activeDocumentId} refreshKey={refreshKey} onViewContext={openReader} onChange={invalidate} />}
          {screen === "settings" && (
            <SettingsView
              settings={settings}
              documentId={activeDocumentId}
              onChange={invalidate}
              parsingDraft={parsingDraft}
              definitionDraft={definitionDraft}
            />
          )}
        </motion.main>
      </AnimatePresence>
    </div>
  );
}

export const makeNote = (text: string) => ({
  id: uid("note"),
  text,
});
