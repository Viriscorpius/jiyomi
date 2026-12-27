import { db } from "./database";
import { validLibraryPreferences } from "../features/library/libraryModel";

export const backupTables = ["documents", "chapters", "paragraphs", "dictionary", "vocabulary", "decks", "reviews", "tokenOverrides", "translations", "annotations", "penStrokes", "readingPositions", "settings"] as const;
type Store = typeof backupTables[number];
type Row = Record<string, unknown>;
export interface LibraryBackup {
  format: "jiyomi-backup";
  version: 1;
  createdAt: string;
  tables: Record<Store, Row[]>;
  deletedDocumentIds: string[];
}
// These legacy keys and the database name intentionally survive the rename.
const deletedKey = "yomi-reader-deleted-document-ids";
const resetKey = "yomi-reader-flashcards-cleared-2026-08-27";
function deletedIds(value: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch { return []; }
}

export async function createLibraryBackup(): Promise<LibraryBackup> {
  const tables = {} as LibraryBackup["tables"];
  await db.transaction("r", db.tables, async () => {
    for (const name of backupTables) tables[name] = await db.table(name).toArray();
  });
  return { format: "jiyomi-backup", version: 1, createdAt: new Date().toISOString(), tables, deletedDocumentIds: deletedIds(localStorage.getItem(deletedKey)) };
}

