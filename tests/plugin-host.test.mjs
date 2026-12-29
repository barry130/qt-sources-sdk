import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import "../src/plugin-host.js";

const { create, validateManifest, validateRoute } = globalThis.QuietMusicHost;
const example = JSON.parse(fs.readFileSync(new URL("../examples/radio.qtplugin", import.meta.url)));
const song = { id: "A", name: "春天", singer: "林", interval: 210, album: "一", isrc: "CN-X" };
const args = { ...song, duration: 210, quality: "320", platform: "wyy" };
const main = { id: "first", name: "A", qualities: ["128", "320"], kind: "native" };
const secondary = { ...main, id: "second", name: "B" };
const account = { ...main, kind: "official", id: "official:test", requiresLogin: true };
const ref = (platform = "qq", lineId = "second") => ({ platform, lineId });

function mock(routes = {}, overrides = {}) {
  const calls = [];
  const ids = ["wyy", "qq", "kw", "bili"];
  const runtime = create({
    platform: 1103, routes, plugins: ids.map(id => ({ manifest: {
      platform: id, id: "quietmusic." + id, name: id, short: id, format: "script", versionCode: 1,
      versionName: "1", apiVersion: 2, permissions: ["network", "account"], auth: overrides.auth ?? {}, systems: [1103],
      lines: overrides.manifestLines ?? [account, main, secondary], sheetHosts: [id + ".example.org"],
    } })),
    load: name => ({
      describe: () => ({ lines: overrides.lines || [account, main, secondary] }),
      create() {
        overrides.created?.(name);
        const id = name.split(".")[1];
        return {
          data: {
            setSourcePolicy() {},
            setAuth(a) {
              calls.push(["auth", id, a.scope]);
              return overrides.setAuth?.(a);
            },
            clearAuth(a) { return overrides.clearAuth?.(a); },
            search() {
              calls.push(["search", id]);
              if (overrides.search) return overrides.search(id);
              return JSON.stringify({ list: [{ ...song, id: "B", ...overrides.hit }] });
            },
            latest: () => JSON.stringify({ list: [song, song] }),
            hotWords: () => JSON.stringify({ list: [id, "shared"] }),
            lyric: () => JSON.stringify({ lyric: id }),
            parseSheet: () => JSON.stringify({ platform: id, id: "1" }),
          },
          playbackAvailability(source, quality, actualSource, measure) {
            return { state: measure?.verified ? "playable" : "unknown", requestedSource: source, actualSource,
              checkedAt: Date.now(), expiresAt: Date.now() + 60000, quality, actualQuality: measure?.actualQuality };
          },
          tiers: quality => quality === "320" ? [["320"], ["128"]] : [[quality]],
          async resolve(lineId, track, quality) {
            calls.push([id, lineId, track.id, quality]);
            if (overrides.resolve) return overrides.resolve(id, lineId, track, quality);
            return "https://media.example.org/" + id;
          },
          probe(url, _track, quality) {
            overrides.onProbe?.(url);
            return {
              ok: true, total: 7000000, audioEvidence: true, durationSec: 210,
              quality, confirmed: true, ...overrides.probe,
            };
          },
        };
      },
    }),
  });
  const invoke = async (name, params) => JSON.parse(await runtime.entries[name](params));
  return { calls, runtime, invoke, play: params => invoke("getPlayUrl", { ...args, ...params }) };
}

test("policies are applied before dispatch, including disabled origin, aggregate and late results", async () => {
  const { invoke, calls, play } = mock({ wyy: { fallback: [ref()] } });
  await invoke("setSourcePolicy", { version: 1, enabled: ["qq"], order: [] });
  const hit = await play();
  assert.equal(hit.line.platform, "qq");
  assert.equal(hit.source, "wyy");
  assert.equal(hit.line.targetSong.id, "B");
  assert.deepEqual(calls, [["search", "qq"], ["qq", "second", "B", "320"]]);
  await invoke("setSourcePolicy", { version: 1, enabled: [], order: [] });
  await assert.rejects(play());
  assert.deepEqual((await invoke("searchAll", { sources: [] })).batches, []);
  assert.equal(calls.length, 2);
});

const neteaseLine = { ...account, id: "official:wyy" };

