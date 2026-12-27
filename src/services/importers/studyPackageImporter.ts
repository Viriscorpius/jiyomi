import { db, uid } from "../../db/database";
import { Chapter, Deck, Paragraph, ReadingDocument, VocabularyItem } from "../../types/domain";
import { parseStudyPackage, StudyPackage } from "./studyPackage";

export async function saveStudyPackage(input: StudyPackage): Promise<string[]> {
  // Revalidate at the storage boundary so callers cannot bypass the preview checks.
  const study = parseStudyPackage(JSON.stringify(input));
  const now = new Date().toISOString();
  const documents: ReadingDocument[] = [];
  const chapters: Chapter[] = [];
  const paragraphs: Paragraph[] = [];
  const decks: Deck[] = [];
  const vocabulary: VocabularyItem[] = [];

  for (const article of study.articles) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(article)));
    const studyImportId = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const documentId = uid("doc");
    const deckId = `deck-${documentId}`;
    documents.push({ id: documentId, title: article.title, author: article.author || undefined, source: article.source || undefined,
      series: article.series || undefined, studyImportId, type: "article", createdAt: now, updatedAt: now });
    decks.push({ id: deckId, documentId, title: article.title, createdAt: now });
    let lastChapter = "";
    let chapterId = "";
    let chapterOrder = 0;
    const byInputId = new Map<string, Paragraph>();
    for (const [index, row] of article.paragraphs.entries()) {
      if (row.chapter !== lastChapter) {
        chapterId = uid("chapter");
        lastChapter = row.chapter;
        chapters.push({ id: chapterId, documentId, title: row.chapter, order: ++chapterOrder });
      }
      const paragraph: Paragraph = { id: uid("paragraph"), documentId, chapterId, order: index + 1, text: row.japanese,
        referenceTranslation: row.english, referenceRomaji: row.romaji };
      paragraphs.push(paragraph);
      byInputId.set(row.id, paragraph);
    }
    for (const card of article.flashcards) {
      const paragraph = byInputId.get(card.paragraphId)!;
      const start = paragraph.text.indexOf(card.sentence) + card.sentence.indexOf(card.expression);
      vocabulary.push({
        id: `${documentId}:${card.expression}`, expression: card.expression, itemType: card.kind,
        reading: card.reading, romaji: card.romaji, dictionaryMeanings: [card.meaning], selectedMeaning: card.meaning, contextualMeaning: card.meaning,
        sourceSentence: card.sentence, sourceSentenceTranslation: card.sentenceEnglish, sourceSentenceRomaji: card.sentenceRomaji, studyNote: card.note || undefined,
        documentId, chapterId: paragraph.chapterId, paragraphId: paragraph.id, characterStart: start, characterEnd: start + card.expression.length, deckId,
        createdAt: now, updatedAt: now, reviewCount: 0, correctCount: 0, incorrectCount: 0,
      });
    }
  }
  const importedIds: string[] = [];
  await db.transaction("rw", [db.documents, db.chapters, db.paragraphs, db.decks, db.vocabulary], async () => {
    const existing = await db.documents.toArray();
    const imports = new Map(existing.filter((document) => document.studyImportId).map((document) => [document.studyImportId!, document.id]));
    const newIds = new Set<string>();
    for (const document of documents) {
      const alreadyImported = imports.get(document.studyImportId!);
      if (alreadyImported) importedIds.push(alreadyImported);
      else {
        newIds.add(document.id);
        imports.set(document.studyImportId!, document.id);
        importedIds.push(document.id);
      }
    }
    await db.documents.bulkAdd(documents.filter((document) => newIds.has(document.id)));
    await db.chapters.bulkAdd(chapters.filter((chapter) => newIds.has(chapter.documentId)));
    await db.paragraphs.bulkAdd(paragraphs.filter((paragraph) => newIds.has(paragraph.documentId)));
    await db.decks.bulkAdd(decks.filter((deck) => newIds.has(deck.documentId!)));
    await db.vocabulary.bulkAdd(vocabulary.filter((card) => newIds.has(card.documentId!)));
  });
  return [...new Set(importedIds)];
}
