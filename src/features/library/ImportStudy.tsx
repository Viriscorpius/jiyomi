import { ArrowLeft, Download, FileJson } from "lucide-react";
import { useRef, useState } from "react";
import { parseStudyPackage, readStudyPackage, StudyPackage } from "../../services/importers/studyPackage";
import { saveStudyPackage } from "../../services/importers/studyPackageImporter";

export function ImportStudy({ onCancel, onImported }: { onCancel: () => void; onImported: (ids: string[]) => void }) {
  const [study, setStudy] = useState<StudyPackage>();
  const [pasted, setPasted] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const paragraphs = study?.articles.reduce((sum, article) => sum + article.paragraphs.length, 0) ?? 0;
  const words = study?.articles.reduce((sum, article) => sum + article.flashcards.filter((card) => card.kind === "word").length, 0) ?? 0;
  const phrases = study?.articles.reduce((sum, article) => sum + article.flashcards.filter((card) => card.kind === "phrase").length, 0) ?? 0;

  async function load(file?: File) {
    if (!file) return;
    const current = ++request.current;
    setBusy(true); setError(""); setStudy(undefined); setPasted(""); setName(file.name);
    try {
      const parsed = await readStudyPackage(file);
      if (current === request.current) setStudy(parsed);
    } catch (error) {
      if (current === request.current) setError(error instanceof Error ? error.message : "This study file could not be read.");
    } finally { if (current === request.current) setBusy(false); }
  }

  function previewPasted() {
    request.current++;
    setStudy(undefined); setError(""); setName("Pasted study file");
    try { setStudy(parseStudyPackage(pasted)); }
    catch (error) { setError(error instanceof Error ? error.message : "This study file could not be read."); }
  }

  async function importStudy() {
    if (!study || busy) return;
    setBusy(true); setError("");
    try { onImported(await saveStudyPackage(study)); }
    catch (error) {
      setError(error instanceof Error ? `Import failed: ${error.message}` : "Import failed. Try again.");
      setBusy(false);
    }
  }

  async function downloadResource(path: string, type: string) {
    try {
      const response = await fetch(`./${path}`);
      if (!response.ok) throw new Error("Download unavailable");
      const url = URL.createObjectURL(new Blob([await response.text()], { type }));
      const link = document.createElement("a");
      link.href = url; link.download = path;
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch { setError("This download could not be saved. Connect to the internet, reopen Jiyomi and try again."); }
  }

  return <section className="form-page study-import">
    <button className="ghost-button" disabled={busy} onClick={onCancel}><ArrowLeft size={18} />Library</button>
    <div className="reading-form">
      <h1>Import study file</h1>
      <p>Bring in Japanese, English, Romaji and flashcards together. Cards can contain vocabulary or phrases, with their source sentences.</p>
      <p>Give the AI prompt below to your preferred AI along with the Japanese article, then choose the file it creates.</p>
      <div className="study-downloads">
        <a href="./jiyomi-ai-import-prompt.txt" download="jiyomi-ai-import-prompt.txt" onClick={(event) => { event.preventDefault(); void downloadResource("jiyomi-ai-import-prompt.txt", "text/plain;charset=utf-8"); }}><Download size={18} />Download AI prompt</a>
        <a href="./jiyomi-study-example.json" download="jiyomi-study-example.json" onClick={(event) => { event.preventDefault(); void downloadResource("jiyomi-study-example.json", "application/json;charset=utf-8"); }}>Download example study file</a>
      </div>
      <label>Study file<input type="file" accept=".json,application/json" disabled={busy} onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => void load(event.target.files?.[0])} /></label>
      <details className="study-paste"><summary>Paste JSON instead</summary>
        <label>Study JSON<textarea value={pasted} disabled={busy} spellCheck={false} placeholder="Paste the complete JSON from your AI here." onChange={(event) => {
          request.current++; setPasted(event.target.value); setStudy(undefined); setError("");
        }} /></label>
        <button className="ghost-button" disabled={busy || !pasted.trim()} onClick={previewPasted}>Preview pasted JSON</button>
      </details>
      {busy && <p role="status">Working with your study file…</p>}
      {error && <p role="alert" className="import-error">{error}</p>}
      {study && <section className="import-preview" aria-label="Study import preview">
        <h2>Preview</h2>
        <p role="status">{study.articles.length} article{study.articles.length === 1 ? "" : "s"} · {paragraphs} paragraph{paragraphs === 1 ? "" : "s"} · {words} vocabulary card{words === 1 ? "" : "s"} · {phrases} phrase card{phrases === 1 ? "" : "s"}</p>
        <p className="small-print">{name}. Review the texts and cards before importing. Matching study articles already imported on this device will open their existing copy.</p>
        {study.articles.slice(0, 3).map((article, articleIndex) => <article key={articleIndex} className="import-preview-reading">
          <h3>{article.title}</h3>
          {article.paragraphs.slice(0, 2).map((paragraph) => <div key={paragraph.id} className="import-preview-paragraph"><p lang="ja">{paragraph.japanese}</p><p>{paragraph.english}</p><p className="small-print">{paragraph.romaji}</p></div>)}
          {article.paragraphs.length > 2 && <p className="small-print">{article.paragraphs.length - 2} more paragraphs</p>}
          <h4>Flashcards</h4>
          {article.flashcards.slice(0, 4).map((card) => <div className="study-card-preview" key={card.expression}><strong lang="ja">{card.expression}</strong><span>{card.kind === "phrase" ? "Phrase" : "Vocabulary"} · {card.reading} · {card.romaji}</span><p>{card.meaning}</p><p lang="ja">{card.sentence}</p><p>{card.sentenceEnglish}</p>{card.note && <p>{card.note}</p>}</div>)}
          {article.flashcards.length > 4 && <p className="small-print">{article.flashcards.length - 4} more cards</p>}
        </article>)}
        {study.articles.length > 3 && <p>{study.articles.length - 3} more articles</p>}
      </section>}
      <p className="small-print">Import the same file on each device, or use a Library backup to transfer your study data and progress. Each device saves its own library.</p>
      <button className="primary-action" disabled={busy || !study} onClick={() => void importStudy()}><FileJson size={18} />Import study file</button>
    </div>
  </section>;
}
