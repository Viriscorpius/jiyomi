import { LibraryPreferences, ReadingDocument, ReadingPosition, ReadingStatus } from "../../types/domain";

export const documentTypes = ["book", "article", "essay", "pasted"] as const;
export const readingStatuses = ["not-started", "in-progress", "completed"] as const;
export function defaultLibraryPreferences(): LibraryPreferences {
  return { view: "list", sort: "recent", groupBySeries: false, filters: { types: [], status: [], collections: [] }, collections: [] };
}
export function validLibraryPreferences(value: unknown): value is LibraryPreferences {
  if (!value || typeof value !== "object") return false;
  const p = value as LibraryPreferences;
  return ["list", "grid", "collections"].includes(p.view) && ["recent", "title", "author", "added", "progress"].includes(p.sort) && typeof p.groupBySeries === "boolean" &&
    Boolean(p.filters) && Array.isArray(p.filters.types) && p.filters.types.every((type) => documentTypes.includes(type)) &&
    Array.isArray(p.filters.status) && p.filters.status.every((status) => readingStatuses.includes(status)) &&
    Array.isArray(p.filters.collections) && p.filters.collections.every((id) => typeof id === "string") &&
    Array.isArray(p.collections) && p.collections.every((c) => c && typeof c.id === "string" && Boolean(c.id) && typeof c.name === "string" && Boolean(c.name.trim()) && Array.isArray(c.documentIds) && c.documentIds.every((id) => typeof id === "string")) &&
    new Set(p.collections.map((c) => c.id)).size === p.collections.length;
}
export function readingProgress(position?: ReadingPosition) {
  return position && Number.isFinite(position.progress) ? Math.min(1, Math.max(0, position.progress)) : 0;
}
export function readingStatus(progress: number): ReadingStatus { return progress >= 1 ? "completed" : progress > 0 ? "in-progress" : "not-started"; }
const searchKey = (text: string) => text.normalize("NFKC").toLocaleLowerCase().trim();
const timestamp = (text?: string) => { const value = Date.parse(text ?? ""); return Number.isFinite(value) ? value : 0; };
export function selectLibrary(documents: ReadingDocument[], positions: ReadingPosition[], preferences: LibraryPreferences, query: string, collectionId?: string) {
  const byId = new Map(positions.map((position) => [position.documentId, position]));
  const selected = preferences.collections.find((collection) => collection.id === collectionId);
  const queryKey = searchKey(query);
  const { filters } = preferences;
  const result = documents.filter((document) => {
    const collections = preferences.collections.filter((collection) => collection.documentIds.includes(document.id));
    const searchable = [document.title, document.author, document.source, document.series, ...collections.map((collection) => collection.name)].filter(Boolean).join(" ");
    return (!selected || selected.documentIds.includes(document.id)) && (!queryKey || searchKey(searchable).includes(queryKey)) &&
      (!filters.types.length || filters.types.includes(document.type)) &&
      (!filters.status.length || filters.status.includes(readingStatus(readingProgress(byId.get(document.id))))) &&
      (!filters.collections.length || collections.some((collection) => filters.collections.includes(collection.id)));
  });
  const titleOrder = (a: ReadingDocument, b: ReadingDocument) => a.title.localeCompare(b.title, "ja", { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id);
  const recent = (d: ReadingDocument) => Math.max(timestamp(d.updatedAt), timestamp(d.createdAt), timestamp(byId.get(d.id)?.updatedAt));
  return result.sort((a, b) => {
    if (preferences.sort === "title") return titleOrder(a, b);
    if (preferences.sort === "author") {
      const left = (a.author?.trim() || a.source?.trim() || ""), right = (b.author?.trim() || b.source?.trim() || "");
      return (left ? right ? left.localeCompare(right, "ja", { sensitivity: "base" }) : -1 : right ? 1 : 0) || titleOrder(a, b);
    }
    if (preferences.sort === "progress") return readingProgress(byId.get(b.id)) - readingProgress(byId.get(a.id)) || titleOrder(a, b);
    if (preferences.sort === "added") return timestamp(b.createdAt) - timestamp(a.createdAt) || titleOrder(a, b);
    return recent(b) - recent(a) || titleOrder(a, b);
  });
}
export function librarySeries(documents: ReadingDocument[], group: boolean) {
  if (!group) return [{ key: "all", name: "", documents }];
  const groups = new Map<string, { key: string; name: string; documents: ReadingDocument[] }>();
  const ungrouped: ReadingDocument[] = [];
  for (const document of documents) {
    const name = document.series?.trim();
    if (!name) { ungrouped.push(document); continue; }
    const key = searchKey(name);
    if (!groups.has(key)) groups.set(key, { key: `series:${key}`, name, documents: [] });
    groups.get(key)!.documents.push(document);
  }
  return [...groups.values(), ...(ungrouped.length ? [{ key: "ungrouped", name: groups.size ? "Other readings" : "", documents: ungrouped }] : [])];
}
