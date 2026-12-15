import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import vm from "node:vm";

const dist = join(process.cwd(), "dist");
const worker = await readFile(join(dist, "sw.js"), "utf8");

function harness(scope) {
  const handlers = {}, stores = new Map();
  let skipped = false, claimed = false, network = 0;
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return {
        async addAll(requests) {
          for (const request of requests) {
            assert.ok(request.url.startsWith(scope));
            const relative = decodeURIComponent(request.url.slice(scope.length)) || "index.html";
            entries.set(request.url, new Response(await readFile(join(dist, relative))));
          }
        },
        async match(request, options) {
          let url = typeof request === "string" ? request : request.url;
          if (options?.ignoreSearch) url = url.split("?")[0];
          return entries.get(url)?.clone();
        },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
  };
  vm.runInNewContext(worker, {
    URL, Request, caches,
    fetch: async () => { network++; throw new Error("offline"); },
    self: {
      registration: { scope },
      clients: { async claim() { claimed = true; } },
      skipWaiting() { skipped = true; },
      addEventListener(type, handler) { handlers[type] = handler; },
    },
  });
  return {
    stores,
    get skipped() { return skipped; },
    get claimed() { return claimed; },
    get network() { return network; },
    async dispatch(type, extra = {}) {
      let work;
      handlers[type]({ ...extra, waitUntil(promise) { work = promise; }, respondWith(promise) { work = promise; } });
      return await work;
    },
  };
}

test("manifest icons exist with the declared dimensions and install scope", async () => {
  const manifest = JSON.parse(await readFile(join(dist, "manifest.webmanifest"), "utf8"));
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.name, "Jiyomi");
  assert.equal(manifest.short_name, "Jiyomi");
  // The previous relative id resolved against the origin, not the project path.
  assert.equal(manifest.id, "/");
  for (const icon of manifest.icons) {
    const png = await readFile(join(dist, icon.src));
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
});

for (const path of ["/", "/yomi-reader/", "/jiyomi/"]) {
  test(`offline app and all built assets work at ${path}`, async () => {
    const scope = `https://example.github.io${path}`;
    const h = harness(scope);
    await h.dispatch("install");
    assert.equal(h.skipped, false, "updates must not interrupt editing");
    await h.dispatch("activate");
    assert.equal(h.claimed, true);
    const response = await h.dispatch("fetch", { request: { method: "GET", url: `${scope}?from=home`, mode: "navigate" } });
    assert.match(await response.text(), /id="root"/);
    const assetNames = await readdir(join(dist, "assets"));
    for (const asset of assetNames) {
      const response = await h.dispatch("fetch", { request: { method: "GET", url: `${scope}assets/${asset}`, mode: "cors" } });
      assert.ok((await response.arrayBuffer()).byteLength > 0, asset);
    }
    assert.equal(h.network, 0, "offline reads must not require network requests");
    const unrelated = await h.dispatch("fetch", { request: { method: "GET", url: "https://other.example/", mode: "navigate" } });
    assert.equal(unrelated, undefined);
  });
}

test("updates remove only this app's old caches and activate on request", async () => {
  const scope = "https://example.github.io/yomi-reader/";
  const h = harness(scope);
  const old = `yomi-reader:${scope}:old`;
  const other = "yomi-reader:https://example.github.io/another-reader/:old";
  h.stores.set(old, new Map());
  h.stores.set(other, new Map());
  await h.dispatch("install");
  await h.dispatch("activate");
  assert.equal(h.stores.has(old), false);
  assert.equal(h.stores.has(other), true);
  assert.equal(h.skipped, false);
  await h.dispatch("message", { data: { type: "ACTIVATE_UPDATE" } });
  assert.equal(h.skipped, true);
});
