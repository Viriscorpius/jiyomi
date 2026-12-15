import { splitReadingText, joinWrappedLines } from "./plainTextImporter";

export interface AlignedParagraph {
  text: string;
  translation: string;
  romaji: string;
}

const blocks = (text: string) => text.replace(/\r\n?/g, "\n").split(/\n\s*\n+/).map(joinWrappedLines).filter(Boolean);

// Sentence alignment is a convenience for parallel texts, not a translation model.
// Refuse ambiguous counts rather than attaching a reference to the wrong paragraph.
function sentences(text: string, japanese: boolean) {
  const expression = japanese
    ? /[^。！？!?]+[。！？!?]+[」』）】]*|[^。！？!?]+$/g
    : /[^.!?。！？]+[.!?。！？]+["'”’)]*|[^.!?。！？]+$/g;
  return (text.match(expression) ?? []).map((part) => part.trim()).filter(Boolean);
}

export function alignParallelText(text: string, translation: string, romaji: string) {
  const japaneseBlocks = blocks(text);
  const hasReferences = Boolean(translation.trim() || romaji.trim());
  // Keep intentional paragraph boundaries when references are present.
  const japanese = hasReferences && japaneseBlocks.length > 1 ? japaneseBlocks : splitReadingText(text);
  const counts = japanese.map((part) => sentences(part, true).length);
  const errors: string[] = [];
  const align = (value: string, label: string) => {
    if (!value.trim()) return japanese.map(() => "");
    const parts = blocks(value);
    if (parts.length === japanese.length) return parts;
    if (parts.length === 1) {
      const allSentences = sentences(parts[0], false);
      if (allSentences.length === counts.reduce((sum, count) => sum + count, 0)) {
        let offset = 0;
        return counts.map((count) => {
          const paragraph = allSentences.slice(offset, offset + count).join(" ");
          offset += count;
          return paragraph;
        });
      }
    }
    errors.push(`${label} has ${parts.length} paragraph${parts.length === 1 ? "" : "s"}; Japanese has ${japanese.length}. Add matching blank-line breaks in all supplied texts, or use continuous text with matching sentence counts.`);
    return japanese.map(() => "");
  };
  const translations = align(translation, "English");
  const readings = align(romaji, "Romaji");
  return {
    paragraphs: japanese.map<AlignedParagraph>((part, index) => ({ text: part, translation: translations[index], romaji: readings[index] })),
    errors,
  };
}
