import { uid } from "../../db/database";
import { Chapter, Paragraph, ReadingDocument } from "../../types/domain";

export interface ImportResult {
  document: ReadingDocument;
  chapter: Chapter;
  paragraphs: Paragraph[];
}

export interface ImporterProvider {
  import(input: { title: string; author?: string; source?: string; chapter?: string; text: string }): ImportResult;
}

export class PlainTextImporter implements ImporterProvider {
  import(input: { title: string; author?: string; source?: string; chapter?: string; text: string }): ImportResult {
    const now = new Date().toISOString();
    const documentId = uid("doc");
    const chapterId = uid("chapter");
    const document: ReadingDocument = {
      id: documentId,
      title: input.title || "Untitled Reading",
      author: input.author,
      source: input.source,
      type: "pasted",
      createdAt: now,
      updatedAt: now,
    };
    const chapter: Chapter = {
      id: chapterId,
      documentId,
      title: input.chapter || "Reading",
      order: 1,
    };
    const paragraphs = splitReadingText(input.text)
      .map<Paragraph>((text, index) => ({
        id: uid("paragraph"),
        documentId,
        chapterId,
        order: index + 1,
        text,
      }));

    return { document, chapter, paragraphs };
  }
}

export const plainTextImporter = new PlainTextImporter();

export function splitReadingText(text: string) {
  return normalizeReadingText(text)
    .split(/\n\s*\n+/)
    .flatMap((block) => splitLongBlock(joinWrappedLines(block)))
    .map((block) => block.trim())
    .filter(Boolean);
}

export function formatReadingText(text: string) {
  return splitReadingText(text).join("\n\n");
}

function normalizeReadingText(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/([、，])\n\s*\n+(?=\S)/g, "$1\n");
}

export function joinWrappedLines(block: string) {
  return block
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce((joined, line) => {
      if (!joined) return line;
      if (shouldJoinWithoutSpace(joined, line)) return `${joined}${line}`;
      return `${joined} ${line}`;
    }, "");
}

function shouldJoinWithoutSpace(left: string, right: string) {
  return isJapaneseLike(left[left.length - 1] ?? "") || isJapaneseLike(right[0] ?? "");
}

function isJapaneseLike(value: string) {
  return /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/.test(value);
}

function splitLongBlock(block: string) {
  const clean = block.trim();
  if (clean.length <= 220) return [clean];

  const sentences = clean.match(/[^。！？!?]+[。！？!?]+[」』）】〕〉》]*|[^。！？!?]+$/g) ?? [clean];
  const groups: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    const next = `${current}${sentence}`;
    if (current && (next.length > 260 || sentenceCount(current) >= 3)) {
      groups.push(current);
      current = sentence;
    } else {
      current = next;
    }
  }

  if (current) groups.push(current);
  return groups;
}

function sentenceCount(text: string) {
  return (text.match(/[。！？!?]/g) ?? []).length;
}
