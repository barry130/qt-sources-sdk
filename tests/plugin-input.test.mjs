import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { inspectSource } from "../scripts/plugin-input.mjs";

const item = { name: "电台", url: "https://music.example.org/a.js", version: "1.0.0" };
const inspect = data => inspectSource(JSON.stringify(data), { allowSubscription: true });

test("MusicFree indexes validate every entry before deduplicating trimmed URLs", async () => {
  const duplicate = { ...item, url: " " + item.url + " ", sha256: "AF".repeat(32) };
  const result = await inspect({ plugins: [item, duplicate, { name: "乙", url: "https://music.example.org/b.js" }] });
  assert.deepEqual(result, { subscriptions: 2 });
  await assert.rejects(inspect({ plugins: [item, { ...duplicate, sha256: "bad" }] }), /第 2 项.*SHA-256/);
  for (const plugins of [null, {}, [], Array(129).fill(item)]) {
    await assert.rejects(inspect({ plugins }), /128/);
  }
  const long = Array.from({ length: 128 }, (_, i) => ({ name: "电台", url: item.url + "?id=" + i + "&x=" + "x".repeat(500) }));
  assert.deepEqual(await inspect({ plugins: long }), { subscriptions: 128 });
});

test("feeds cannot masquerade as an API 2 descriptor or a versioned catalog", async () => {
  for (const key of ["format", "apiVersion", "schema", "hostApiVersion"]) {
    await assert.rejects(inspect({ plugins: [item], [key]: null }));
  }
  for (const invalid of [null, [], { plugins: [item] }, { ...item, name: "  " }, { ...item, name: "甲".repeat(121) },
    { ...item, version: 2 }, { ...item, version: "v".repeat(65) }, { ...item, sha256: null }]) {
    await assert.rejects(inspect({ plugins: [invalid] }), /第 1 项/);
  }
  for (const url of ["http://music.example.org", "https://user@music.example.org", "https://127.0.0.1/",
    "https://example.local", "https://music.example.org:8080/", item.url + "#fragment", item.url + "字".repeat(1400)]) {
    await assert.rejects(inspect({ plugins: [{ ...item, url }] }), /HTTPS/);
  }
  for (const source of ["/*__QT_PACK__{}*/", "/*__QT_PLUGIN__{}*/", "QTENC1.invalid", "{}", " "]) {
    await assert.rejects(inspectSource(source));
  }
});

test("CLI checks an index offline and only writes a key and ciphertext for a valid single plugin", async t => {
  const dir = await mkdtemp(join(tmpdir(), "qt-author-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = join(dir, "feed.json");
  const output = join(dir, "plugin.qtplugin");
  const key = join(dir, "unlock.txt");
  const cli = (name, ...args) => {
    const file = fileURLToPath(new URL("../scripts/plugin-" + name + ".mjs", import.meta.url));
    return spawnSync(process.execPath, [file, ...args], { encoding: "utf8" });
  };
  await writeFile(input, JSON.stringify({ plugins: [{ ...item, url: item.url + "?ticket=private-value" }] }));
  const report = cli("check", input);
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /MusicFree 订阅 1/);
  assert.doesNotMatch(report.stdout + report.stderr, /private-value/);
  const reject = cli("encrypt", input, output, key);
  assert.notEqual(reject.status, 0);
  assert.match(reject.stderr, /逐个加密/);
  await assert.rejects(access(output), { code: "ENOENT" });
  await assert.rejects(access(key), { code: "ENOENT" });

  const example = fileURLToPath(new URL("../examples/radio.qtplugin", import.meta.url));
  const http = await readFile(example, "utf8");
  await assert.rejects(inspectSource(http.padEnd(65537)), /64 KiB/);
  const sealed = cli("encrypt", example, output, key);
  assert.equal(sealed.status, 0, sealed.stderr);
  const check = cli("check", output, "--key-file", key);
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /^http demo.radio /);
});
