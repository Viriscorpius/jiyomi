# Jiyomi

A local-first Japanese reader for PC, iPhone, Android, and iPad. Readings, dictionary edits, vocabulary, annotations, and progress live in this browser's IndexedDB. Devices do not automatically sync.

## Run on your PC

Install Node.js 22, then run:

```powershell
npm ci
npm run dev
```

Open http://127.0.0.1:5173. Development mode does not register an offline service worker.

## Build and check the PWA

```powershell
npm run build
node --test scripts/pwa.test.mjs
npm run preview
```

Open http://127.0.0.1:4173. In Settings → Reading, wait for “Ready for offline reading on this device.” The production build caches the whole app, bundled dictionary, icons, and paper textures. It needs HTTPS on a hosted website; localhost also supports offline testing.

Run `npm run test:browser` for responsive layout, dictionary popup, offline reading/vocabulary persistence, and update lifecycle checks. These tests use isolated headless Edge on Windows. On other systems, run `npx playwright install chromium` first, or set `PWA_BROWSER_CHANNEL` to an installed supported browser channel. Screenshots go in the ignored `test-results` folder.

For the Safari-engine checks, install WebKit with `npx playwright install webkit`, set the environment variable `PWA_BROWSER_ENGINE` to `webkit`, and run `npm run test:browser` again. Browser-engine checks cover app behavior, but real iOS installation and device-specific gestures still need checking on a device.

`npm run build` also generates standalone `Jiyomi.html` and the compatibility alias `Yomi Reader.html` for existing PC launchers. Those files are separate from the installable website and do not provide PWA caching. `npm run build:web` builds only the website in `dist`.

## App address

