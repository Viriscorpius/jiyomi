import { ChevronLeft, ChevronRight, Minus, Plus, Sun, User, BookOpen, AlignLeft, AlignJustify } from "lucide-react";
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { uid } from "../../db/database";
import { defaultSettings } from "../../db/sampleData";
import { PageColor, ReaderSettings, ReadingOptions, ReadingThemeValues } from "../../types/domain";
import { LibraryBottomSheet } from "../library/LibraryBottomSheet";
import { installedFont, pageColors, sameTheme, selectionChoices, speechAvailable, themePatch, themeValues } from "./readingPreferences";

const fontSizes = [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 26, 28, 30, 32, 36, 40, 44, 48];
const japaneseFonts = ["Noto Serif JP", "Noto Sans JP", "Yu Mincho", "Yu Gothic", "Hiragino Mincho ProN", "Hiragino Sans", "IPA Mincho", "IPA Gothic"];
const latinFonts = ["Georgia", "Baskerville", "Palatino", "Times New Roman", "Arial", "Noto Serif", "Noto Sans"];
const spacingValues = (min: number, step: number, count: number) => Array.from({ length: count }, (_, i) => Number((min + i * step).toFixed(3)));
const tabs = ["Font", "Layout", "Themes", "More"] as const;
type Tab = typeof tabs[number];
type Subpanel = "Spacing" | "Reading Ruler" | "Reading Progress" | "Selection actions" | "Japanese Study Settings";
type Orientation = ScreenOrientation & { lock?: (value: "portrait" | "landscape") => Promise<void> };

const presets: { name: string; detail: string; values: ReadingThemeValues }[] = [
  { name: "Compact", detail: "Smaller text and tighter spacing", values: preset(18, 1.45, 0.75, "narrow", "white") },
  { name: "Standard", detail: "Balanced size and spacing", values: preset(23, 1.95, 1.5, "standard", "white") },
  { name: "Large", detail: "Larger text with room between lines", values: preset(30, 1.95, 1.75, "standard", "sepia") },
  { name: "Low Vision", detail: "Extra-large text and high contrast", values: preset(44, 1.8, 1.75, "narrow", "black", 0.04) },
  { name: "Japanese Study", detail: "More room for annotations", values: preset(26, 2.3, 2.25, "wide", "mint", 0.04) },
];

function preset(fontSize: number, lineHeight: number, paragraphSpacing: number, margins: ReadingOptions["margins"], pageColor: PageColor, characterSpacing = 0): ReadingThemeValues {
  return { fontSize, lineHeight, paragraphSpacing, appearance: { japaneseFont: "", latinFont: "", wordSpacing: 0, characterSpacing, margins, alignment: "left", pageColor, systemTheme: false } };
}

