#!/usr/bin/env node
import { readFile, stat } from "node:fs/promises";
import { createCompat } from "../src/compat/runtime.js";
import { maxBytes, openSealed, prefix } from "../src/compat/sealed.js";
import { buildGuest } from "./build-compat.mjs";
import "../src/plugin-host.js";

const usage = "用法：qt-plugin-check <文件.js|.qtplugin> [--key-file <解锁码文件>]";

async function readText(path, limit) {
  if ((await stat(path)).size > limit) throw new Error("文件大小超出限制");
  const bytes = await readFile(path);
  if (bytes.length > limit) throw new Error("文件大小超出限制");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } finally {
    bytes.fill(0);
  }
}

function httpManifest(source) {
  const text = source.trimStart();
  if (text.startsWith("/*__QT_PACK__") || text.startsWith("/*__QT_PLUGIN__")) {
    throw new Error("请选择声明式 HTTP、LX 或 MusicFree 插件");
  }
  if (!text.startsWith("{")) return null;
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return null;
  }
  if (Buffer.byteLength(source) > 65536) throw new Error("HTTP 插件最多 64 KiB");
  if (manifest.format !== "http") throw new Error("请选择声明式 HTTP 插件");
  return manifest;
}

async function check([file, option, keyFile, ...extra]) {
  if (!file || extra.length || (option && (option !== "--key-file" || !keyFile))) throw new Error(usage);
  let source = await readText(file, maxBytes);
  if (source.startsWith(prefix)) {
    if (!keyFile) throw new Error("加密插件需要 --key-file <解锁码文件>");
    source = openSealed(source, await readText(keyFile, 128));
  } else if (keyFile) {
    throw new Error("--key-file 仅用于加密插件");
  }
  let manifest = httpManifest(source);
  if (!manifest) {
    const guest = await buildGuest();
    manifest = await createCompat(guest.outputFiles[0].text).inspect(source, 1103);
  }
  const checked = globalThis.QuietMusicHost.validateManifest(manifest);
  console.log(checked.format, checked.id, checked.versionName, checked.lines.length, "条线路");
  if (checked.format === "http") console.log("请求域名", checked.domains.join(", "));
}

check(process.argv.slice(2)).catch(error => {
  console.error(error.code === "ENOENT" ? "找不到插件或解锁码文件" : error.message);
  process.exitCode = 1;
});
