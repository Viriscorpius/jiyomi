import { ArrowLeft, Download, FileSpreadsheet } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import { ColumnMapping, guessColumns, importFields, ImportSheet, prepareReadings, readSpreadsheet, saveSpreadsheetReadings } from "../../services/importers/spreadsheetImporter";

export function ImportSpreadsheet({ onCancel, onImported }: { onCancel: () => void; onImported: () => void }) {
  const [sheets, setSheets] = useState<ImportSheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [hasHeaders, setHasHeaders] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping>(guessColumns([]));
  const [title, setTitle] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const sheet = sheets[sheetIndex];
  const preview = useMemo(() => sheet ? prepareReadings(sheet, mapping, hasHeaders, title) : null, [sheet, mapping, hasHeaders, title]);
  const paragraphCount = preview?.readings.reduce((count, reading) => count + reading.paragraphs.length, 0) ?? 0;
  const columns = sheet ? Array.from({ length: Math.max(0, ...sheet.rows.map((row) => row.length)) }, (_, index) => ({ index, name: hasHeaders ? sheet.rows[0]?.[index] || `Column ${index + 1}` : `Column ${index + 1}` })) : [];

  const loadFile = async (file?: File) => {
    if (!file) return;
    const current = ++request.current;
    setBusy(true); setError(""); setSheets([]); setFileName(file.name);
    try {
      const result = await readSpreadsheet(file);
      if (current !== request.current) return;
      setSheets(result); setSheetIndex(0); setHasHeaders(true);
      setTitle(file.name.replace(/\.[^.]+$/, ""));
      setMapping(guessColumns(result[0].rows[0] ?? []));
    } catch (error) {
      if (current === request.current) setError(error instanceof Error ? error.message : "This spreadsheet could not be read.");
    } finally { if (current === request.current) setBusy(false); }
  };

  const importReadings = async () => {
    if (busy || !preview || preview.errors.length || !paragraphCount) return;
    setBusy(true); setError("");
    try { await saveSpreadsheetReadings(preview.readings); onImported(); }
    catch (error) { setError(error instanceof Error ? `Import failed: ${error.message}` : "Import failed. No readings were added."); setBusy(false); }
  };

  const downloadTemplate = () => {
    const csv = "\ufeff" + Papa.unparse([
      ["Title", "Japanese", "Translation", "Romaji", "Author", "Source", "Chapter"],
      ["My first reading", "今日は本を読みます。", "Today I will read a book.", "Kyou wa hon o yomimasu.", "", "", "Reading"],
      ["My first reading", "日本語を勉強しています。", "I am studying Japanese.", "Nihongo o benkyou shite imasu.", "", "", "Reading"],
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = "yomi-reader-template.csv";
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <section className="form-page spreadsheet-import">
      <button className="ghost-button" onClick={onCancel} disabled={busy}><ArrowLeft size={18} /> Library</button>
      <div className="reading-form">
        <div><p className="eyebrow">Add readings</p><h1>Import spreadsheet</h1></div>
        <p className="small-print">Choose an Excel (.xlsx), CSV, or TSV file. Each row becomes one paragraph. Include translation and romaji if you have them. Rows with the same reading title are grouped into one story, in spreadsheet order. Blank titles and chapters continue the previous entry.</p>
        <button className="ghost-button template-download" onClick={downloadTemplate}><Download size={17} /> Download CSV template</button>
        <label>Spreadsheet file
          <input type="file" accept=".xlsx,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/tab-separated-values" disabled={busy} onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => { void loadFile(event.target.files?.[0]); }} />
        </label>
        {busy && <p role="status">{sheets.length ? "Importing readings…" : "Reading spreadsheet…"}</p>}
        {error && <p className="import-error" role="alert">{error}</p>}
        {sheet && <>
          <p className="small-print">{fileName} · Imported files stay on this device. This adds new readings and keeps your existing library.</p>
          <div className="form-grid">
            <label>Worksheet
              <select aria-label="Worksheet" value={sheetIndex} disabled={busy} onChange={(event) => {
                const index = Number(event.target.value);
                setSheetIndex(index); setMapping(guessColumns(hasHeaders ? sheets[index].rows[0] ?? [] : [])); setError("");
              }}>{sheets.map((sheet, index) => <option key={index} value={index}>{sheet.name}</option>)}</select>
            </label>
            <label>Default reading title
              <input value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
            </label>
          </div>
          <label className="import-checkbox"><input type="checkbox" checked={hasHeaders} disabled={busy} onChange={(event) => { setHasHeaders(event.target.checked); setMapping(guessColumns(event.target.checked ? sheet.rows[0] ?? [] : [])); }} /> First row contains column headings</label>
          <div className="form-grid">{importFields.map(({ key, label }) => <label key={key}>{label}{key === "japanese" ? " (required)" : " (optional)"}
            <select aria-label={`${label}${key === "japanese" ? " (required)" : " (optional)"}`} value={mapping[key]} disabled={busy} onChange={(event) => setMapping({ ...mapping, [key]: Number(event.target.value) })}>
              <option value={-1}>{key === "japanese" ? "Choose a column" : "Not included"}</option>
              {columns.map((column) => <option key={column.index} value={column.index}>{column.index + 1}: {column.name}</option>)}
            </select>
          </label>)}</div>
          {preview && <section className="import-preview" aria-label="Import preview">
            <h2>Preview</h2>
            <p role="status">{preview.readings.length} reading{preview.readings.length === 1 ? "" : "s"} · {paragraphCount} paragraph{paragraphCount === 1 ? "" : "s"}</p>
            {preview.errors.length > 0 && <div className="import-error" role="alert"><p>Check these items before importing:</p><ul>{preview.errors.slice(0, 8).map((error, index) => <li key={index}>{error}</li>)}</ul>{preview.errors.length > 8 && <p>And {preview.errors.length - 8} more rows to correct.</p>}</div>}
            {preview.readings.slice(0, 3).map((reading, index) => <article className="import-preview-reading" key={index}>
              <h3>{reading.title}</h3>
              {reading.paragraphs.slice(0, 3).map((paragraph, index) => <div className="import-preview-paragraph" key={index}>
                <p lang="ja">{paragraph.text}</p>
                {paragraph.translation && <p className="small-print">{paragraph.translation}</p>}
                {paragraph.romaji && <p className="small-print">{paragraph.romaji}</p>}
              </div>)}
              {reading.paragraphs.length > 3 && <p className="small-print">+ {reading.paragraphs.length - 3} more paragraphs</p>}
            </article>)}
            {preview.readings.length > 3 && <p className="small-print">+ {preview.readings.length - 3} more readings</p>}
          </section>}
          <button className="primary-action" onClick={() => void importReadings()} disabled={busy || !paragraphCount || Boolean(preview?.errors.length)}><FileSpreadsheet size={18} /> Import {preview?.readings.length ?? 0} reading{preview?.readings.length === 1 ? "" : "s"}</button>
        </>}
      </div>
    </section>
  );
}
