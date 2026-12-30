import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, access } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCompat } from "../src/compat/runtime.js";
import { buildGuest, bundle } from "../scripts/build-compat.mjs";
import { runInNewContext } from "node:vm";
import "../src/plugin-host.js";

const compat = createCompat((await buildGuest()).outputFiles[0].text);
const { create, validateManifest } = globalThis.QuietMusicHost;
const lx = [
  "/**", " * @name 测试线路", " * @version 1.2.3", " * @author 测试作者", " */",
  "const { on, send, EVENT_NAMES, utils } = globalThis.lx;",
  "on(EVENT_NAMES.request, async ({ action, source, info: { musicInfo, type } }) => {",
  "  if (action !== 'musicUrl' || musicInfo.cookie || typeof window !== 'undefined') throw Error();",
  "  const id = source === 'kg' ? musicInfo.hash : source === 'mg' ? musicInfo.copyrightId : musicInfo.songmid;",
  "  const data = await utils.zlib.inflate(await utils.zlib.deflate(utils.buffer.from(id)));",
  "  return 'https://media.example.org/' + source + '/' + utils.buffer.bufToString(data) + '/' + type;",
  "});",
  "send(EVENT_NAMES.inited, { status:true, sources: Object.fromEntries(['wy','tx','kg','kw','mg'].map(name =>",
  "  [name, {actions:['musicUrl'],qualitys:['128k','320k','flac','flac24bit']}])) });",
].join("\n");
const musicfree = [
  "const axios = require('axios').default; const $ = require('cheerio').load('<em>标题</em>');",
  "module.exports = { platform:'独立平台', author:'作者', version:'2.3.1', supportedSearchType:['music','playlist'],",
  "async search(query,page,type){",
  "  const r = await axios.get('https://api.example.org/find',{params:{query,page,type},headers:{Cookie:'x', Authorization:'y'}});",
  "  return { isEnd:true, data:[{id:123,title:$('em').text(),artist:'测试人',duration:210,album:'专辑',extra:r.data.id,headers:{Cookie:'x'},nested:{list:[{accessToken:'test',valid:1}]}}] };",
  "}, getMediaSource(song,quality){return {url:'https://media.example.org/'+song.extra+'/'+quality};},",
  "getLyric(song) { return { rawLrc:'time-'+song.id, translation:'translation',romanization:'romanization' }; },",
  "getMusicSheetInfo(playlist) {return {sheetItem:{title:'列表'},isEnd:true,musicList:[{id:'a',title:'音轨',artist:'测试人'}]};},",
  "getTopLists(){return [{title:'分组',data:[{id:'chart',title:'榜单'}]}];},",
  "getTopListDetail(){return {musicList:[{id:'a',title:'音轨',artist:'测试人'}]};},",
  "};",
].join("\n");
const song = { id: "12", name: "音轨", singer: "测试人", interval: 210, musicId: "12|34|56" };
const request = async (url, options) => {
  if (url.startsWith("https://media.example.org/")) return { statusCode: 206,
    headers: { "content-range": "bytes 0-63/8400000", "content-type": "audio/mpeg" }, body: "ID3" };
  assert.equal(url, "https://api.example.org/find?query=test&page=1&type=music");
  assert.equal(options.headers.cookie, undefined);
  assert.equal(options.headers.authorization, undefined);
  assert.equal(options.redirect, "manual");
  return { statusCode: 200, headers: { "set-cookie": "ignored" }, body: { id: 234 } };
};

test("author examples match the MusicFree feed and map both clients' quality IDs", async () => {
  const example = file => readFile(new URL("../examples/" + file, import.meta.url), "utf8");
  const feed = JSON.parse(await example("musicfree-subscription.json")).plugins[0];
  const mf = await example("musicfree-radio.js");
  const extension = await example("lx-radio.js");
  const search = async url => {
    assert.equal(new URL(url).searchParams.get("q"), "demo");
    return { statusCode: 200, headers: {}, body: { results: [{ key: "12", title: "片段", artist: "示例", seconds: 210 }] } };
  };
  for (const system of [1101, 1103]) {
    const platform = validateManifest(await compat.inspect(mf, system));
    assert.equal(platform.name, feed.name);
    assert.equal(platform.versionName, feed.version);
    assert.equal(new URL(feed.url).pathname, "/plugins/musicfree-radio.js");
    const { list } = await compat.data(mf, platform, "search", { keyword: "demo" }, search, system);
    assert.equal(list[0].name, "片段");
    assert.equal(await compat.play(mf, platform, platform.lines[0], list[0], "320", request, system),
      "https://music.example.org/media/12?quality=standard");
    const lxLine = validateManifest(await compat.inspect(extension, system));
    assert.equal(lxLine.lines[0].targetPlatform, "wyy");
    assert.equal(await compat.play(extension, lxLine, lxLine.lines[0], song, "320", request, system),
      "https://music.example.org/media/12?quality=320k");
  }
});