async function neteaseHost(overrides) {
  const lines = [neteaseLine, main];
  const host = mock({ wyy: { fallback: [] } }, { lines, manifestLines: lines, ...overrides });
  await host.invoke("setAuth", { source: "wyy", scope: "play", cookie: "demo" });
  return host;
}

test("NetEase probes and returns the same HTTPS URL, retaining signed parameters and quality", async () => {
  for (const [raw, expected] of [
    ["http://m801.music.126.net:80/x%2Fy?q=a+b%2B", "https://m801.music.126.net/x%2Fy?q=a+b%2B"],
    ["https://m801.music.126.net/a", "https://m801.music.126.net/a"],
    ["http://music.126.net.example.org/a", "http://music.126.net.example.org/a"],
    ["http://media.example.org/a", "http://media.example.org/a"],
  ]) {
    let probed;
    const host = await neteaseHost({ resolve: () => raw, onProbe: url => { probed = url; } });
    const hit = await host.play();
    assert.equal(hit.url, expected);
    assert.equal(probed, expected);
    assert.equal(hit.line.id, neteaseLine.id);
    assert.equal(hit.actualQuality, "320");
  }
});

test("a slow official lookup and CDN probe share the longer but bounded first-line budget", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const host = await neteaseHost({
    resolve() {
      t.mock.timers.tick(3200);
      return "https://m801.music.126.net/track";
    },
    onProbe() { t.mock.timers.tick(1800); },
  });
  const result = await host.play();
  assert.equal(result.line.id, neteaseLine.id);
  assert.equal(host.calls.filter(call => call[0] === "wyy").length, 1);
});

test("NetEase retries one lost connection but never retries a certificate or rights failure", async () => {
  let attempts = 0;
  const host = await neteaseHost({ resolve() {
    if (++attempts === 1) throw new Error("音源连接失败，请检查网络或代理设置");
    return "https://m801.music.126.net/full";
  } });
  assert.equal((await host.play()).line.id, neteaseLine.id);
  assert.equal(attempts, 2);
  for (const reason of ["TLS 证书验证失败", "官方取链 code=403", "官方取链：试听片段"]) {
    const denied = await neteaseHost({ resolve() { throw new Error(reason); } });
    await assert.rejects(denied.play({ strictQuality: true, preferred: { ...ref("wyy", neteaseLine.id), strict: true } }),
      /取链：(TLS 证书验证失败|官方取链 code=403|试听片段)/);
    assert.equal(denied.calls.filter(call => call[0] === "wyy").length, 1);
  }
});

test("NetEase media rejection cannot poison the URL cache or expose a signed URL", async () => {
  const host = await neteaseHost({
    resolve: () => "https://m801.music.126.net/secret-file",
    probe: { status: 403, ok: true },
  });
  const preferred = { ...ref("wyy", neteaseLine.id), strict: true };
  await assert.rejects(host.play({ preferred }), error =>
    error.message.includes("音频预检：HTTP 403") && !error.message.includes("secret-file"));
});

test("signed old and new login lines use native tiers and never claim an alias as extra quality", async () => {
  const ids = ["standard", "higher", "exhigh", "lossless", "hires", "jyeffect", "jymaster"];
  const auth = { officialQualities: ids.map(id => ({ id })), officialAliases: { 128: "standard", 320: "exhigh", flac: "lossless", flac24bit: "hires" } };
  for (const qualities of [ids, [...ids, ...Object.keys(auth.officialAliases)]]) {
    const lines = [{ ...account, qualities }, main];
    const { invoke, play, calls } = mock({ wyy: { fallback: [] } }, { auth, lines, manifestLines: lines });
    assert.deepEqual((await invoke("sourceRegistry")).sources[0].lines[0].qualities, ids);
    await invoke("setAuth", { source: "wyy", scope: "play", cookie: "demo" });
    await play({ quality: "320", strictQuality: true });
    assert.deepEqual(calls.at(-1), ["wyy", "official:test", "A", "exhigh"]);
    assert.equal((await invoke("routePreview", { ...args, quality: "exhigh" })).lines[1].quality, "320");
  }
  const lines = [{ ...account, qualities: ["flac", "flac24bit"] }];
  const { invoke } = mock({ wyy: { fallback: [] } }, { auth: { officialQualities: [{ id: "flac" }], officialAliases: { flac24bit: "flac" } }, lines, manifestLines: lines });
  await invoke("setAuth", { source: "wyy", scope: "play", cookie: "demo" });
  assert.deepEqual((await invoke("routePreview", { ...args, quality: "flac24bit", strictQuality: true })).lines, []);
});

