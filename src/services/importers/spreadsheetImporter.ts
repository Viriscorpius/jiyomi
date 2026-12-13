import readExcelFile from "read-excel-file/browser";
import Papa from "papaparse";
import { db, uid } from "../../db/database";
import { Chapter, Paragraph, ReadingDocument } from "../../types/domain";

export type ImportField = "japanese" | "translation" | "romaji" | "title" | "author" | "source" | "chapter";
export type ColumnMapping = Record<ImportField, number>;
export interface ImportSheet { name: string; rows: string[][] }
export interface ReadingDraft {
  title: string;
  author: string;
  source: string;
  paragraphs: Array<{ text: string; translation: string; romaji: string; chapter: string }>;
}
export const importFields: Array<{ key: ImportField; label: string }> = [
  { key: "japanese", label: "Japanese text" },
  { key: "translation", label: "Translation" },
  { key: "romaji", label: "Romaji" },
  { key: "title", label: "Reading title" },
  { key: "author", label: "Author" },
  { key: "source", label: "Source" },
  { key: "chapter", label: "Chapter" },
];
const aliases: Record<ImportField, string[]> = {
  japanese: ["japanese", "japanesetext", "text", "sentence", "paragraph", "日本語", "日本語本文", "本文", "文章"],
  translation: ["translation", "english", "englishtranslation", "meaning", "翻訳", "英訳", "英語"],
  romaji: ["romaji", "romanji", "romanization", "ローマ字"],
  title: ["title", "readingtitle", "story", "storytitle", "タイトル", "題名"],
  author: ["author", "著者", "作者"],
  source: ["source", "url", "出典"],
  chapter: ["chapter", "chaptertitle", "章", "章名"],
};

export function guessColumns(headers: string[]): ColumnMapping {
  const normalized = headers.map((header) => header.normalize("NFKC").toLowerCase().replace(/[\s_\-()（）]/g, ""));
  return Object.fromEntries(importFields.map(({ key }) => [key, normalized.findIndex((header) => aliases[key].includes(header))])) as ColumnMapping;
}

export async function readSpreadsheet(file: File): Promise<ImportSheet[]> {
  if (file.size > 10 * 1024 * 1024) throw new Error("Choose a spreadsheet smaller than 10 MB.");
  const extension = file.name.split(".").pop()?.toLowerCase();
  let sheets: ImportSheet[];
  if (extension === "xlsx") {
    try {
      const workbook = await readExcelFile(await file.arrayBuffer(), { worker: false });
      sheets = workbook.map(({ sheet, data }) => ({
        name: sheet,
        rows: data.map((row) => row.map((cell) => cell == null ? "" : cell instanceof Date ? cell.toISOString() : String(cell))),
      }));
    } catch {
      throw new Error("This Excel file could not be read. Save an unencrypted .xlsx copy, or export it as CSV UTF-8.");
    }
  } else if (extension === "csv" || extension === "tsv") {
    let text: string;
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
      text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      throw new Error("This text file is not UTF-8. Export it as CSV UTF-8 from your spreadsheet app, then try again.");
    }
    const result = Papa.parse<string[]>(text, { delimiter: extension === "tsv" ? "\t" : "", skipEmptyLines: false, dynamicTyping: false });
    const error = result.errors.find((error) => error.code !== "UndetectableDelimiter");
    if (error) throw new Error(`The spreadsheet contains invalid CSV: ${error.message}`);
    sheets = [{ name: file.name.replace(/\.[^.]+$/, ""), rows: result.data }];
  } else {
    throw new Error("Choose an .xlsx, .csv, or .tsv file. Save older .xls files as .xlsx first.");
  }
  if (sheets.reduce((count, sheet) => count + sheet.rows.length, 0) > 10000) throw new Error("Import up to 10,000 rows at a time. Split this workbook into smaller files.");
  if (sheets.some((sheet) => sheet.rows.some((row) => row.length > 100))) throw new Error("Import up to 100 columns at a time. Remove unused columns and try again.");
  if (!sheets.some((sheet) => sheet.rows.some((row) => row.some((cell) => cell.trim())))) throw new Error("This spreadsheet is empty.");
  return sheets;
}