export function ReadingSettingsSheet({ settings, dark, opener, onClose, onUpdate, orientationLocked, setOrientationLocked, saveError }: {
  settings: ReaderSettings;
  dark: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  onUpdate: (patch: Partial<ReaderSettings>) => void;
  orientationLocked: boolean;
  setOrientationLocked: (locked: boolean) => void;
  saveError: string;
}) {
  const [tab, setTab] = useState<Tab>("Font");
  const [subpanel, setSubpanel] = useState<Subpanel>();
  const [themeEditor, setThemeEditor] = useState<{ id?: string; name: string }>();
  const [orientationError, setOrientationError] = useState("");
  const [japanese, setJapanese] = useState<string[]>([]);
  const [latin, setLatin] = useState<string[]>([]);
  const id = useId();
  const options = settings.reading ?? {};
  const update = (patch: Partial<ReadingOptions>) => onUpdate({ reading: { ...options, ...patch } });
  const themes = settings.customReadingThemes ?? [];
  const current = themeValues(settings);
  const themeList = [...presets.map((theme) => ({ ...theme, id: `preset:${theme.name}`, custom: false })),
    ...themes.map((theme) => ({ ...theme, detail: "", custom: true }))];
  const matchingThemes = themeList.filter((theme) => sameTheme(current, theme.values));
  const activeTheme = matchingThemes.find((theme) => theme.id === options.activeTheme)?.id ?? matchingThemes[0]?.id;
  const canSave = !matchingThemes.length;
  const orientation = screen.orientation as Orientation | undefined;
  const canLock = typeof orientation?.lock === "function";

  useEffect(() => {
    setJapanese(japaneseFonts.filter((font) => installedFont(font, "あ漢永Ａｇ")));
    setLatin(latinFonts.filter((font) => installedFont(font, "AaMgQ1")));
  }, []);

  async function lockOrientation(enabled: boolean) {
    setOrientationError("");
    if (!orientation?.lock) return;
    if (!enabled) { orientation.unlock(); setOrientationLocked(false); return; }
    try {
      await orientation.lock(window.matchMedia("(orientation: portrait)").matches ? "portrait" : "landscape");
      setOrientationLocked(true);
    } catch { setOrientationError("This browser could not lock orientation in the current window."); }
  }

  return <LibraryBottomSheet reader title="Reading settings" dark={dark} returnFocus={opener} onClose={onClose} scrollKey={subpanel ?? tab}
    toolbar={subpanel ? <div className="reading-subheader"><button type="button" aria-label="Back to settings tabs" onClick={() => setSubpanel(undefined)}><ChevronLeft size={23} /></button><h2>{subpanel}</h2></div>
      : <div className="reading-settings-tabs" role="tablist" aria-label="Reading settings tabs">{tabs.map((name, index) => <button type="button" key={name} id={`${id}-${name}`} role="tab" aria-selected={name === tab} aria-controls={`${id}-panel`} tabIndex={name === tab ? 0 : -1} onClick={() => setTab(name)} onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowLeft" ? -1 : 1) + tabs.length) % tabs.length;
        setTab(tabs[next]); document.getElementById(`${id}-${tabs[next]}`)?.focus();
      }}>{name}</button>)}</div>}
    footer={<div className="reading-brightness">{saveError && <p role="alert">{saveError}</p>}<StepSlider label="Application brightness" values={spacingValues(50, 5, 11)} value={Math.round((options.brightness ?? 1) * 100)} onChange={(value) => update({ brightness: value / 100 })} low={<Sun size={17} />} high={<Sun size={25} />} unit="%" /></div>}>
    <div className="reading-settings-content" key={subpanel ?? tab} id={`${id}-panel`} role={subpanel ? undefined : "tabpanel"} aria-labelledby={subpanel ? undefined : `${id}-${tab}`}>
      {subpanel === "Spacing" && <>
        <StepSlider label="Line spacing" values={spacingValues(1.2, .05, 33)} value={settings.lineHeight} onChange={(lineHeight) => onUpdate({ lineHeight })} />
        <StepSlider label="Paragraph spacing" values={spacingValues(.4, .05, 43)} value={settings.paragraphSpacing} onChange={(paragraphSpacing) => onUpdate({ paragraphSpacing })} />
        <StepSlider label="Word spacing" values={spacingValues(0, .025, 13)} value={options.wordSpacing ?? 0} onChange={(wordSpacing) => update({ wordSpacing })} unit=" em" />
        <StepSlider label="Character spacing" values={spacingValues(0, .01, 16)} value={options.characterSpacing ?? 0} onChange={(characterSpacing) => update({ characterSpacing })} unit=" em" />
        <button className="reading-reset" onClick={() => onUpdate({ lineHeight: defaultSettings.lineHeight, paragraphSpacing: defaultSettings.paragraphSpacing, reading: { ...options, wordSpacing: 0, characterSpacing: 0 } })}>Reset to default</button>
      </>}
      {subpanel === "Reading Ruler" && <>
        <ChoiceGroup label="Ruler mode" value={options.ruler ?? "off"} choices={[["off", "Off"], ["single", "Single line"], ["multiple", "Multiple lines"]]} onChange={(ruler) => update({ ruler })} />
        <label className="reading-color-input">Ruler colour<input type="color" value={options.rulerColor ?? "#f0c94d"} onChange={(event) => update({ rulerColor: event.target.value })} /></label>
        <StepSlider label="Ruler opacity" values={spacingValues(10, 5, 9)} value={Math.round((options.rulerOpacity ?? .25) * 100)} unit="%" onChange={(value) => update({ rulerOpacity: value / 100 })} />
        <StepSlider label="Ruler thickness" values={spacingValues(16, 4, 13)} value={options.rulerThickness ?? 32} unit=" px" onChange={(rulerThickness) => update({ rulerThickness })} />
      </>}
      {subpanel === "Reading Progress" && <ChoiceGroup<NonNullable<ReadingOptions["progress"]>> label="Progress display" value={options.progress === "page" && options.continuous !== false ? "location" : options.progress ?? "location"}
        choices={[...(options.continuous === false ? [["page", "Page number"] as ["page", string]] : []), ["location", "Location in document"], ["percentage", "Percentage completed"], ["hidden", "Hide reading progress"]]} onChange={(progress) => update({ progress })} />}
      {subpanel === "Selection actions" && selectionChoices.filter((choice) => choice.id !== "speak" || speechAvailable()).map((choice) => <Toggle key={choice.id} label={choice.label}
        checked={(options.selectionActions ?? selectionChoices.map((item) => item.id)).includes(choice.id)} onChange={(enabled) => {
          const existing = options.selectionActions ?? selectionChoices.map((item) => item.id);
          update({ selectionActions: enabled ? [...existing, choice.id] : existing.filter((item) => item !== choice.id) });
        }} />)}
      {subpanel === "Japanese Study Settings" && <>
        <Toggle label="Show Romaji in lookup" checked={settings.showRomaji} onChange={(showRomaji) => onUpdate({ showRomaji })} />
        <Toggle label="Tap word for definition" detail="Text selection and long press can still open the study tools." checked={options.tapDefinition !== false} onChange={(tapDefinition) => update({ tapDefinition })} />
        <p className="reading-help">Swipe a paragraph right to cycle through Romaji, English and closed.</p>
      </>}
      {!subpanel && tab === "Font" && <>
        <FontStrip label="Japanese font" fonts={japanese} fallback={settings.fontFamily} sample="あ漢" value={options.japaneseFont ?? ""} onChange={(japaneseFont) => update({ japaneseFont })} />
        <FontStrip label="Latin font" fonts={latin} fallback={settings.fontFamily} sample="Aa" value={options.latinFont ?? ""} onChange={(latinFont) => update({ latinFont })} />
        <StepSlider label="Size" values={fontSizes} value={settings.fontSize} onChange={(fontSize) => onUpdate({ fontSize })} low={<span className="reading-small-a">A</span>} high={<span className="reading-large-a">A</span>} unit=" px" />
        <SettingsRow label="Spacing" detail="Adjust text spacing of the page." onClick={() => setSubpanel("Spacing")} />
      </>}
      {!subpanel && tab === "Layout" && <>
        <section className="reading-setting-section"><h3>Page Color</h3><div className="reading-swatches" role="group" aria-label="Page Color">{Object.entries(pageColors).map(([key, color]) => <button type="button" key={key} aria-label={color.label} aria-pressed={!options.systemTheme && options.pageColor === key} onClick={() => update({ pageColor: key as PageColor, systemTheme: false })}><span style={{ background: color.background }} />{color.label}</button>)}</div>
          <label className="reading-system-theme"><input type="checkbox" checked={Boolean(options.systemTheme)} onChange={(event) => update({ systemTheme: event.target.checked })} />Update Page Using System Theme</label>
        </section>
        <Toggle label="Continuous Scrolling" detail="Scroll through the full document or use Previous and Next to turn pages." checked={options.continuous !== false} onChange={(continuous) => update({ continuous })} />
        <ChoiceGroup label="Alignment" value={options.alignment ?? "left"} choices={[["left", "Left aligned", <AlignLeft />], ["justify", "Justified", <AlignJustify />]]} onChange={(alignment) => update({ alignment })} />
        <ChoiceGroup label="Writing Direction" value={options.direction ?? "horizontal"} choices={[["horizontal", "Horizontal", "横書き"], ["vertical", "Vertical", "縦書き"]]} onChange={(direction) => update({ direction })} />
        <ChoiceGroup label="Page Margins" value={options.margins ?? "standard"} choices={[["narrow", "Narrow", <span className="margin-illustration narrow" />], ["standard", "Standard", <span className="margin-illustration" />], ["wide", "Wide", <span className="margin-illustration wide" />]]} onChange={(margins) => update({ margins })} />
        <Toggle label="Orientation Lock" checked={orientationLocked} disabled={!canLock || Boolean(orientationError)} detail={orientationError || (!canLock ? "Orientation lock is unavailable in this browser." : "Lock the reader to its current orientation.")} onChange={(enabled) => void lockOrientation(enabled)} />
      </>}
      {!subpanel && tab === "Themes" && <>
        <div className="reading-theme-row"><span className="reading-theme-icon"><User size={20} /></span><div><strong>Custom</strong><small>Save settings as new theme</small></div><button type="button" disabled={!canSave} onClick={() => setThemeEditor({ name: "" })}>Save</button></div>
        {themeEditor && <form className="reading-theme-editor" onSubmit={(event) => {
          event.preventDefault(); const name = themeEditor.name.trim(); if (!name) return;
          const newId = themeEditor.id ?? uid("reading-theme");
          onUpdate({ customReadingThemes: themeEditor.id ? themes.map((theme) => theme.id === themeEditor.id ? { ...theme, name } : theme) : [...themes, { id: newId, name, values: current }],
            ...(themeEditor.id ? {} : { reading: { ...options, activeTheme: newId } }) });
          setThemeEditor(undefined);
        }}><label>Theme name<input required maxLength={60} value={themeEditor.name} onChange={(event) => setThemeEditor({ ...themeEditor, name: event.target.value })} /></label><button type="submit">Save theme</button><button type="button" onClick={() => setThemeEditor(undefined)}>Cancel</button></form>}
        {themeList.map((theme) => <div key={theme.id} className="reading-theme-row-wrap">
          <button className="reading-theme-row" type="button" aria-pressed={activeTheme === theme.id} onClick={() => {
            const patch = themePatch(settings, theme.values);
            onUpdate({ ...patch, reading: { ...patch.reading, activeTheme: theme.id } });
          }}><span className="reading-theme-icon"><BookOpen size={20} /></span><span><strong>{theme.name}</strong>{theme.detail && <small>{theme.detail}</small>}</span></button>
          {theme.custom && <div className="reading-theme-actions"><button onClick={() => setThemeEditor({ id: theme.id, name: theme.name })}>Rename</button><button disabled={sameTheme(current, theme.values)} onClick={() => onUpdate({ customReadingThemes: themes.map((item) => item.id === theme.id ? { ...item, values: current } : item), reading: { ...options, activeTheme: theme.id } })}>Update</button><button onClick={() => { if (window.confirm(`Delete the theme “${theme.name}”?`)) onUpdate({ customReadingThemes: themes.filter((item) => item.id !== theme.id), reading: { ...options, activeTheme: options.activeTheme === theme.id ? undefined : options.activeTheme } }); }}>Delete</button></div>}
        </div>)}
      </>}
      {!subpanel && tab === "More" && <>
        <Toggle label="Assistive Reader" detail={speechAvailable() ? "Listen using a voice provided by your device or browser." : "Speech is unavailable in this browser."} disabled={!speechAvailable()} checked={Boolean(options.audio)} onChange={(audio) => update({ audio })} />
        <Toggle label="Real-time Text Highlighting" detail="Highlight sentences when the speech engine reports text boundaries." disabled={!speechAvailable() || !options.audio} checked={Boolean(options.audioHighlight)} onChange={(audioHighlight) => update({ audioHighlight })} />
        <SettingsRow label="Reading Ruler" detail={`Set to: ${options.ruler === "single" ? "Single line" : options.ruler === "multiple" ? "Multiple lines" : "Off"}`} onClick={() => setSubpanel("Reading Ruler")} />
        <SettingsRow label="Reading Progress" detail="Choose how to display your progress while reading." onClick={() => setSubpanel("Reading Progress")} />
        <SettingsRow label="Highlight Menu" detail="Choose actions available when you select text." onClick={() => setSubpanel("Selection actions")} />
        <SettingsRow label="Japanese Study Settings" onClick={() => setSubpanel("Japanese Study Settings")} />
      </>}
    </div>
  </LibraryBottomSheet>;
}