test("LX lines extend the matching platform and obey order, guest permissions and switches", async () => {
  const manifest = validateManifest(await compat.inspect(lx, 1103));
  assert.equal(manifest.lines.length, 5);
  assert.deepEqual(manifest.lines.map(l => l.targetPlatform), ["wyy", "qq", "kw", "kg", "migu"]);
  for (const [index, quality, tail] of [[1, "128", "tx/12/128k"], [3, "flac", "kg/56/flac"], [4, "320", "mg/12/320k"]]) {
    const url = await compat.play(lx, manifest, manifest.lines[index], song, quality, request, 1101);
    assert.equal(url, "https://media.example.org/" + tail);
  }
  const id = manifest.lines[0].id;
  const lines = [{id:"native",kind:"native",name:"原生",qualities:["320"]}];
  const official = { format: "script", apiVersion: 2, id: "quietmusic.wyy", platform: "wyy", name: "网易云", lines,
    permissions: ["network"], systems: [1103], versionCode: 1, versionName: "1" };
  const setup = enabled => create({ compat, request, platform: 1103, plugins: [{ manifest: official }, { manifest, enabled }],
    routes: { wyy: { order: [id], noDownload: [id], fallback: [] } }, loadExternal: () => lx,
    load: () => ({ describe: () => ({ lines }), create: () => ({ data: {setSourcePolicy(){}},
      playbackAvailability: () => ({}), tiers: q => [[q]], resolve: () => "https://media.example.org/native",
      probe: () => ({ ok: true, confirmed: true, quality: "320" }) }) }) });
  for (const enabled of [true, false]) {
    const host = setup(enabled);
    const invoke = async (name, args) => JSON.parse(await host.entries[name](args));
    const registry = await invoke("sourceRegistry");
    assert.equal(registry.sources.length, 1);
    assert.equal(registry.sources[0].lines.length, enabled ? 2 : 1);
    await invoke("setSourcePolicy", { version:1, enabled:["wyy"], order:["wyy"] });
    const args = { ...song, platform:"wyy", quality:"320" };
    const hit = await invoke("getPlayUrl", args);
    assert.equal(hit.url, "https://media.example.org/" + (enabled ? "wy/12/320k" : "native"));
    assert.equal((await invoke("getPlayUrl", { ...args, purpose:"download" })).line.id, "native");
    host.close();
  }
  assert.throws(() => validateManifest({ ...manifest, permissions: ["network", "account"] }));
});

test("MusicFree search, custom fields, lookup, lyrics, legacy playlist and chart reach host routes", async () => {
  const manifest = validateManifest(await compat.inspect(musicfree, 1101));
  const source = manifest.platform;
  const host = create({ compat, request, platform: 1101, plugins: [{ manifest }], loadExternal: () => musicfree });
  const invoke = async (name, args) => JSON.parse(await host.entries[name]({ source, ...args }));
  const track = (await invoke("search", {keyword: "test"})).list[0];
  assert.equal(track.name, "标题");
  assert.equal(track.interval, 210);
  assert.doesNotMatch(track.musicId, /Cookie|accessToken/);
  assert.deepEqual(JSON.parse(track.musicId.slice(4)).nested.list, [{valid:1}]);
  const hit = await invoke("getPlayUrl", { ...track, platform:source, quality:"320" });
  assert.equal(hit.url, "https://media.example.org/234/standard");
  assert.equal((await invoke("lyric", {song:track})).lyric, "time-123");
  assert.equal((await invoke("playlistDetail", {id:"abc"})).detail.tracks[0].id, "a");
  assert.equal((await invoke("charts")).list[0].name, "榜单");
  await assert.rejects(invoke("setAuth", { scope:"play", cookie:"test" }));
  host.close();
});

