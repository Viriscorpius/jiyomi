import { ArrowLeft, Plus, Save } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { db, uid } from "../../db/database";
import { sampleChapter, sampleDocument, sampleParagraphs } from "../../db/sampleData";
import { formatReadingText, plainTextImporter } from "../../services/importers/plainTextImporter";
import { alignParallelText } from "../../services/importers/parallelText";
import { Chapter, Paragraph, ReadingDocument } from "../../types/domain";

interface AssistanceDraft {
  translation: string;
  romaji: string;
}

export function AddReading({
  documentId,
  onAdded,
  onCancel,
}: {
  documentId?: string;
  onAdded: (documentId: string) => void;
  onCancel: () => void;
}) {
  const isEditing = Boolean(documentId);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [source, setSource] = useState("");
  const [series, setSeries] = useState("");
  const [chapter, setChapter] = useState("");
  const [text, setText] = useState("");
  const [translation, setTranslation] = useState("");
  const [romaji, setRomaji] = useState("");
  const [bulkChanged, setBulkChanged] = useState(false);
  const [existingDocument, setExistingDocument] = useState<ReadingDocument | undefined>();
  const [existingChapter, setExistingChapter] = useState<Chapter | undefined>();
  const [existingParagraphs, setExistingParagraphs] = useState<Paragraph[]>([]);
  const [assistanceDrafts, setAssistanceDrafts] = useState<AssistanceDraft[]>([]);

  useEffect(() => {
    if (!documentId) return;

    let alive = true;
    async function load() {
      const [document, chapters, paragraphs] = await Promise.all([
        db.documents.get(documentId!),
        db.chapters.where("documentId").equals(documentId!).sortBy("order"),
        db.paragraphs.where("documentId").equals(documentId!).sortBy("order"),
      ]);

      const fallbackDocument = documentId === sampleDocument.id ? sampleDocument : undefined;
      const fallbackChapter = documentId === sampleDocument.id ? sampleChapter : undefined;
      const fallbackParagraphs =
        documentId === sampleDocument.id
          ? (paragraphs.length ? paragraphs : sampleParagraphs).map((paragraph) => {
              const seeded = sampleParagraphs.find((sample) => sample.id === paragraph.id);
              return {
                ...paragraph,
                referenceTranslation: paragraph.referenceTranslation ?? seeded?.referenceTranslation,
                referenceRomaji: paragraph.referenceRomaji ?? seeded?.referenceRomaji,
              };
            })
          : paragraphs;
      const activeDocument = document ?? fallbackDocument;
      const activeChapter = chapters[0] ?? fallbackChapter;

      if (!alive || !activeDocument) return;
      setExistingDocument(activeDocument);
      setExistingChapter(activeChapter);
      setExistingParagraphs(fallbackParagraphs);
      setTitle(activeDocument.title);
      setAuthor(activeDocument.author ?? "");
      setSource(activeDocument.source ?? "");
      setSeries(activeDocument.series ?? "");
      setChapter(activeChapter?.title ?? "");
      setText(fallbackParagraphs.map((paragraph) => paragraph.text).join("\n\n"));
      setTranslation(fallbackParagraphs.map((paragraph) => paragraph.referenceTranslation ?? "").join("\n\n"));
      setRomaji(fallbackParagraphs.map((paragraph) => paragraph.referenceRomaji ?? "").join("\n\n"));
      setAssistanceDrafts(
        fallbackParagraphs.map((paragraph) => ({
          translation: paragraph.referenceTranslation ?? "",
          romaji: paragraph.referenceRomaji ?? "",
        })),
      );
    }

    load();
    return () => {
      alive = false;
    };
  }, [documentId]);

  const alignment = isEditing && !bulkChanged
    ? { paragraphs: existingParagraphs.map((paragraph) => ({ text: paragraph.text, translation: paragraph.referenceTranslation ?? "", romaji: paragraph.referenceRomaji ?? "" })), errors: [] }
    : alignParallelText(text, translation, romaji);
  const paragraphsFromText = () => alignment.paragraphs.map((paragraph) => paragraph.text);
  const assistanceAt = (index: number) => assistanceDrafts[index] ?? alignment.paragraphs[index];

  const updateText = (value: string) => {
    setText(value);
    setBulkChanged(true);
    setAssistanceDrafts([]);
  };

  const cleanTextFormatting = () => {
    updateText(translation.trim() || romaji.trim() ? paragraphsFromText().join("\n\n") : formatReadingText(text));
  };

  const updateAssistanceDraft = (index: number, patch: Partial<AssistanceDraft>) => {
    setAssistanceDrafts((drafts) =>
      alignment.paragraphs.map((paragraph, draftIndex) => {
        const draft = drafts[draftIndex] ?? paragraph;
        return draftIndex === index ? { ...draft, ...patch } : draft;
      }),
    );
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (alignment.errors.length || !alignment.paragraphs.length) return;

    if (isEditing && documentId) {
      const now = new Date().toISOString();
      const chapterId = existingChapter?.id ?? uid("chapter");
      const nextParagraphTexts = paragraphsFromText();
      const nextParagraphs = nextParagraphTexts.map<Paragraph>((paragraphText, index) => {
        const existing = existingParagraphs[index];
        const assistance = assistanceAt(index);
        return {
          id: existing?.id ?? uid("paragraph"),
          documentId,
          chapterId,
          order: index + 1,
          text: paragraphText,
          referenceTranslation: assistance?.translation.trim() || undefined,
          referenceRomaji: assistance?.romaji.trim() || undefined,
        };
      });
      const deletedParagraphIds = existingParagraphs.slice(nextParagraphs.length).map((paragraph) => paragraph.id);

      await db.transaction("rw", db.documents, db.chapters, db.paragraphs, db.decks, async () => {
        await db.documents.put({
          ...existingDocument,
          id: documentId,
          title: title || "Untitled Reading",
          author,
          source,
          series: series.trim() || undefined,
          type: existingDocument?.type ?? "pasted",
          createdAt: existingDocument?.createdAt ?? now,
          updatedAt: now,
        });
        await db.chapters.put({
          id: chapterId,
          documentId,
          title: chapter || "Reading",
          order: existingChapter?.order ?? 1,
        });
        await db.paragraphs.bulkPut(nextParagraphs);
        if (deletedParagraphIds.length) {
          await db.paragraphs.bulkDelete(deletedParagraphIds);
        }
        const deck = await db.decks.where("documentId").equals(documentId).first();
        await db.decks.put({
          id: deck?.id ?? `deck-${documentId}`,
          title: title || "Untitled Reading",
          documentId,
          createdAt: deck?.createdAt ?? now,
        });
      });
      onAdded(documentId);
      return;
    }

    const result = plainTextImporter.import({ title, author, source, chapter, text });
    result.document.series = series.trim() || undefined;
    result.paragraphs = alignment.paragraphs.map((paragraph, index) => ({
      id: uid("paragraph"),
      documentId: result.document.id,
      chapterId: result.chapter.id,
      order: index + 1,
      text: paragraph.text,
      referenceTranslation: assistanceAt(index)?.translation.trim() || undefined,
      referenceRomaji: assistanceAt(index)?.romaji.trim() || undefined,
    }));
    await db.transaction("rw", db.documents, db.chapters, db.paragraphs, db.decks, async () => {
      await db.documents.put(result.document);
      await db.chapters.put(result.chapter);
      await db.paragraphs.bulkPut(result.paragraphs);
      await db.decks.put({
        id: `deck-${result.document.id}`,
        title: result.document.title,
        documentId: result.document.id,
        createdAt: new Date().toISOString(),
      });
    });
    onAdded(result.document.id);
  };

  return (
    <section className="form-page">
      <button className="ghost-button" onClick={onCancel}>
        <ArrowLeft size={18} />
        Library
      </button>
      <form className="reading-form" onSubmit={submit}>
        <p className="eyebrow">{isEditing ? "Edit Reading" : "Add Reading"}</p>
        <h1>{isEditing ? "Revise this reading" : "Paste a complete reading"}</h1>
        <div className="form-grid">
          <label>
            Title
            <input value={title} onChange={(event) => setTitle(event.target.value)} required />
          </label>
          <label>
            Author
            <input value={author} onChange={(event) => setAuthor(event.target.value)} />
          </label>
          <label>
            Source
            <input value={source} onChange={(event) => setSource(event.target.value)} />
          </label>
          <label>
            Chapter
            <input value={chapter} onChange={(event) => setChapter(event.target.value)} />
          </label>
          <label>
            Series (optional)
            <input value={series} onChange={(event) => setSeries(event.target.value)} />
          </label>
        </div>
        <label>
          <span className="field-label-row">
            Japanese text
            <button className="inline-tool-button" type="button" onClick={cleanTextFormatting}>
              Clean format
            </button>
          </span>
          <textarea aria-label="Japanese text" value={text} onChange={(event) => updateText(event.target.value)} required />
          <span className="field-hint">Blank lines make paragraph breaks. Clean format removes pasted line wraps and groups long Japanese text into readable paragraphs.</span>
        </label>
        <label>
          English text (optional)
          <textarea aria-label="English text (optional)" className="bulk-reference-textarea" value={translation} onChange={(event) => { setTranslation(event.target.value); setBulkChanged(true); setAssistanceDrafts([]); }} />
        </label>
        <label>
          Romaji text (optional)
          <textarea aria-label="Romaji text (optional)" className="bulk-reference-textarea" value={romaji} onChange={(event) => { setRomaji(event.target.value); setBulkChanged(true); setAssistanceDrafts([]); }} />
        </label>
        <p className="field-hint">Paste each complete version above. Matching blank-line paragraph breaks are paired in order. Continuous English and Romaji can be split to follow the Japanese when sentence counts match. Check the preview before saving; sentence alignment may need adjustments. Changing bulk text rebuilds the preview and replaces paragraph corrections.</p>
        {alignment.errors.map((error) => <p className="alignment-error" role="alert" key={error}>{error}</p>)}
        {!alignment.errors.length && alignment.paragraphs.length > 0 && (
          <section className="assistance-editor" aria-label="Reference assistance">
            <div>
              <p className="eyebrow">Reference Assistance</p>
              <h2>Preview: {alignment.paragraphs.length} paragraphs</h2>
            </div>
            <details>
              <summary>Review and correct paragraphs</summary>
            {paragraphsFromText().map((paragraphText, index) => (
              <div className="assistance-block" key={`${index}-${paragraphText.slice(0, 12)}`}>
                <p className="assistance-source">{index + 1}. {paragraphText}</p>
                <label>
                  English translation
                  <textarea
                    className="assistance-textarea"
                    aria-label="English translation"
                    value={assistanceAt(index)?.translation ?? ""}
                    onChange={(event) => updateAssistanceDraft(index, { translation: event.target.value })}
                  />
                </label>
                <label>
                  Romaji
                  <textarea
                    className="assistance-textarea"
                    aria-label="Romaji"
                    value={assistanceAt(index)?.romaji ?? ""}
                    onChange={(event) => updateAssistanceDraft(index, { romaji: event.target.value })}
                  />
                </label>
              </div>
            ))}
            </details>
          </section>
        )}
        <button className="primary-action" type="submit" disabled={Boolean(alignment.errors.length) || !alignment.paragraphs.length}>
          {isEditing ? <Save size={18} /> : <Plus size={18} />}
          {isEditing ? "Save Changes" : "Add to Library"}
        </button>
      </form>
    </section>
  );
}
