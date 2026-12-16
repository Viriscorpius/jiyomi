export type ThemeName = "white" | "old" | "textured" | "dark" | "paper" | "sepia";
export type AnnotationKind = "highlight" | "underline" | "note";

export interface ReadingDocument {
  id: string;
  title: string;
  author?: string;
  source?: string;
  series?: string;
  type: "article" | "essay" | "book" | "pasted";
  createdAt: string;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  documentId: string;
  title: string;
  order: number;
}

export interface Paragraph {
  id: string;
  documentId: string;
  chapterId: string;
  order: number;
  text: string;
  referenceTranslation?: string;
  referenceRomaji?: string;
}

export interface DictionaryEntry {
  id: string;
  documentId?: string;
  expression: string;
  reading: string;
  romaji: string;
  meanings: string[];
  partOfSpeech?: string;
}

export interface Token {
  surface: string;
  baseForm?: string;
  reading?: string;
  romaji?: string;
  partOfSpeech?: string;
  start: number;
  end: number;
}

export interface TokenOverride {
  id: string;
  documentId?: string;
  expression: string;
  mode: "keep" | "split";
  parts?: string[];
  reading?: string;
  romaji?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VocabularyItem {
  id: string;
  expression: string;
  baseForm?: string;
  reading?: string;
  romaji?: string;
  dictionaryMeanings?: string[];
  selectedMeaning?: string;
  contextualMeaning?: string;
  partOfSpeech?: string;
  sourceSentence?: string;
  documentId?: string;
  chapterId?: string;
  paragraphId?: string;
  characterStart?: number;
  characterEnd?: number;
  deckId?: string;
  createdAt: string;
  updatedAt: string;
  reviewCount: number;
  correctCount: number;
  incorrectCount: number;
  lastReviewed?: string;
  nextReview?: string;
}

export interface Deck {
  id: string;
  title: string;
  documentId?: string;
  createdAt: string;
}

export interface Review {
  id: string;
  vocabularyId: string;
  rating: "again" | "hard" | "good" | "easy";
  createdAt: string;
}

export interface TranslationCache {
  id: string;
  text: string;
  sourceLanguage: "ja";
  targetLanguage: "en";
  translation: string;
  provider: string;
  createdAt: string;
}

export interface Annotation {
  id: string;
  documentId: string;
  chapterId: string;
  paragraphId: string;
  kind: AnnotationKind;
  text: string;
  characterStart: number;
  characterEnd: number;
  color?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PenStroke {
  id: string;
  documentId: string;
  chapterId: string;
  paragraphId: string;
  points: number[][];
  color: string;
  size: number;
  tool: "pen" | "highlighter";
  createdAt: string;
}

export interface ReadingPosition {
  documentId: string;
  paragraphId: string;
  progress: number;
  updatedAt: string;
}

export interface ReaderSettings {
  id: "reader";
  fontSize: number;
  lineHeight: number;
  readingWidth: number;
  paragraphSpacing: number;
  theme: ThemeName;
  paperTexture: number;
  showRomaji: boolean;
  fontFamily: string;
  library?: LibraryPreferences;
}

export interface LibraryCollection { id: string; name: string; documentIds: string[] }
export type LibraryViewMode = "list" | "grid" | "collections";
export type LibrarySort = "recent" | "title" | "author" | "added" | "progress";
export type ReadingStatus = "not-started" | "in-progress" | "completed";
export interface LibraryPreferences {
  view: LibraryViewMode;
  sort: LibrarySort;
  groupBySeries: boolean;
  filters: { types: ReadingDocument["type"][]; status: ReadingStatus[]; collections: string[] };
  collections: LibraryCollection[];
}