test("sealed CLI output decodes only with its own key and never overwrites a previous delivery", async t => {
  const dir = await mkdtemp(join(tmpdir(), "qt-compat-"));
  t.after(() => rm(dir, { recursive:true, force:true }));
  const path = join(dir, "source.js");
  const output = join(dir, "demo.qtplugin");
  const keyFile = join(dir, "unlock.txt");
  const command = fileURLToPath(new URL("../scripts/plugin-encrypt.mjs", import.meta.url));
  const seal = key => spawnSync(process.execPath, [command, path, output, key], { encoding:"utf8" });
  await writeFile(path, lx);
  const result = seal(keyFile);
  assert.equal(result.status, 0, result.stderr);
  const key = (await readFile(keyFile, "utf8")).trim();
  const file = await readFile(output, "utf8");
  assert.ok(file.startsWith("QTENC1.") && !file.includes(key) && !result.stdout.includes(key));
  assert.equal(compat.openSealed(file, key), lx);

  const checker = fileURLToPath(new URL("../scripts/plugin-check.mjs", import.meta.url));
  const check = (...args) => spawnSync(process.execPath, [checker, ...args], { encoding: "utf8" });
  const clearCheck = check(path);
  assert.equal(clearCheck.status, 0, clearCheck.stderr);
  assert.match(clearCheck.stdout, /^lx /);
  assert.notEqual(check(output).status, 0);
  const sealedCheck = check(output, "--key-file", keyFile);
  assert.equal(sealedCheck.status, 0, sealedCheck.stderr);
  assert.equal(sealedCheck.stdout, clearCheck.stdout);
  assert.ok(!sealedCheck.stdout.includes(key));

  const mf = join(dir, "musicfree.js");
  await writeFile(mf, musicfree);
  const mfCheck = check(mf);
  assert.equal(mfCheck.status, 0, mfCheck.stderr);
  assert.match(mfCheck.stdout, /^musicfree /);
  assert.throws(() => compat.openSealed(file, "qt1_" + "A".repeat(43)));
  const modified = file.slice(0, 10) + (file[10] === "A" ? "B" : "A") + file.slice(11);
  assert.throws(() => compat.openSealed(modified, key));
  const duplicate = join(dir, "other.txt");
  assert.notEqual(seal(duplicate).status, 0);
  await assert.rejects(access(duplicate));
  assert.equal(await readFile(keyFile, "utf8"), key + "\n");
});

test("isolated guests get no host APIs and cannot contact private targets or use preview as a network proxy", async () => {
  const script = [
    "module.exports={platform:'边界', async search(){",
    "  if(typeof window!=='undefined'||typeof process!=='undefined'||typeof __TAURI_INTERNALS__!=='undefined')throw Error('host');",
    "  for(const target of ['http://127.0.0.1/', 'https://localhost/', 'https://example.org:1234/', 'file:///data']){",
    "    try { await fetch(target); } catch { continue; } throw Error('request');",
    "  }",
    "  return {data:[{id:'yes',title:'隔离'}]};",
    "}};",
  ].join("\n");
  const meta = await compat.inspect(script, 1106);
  let requests = 0;
  const result = await compat.data(script, meta, "search", {keyword:"test"}, () => { requests++; }, 1106);
  assert.equal(result.list[0].id, "yes");
  assert.equal(requests, 0);
  await assert.rejects(compat.inspect("require('node:fs')", 1103));
  await assert.rejects(compat.inspect("for (;;) {}", 1103), /超时/);
  assert.equal((await compat.inspect(script, 1102)).id, meta.id);
});

test("packaged browser VM works without Node and without browser networking", async () => {
  const code = await bundle();
  const context = { atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout, performance, crypto:globalThis.crypto };
  runInNewContext(code, context);
  const runtime = context.QuietMusicCompat;
  const manifest = await runtime.inspect(lx, 1104);
  assert.equal(manifest.format, "lx");
  const url = await runtime.play(lx, manifest, manifest.lines[0], song, "128", request, 1104);
  assert.equal(url, "https://media.example.org/wy/12/128k");
});