function record(value: unknown): value is Row { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
const textFields: Record<Store, string[]> = {
  documents: ["title", "type", "createdAt", "updatedAt"], chapters: ["documentId", "title"],
  paragraphs: ["documentId", "chapterId", "text"], dictionary: ["expression", "reading"],
  vocabulary: ["expression", "createdAt", "updatedAt"], decks: ["title", "createdAt"],
  reviews: ["vocabularyId", "rating", "createdAt"], tokenOverrides: ["expression", "mode"],
  translations: ["text", "translation", "provider"], annotations: ["documentId", "paragraphId", "kind", "text"],
  penStrokes: ["documentId", "paragraphId", "color", "tool"], readingPositions: ["paragraphId", "updatedAt"], settings: ["theme", "fontFamily"],
};
const numericFields: Partial<Record<Store, string[]>> = {
  chapters: ["order"], paragraphs: ["order"], vocabulary: ["reviewCount", "correctCount", "incorrectCount"],
  annotations: ["characterStart", "characterEnd"], penStrokes: ["size"], readingPositions: ["progress"],
  settings: ["fontSize", "lineHeight", "readingWidth", "paragraphSpacing", "paperTexture"],
};

export function parseLibraryBackup(json: string): LibraryBackup {
  let input: unknown;
  try { input = JSON.parse(json); } catch { throw new Error("Choose a valid Jiyomi backup JSON file."); }
  if (!record(input) || input.format !== "jiyomi-backup" || input.version !== 1 || typeof input.createdAt !== "string" || !record(input.tables)) throw new Error("This file is not a supported Jiyomi backup.");
  const tables = {} as LibraryBackup["tables"];
  let count = 0;
  for (const name of backupTables) {
    const rows = input.tables[name];
    if (!Array.isArray(rows) || (count += rows.length) > 200000) throw new Error("This backup has missing tables or too many records.");
    const ids = new Set<string>();
    for (const row of rows) {
      const key = name === "readingPositions" ? "documentId" : "id";
      if (!record(row) || typeof row[key] !== "string" || !row[key] || ids.has(row[key] as string)) throw new Error(`Invalid or duplicate record in ${name}.`);
      ids.add(row[key] as string);
      if (textFields[name].some((field) => typeof row[field] !== "string") || numericFields[name]?.some((field) => typeof row[field] !== "number" || !Number.isFinite(row[field]))) throw new Error(`Invalid record values in ${name}.`);
      for (const field of ["referenceTranslation", "referenceRomaji", "note", "reading", "romaji", "sourceSentence", "sourceSentenceTranslation", "sourceSentenceRomaji", "studyNote", "selectedMeaning", "contextualMeaning"]) {
        if (row[field] != null && typeof row[field] !== "string") throw new Error(`Invalid text in ${name}.`);
      }
      for (const field of ["meanings", "dictionaryMeanings", "parts"]) {
        if (row[field] != null && (!Array.isArray(row[field]) || (row[field] as unknown[]).some((value) => typeof value !== "string"))) throw new Error(`Invalid text list in ${name}.`);
      }
      if (name === "dictionary" && !Array.isArray(row.meanings)) throw new Error("Dictionary entries need meanings.");
      if (name === "penStrokes" && (!Array.isArray(row.points) || row.points.some((point) => !Array.isArray(point) || point.length < 2 || point.some((value) => typeof value !== "number" || !Number.isFinite(value))))) throw new Error("Invalid pen stroke points.");
      if (name === "readingPositions" && ((row.progress as number) < 0 || (row.progress as number) > 1)) throw new Error("Invalid reading progress.");
      if (name === "settings" && (row.id !== "reader" || typeof row.showRomaji !== "boolean" || !["white", "old", "textured", "dark", "paper", "sepia"].includes(row.theme as string))) throw new Error("Invalid reading settings.");
      if (name === "settings" && row.library != null && !validLibraryPreferences(row.library)) throw new Error("Invalid library preferences.");
      if (name === "settings") validateReadingPreferences(row);
      if (name === "readingPositions" && row.characterOffset != null && (typeof row.characterOffset !== "number" || !Number.isInteger(row.characterOffset) || row.characterOffset < 0)) throw new Error("Invalid reading location.");
      if (name === "documents" && row.series != null && typeof row.series !== "string") throw new Error("Invalid series name.");
      if (name === "documents" && row.studyImportId != null && (typeof row.studyImportId !== "string" || !/^[a-f0-9]{64}$/.test(row.studyImportId))) throw new Error("Invalid study import reference.");
      if (name === "vocabulary" && row.itemType != null && row.itemType !== "word" && row.itemType !== "phrase") throw new Error("Invalid vocabulary item type.");
    }
    tables[name] = rows;
  }
  if (!Array.isArray(input.deletedDocumentIds) || input.deletedDocumentIds.some((id) => typeof id !== "string")) throw new Error("Invalid backup preferences.");
  return { format: "jiyomi-backup", version: 1, createdAt: input.createdAt, tables, deletedDocumentIds: input.deletedDocumentIds };
}

function validateReadingPreferences(row: Row) {
  const validateOptions = (value: unknown) => {
    if (!record(value)) throw new Error("Invalid reader preferences.");
    const choices: Record<string, string[]> = {
      pageColor: ["white", "sepia", "mint", "black"], alignment: ["left", "justify"], direction: ["horizontal", "vertical"],
      margins: ["narrow", "standard", "wide"], progress: ["page", "location", "percentage", "hidden"], ruler: ["off", "single", "multiple"],
    };
    for (const [key, values] of Object.entries(choices)) if (value[key] != null && !values.includes(value[key] as string)) throw new Error("Invalid reader preferences.");
    const ranges: Record<string, [number, number]> = { brightness: [.5, 1], wordSpacing: [0, .3], characterSpacing: [0, .15], rulerOpacity: [.1, .5], rulerThickness: [16, 64] };
    for (const [key, [min, max]] of Object.entries(ranges)) {
      const n = value[key];
      if (n != null && (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max)) throw new Error("Invalid reader preferences.");
    }
    for (const key of ["systemTheme", "continuous", "audio", "audioHighlight", "tapDefinition"]) if (value[key] != null && typeof value[key] !== "boolean") throw new Error("Invalid reader preference toggle.");
    if (value.activeTheme != null && typeof value.activeTheme !== "string") throw new Error("Invalid active theme.");
    for (const key of ["japaneseFont", "latinFont"]) if (value[key] != null && (typeof value[key] !== "string" || /["\\\r\n]/.test(value[key] as string))) throw new Error("Invalid reader font name.");
    if (value.rulerColor != null && (typeof value.rulerColor !== "string" || !/^#[0-9a-f]{6}$/i.test(value.rulerColor))) throw new Error("Invalid ruler colour.");
    const actions = value.selectionActions;
    if (actions != null && (!Array.isArray(actions) || actions.some((action) => !["highlight", "underline", "note", "copy", "dictionary", "translate", "speak", "vocabulary"].includes(action)))) throw new Error("Invalid selection actions.");
  };
  if (row.reading != null) validateOptions(row.reading);
  if (row.customReadingThemes != null) {
    if (!Array.isArray(row.customReadingThemes)) throw new Error("Invalid custom reading themes.");
    const ids = new Set<string>();
    for (const theme of row.customReadingThemes) {
      if (!record(theme) || typeof theme.id !== "string" || !theme.id || ids.has(theme.id) || typeof theme.name !== "string" || !theme.name.trim() || !record(theme.values)) throw new Error("Invalid custom reading theme.");
      ids.add(theme.id);
      for (const key of ["fontSize", "lineHeight", "paragraphSpacing"]) {
        const value = theme.values[key];
        if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 100) throw new Error("Invalid custom reading theme value.");
      }
      validateOptions(theme.values.appearance);
    }
  }
  if (row.readingBookmarks != null && (!record(row.readingBookmarks) || Object.values(row.readingBookmarks).some((ids) => !Array.isArray(ids) || ids.some((id) => typeof id !== "string")))) throw new Error("Invalid reading bookmarks.");
}

export async function restoreLibraryBackup(backup: LibraryBackup): Promise<void> {
  // Validate again before a transaction, including callers outside the UI.
  const data = parseLibraryBackup(JSON.stringify(backup));
  const previousDeleted = localStorage.getItem(deletedKey), previousReset = localStorage.getItem(resetKey);
  try {
    const existing = deletedIds(previousDeleted);
    localStorage.setItem(deletedKey, JSON.stringify([...new Set([...existing, ...data.deletedDocumentIds])]));
    // Never run the historical one-time flashcard reset over restored study data.
    localStorage.setItem(resetKey, "true");
    await db.transaction("rw", db.tables, async () => {
      for (const name of backupTables) if (data.tables[name].length) await db.table(name).bulkPut(data.tables[name]);
    });
  } catch (error) {
    for (const [key, value] of [[deletedKey, previousDeleted], [resetKey, previousReset]]) {
      try { if (value == null) localStorage.removeItem(key!); else localStorage.setItem(key!, value); } catch { /* Preserve the original error. */ }
    }
    throw error;
  }
}