function FontStrip({ label, fonts, fallback, sample, value, onChange }: { label: string; fonts: string[]; fallback: string; sample: string; value: string; onChange: (choice: string) => void }) {
  return <section className="reading-font-section"><h3>{label}</h3><div className="reading-font-strip" role="group" aria-label={label}>{["", ...fonts].map((font) => <button type="button" key={font} aria-pressed={value === font} onClick={() => onChange(font)}>
    <span className="reading-font-preview" aria-hidden="true" style={{ fontFamily: font ? `"${font}"` : fallback }}>{sample}</span><span>{font || "Device default"}</span>
  </button>)}</div></section>;
}

function StepSlider({ label, values, value, onChange, unit = "", low = <Minus size={19} />, high = <Plus size={19} /> }: { label: string; values: number[]; value: number; onChange: (value: number) => void; unit?: string; low?: ReactNode; high?: ReactNode }) {
  const id = useId();
  const index = values.reduce((nearest, candidate, i) => Math.abs(candidate - value) < Math.abs(values[nearest] - value) ? i : nearest, 0);
  const adjust = (delta: number) => onChange(values[Math.min(values.length - 1, Math.max(0, index + delta))]);
  return <div className="reading-step"><label htmlFor={id}>{label}<output>{value}{unit}</output></label><div className="reading-step-track">
    <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={value <= values[0]} onClick={() => adjust(values[index] < value ? 0 : -1)}>{low}</button>
    <div className="reading-range"><input id={id} aria-label={label} type="range" min={0} max={values.length - 1} step={1} value={index} aria-valuetext={`${value}${unit}`} style={{ "--range-filled": `${index * 100 / (values.length - 1)}%` } as CSSProperties} onChange={(event) => onChange(values[Number(event.target.value)])} /><div aria-hidden="true" className="reading-ticks">{values.map((step) => <i key={step} />)}</div></div>
    <button type="button" aria-label={`Increase ${label.toLowerCase()}`} disabled={value >= values[values.length - 1]} onClick={() => adjust(values[index] > value ? 0 : 1)}>{high}</button>
  </div></div>;
}

function Toggle({ label, detail, checked, disabled, onChange }: { label: string; detail?: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return <label className="reading-setting-row"><span><strong>{label}</strong>{detail && <small>{detail}</small>}</span><span className="reading-switch"><input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} /><i aria-hidden="true" /></span></label>;
}

function SettingsRow({ label, detail, onClick }: { label: string; detail?: string; onClick: () => void }) {
  return <button type="button" className="reading-setting-row" onClick={onClick}><span><strong>{label}</strong>{detail && <small>{detail}</small>}</span><ChevronRight size={21} /></button>;
}

function ChoiceGroup<T extends string>({ label, value, choices, onChange }: { label: string; value: T; choices: [T, string, ReactNode?][]; onChange: (value: T) => void }) {
  return <section className="reading-setting-section"><h3>{label}</h3><div className="reading-choices" role="group" aria-label={label}>{choices.map(([key, name, icon]) => <button type="button" key={key} aria-pressed={key === value} onClick={() => onChange(key)}>{icon && <span aria-hidden="true">{icon}</span>}{name}</button>)}</div></section>;
}