test("priorities and disabled lines honor quality, download, credentials and account invalidation", async () => {
  const { invoke, play, calls } = mock({ wyy: { order: ["second", "official:test"], byQuality: { "128": ["first"] },
    byPurpose: { download: ["first"] }, noDownload: ["second"] } });
  assert.equal((await play()).line.id, "second");
  assert.equal((await play({ purpose: "download" })).line.id, "first");
  assert.equal((await play({ quality: "128" })).line.id, "first");
  await invoke("setAuth", { source: "wyy", scope: "meta", cookie: "demo" });
  await assert.rejects(play({ preferred: { ...ref("wyy", "official:test"), strict: true } }));
  await invoke("setAuth", { source: "wyy", scope: "play", cookie: "demo" });
  assert.equal((await play()).line.id, "second");
  assert.equal((await play({ preferred: { ...ref("wyy", "official:test"), strict: true } })).line.kind, "official");
  await invoke("clearAuth", { scope: "play" });
  assert.equal((await play()).line.id, "second");
  assert.equal(calls.filter(row => row[0] === "auth").length, 2);
});

test("one match per target, no nested routing, preview and actual attempts agree", async () => {
  const { play, calls, invoke } = mock({ wyy: { disabled: ["first", "second"], fallback: [ref(), ref("qq", "first")] },
    qq: { fallback: [ref("kw", "second")] } }, { resolve: () => "" });
  const plan = await invoke("routePreview", args);
  assert.equal(calls.length, 0);
  await assert.rejects(play());
  assert.equal(calls.filter(row => row[0] === "search").length, 1);
  assert.deepEqual(calls.slice(1).map(([platform, lineId, , quality]) => ({ platform, lineId, quality })), plan.lines);
  assert.equal(calls.some(row => row.includes("kw")), false);
});

test("cross-platform attempts skip disallowed lines and conflicting recordings", async () => {
  for (const hit of [{ name: "春天 (Live)" }, { singer: "木" }, { isrc: "other" }, { interval: 240 }]) {
    const { play, calls } = mock({ wyy: { disabled: ["first", "second"], fallback: [ref()] } }, { hit });
    await assert.rejects(play());
    assert.deepEqual(calls, [["search", "qq"]]);
  }
  for (const qq of [{ noBorrow: ["second"] }, { disabled: ["second"] }, { allowMatch: false }, { disabledData: ["search"] }]) {
    const { play, calls } = mock({ wyy: { fallback: [ref()] }, qq });
    await assert.rejects(play({ preferred: { ...ref(), strict: true } }));
    assert.equal(calls.length, 0);
  }
  const { play } = mock({ wyy: { fallback: [ref("bili")] } });
  await assert.rejects(play({ preferred: { ...ref("bili"), strict: true } }));
});

test("original, quality, strict and custom strategies", async () => {
  const resolve = (id, _line, _song, quality) => id === "wyy" && quality === "320" ? "" : "https://media.example.org/clip";
  for (const [strategy, expected] of [["original", "wyy"], ["quality", "qq"], ["strict", "qq"], ["custom", "qq"]]) {
    const route = { fallback: [ref()], strategy, customOrder: [ref()] };
    const { play } = mock({ wyy: route }, { resolve });
    assert.equal((await play()).line.platform, expected);
  }
  await assert.rejects(mock({ wyy: { strategy: "strict", fallback: [] } }, { probe: { quality: "128" } }).play());
});

