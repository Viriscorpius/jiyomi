export interface StudyParagraph {
  id: string;
  japanese: string;
  english: string;
  romaji: string;
  chapter: string;
}

export interface StudyCard {
  kind: "word" | "phrase";
  expression: string;
  reading: string;
  romaji: string;
  meaning: string;
  paragraphId: string;
  sentence: string;
  sentenceEnglish: string;
  sentenceRomaji: string;
  note: string;
}

export interface StudyArticle {
  title: string;
  author: string;
  source: string;
  series: string;
  paragraphs: StudyParagraph[];
  flashcards: StudyCard[];
}

export interface StudyPackage {
  format: "jiyomi-study";
  version: 1;
  articles: StudyArticle[];
}

const MAX_RECORDS = 10000;
const MAX_BYTES = 10 * 1024 * 1024;

function object(value: unknown, location: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${location} must be an object.`);
  return value as Record<string, unknown>;
}

function text(row: Record<string, unknown>, key: string, location: string, optional = false): string {
  const value = row[key];
  if (optional && value == null) return "";
  if (typeof value !== "string" || (!optional && !value.trim())) throw new Error(`${location}: “${key}” must contain text.`);
  return value;
}

function list(row: Record<string, unknown>, key: string, location: string): unknown[] {
  const value = row[key];
  if (!Array.isArray(value)) throw new Error(`${location}: “${key}” must be an array.`);
  if (value.length > MAX_RECORDS) throw new Error(`Import up to ${MAX_RECORDS.toLocaleString("en-US")} paragraphs and ${MAX_RECORDS.toLocaleString("en-US")} flashcards per file.`);
  return value;
}

export function parseStudyPackage(json: string): StudyPackage {
  if (new TextEncoder().encode(json).byteLength > MAX_BYTES) throw new Error("Choose a study file smaller than 10 MB.");
  let value: unknown;
  const source = json.replace(/^\uFEFF/, "").trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, "$1");
  try { value = JSON.parse(source); }
  catch { throw new Error("This file is not valid JSON. Ask the AI to repair its JSON using the Jiyomi import prompt."); }
  const root = object(value, "Study file");
  if (root.format !== "jiyomi-study" || root.version !== 1) throw new Error("Choose a Jiyomi study file with format “jiyomi-study” and version 1. Library backups are restored in Settings.");
  const rawArticles = list(root, "articles", "Study file");
  if (!rawArticles.length || rawArticles.length > 100) throw new Error("A study file must contain between 1 and 100 articles.");
  let paragraphCount = 0;
  let cardCount = 0;
  const articles = rawArticles.map((value, index): StudyArticle => {
    const location = `Article ${index + 1}`;
    const article = object(value, location);
    const ids = new Map<string, StudyParagraph>();
    const paragraphs = list(article, "paragraphs", location).map((value, index): StudyParagraph => {
      const at = `${location}, paragraph ${index + 1}`;
      const row = object(value, at);
      const id = text(row, "id", at).trim();
      if (id.length > 100 || ids.has(id)) throw new Error(`${at}: paragraph IDs must be unique and at most 100 characters long.`);
      const paragraph = {
        id, japanese: text(row, "japanese", at), english: text(row, "english", at), romaji: text(row, "romaji", at),
        chapter: text(row, "chapter", at, true).trim() || "Reading",
      };
      ids.set(id, paragraph);
      return paragraph;
    });
    if (!paragraphs.length) throw new Error(`${location} needs at least one paragraph.`);
    const expressions = new Set<string>();
    const flashcards = list(article, "flashcards", location).map((value, index): StudyCard => {
      const at = `${location}, flashcard ${index + 1}`;
      const row = object(value, at);
      if (row.kind !== "word" && row.kind !== "phrase") throw new Error(`${at}: “kind” must be “word” or “phrase”.`);
      const expression = text(row, "expression", at).trim();
      const paragraphId = text(row, "paragraphId", at).trim();
      const paragraph = ids.get(paragraphId);
      if (!paragraph) throw new Error(`${at}: paragraph “${paragraphId}” does not exist in this article.`);
      const sentence = text(row, "sentence", at).trim();
      if (!paragraph.japanese.includes(sentence) || !sentence.includes(expression)) throw new Error(`${at}: “sentence” must be copied exactly from paragraph “${paragraphId}” and contain “${expression}”. Use the expression exactly as it appears in that sentence.`);
      if (expressions.has(expression)) throw new Error(`${at}: “${expression}” already has a card in this article. Combine its meanings into one card.`);
      expressions.add(expression);
      return {
        kind: row.kind, expression, paragraphId, sentence,
        reading: text(row, "reading", at).trim(), romaji: text(row, "romaji", at).trim(), meaning: text(row, "meaning", at).trim(),
        sentenceEnglish: text(row, "sentenceEnglish", at).trim(), sentenceRomaji: text(row, "sentenceRomaji", at).trim(), note: text(row, "note", at, true).trim(),
      };
    });
    paragraphCount += paragraphs.length;
    cardCount += flashcards.length;
    if (paragraphCount > MAX_RECORDS || cardCount > MAX_RECORDS) throw new Error("Import up to 10,000 paragraphs and 10,000 flashcards per file. Split larger files first.");
    return {
      title: text(article, "title", location).trim(), author: text(article, "author", location, true).trim(),
      source: text(article, "source", location, true).trim(), series: text(article, "series", location, true).trim(), paragraphs, flashcards,
    };
  });
  return { format: "jiyomi-study", version: 1, articles };
}

export async function readStudyPackage(file: File): Promise<StudyPackage> {
  if (file.size > MAX_BYTES) throw new Error("Choose a study file smaller than 10 MB.");
  let source: string;
  try { source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
  catch { throw new Error("Save the study file as UTF-8 JSON, then try again."); }
  return parseStudyPackage(source);
}