Use [Jiyomi](https://viriscorpius.github.io/jiyomi/). The former Yomi Reader Pages site is retired. Remove its old Home Screen icon and install Jiyomi using the address above.

This workspace fetches and pushes only `Viriscorpius/jiyomi`; pushes to its default branch deploy Jiyomi automatically. Pages and the deployment workflow are disabled in the former `yomi-reader` repository, which retains its source history.

Jiyomi retains the IndexedDB database `yomi-reader-v1`, its schema, local-storage keys, and manifest identity `/`. These internal identifiers do not require the old site to remain published. Normal tabs on the same origin share browser storage, so existing readings may still appear. Separately installed iOS web apps and different browsers/devices may use separate storage. Backup and restore remain available if you want to transfer data.

## Back up or transfer your library

1. In your existing app, open **Settings → Reading → Backup and restore → Download backup**. Keep the JSON file in Files or Downloads.
2. To transfer to another installation or device, open the same Settings panel there and choose **Backup file**.
3. Review the counts. Loading the file does not save anything. Download a current backup there too if you want to preserve both versions.
4. Check **Use this backup’s versions of matching items**, then choose **Restore backup**.
5. Verify your readings and progress before removing any old installation.

The backup includes all readings, chapters, reference texts, reading positions, vocabulary, decks, reviews, dictionary edits, parsing overrides, translations, notes, pen strokes, and reading settings. Restore adds missing items and replaces matching IDs with the backup’s versions in one database transaction; unrelated items remain. Repeating a restore does not duplicate those items. Files are handled locally and are not uploaded. This is a manual transfer, not automatic sync.

## Publish using your GitHub account

1. Create or choose a GitHub repository and push this project's source, including `public`, `scripts`, and `.github/workflows/deploy.yml`. Do not upload `node_modules`, `dist`, or a browser's saved data.
2. In the repository, choose **Settings → Pages → Build and deployment → Source → GitHub Actions**.
3. Push to your repository's default branch, or run **Actions → Deploy Jiyomi to GitHub Pages → Run workflow** on that branch.
4. Wait for the workflow to finish. Its deployment output and **Settings → Pages** show your website URL.
5. Open that URL on each device and install using the instructions below.

The workflow detects the Pages base path, so project URLs such as `https://USERNAME.github.io/REPOSITORY/` work without hard-coding the repository name. Future pushes to the default branch publish updates automatically. Publishing has not happened just because the workflow exists locally.

Build and publication run in separate jobs. Publication passes the exact uploaded artifact ID to GitHub's Pages API to avoid the artifact-name lookup race in `actions/deploy-pages` ([upstream issue #451](https://github.com/actions/deploy-pages/issues/451)). It logs Pages status while waiting and cancels a stalled deployment after 15 minutes. Run `node --test scripts/deploy-pages.test.cjs` to check this handling.

GitHub Pages availability depends on your account plan and repository visibility. The published app is generally public. Personal readings entered into the app stay in the browser; sample content bundled in the source is published with the website.

References: [Vite Pages deployment](https://vite.dev/guide/static-deploy#github-pages), [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Install on each device

- **iPhone / iPad:** open the published URL in Safari → Share → Add to Home Screen → enable Open as Web App if offered → Add.
- **Android:** open in Chrome → menu → Install app or Add to Home screen. An Install Jiyomi button also appears in Settings when the browser offers installation.
- **Windows PC:** open in Chrome or Edge and use the browser's install button/menu, or the install button in Jiyomi's Settings when available. You can also keep using it in a normal browser tab.

On each device, launch the app while online and wait for the offline-ready message in Settings before disconnecting. Then test reopening it offline, opening a story, looking up a word, and saving vocabulary. Installation menu wording varies by browser/version. Verify touch selection and pen input on your actual devices; desktop emulation cannot certify every device/browser combination.

On touch screens, the paragraph assistance buttons are visually hidden. Swipe a Japanese paragraph right to cycle through **romaji → English → closed**. Each right swipe advances one step, and only one version is shown at a time. Left swipes have no reading action. Vertical movement scrolls normally, word taps open dictionary lookup, and assistance swipes are disabled in pen mode. Desktop users retain the paragraph buttons. The hidden actions remain available to screen readers and appear when focused using a keyboard.

## Library views and organisation

Run `node --test scripts/library-model.test.mjs` for Library data rules; the browser suite also checks search, every sort and view, combined filters, collections, backup restoration, series editing, modal focus and dismissal, dark mode, and offline preference persistence.

The Library has a live search for titles, authors, sources, series, and collection names. A single tap on a reading opens the existing reader. Use the sliders icon for filters and the arrows icon for **Sort and View**; both open bottom sheets without leaving the Library. Escape, the scrim, the close button, or a downward swipe on the sheet header dismisses them.

Choose **List**, **Grid**, or **Collections**. Sort by Recent (latest saved reading activity or document update), Title, Author / Source, Date Added (newest first), or Reading Progress (highest first). Progress dots reflect saved reading positions; a reading without a saved position starts at 0%. Filters combine selected types, reading states, and collections. Choices within each section are alternatives; different sections narrow the results. Unsupported favourites and categories are not shown.

In Collections view, choose **New collection**, name it, and select readings. The pencil edits its name and membership. Deleting a collection keeps its readings. Search also finds readings by the names of collections containing them. Add a **Series (optional)** in Add Reading or Edit, then enable **Group By Series** to group assigned readings; unassigned readings remain visible.

View, sorting, series grouping, filters, and collections are saved in the existing `settings` record. Series is an optional field on existing document records. No database version change, new database, or destructive migration is needed. Backup and restore include this metadata and remain compatible with older backups. Library appearance supports dark mode while retaining the reader's independent paper settings.

## Distraction-free reading

The reader opens in continuous scrolling mode with every saved paragraph available. Tap or click blank space to reveal the toolbar with chapters, document search, the notebook and **Aa** reading settings. Tap blank space again or resume scrolling to hide it. Word taps, text selection, notes and pen tools keep their own controls.

Use **Aa** to adjust fonts, spacing, page colour, writing direction and brightness without leaving the reader. **Layout → Continuous Scrolling** switches between scrolling and paragraph-based pages. Reveal the toolbar to use **Previous page** and **Next page** when paging. Vertical Japanese runs from right to left, with English and Romaji controls available when navigation is visible. **Themes** saves and applies presets. **More** holds progress, narration, the ruler and study options. Fonts and speech voices depend on the device, and narration highlights sentences when the speech engine reports text boundaries.

A brief first-use hint explains how to reveal controls. On a keyboard, **Escape** toggles the controls (or dismisses an open lookup/tool first), and **Tab** reveals them for navigation. Screen readers can activate **Show reading controls**. Library and Settings keep their normal navigation.

## Paste complete parallel texts

In **Library → Add Reading** (or **Edit**), paste the full Japanese, English, and Romaji versions into their three fields. English and Romaji are optional. Matching paragraphs separated by blank lines pair in order, and intentional Japanese paragraph breaks are preserved when references are supplied. Without paragraph breaks, the app groups long Japanese text and distributes continuous English and Romaji by matching sentence counts. This is a formatting aid: review the pairings, especially around abbreviations, dialogue, or translations that merge sentences.

Open **Review and correct paragraphs** to check and adjust the references before saving. If paragraph or sentence counts cannot be aligned, saving is disabled with an explanation; add matching blank-line breaks in the supplied versions. Changes to the bulk fields rebuild the preview and replace its paragraph corrections. Everything runs locally.

## Import an AI study file

In **Library → Import study file**, download the external AI prompt. Paste that prompt and a Japanese article into your preferred AI. Save its completed UTF-8 JSON as `jiyomi-study.json`, choose that file in Jiyomi, review the preview, and choose **Import study file**. If the AI supplies JSON text, **Paste JSON instead** accepts the complete response.

The file brings in Japanese, paragraph-aligned English and Romaji, and vocabulary and phrase flashcards together. Each card includes a kana reading, Romaji, contextual meaning, original source sentence, sentence translation, sentence Romaji and optional usage note. Cards are immediately available in **Flashcards** and **Vocabulary**, with **View in Context** linked to the correct article location. The downloadable original example demonstrates the file format.

The file format is `jiyomi-study`, version `1`, with an `articles` array. See `public/jiyomi-ai-import-prompt.txt` and `public/jiyomi-study-example.json` for the full contract. Import validates all text fields, paragraph references and exact source-sentence/expression matches before saving. Imports are transactional. Reimporting an identical article opens its existing copy and retains its study progress. Modified study content imports as a new article. The limits are 10 MB, 100 articles, 10,000 paragraphs and 10,000 cards per file.

Import the same file on each device for the same study material. A full-library backup transfers progress, notes and other study data between installations. Libraries and progress are stored locally on each device. Once the app is ready for offline reading, study-file import and the bundled prompt/example also work offline. Review AI-generated translations and readings before studying.

Run `node --test scripts/study-package.test.mjs` to validate the examples and file contract. Browser tests cover preview, atomic imports, retry safety, cards, context links and offline use across phone, tablet and PC layouts.

## Import readings from a spreadsheet

In **Library → Import spreadsheet**, choose an `.xlsx`, `.csv`, or `.tsv` file. Select a worksheet for an Excel workbook, check the column selections, review the preview, and click **Import readings**. **Download CSV template** supplies sample headings and rows you can open in Excel, Numbers, or Google Sheets. For Google Sheets, download the sheet as Excel or CSV first. Save older `.xls` files as `.xlsx` before importing.

The first row normally contains headings. The importer recognizes common English/Japanese headings and lets you choose different columns, or turn off the header option for a file without headings.

| Column | How it is used |
| --- | --- |
| Japanese | Required; each row becomes one paragraph, preserving line breaks inside the cell. |
| Translation | Optional reference translation for that paragraph. |
| Romaji | Optional reference romaji for that paragraph. |
| Title | Optional; rows with the same title become one reading. A blank title continues the previous reading. Without this column, all rows form one reading using the default title. |
| Chapter | Optional; a blank chapter continues the previous chapter within that reading. |
| Author / Source | Optional reading metadata. |

The preview does not save anything. Missing Japanese text or conflicting metadata must be corrected before importing; completely blank rows are ignored. Imports add new readings and flashcard decks without replacing existing readings. Paragraphs keep their spreadsheet order. Import one selected worksheet at a time, up to 10 MB, 10,000 workbook rows, and 100 columns. CSV/TSV should use UTF-8; UTF-16 files with a byte-order mark are also supported.

Import runs locally and works offline once the app is cached. Your imported readings stay on the device where you import them.

## Updates and local data

Updates download in the background when online. If another app window is open, Settings shows **Reload to update** once the new version is fully cached. Finish edits before choosing it. Closing all app windows also lets a waiting update activate. Updating the app does not clear your library.

Each device and browser profile has its own saved data. Paths on the same origin share browser storage; a different domain or localhost is a different origin. Separately installed web apps may have isolated storage. Use backup and restore to transfer your library when needed. Clearing site data, private browsing, or browser storage eviction can remove local data. Devices do not automatically sync.

## App icons

Icons are checked into `public/icons`. Regenerate with `node scripts/create-icons.mjs`.