test("single flight, revocation and live status do not share stale audio", async () => {
  let finish;
  const { invoke, play, calls, runtime } = mock({}, { resolve: () => new Promise(resolve => { finish = resolve; }) });
  const one = play();
  const two = invoke("sourceAvailability", { ...args, check: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  await invoke("setSourcePolicy", { version: 1, enabled: [], order: [] });
  finish("https://media.example.org/a");
  for (const result of await Promise.allSettled([one, two])) assert.equal(result.status, "rejected");
  assert.equal((await invoke("sourceAvailability", args)).checkedAt, 0);
  runtime.close();
  await assert.rejects(invoke("sourceRegistry"));
});

test("aggregates respect priority, data controls and disabled sources", async () => {
  const { invoke } = mock({ kw: { hideAggregate: true }, wyy: { dataOrder: { lyric: ["qq", "wyy"] } } });
  await invoke("setSourcePolicy", { version: 1, enabled: ["wyy", "qq", "kw"], order: ["qq"] });
  assert.deepEqual((await invoke("allLatest", { limit: 3 })).list.map(song => song.platform), ["qq", "wyy", "qq"]);
  assert.deepEqual((await invoke("allHotWords", {})).list, ["qq", "shared", "wyy"]);
  assert.equal((await invoke("lyric", { source: "wyy", song })).dataSource, "qq");
  assert.equal((await invoke("parseSheet", { text: "https://qq.example.org/1" })).platform, "qq");
  assert.equal(await invoke("parseSheet", { text: "https://qq.example.org.evil.example/1" }), null);
});

test("declarative requests only see declared fields, map query and POST, never load code", async () => {
  const calls = [];
  const { entries } = create({ platform: 1103, plugins: [{ manifest: example }],
    load() { throw new Error("unexpected evaluation"); },
    async request(url, opts) {
      calls.push([url, opts]);
      if (url.includes("/search")) return { statusCode: 200, body: { results: [{ key: 42, title: "歌", artist: "a", seconds: 210 }] } };
      if (url.includes("/play")) return { statusCode: 200, body: { data: { url: "https://media.example.org/audio" } } };
      return { statusCode: 206, headers: { "content-range": "bytes 0-63/8400000", "content-type": "audio/mpeg" }, body: "ID3" };
    } });
  const search = JSON.parse(await entries.search({ source: "radio", keyword: "foo&bar", page: 1, size: 30 }));
  assert.equal(search.list[0].id, "42");
  assert.ok(calls[0][0].includes("foo%26bar"));
  await assert.rejects(entries.setAuth({ source: "radio", scope: "play", cookie: "unused" }));
  const hit = JSON.parse(await entries.getPlayUrl({ ...args, id: "42", platform: "radio" }));
  assert.equal(hit.line.lineId, "main");
  assert.equal(hit.availability.state, "playable");
  assert.deepEqual(JSON.parse(calls[1][1].body), { song: "42", level: "high" });
  assert.equal(calls[1][1].redirect, "manual");
});

test("reject unsupported permissions, malformed manifests, unsafe endpoint templates and object keys", () => {
  for (const change of [{ id: "quietmusic.radio" }, { platform: "qq" }, { platform: "constructor" },
    { apiVersion: 1 }, { permissions: ["account"] }, { domains: ["other.example.org"] }, { auth: {} }]) {
    assert.throws(() => validateManifest({ ...example, ...change }));
  }
  for (const request of [{ url: "https://{id}.example.org" }, { url: "http://example.org" },
    { url: "https://example.org/{cookie}" }, { url: "https://example.org", headers: { Cookie: "x" } },
    { url: "https://example.org", path: "__proto__.name" }]) {
    assert.throws(() => validateRoute({ customLines: [{ ...main, kind: "http", id: "user:test", request }] }));
  }
});

test("manual search and saved track use only the permitted recording and route", async () => {
  const { invoke, calls, play } = mock({ wyy: { fallback: [ref()] } });
  const result = await invoke("switchCandidates", { ...args, song });
  assert.deepEqual(result.batches.map(item => item.source), ["qq"]);
  const targetSong = result.batches[0].list[0];
  assert.equal((await play({ preferred: { platform: "qq", strict: true, targetSong } })).line.lineId, "second");
  await assert.rejects(play({ preferred: { ...ref(), strict: true, targetSong: { ...targetSong, singer: "其他人" } } }));
  await assert.rejects(play({ preferred: { ...ref("kw"), strict: true } }));
  assert.deepEqual(calls, [["search", "qq"], ["qq", "second", "B", "320"]]);
});

test("unrelated login updates do not invalidate active playback and network failures stay transient", async () => {
  let finish;
  const { play, invoke } = mock({}, { resolve: () => new Promise(resolve => { finish = resolve; }) });
  const current = play();
  await new Promise(resolve => setImmediate(resolve));
  await invoke("setAuth", { source: "kw", scope: "meta", cookie: "demo" });
  finish("https://media.example.org/a");
  assert.equal((await current).line.platform, "wyy");
  const outage = mock({}, { resolve: () => { throw new Error("timeout"); } });
  await assert.rejects(outage.play(), /\[网络\]/);
});

test("an empty custom list, an omitted list and disabled plugins are distinct", async () => {
  assert.equal((await mock({ wyy: { strategy: "custom" } }).play()).line.lineId, "first");
  await assert.rejects(mock({ wyy: { strategy: "custom", customOrder: [] } }).play());
  const host = create({ platform: 1103, plugins: [{ manifest: example, enabled: false }] });
  assert.deepEqual(JSON.parse(await host.entries.sourceRegistry()).sources, []);
  await assert.rejects(host.entries.getPlayUrl({ ...args, platform: example.platform }));
});

test("route options deduplicate tiers and saved choices respect exclusions and strict quality", async () => {
  const { invoke, play } = mock({ wyy: { fallback: [ref()], disabled: ["second"] } });
  const menu = await invoke("routeOptions", args);
  assert.deepEqual(menu.lines.map(item => item.lineId), ["first", "second"]);
  assert.equal((await play({ ceiling: "128" })).resolvedQuality, "128");
  assert.equal((await play({ preferred: { ...ref("wyy", "second") } })).line.lineId, "first");
  const strict = mock({ wyy: { strategy: "strict" } });
  assert.equal((await strict.play({ ceiling: "128" })).resolvedQuality, "320");
  const custom = mock({ wyy: { strategy: "custom", customOrder: [] } });
  await assert.rejects(custom.play({ preferred: ref("wyy", "first") }));
});

test("JavaScriptCore without URL keeps HTTPS hosts fixed", async () => {
  const { runInNewContext } = await import("node:vm");
  const context = {};
  runInNewContext(fs.readFileSync(new URL("../src/plugin-host.js", import.meta.url), "utf8"), context);
  const { validateEndpoint } = context.QuietMusicHost;
  assert.equal(validateEndpoint({ url: "https://Music.example.org/{id}" }), "music.example.org");
  for (const url of ["https://a@b.org", "https://evil.org:78/", "https://evil.org%2f.example.org/", "https://x.local/"]) {
    assert.throws(() => validateEndpoint({ url }));
  }
});

test("self-tests verify the installed factory without initializing disabled plugins", async () => {
  const loaded = [];
  const { invoke } = mock({ wyy: { disabledData: ["account"] } }, { created: id => loaded.push(id) });
  await invoke("setSourcePolicy", { version: 1, enabled: ["wyy"], order: [] });
  assert.deepEqual(await invoke("pluginCheck", { platform: "kw" }), { ok: true, deferred: true });
  assert.deepEqual(await invoke("pluginCheck", { platform: "wyy" }), { ok: true });
  await assert.rejects(invoke("setAuth", { scope: "play", source: "wyy", cookie: "test" }), /未授权登录/);
  await assert.rejects(invoke("authUser", { source: "wyy" }), /未启用/);
  assert.deepEqual(loaded, ["quietmusic.wyy"]);
  const broken = mock({}, { lines: [main] });
  await assert.rejects(broken.invoke("pluginCheck", { platform: "wyy" }), /与清单不一致/);
  assert.throws(() => validateManifest({ ...example, platform: "podcast" }), /标识/);
});

test("route sync exports only public fields and merges local-only entries without changing their positions", async () => {
  const { invoke, calls } = mock();
  const privateRef = { platform: "other", lineId: "user:private" };
  const local = {
    customLines: [{ id: "user:private", name: "private", kind: "http", qualities: ["128"],
      request: { url: "https://example.org/api?secret=local" } }],
    order: ["wyy-nianxin", "user:private", "wyy-bileizhen"],
    byPurpose: { "play:320": ["user:private", "official:wyy"], "download:secret": ["user:private"] },
    byQuality: { "320": ["wyy-nianxin"] },
    disabledData: ["account", "lyric"], noBorrow: ["user:private"],
    fallback: [privateRef, { platform: "qq", lineId: "qq-tang", url: "private" }],
    customOrder: [{ platform: "wyy", lineId: "official:wyy", quality: "hires", auth: "private" }],
    strategy: "quality", hideAggregate: true, allowMatch: false,
    dataOrder: { cover: ["other", "kw", "qq"], lyric: [] },
    accessToken: "private",
  };
  const routes = { wyy: local, other: { api: "private" }, kw: { strategy: "strict" } };
  const shared = (await invoke("publicRoutes", { routes })).routes;
  assert.doesNotMatch(JSON.stringify(shared), /private|user:|secret|other|account|accessToken|request|example|auth/);
  assert.deepEqual(shared.wyy.order, ["wyy-nianxin", "wyy-bileizhen"]);
  assert.deepEqual(shared.wyy.byPurpose, { "play:320": ["official:wyy"] });
  assert.deepEqual(shared.wyy.dataOrder, { cover: ["kw","qq"], lyric: [] });
  assert.deepEqual(shared.wyy.customOrder, [{ platform:"wyy", lineId:"official:wyy", quality:"hires" }]);
  assert.deepEqual(shared.wyy.disabledData, ["lyric"]);
  const incoming = { wyy: { order: ["official:wyy", "wyy-nianxin"], fallback: [],
    dataOrder: { cover:["qq"] }, disabledData: ["album"], allowMatch: true, customLines: [{id:"untrusted"}] } };
  const merged = (await invoke("mergePublicRoutes", { routes, incoming })).routes;
  assert.deepEqual(merged.wyy.order, ["official:wyy", "user:private", "wyy-nianxin"]);
  assert.deepEqual(merged.wyy.customLines, local.customLines);
  assert.deepEqual(merged.wyy.disabledData, ["account", "album"]);
  assert.deepEqual(merged.wyy.fallback, [privateRef]);
  assert.deepEqual(merged.wyy.dataOrder, { cover: ["other","qq"] });
  assert.deepEqual(merged.wyy.byPurpose["play:320"], ["user:private"]);
  assert.deepEqual(merged.wyy.noBorrow, ["user:private"]);
  assert.deepEqual(merged.other, routes.other);
  assert.deepEqual(merged.kw, routes.kw);
  assert.equal(merged.wyy.strategy, undefined);
  assert.deepEqual(calls, []);
  assert.deepEqual((await invoke("mergePublicRoutes", { routes, incoming: { wyy: { fallback: [] } } })).routes.wyy.fallback, [privateRef]);
});

test("playback and metadata credentials invalidate only their own in-flight work", async () => {
  let resolveSong, resolveAudio;
  const { invoke, play } = mock({}, {
    search: () => new Promise(resolve => { resolveSong = resolve; }),
    resolve: () => new Promise(resolve => { resolveAudio = resolve; }),
  });
  const start = () => invoke("search", { source: "wyy", keyword: "demo" });
  const next = () => new Promise(resolve => setImmediate(resolve));
  const search = start();
  await next();
  await invoke("setAuth", { scope: "play", source: "wyy", cookie: "demo" });
  resolveSong(JSON.stringify({ list: [song] }));
  assert.deepEqual((await search).list, [song]);

  const audio = play();
  await next();
  await invoke("clearAuth", { scope: "meta", source: "wyy" });
  resolveAudio("https://media.example.org/audio");
  assert.equal((await audio).line.platform, "wyy");

  const obsolete = start();
  await next();
  await invoke("clearAuth", { scope: "meta", source: "wyy" });
  resolveSong(JSON.stringify({ list: [song] }));
  await assert.rejects(obsolete, /已变化/);
});

test("logout and account changes win over a delayed write even during initial load", async () => {
  let release, saved;
  const pending = new Promise(resolve => { release = resolve; });
  const { invoke, play } = mock({}, {
    async setAuth(a) {
      if (a.cookie === "old") await pending;
      saved = a.cookie;
    },
    clearAuth() { saved = undefined; },
  });
  const login = cookie => invoke("setAuth", { source: "wyy", scope: "play", cookie });
  const logout = () => invoke("clearAuth", { scope: "play" });
  const stale = assert.rejects(login("first"), /已变化/);
  await Promise.all([stale, logout()]);
  assert.equal(saved, undefined);
  const pendingWrite = assert.rejects(login("old"), /已变化/);
  await new Promise(resolve => setImmediate(resolve));
  const updated = login("current");
  const next = play();
  release();
  await Promise.all([pendingWrite, updated]);
  assert.equal(saved, "current");
  assert.equal((await next).line.kind, "official");
  await logout();
  assert.equal(saved, undefined);
  assert.equal((await play()).line.id, "first");
});