export function prepareReadings(sheet: ImportSheet, mapping: ColumnMapping, hasHeaders: boolean, fallbackTitle: string): { readings: ReadingDraft[]; errors: string[] } {
  if (mapping.japanese < 0) return { readings: [], errors: ["Choose the Japanese text column."] };
  const selected = Object.values(mapping).filter((column) => column >= 0);
  if (new Set(selected).size !== selected.length) return { readings: [], errors: ["Choose a different spreadsheet column for each field."] };
  const groups = new Map<string, ReadingDraft>();
  const errors: string[] = [];
  let previousTitle = fallbackTitle.trim() || "Imported Reading";
  for (let index = hasHeaders ? 1 : 0; index < sheet.rows.length; index++) {
    const row = sheet.rows[index];
    if (!row.some((cell) => cell.trim())) continue;
    const value = (field: ImportField) => (row[mapping[field]] ?? "").trim();
    const text = value("japanese");
    if (!text) {
      errors.push(`Row ${index + 1} has no Japanese text. Fill it in or remove that row.`);
      continue;
    }
    const title = value("title") || previousTitle;
    previousTitle = title;
    let draft = groups.get(title);
    if (!draft) {
      draft = { title, author: value("author"), source: value("source"), paragraphs: [] };
      groups.set(title, draft);
    } else {
      for (const field of ["author", "source"] as const) {
        if (value(field) && draft[field] && value(field) !== draft[field]) errors.push(`Row ${index + 1} has a different ${field} for “${title}”. Give different readings different titles.`);
        if (!draft[field]) draft[field] = value(field);
      }
    }
    draft.paragraphs.push({ text, translation: value("translation"), romaji: value("romaji"), chapter: value("chapter") || draft.paragraphs[draft.paragraphs.length - 1]?.chapter || "Reading" });
  }
  if (!groups.size && !errors.length) errors.push("No reading rows were found. Check the header option and selected columns.");
  return { readings: [...groups.values()], errors };
}

export async function saveSpreadsheetReadings(readings: ReadingDraft[]): Promise<void> {
  if (!readings.length) throw new Error("There are no readings to import.");
  const now = new Date().toISOString();
  const documents: ReadingDocument[] = [], chapters: Chapter[] = [], paragraphs: Paragraph[] = [];
  for (const draft of readings) {
    const documentId = uid("doc");
    documents.push({ id: documentId, title: draft.title, author: draft.author || undefined, source: draft.source || undefined, type: "pasted", createdAt: now, updatedAt: now });
    const chapterIds = new Map<string, string>();
    for (const [index, row] of draft.paragraphs.entries()) {
      let chapterId = chapterIds.get(row.chapter);
      if (!chapterId) {
        chapterId = uid("chapter");
        chapterIds.set(row.chapter, chapterId);
        chapters.push({ id: chapterId, documentId, title: row.chapter, order: chapterIds.size });
      }
      paragraphs.push({ id: uid("paragraph"), documentId, chapterId, order: index + 1, text: row.text, referenceTranslation: row.translation || undefined, referenceRomaji: row.romaji || undefined });
    }
  }
  // A failed import must not leave partial readings behind or overwrite a story.
  await db.transaction("rw", db.documents, db.chapters, db.paragraphs, db.decks, async () => {
    await db.documents.bulkAdd(documents);
    await db.chapters.bulkAdd(chapters);
    await db.paragraphs.bulkAdd(paragraphs);
    await db.decks.bulkAdd(documents.map((document) => ({ id: `deck-${document.id}`, documentId: document.id, title: document.title, createdAt: now })));
  });
}
