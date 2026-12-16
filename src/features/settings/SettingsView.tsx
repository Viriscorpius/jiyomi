import { Moon, SunMedium } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { db } from "../../db/database";
import { bundledLookup, normalizeJapaneseLookup } from "../../services/dictionary/bundledLexicon";
import { DictionaryEntry, ReaderSettings, ReadingDocument, ThemeName, TokenOverride } from "../../types/domain";
import { AppInstallation } from "./AppInstallation";
import { LibraryBackup } from "./LibraryBackup";

type SettingsPanel = "appearance" | "parsing" | "definitions";
const paperThemes: Array<{ id: ThemeName; label: string; detail: string }> = [
  { id: "white", label: "White paper", detail: "clean bright page" },
  { id: "old", label: "Old paper", detail: "warm aged book page" },
  { id: "textured", label: "Textured paper", detail: "visible fibers and grain" },
  { id: "dark", label: "Dark", detail: "low-light reading" },
];

export function SettingsView({
  settings,
  documentId,
  onChange,
  parsingDraft,
  definitionDraft,
}: {
  settings: ReaderSettings;
  documentId: string;
  onChange: () => void;
  parsingDraft?: string;
  definitionDraft?: string;
}) {
  const [selectedDocumentId, setSelectedDocumentId] = useState(documentId);
  const [documents, setDocuments] = useState<ReadingDocument[]>([]);
  const [tokenOverrides, setTokenOverrides] = useState<TokenOverride[]>([]);
  const [expression, setExpression] = useState("");
  const [mode, setMode] = useState<"keep" | "split">("keep");
  const [parts, setParts] = useState("");
  const [reading, setReading] = useState("");
  const [romaji, setRomaji] = useState("");
  const [dictionaryEntries, setDictionaryEntries] = useState<DictionaryEntry[]>([]);
  const [definitionExpression, setDefinitionExpression] = useState("");
  const [definitionReading, setDefinitionReading] = useState("");
  const [definitionRomaji, setDefinitionRomaji] = useState("");
  const [definitionPartOfSpeech, setDefinitionPartOfSpeech] = useState("");
  const [definitionMeanings, setDefinitionMeanings] = useState("");
  const [activePanel, setActivePanel] = useState<SettingsPanel>(parsingDraft ? "parsing" : definitionDraft ? "definitions" : "appearance");
  const [definitionSearch, setDefinitionSearch] = useState("");

  useEffect(() => {
    db.documents.orderBy("updatedAt").reverse().toArray().then(setDocuments);
  }, []);

  useEffect(() => {
    setSelectedDocumentId(documentId);
  }, [documentId]);

  useEffect(() => {
    void refreshScopedData(false);
  }, [selectedDocumentId]);

  useEffect(() => {
    if (!parsingDraft) return;
    setExpression(parsingDraft);
    setActivePanel("parsing");
  }, [parsingDraft]);

  useEffect(() => {
    if (!definitionDraft) return;
    setActivePanel("definitions");
    void loadDefinitionDraft(definitionDraft);
  }, [definitionDraft, selectedDocumentId]);

  const update = async (patch: Partial<ReaderSettings>) => {
    await db.transaction("rw", db.settings, async () => {
      const latest = await db.settings.get("reader") ?? settings;
      const reading = patch.theme ? { ...latest.reading, pageColor: undefined, systemTheme: false } : latest.reading;
      await db.settings.put({ ...latest, ...patch, ...(reading ? { reading } : {}), id: "reader" });
    });
    onChange();
  };

  const refreshScopedData = async (notify = true) => {
    const [overrides, entries] = await Promise.all([
      db.tokenOverrides.where("documentId").equals(selectedDocumentId).toArray(),
      db.dictionary.where("documentId").equals(selectedDocumentId).toArray(),
    ]);
    setTokenOverrides(overrides.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    setDictionaryEntries(entries.sort((a, b) => a.expression.localeCompare(b.expression)));
    if (notify) onChange();
  };

  const refreshDictionary = async () => {
    await refreshScopedData();
  };

  const loadDefinitionDraft = async (draft: string) => {
    const cleanExpression = normalizeJapaneseLookup(draft);
    if (!cleanExpression) return;
    const savedEntry = await db.dictionary.get(`${selectedDocumentId}:${cleanExpression}`);
    const fallbackEntry = bundledLookup(cleanExpression)[0];
    const entry = savedEntry ?? fallbackEntry;
    setDefinitionExpression(cleanExpression);
    setDefinitionReading(entry?.reading ?? "");
    setDefinitionRomaji(entry?.romaji ?? "");
    setDefinitionPartOfSpeech(entry?.partOfSpeech ?? "");
    setDefinitionMeanings(entry?.meanings.join("\n") ?? "");
  };

  const saveTokenOverride = async (event: FormEvent) => {
    event.preventDefault();
    const cleanExpression = normalizeTokenText(expression);
    if (!cleanExpression) return;

    const splitParts = parts
      .split(/[,\n、，/／]+/)
      .map((part) => normalizeTokenText(part))
      .filter(Boolean);

    if (mode === "split" && splitParts.join("") !== cleanExpression) {
      window.alert("Split parts must join back together exactly. For example: 業界全体 → 業界, 全体");
      return;
    }

    const now = new Date().toISOString();
    const existing = tokenOverrides.find((override) => override.documentId === selectedDocumentId && override.expression === cleanExpression);
    await db.tokenOverrides.put({
      id: existing?.id ?? `${selectedDocumentId}:${cleanExpression}`,
      documentId: selectedDocumentId,
      expression: cleanExpression,
      mode,
      parts: mode === "split" ? splitParts : undefined,
      reading: reading.trim() || undefined,
      romaji: romaji.trim() || undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    setExpression("");
    setParts("");
    setReading("");
    setRomaji("");
    setMode("keep");
    await refreshScopedData();
  };

  const deleteTokenOverride = async (id: string) => {
    await db.tokenOverrides.delete(id);
    await refreshScopedData();
  };

  const saveDictionaryEntry = async (event: FormEvent) => {
    event.preventDefault();
    const cleanExpression = definitionExpression.trim();
    const cleanMeanings = definitionMeanings
      .split(/\n|;/)
      .map((meaning) => meaning.trim())
      .filter(Boolean);
    if (!cleanExpression || cleanMeanings.length === 0) return;

    await db.dictionary.put({
      id: `${selectedDocumentId}:${cleanExpression}`,
      documentId: selectedDocumentId,
      expression: cleanExpression,
      reading: definitionReading.trim(),
      romaji: definitionRomaji.trim(),
      meanings: cleanMeanings,
      partOfSpeech: definitionPartOfSpeech.trim() || undefined,
    });
    await refreshDictionary();
  };

  const deleteDictionaryEntry = async (id: string) => {
    await db.dictionary.delete(id);
    await refreshDictionary();
  };

  const visibleDictionaryEntries = dictionaryEntries.filter((entry) => {
    const query = definitionSearch.trim().toLowerCase();
    if (!query) return true;
    return [
      entry.expression,
      entry.reading,
      entry.romaji,
      entry.partOfSpeech,
      ...entry.meanings,
    ]
      .filter(Boolean)
      .some((value) => value!.toLowerCase().includes(query));
  });

  return (
    <section className="settings-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Settings</h1>
        </div>
      </header>

      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {([
          ["appearance", "Reading"],
          ["parsing", "Parsing"],
          ["definitions", "Definitions"],
        ] as [SettingsPanel, string][]).map(([panel, label]) => (
          <button key={panel} className={activePanel === panel ? "active" : ""} onClick={() => setActivePanel(panel)} type="button">
            {label}
          </button>
        ))}
      </div>

      {activePanel !== "appearance" && (
        <div className="story-scope">
          <label>
            Story
            <select value={selectedDocumentId} onChange={(event) => setSelectedDocumentId(event.target.value)}>
              {documents.map((document) => (
                <option key={document.id} value={document.id}>
                  {document.title}
                </option>
              ))}
            </select>
          </label>
          <p className="small-print">Parsing rules and definitions are saved only for this story.</p>
        </div>
      )}

      {activePanel === "appearance" && (
        <section className="settings-panel">
          <AppInstallation />
          <LibraryBackup onRestored={onChange} />
          <p className="touch-reading-hint small-print">Tap a margin or paragraph gap to show or hide reading controls. Scrolling hides them. Swipe a Japanese paragraph right to cycle through romaji, English, and closed. Left swipes have no reading action. Tap a word for its definition.</p>
          <div className="settings-grid">
            <label>
              Font size
              <input type="range" min="14" max="48" value={settings.fontSize} onChange={(event) => update({ fontSize: Number(event.target.value) })} />
            </label>
            <label>
              Line height
              <input type="range" min="1.2" max="2.8" step="0.05" value={settings.lineHeight} onChange={(event) => update({ lineHeight: Number(event.target.value) })} />
            </label>
            <label>
              Reading width
              <input type="range" min="480" max="920" value={settings.readingWidth} onChange={(event) => update({ readingWidth: Number(event.target.value) })} />
            </label>
            <label>
              Paragraph spacing
              <input type="range" min="0.4" max="2.5" step="0.05" value={settings.paragraphSpacing} onChange={(event) => update({ paragraphSpacing: Number(event.target.value) })} />
            </label>
          </div>

          <div className="theme-switcher">
            {paperThemes.map((theme) => (
              <button
                key={theme.id}
                className={themeIsActive(settings.theme, theme.id) ? "active" : ""}
                onClick={() => update({ theme: theme.id })}
              >
                {theme.id === "dark" ? <Moon size={16} /> : <SunMedium size={16} />}
                <span className={`paper-swatch paper-swatch-${theme.id}`} />
                <span>
                  <strong>{theme.label}</strong>
                  <small>{theme.detail}</small>
                </span>
              </button>
            ))}
          </div>

          <div className="toggle-row">
            <label>
              <input type="checkbox" checked={settings.showRomaji} onChange={(event) => update({ showRomaji: event.target.checked })} />
              Romaji in lookup popups
            </label>
          </div>
        </section>
      )}

      {activePanel === "parsing" && (
        <section className="token-settings">
          <div>
            <p className="eyebrow">Token Parsing</p>
            <h2>Manual word boundaries</h2>
            <p className="small-print">
              In Reader, click or right-click a parsed word, then choose Edit parsing to fill the Japanese expression here. To fix a longer phrase, drag-select the phrase first, then choose Edit parsing. Use Keep together when text is split too small, or Split into parts when a chunk is too long; split parts must join back into the original text exactly.
            </p>
          </div>

          <form className="token-override-form" onSubmit={saveTokenOverride}>
            <label>
              Japanese expression
              <input value={expression} onChange={(event) => setExpression(event.target.value)} />
            </label>
            <label>
              Mode
              <select value={mode} onChange={(event) => setMode(event.target.value as "keep" | "split")}>
                <option value="keep">Keep together</option>
                <option value="split">Split into parts</option>
              </select>
            </label>
            {mode === "split" && (
              <label className="token-wide">
                Split parts, separated by commas
                <input value={parts} onChange={(event) => setParts(event.target.value)} />
              </label>
            )}
            {mode === "keep" && (
              <>
                <label>
                  Reading
                  <input value={reading} onChange={(event) => setReading(event.target.value)} />
                </label>
                <label>
                  Romaji
                  <input value={romaji} onChange={(event) => setRomaji(event.target.value)} />
                </label>
              </>
            )}
            <button className="primary-action" type="submit">Save Boundary</button>
          </form>

          <div className="token-override-list">
            {tokenOverrides.map((override) => (
              <article className="token-override-row" key={override.id}>
                <div>
                  <strong>{override.expression}</strong>
                  <p>{override.mode === "keep" ? "Keep together" : `Split: ${override.parts?.join(" / ")}`}</p>
                </div>
                <button className="danger-button" onClick={() => deleteTokenOverride(override.id)}>Delete</button>
              </article>
            ))}
          </div>
        </section>
      )}

      {activePanel === "definitions" && (
        <section className="definition-page">
          <div className="definition-editor">
            <div>
              <p className="eyebrow">Dictionary</p>
              <h2>Edit definitions</h2>
              <p className="small-print">
                In Reader, click or right-click a word, then choose Edit definition to fill this form. Edit the English meanings one per line. Saving changes the lookup popup and future flashcards for that word.
              </p>
            </div>

            <form className="token-override-form" onSubmit={saveDictionaryEntry}>
              <label>
                Japanese expression
                <input value={definitionExpression} onChange={(event) => setDefinitionExpression(event.target.value)} />
              </label>
              <label>
                Reading
                <input value={definitionReading} onChange={(event) => setDefinitionReading(event.target.value)} />
              </label>
              <label>
                Romaji
                <input value={definitionRomaji} onChange={(event) => setDefinitionRomaji(event.target.value)} />
              </label>
              <label>
                Part of speech
                <input value={definitionPartOfSpeech} onChange={(event) => setDefinitionPartOfSpeech(event.target.value)} />
              </label>
              <label className="token-wide">
                English meanings
                <textarea className="definition-textarea" value={definitionMeanings} onChange={(event) => setDefinitionMeanings(event.target.value)} />
              </label>
              <button className="primary-action" type="submit">Save Definition</button>
            </form>
          </div>

          <div className="definition-list-panel">
            <div className="definition-list-header">
              <div>
                <p className="eyebrow">Word list</p>
                <h2>{visibleDictionaryEntries.length} definitions</h2>
              </div>
              <input value={definitionSearch} onChange={(event) => setDefinitionSearch(event.target.value)} />
            </div>

            <div className="token-override-list definition-list">
              {visibleDictionaryEntries.map((entry) => (
                <article className="token-override-row" key={entry.id}>
                  <div>
                    <strong>{entry.expression}</strong>
                    <p>{entry.meanings.join("; ")}</p>
                  </div>
                  <div className="row-actions">
                    <button className="ghost-button" onClick={() => loadDefinitionDraft(entry.expression)}>Edit</button>
                    <button className="danger-button" onClick={() => deleteDictionaryEntry(entry.id)}>Delete</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}
    </section>
  );
}

function themeIsActive(current: ThemeName, theme: ThemeName) {
  if (theme === "old" && (current === "paper" || current === "sepia")) return true;
  return current === theme;
}

function normalizeTokenText(value: string) {
  return value.replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, "").replace(/\s+/g, "").trim();
}
