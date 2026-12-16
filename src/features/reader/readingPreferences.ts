import { useEffect, useState } from "react";
import { PageColor, Paragraph, ReaderSettings, ReadingThemeValues, SelectionAction } from "../../types/domain";

export const pageColors: Record<PageColor, { label: string; background: string; ink: string }> = {
  white: { label: "White", background: "#ffffff", ink: "#17191c" },
  sepia: { label: "Sepia", background: "#faf0d7", ink: "#382b21" },
  mint: { label: "Mint", background: "#c4e5da", ink: "#162a23" },
  black: { label: "Black", background: "#000000", ink: "#f2f1ed" },
};

export function useSystemDark() {
  const [dark, setDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setDark(query.matches);
    query.addEventListener("change", update);
    update();
    return () => query.removeEventListener("change", update);
  }, []);
  return dark;
}

export function effectivePageColor(settings: ReaderSettings, systemDark: boolean) {
  if (settings.reading?.systemTheme) return systemDark ? "black" : "white";
  return settings.reading?.pageColor;
}

export const selectionChoices: { id: SelectionAction; label: string }[] = [
  { id: "dictionary", label: "Dictionary" }, { id: "translate", label: "Translate" },
  { id: "vocabulary", label: "Add to vocabulary" }, { id: "highlight", label: "Highlight" },
  { id: "underline", label: "Underline" }, { id: "note", label: "Add note" },
  { id: "copy", label: "Copy" }, { id: "speak", label: "Read aloud" },
];

export function themeValues(settings: Pick<ReaderSettings, "fontSize" | "lineHeight" | "paragraphSpacing" | "reading">): ReadingThemeValues {
  const r = settings.reading;
  return {
    fontSize: settings.fontSize, lineHeight: settings.lineHeight, paragraphSpacing: settings.paragraphSpacing,
    appearance: {
      japaneseFont: r?.japaneseFont ?? "", latinFont: r?.latinFont ?? "", wordSpacing: r?.wordSpacing ?? 0,
      characterSpacing: r?.characterSpacing ?? 0, margins: r?.margins ?? "standard", alignment: r?.alignment ?? "left",
      pageColor: r?.pageColor, systemTheme: r?.systemTheme ?? false,
    },
  };
}

export const sameTheme = (a: ReadingThemeValues, b: ReadingThemeValues) =>
  JSON.stringify(themeValues({ ...a, reading: a.appearance })) === JSON.stringify(themeValues({ ...b, reading: b.appearance }));

export function themePatch(settings: ReaderSettings, values: ReadingThemeValues): Partial<ReaderSettings> {
  return { fontSize: values.fontSize, lineHeight: values.lineHeight, paragraphSpacing: values.paragraphSpacing,
    reading: { ...settings.reading, ...values.appearance } };
}

export function speechAvailable() {
  return "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

// Keep the original paragraph-based page grouping. The budget follows the current
// writing axis and available reading area, and each paragraph keeps its original ID.
export function paginateParagraphs(paragraphs: Paragraph[], settings: ReaderSettings, width: number, height: number) {
  const options = settings.reading;
  const vertical = options?.direction === "vertical";
  const margin = options?.margins === "narrow" ? 24 : options?.margins === "wide" ? 80 : 48;
  const contentWidth = Math.max(100, Math.min(width - 20, settings.readingWidth) - margin);
  const contentHeight = Math.max(150, height - 120 - (vertical ? margin : 0));
  const characterWidth = settings.fontSize * (1 + (options?.characterSpacing ?? 0) + (options?.wordSpacing ?? 0) * .2);
  const lineHeight = settings.fontSize * settings.lineHeight;
  const charactersPerLine = Math.max(4, Math.floor((vertical ? contentHeight : contentWidth) / characterWidth));
  const lines = Math.max(2, Math.floor((vertical ? contentWidth : contentHeight) / lineHeight));
  const pageBudget = charactersPerLine * lines;
  const paragraphGap = Math.ceil(charactersPerLine * settings.paragraphSpacing / settings.lineHeight);
  const pages: Paragraph[][] = [];
  let current: Paragraph[] = [];
  let remaining = pageBudget;
  for (const paragraph of paragraphs) {
    const cost = Math.ceil(paragraph.text.length * 1.06) + paragraphGap;
    if (current.length && cost > remaining) {
      pages.push(current);
      current = [];
      remaining = pageBudget;
    }
    current.push(paragraph);
    remaining -= Math.min(cost, pageBudget);
  }
  if (current.length) pages.push(current);
  return pages;
}

export function installedFont(name: string, sample: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 280;
  canvas.height = 56;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  const pixels = (family: string) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = `30px ${family}`;
    ctx.fillText(sample, 0, 38);
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  // Different generic fallbacks distinguish an installed face from a missing family.
  const serif = pixels("serif"), mono = pixels("monospace");
  const withSerif = pixels(`"${name}", serif`), withMono = pixels(`"${name}", monospace`);
  return withSerif.some((byte, index) => byte !== serif[index]) || withMono.some((byte, index) => byte !== mono[index]);
}
