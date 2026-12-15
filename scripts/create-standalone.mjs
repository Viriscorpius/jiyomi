import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const root = process.cwd();
const dist = join(root, "dist");
const index = await readFile(join(dist, "index.html"), "utf8");

const scriptMatch = index.match(/<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/);
const styleMatch = index.match(/<link rel="stylesheet" crossorigin href="\.\/([^"]+)">/);

if (!scriptMatch || !styleMatch) {
  throw new Error("Could not find built JS/CSS assets in dist/index.html.");
}

const [script, rawStyle] = await Promise.all([
  readFile(join(dist, scriptMatch[1]), "utf8"),
  readFile(join(dist, styleMatch[1]), "utf8"),
]);
const style = await inlineCssAssets(rawStyle, dirname(styleMatch[1]));

const standalone = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Jiyomi</title>
    <style>${style}</style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module">
${script}
    </script>
  </body>
</html>
`;

await writeFile(join(root, "Jiyomi.html"), standalone, "utf8");
// Keep existing desktop shortcuts working after the display-name change.
await writeFile(join(root, "Yomi Reader.html"), standalone, "utf8");

async function inlineCssAssets(css, cssDir) {
  const assetUrls = [...css.matchAll(/url\((["']?)(\.?\/(?:assets\/)?[^"')]+\.(?:png|jpe?g))\1\)/g)];
  let inlined = css;

  for (const match of assetUrls) {
    const [fullMatch, , assetUrl] = match;
    const assetPath = assetUrl.startsWith("./assets/")
      ? assetUrl.replace(/^\.?\//, "")
      : join(cssDir, assetUrl.replace(/^\.\//, ""));
    const extension = assetPath.split(".").pop()?.toLowerCase();
    const mime = extension === "png" ? "image/png" : extension === "jpg" || extension === "jpeg" ? "image/jpeg" : "";
    if (!mime) continue;

    const bytes = await readFile(join(dist, assetPath));
    const dataUrl = `url("data:${mime};base64,${bytes.toString("base64")}")`;
    inlined = inlined.replaceAll(fullMatch, dataUrl);
  }

  return inlined;
}
