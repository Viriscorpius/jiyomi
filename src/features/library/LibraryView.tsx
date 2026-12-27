import { ArrowDownUp, ArrowLeft, BookOpen, Check, CheckCircle2, FileJson, FileSpreadsheet, Folder, FolderPlus, Grid2X2, List, Pencil, Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { db, uid } from "../../db/database";
import { useAsyncValue } from "../../hooks/useLiveQuery";
import { LibraryCollection, LibraryPreferences, ReaderSettings, ReadingDocument } from "../../types/domain";
import { defaultLibraryPreferences, documentTypes, librarySeries, readingProgress, readingStatus, readingStatuses, selectLibrary, validLibraryPreferences } from "./libraryModel";
import { LibraryBottomSheet } from "./LibraryBottomSheet";

interface LibraryViewProps {
  activeDocumentId: string;
  settings: ReaderSettings;
  settingsReady: boolean;
  onChange: () => void;
  onOpen: (documentId: string) => void;
  onAdd: () => void;
  onImport: () => void;
  onStudyImport: () => void;
  onEdit: (documentId: string) => void;
  onDelete: (document: ReadingDocument) => void;
  refreshKey: number;
}
const typeNames = { book: "Books", article: "Articles", essay: "Essays", pasted: "Pasted texts" };
const statusNames = { "not-started": "Not Started", "in-progress": "In Progress", completed: "Completed" };
const toggle = <T,>(items: T[], value: T) => items.includes(value) ? items.filter((item) => item !== value) : [...items, value];

export function LibraryView({ activeDocumentId, settings, settingsReady, onChange, onOpen, onAdd, onImport, onStudyImport, onEdit, onDelete, refreshKey }: LibraryViewProps) {
  const documents = useAsyncValue(() => db.documents.toArray(), [], [refreshKey]);
  const positions = useAsyncValue(() => db.readingPositions.toArray(), [], [refreshKey]);
  const vocabulary = useAsyncValue(() => db.vocabulary.toArray(), [], [refreshKey]);
  const annotations = useAsyncValue(() => db.annotations.toArray(), [], [refreshKey]);
  const [preferences, setPreferences] = useState<LibraryPreferences>(() => validLibraryPreferences(settings.library) ? settings.library : defaultLibraryPreferences());
  const current = useRef(preferences), pending = useRef(0);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<"sort" | "filter" | "collection" | null>(null);
  const sheetOpener = useRef<HTMLElement | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>();
  const [editingCollection, setEditingCollection] = useState<LibraryCollection>();
  const selectedCollection = preferences.collections.find((collection) => collection.id === selectedCollectionId);
  useEffect(() => {
    if (pending.current) return;
    const next = validLibraryPreferences(settings.library) ? settings.library : defaultLibraryPreferences();
    current.current = next; setPreferences(next);
  }, [settings.library]);
  const updatePreferences = async (patch: Partial<LibraryPreferences>) => {
    const next = { ...current.current, ...patch };
    current.current = next; setPreferences(next); setError(""); pending.current++;
    try {
      await db.transaction("rw", db.settings, async () => {
        const stored = await db.settings.get("reader");
        await db.settings.put({ ...(stored ?? settings), library: next });
      });
    } catch { setError("Your Library preferences could not be saved. Please try again."); }
    finally { pending.current--; if (!pending.current) onChange(); }
  };
  const visible = selectLibrary(documents, positions, preferences, query, selectedCollection?.id);
  const filterCount = preferences.filters.types.length + preferences.filters.status.length + preferences.filters.collections.length;
  const clearFilters = () => void updatePreferences({ filters: { types: [], status: [], collections: [] } });
  const openCollectionEditor = (collection?: LibraryCollection, opener?: HTMLElement) => { sheetOpener.current = opener ?? null; setEditingCollection(collection); setSheet("collection"); };
  const saveCollection = (collection: LibraryCollection) => {
    const collections = editingCollection ? preferences.collections.map((item) => item.id === collection.id ? collection : item) : [...preferences.collections, collection];
    void updatePreferences({ collections }); setSheet(null);
  };
  const deleteCollection = () => {
    if (!editingCollection || !window.confirm(`Delete collection "${editingCollection.name}"? Its readings will stay in your Library.`)) return;
    void updatePreferences({ collections: preferences.collections.filter((c) => c.id !== editingCollection.id), filters: { ...preferences.filters, collections: preferences.filters.collections.filter((id) => id !== editingCollection.id) } });
    if (selectedCollectionId === editingCollection.id) setSelectedCollectionId(undefined);
    setSheet(null);
  };
  const progressById = new Map(positions.map((position) => [position.documentId, readingProgress(position)]));
  const showCollections = preferences.view === "collections" && !selectedCollection;
  const collectionTiles = preferences.collections.filter((collection) => {
    if (preferences.filters.collections.length && !preferences.filters.collections.includes(collection.id)) return false;
    const items = visible.filter((document) => collection.documentIds.includes(document.id));
    if ((preferences.filters.types.length || preferences.filters.status.length) && !items.length) return false;
    return !query.trim() || collection.name.normalize("NFKC").toLocaleLowerCase().includes(query.normalize("NFKC").trim().toLocaleLowerCase()) || items.length > 0;
  }).sort((a, b) => {
    if (preferences.sort === "title" || preferences.sort === "author") return a.name.localeCompare(b.name, "ja");
    const rank = (collection: LibraryCollection) => { const index = visible.findIndex((document) => collection.documentIds.includes(document.id)); return index < 0 ? Infinity : index; };
    return rank(a) - rank(b) || a.name.localeCompare(b.name, "ja");
  });
  const renderItems = (items: ReadingDocument[]) => <div className={`book-grid library-${preferences.view === "grid" ? "grid" : "list"}`}>
    {items.map((document) => <LibraryItem key={document.id} document={document} selected={document.id === activeDocumentId} progress={progressById.get(document.id) ?? 0}
      vocabularyCount={vocabulary.filter((item) => item.documentId === document.id).length} annotationCount={annotations.filter((item) => item.documentId === document.id).length}
      onOpen={() => onOpen(document.id)} onEdit={() => onEdit(document.id)} onDelete={() => onDelete(document)} />)}
  </div>;
  return <section className="library-layout" aria-label="Your library">
    <header className="library-header">
      <div className="library-toolbar">
        <button className="library-icon" aria-label={filterCount ? `Filter Library, ${filterCount} active` : "Filter Library"} disabled={!settingsReady} onClick={(event) => { sheetOpener.current = event.currentTarget; setSheet("filter"); }}><SlidersHorizontal size={23} />{filterCount > 0 && <span className="filter-dot" />}</button>
        <button className="library-icon" aria-label="Sort and View" disabled={!settingsReady} onClick={(event) => { sheetOpener.current = event.currentTarget; setSheet("sort"); }}><ArrowDownUp size={24} /></button>
      </div>
      <h1>Library</h1>
      <div className="library-search"><Search size={21} aria-hidden="true" /><input type="search" aria-label="Search Library" placeholder="Search Library" value={query} onChange={(event) => setQuery(event.target.value)} />{query && <button aria-label="Clear search" onClick={() => setQuery("")}><X size={20} /></button>}</div>
    </header>
    <div className="library-content">
      <div className="library-actions"><div className="library-result" aria-live="polite">{showCollections ? `${collectionTiles.length} collections` : `${visible.length} ${visible.length === 1 ? "reading" : "readings"}`}{filterCount > 0 && <button onClick={clearFilters}>Clear filters</button>}</div>
        <div><button className="ghost-button" onClick={onStudyImport}><FileJson size={17} /><span>Import study file</span></button><button className="ghost-button" onClick={onImport}><FileSpreadsheet size={17} /><span>Import spreadsheet</span></button><button className="primary-action" onClick={onAdd}><Plus size={18} />Add Reading</button></div>
      </div>
      {error && <p role="alert">{error}</p>}
      {selectedCollection && <div className="library-collection-heading"><button className="ghost-button" onClick={() => setSelectedCollectionId(undefined)}><ArrowLeft size={18} />Collections</button><h2>{selectedCollection.name}</h2><button className="library-icon" aria-label={`Edit collection ${selectedCollection.name}`} onClick={(event) => openCollectionEditor(selectedCollection, event.currentTarget)}><Pencil size={19} /></button></div>}
      {showCollections ? <>
        <button className="library-new-collection" disabled={!settingsReady} onClick={(event) => openCollectionEditor(undefined, event.currentTarget)}><FolderPlus size={21} />New collection</button>
        <div className="library-collections">{collectionTiles.map((collection) => {
          const count = documents.filter((document) => collection.documentIds.includes(document.id)).length;
          const matching = visible.filter((document) => collection.documentIds.includes(document.id)).length;
          return <article className="collection-tile" key={collection.id}><button className="collection-open" onClick={() => setSelectedCollectionId(collection.id)}><Folder size={47} strokeWidth={1.2} /><h2>{collection.name}</h2><p>{matching !== count ? `${matching} of ${count}` : count} {count === 1 ? "item" : "items"}</p></button><button className="library-icon" aria-label={`Edit collection ${collection.name}`} onClick={(event) => openCollectionEditor(collection, event.currentTarget)}><Pencil size={18} /></button></article>;
        })}</div>
        {!collectionTiles.length && <div className="library-empty-state"><Folder size={32} /><h2>{preferences.collections.length ? "No matching collections" : "A place for your favourites"}</h2><p>{preferences.collections.length ? "Try another search or clear your filters." : "Create a collection to keep related readings together."}</p></div>}
      </> : visible.length ? librarySeries(visible, preferences.groupBySeries).map((group) => <section className="library-series" key={group.key}>{group.name && <h2 className="library-series-title">{group.name}<span>{group.documents.length}</span></h2>}{renderItems(group.documents)}</section>) : <div className="library-empty-state">{documents.length ? <Search size={28} /> : <BookOpen size={32} />}<h2>{documents.length ? "No matching readings" : "No stories yet"}</h2><p>{documents.length ? "Try another search or clear your filters." : "Add a reading or import a spreadsheet to begin."}</p>{documents.length > 0 && <button onClick={() => { setQuery(""); clearFilters(); }}>Clear search and filters</button>}</div>}
    </div>
    {sheet && <LibraryBottomSheet title={sheet === "sort" ? "Sort and View" : sheet === "filter" ? "Filter Library" : editingCollection ? "Edit collection" : "New collection"} dark={settings.theme === "dark"} returnFocus={sheetOpener.current} onClose={() => setSheet(null)}>
      {sheet === "sort" && <>
        <section className="sheet-section"><label className="library-series-switch">Group By Series<input type="checkbox" role="switch" checked={preferences.groupBySeries} onChange={(event) => void updatePreferences({ groupBySeries: event.target.checked })} /><span className="library-switch-track" aria-hidden="true" /></label><p className="sheet-note">Series names can be assigned in Add Reading or Edit.</p></section>
        <fieldset className="sheet-section"><legend>View</legend>{([['grid', 'Grid', Grid2X2], ['list', 'List', List], ['collections', 'Collections', Folder]] as const).map(([value, label, Icon]) => <ChoiceRow key={value} name="library-view" label={label} icon={<Icon size={21} />} checked={preferences.view === value} onChange={() => { setSelectedCollectionId(undefined); void updatePreferences({ view: value }); }} />)}</fieldset>
        <fieldset className="sheet-section"><legend>Sort</legend>{([['recent', 'Recent'], ['title', 'Title'], ['author', 'Author / Source'], ['added', 'Date Added'], ['progress', 'Reading Progress']] as const).map(([value, label]) => <ChoiceRow key={value} name="library-sort" label={label} checked={preferences.sort === value} onChange={() => void updatePreferences({ sort: value })} />)}</fieldset>
      </>}
      {sheet === "filter" && <>
        <section className="sheet-section sheet-filter-all"><button onClick={clearFilters}>All Items{filterCount === 0 && <Check size={21} />}</button><button onClick={clearFilters}>Clear Filters</button><p className="sheet-note">Choose any types and reading states. Selections within a section are combined; different sections narrow the results.</p></section>
        <fieldset className="sheet-section"><legend>Type</legend>{documentTypes.filter((type) => documents.some((document) => document.type === type) || preferences.filters.types.includes(type)).map((type) => <ChoiceRow key={type} multiple label={typeNames[type]} checked={preferences.filters.types.includes(type)} onChange={() => void updatePreferences({ filters: { ...preferences.filters, types: toggle(preferences.filters.types, type) } })} />)}</fieldset>
        <fieldset className="sheet-section"><legend>Reading status</legend>{readingStatuses.map((status) => <ChoiceRow key={status} multiple label={statusNames[status]} checked={preferences.filters.status.includes(status)} onChange={() => void updatePreferences({ filters: { ...preferences.filters, status: toggle(preferences.filters.status, status) } })} />)}</fieldset>
        {preferences.collections.length > 0 && <fieldset className="sheet-section"><legend>Collections</legend>{preferences.collections.map((collection) => <ChoiceRow key={collection.id} multiple label={collection.name} checked={preferences.filters.collections.includes(collection.id)} onChange={() => void updatePreferences({ filters: { ...preferences.filters, collections: toggle(preferences.filters.collections, collection.id) } })} />)}</fieldset>}
      </>}
      {sheet === "collection" && <CollectionEditor key={editingCollection?.id ?? "new"} collection={editingCollection} documents={documents} onSave={saveCollection} onDelete={deleteCollection} />}
    </LibraryBottomSheet>}
  </section>;
}

function ChoiceRow({ label, name, checked, onChange, multiple, icon }: { label: string; name?: string; checked: boolean; onChange: () => void; multiple?: boolean; icon?: ReactNode }) {
  return <label className="library-choice"><input type={multiple ? "checkbox" : "radio"} name={name} checked={checked} onChange={onChange} />{icon}<span>{label}</span><span className="library-choice-mark" aria-hidden="true">{checked && <Check size={22} />}</span></label>;
}
function ReadingProgress({ value }: { value: number }) {
  const percent = Math.round(value * 100);
  return <div className="library-progress" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span className="progress-dots" aria-hidden="true">{Array.from({ length: 10 }, (_, index) => <i key={index} className={index < Math.round(value * 10) ? "complete" : ""} />)}</span><span>{percent}% read</span></div>;
}
function LibraryItem({ document, selected, progress, vocabularyCount, annotationCount, onOpen, onEdit, onDelete }: { document: ReadingDocument; selected: boolean; progress: number; vocabularyCount: number; annotationCount: number; onOpen: () => void; onEdit: () => void; onDelete: () => void }) {
  const status = readingStatus(progress);
  let hash = 0; for (const char of document.title) hash = (hash + char.charCodeAt(0)) % 5;
  return <article className={`book-tile${selected ? " selected" : ""}`}>
    <button className="book-main" onClick={onOpen} aria-current={selected ? "true" : undefined}>
      <div className={`book-cover library-cover-${hash}`} aria-hidden="true"><span>JIYOMI</span><strong>{document.title}</strong><small>{document.type === "pasted" ? "READING" : document.type.toUpperCase()}</small></div>
      <div className="book-meta"><h2>{document.title}</h2><p className="library-author">{document.author?.trim() || document.source?.trim() || "Personal reading"}</p><ReadingProgress value={progress} />{(vocabularyCount > 0 || annotationCount > 0) && <p className="library-study-count">{vocabularyCount} vocabulary · {annotationCount} annotations</p>}</div>
      {status === "completed" ? <CheckCircle2 className="library-status" size={19} aria-label="Completed" /> : status === "in-progress" ? <span className="library-status reading-status" aria-label="In progress" /> : null}
    </button>
    <div className="book-actions"><button className="book-edit" onClick={onEdit}><Pencil size={15} />Edit</button><button className="book-delete" onClick={onDelete} aria-label={`Delete ${document.title}`}><Trash2 size={15} />Delete</button></div>
  </article>;
}
function CollectionEditor({ collection, documents, onSave, onDelete }: { collection?: LibraryCollection; documents: ReadingDocument[]; onSave: (collection: LibraryCollection) => void; onDelete: () => void }) {
  const [name, setName] = useState(collection?.name ?? ""), [ids, setIds] = useState(collection?.documentIds ?? []);
  const submit = (event: FormEvent) => { event.preventDefault(); if (name.trim()) onSave({ id: collection?.id ?? uid("collection"), name: name.trim(), documentIds: ids }); };
  return <form className="collection-editor" onSubmit={submit}><label>Collection name<input value={name} maxLength={100} required onChange={(event) => setName(event.target.value)} /></label><fieldset><legend>Readings</legend>{documents.length ? documents.map((document) => <ChoiceRow key={document.id} label={document.title} multiple checked={ids.includes(document.id)} onChange={() => setIds(toggle(ids, document.id))} />) : <p>Add readings to your Library, then include them here.</p>}</fieldset><div className="collection-editor-actions"><button className="library-save" type="submit" disabled={!name.trim()}>Save collection</button>{collection && <button className="library-delete-collection" type="button" onClick={onDelete}>Delete collection</button>}</div></form>;
}
