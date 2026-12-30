#!/usr/bin/env node
import { readFile, stat } from "node:fs/promises";
import { digest, verifyArtifact, verifyInner } from "./official-artifact.mjs";
import { maxBytes, openSealed, prefix } from "../src/compat/sealed.js";
import { inspectSource } from "./plugin-input.mjs";

const usage = "用法：qt-plugin-check <文件.js|.qtplugin|订阅.json> [--key-file <解锁码文件>] 或 qt-plugin-check <官方密文文件> --catalog <plugins.json>";

async function readBytes(path, limit) {
  if ((await stat(path)).size > limit) throw new Error("文件大小超出限制");
  const bytes = await readFile(path);
  if (bytes.length > limit) throw new Error("文件大小超出限制");
  return bytes;
}

async function readText(path, limit) {
  const bytes = await readBytes(path, limit);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } finally {
    bytes.fill(0);
  }
}

async function check([file, option, keyFile, ...extra]) {
  if (!file || extra.length || (option && (!["--key-file", "--catalog"].includes(option) || !keyFile))) throw new Error(usage);
  if (option === "--catalog") {
    const catalog = JSON.parse(await readText(keyFile, maxBytes));
    if (catalog?.schema !== 4 || catalog.hostApiVersion !== 2 || !Array.isArray(catalog.plugins)) {
      throw new Error("需要官方 API 2 发行目录");
    }
    const bytes = await readBytes(file, maxBytes);
    const hash = digest(bytes);
    const matches = catalog.plugins.filter(entry => entry?.sha256 === hash);
    if (matches.length !== 1) throw new Error("官方目录未唯一登记该文件");
    const entry = matches[0];
    verifyArtifact(bytes, entry);
    console.log(entry.id, entry.versionName, "密文摘要及官方目录签名已验证");
    return;
  }
  let source = await readText(file, maxBytes);
  if (source.startsWith(prefix)) {
    if (!keyFile) throw new Error("加密插件需要 --key-file <解锁码文件>");
    source = openSealed(source, await readText(keyFile, 128));
    if (source.startsWith("/*__QT_PLUGIN__")) {
      const meta = verifyInner(source);
      const checked = globalThis.QuietMusicHost.validateManifest(meta);
      console.log(checked.id, checked.versionName, checked.lines.length, "条线路，官方签名已验证");
      return;
    }
  } else if (keyFile) {
    throw new Error("--key-file 仅用于加密插件");
  }
  const { manifest: checked, subscriptions } = await inspectSource(source, { allowSubscription: !keyFile });
  if (subscriptions) {
    console.log("MusicFree 订阅", subscriptions, "个不同的下载地址（仅校验目录）");
    return;
  }
  console.log(checked.format, checked.id, checked.versionName, checked.lines.length, "条线路");
  if (checked.format === "http") console.log("请求域名", checked.domains.join(", "));
}

check(process.argv.slice(2)).catch(error => {
  if (error instanceof SyntaxError) console.error("文件格式错误");
  else console.error(error.code === "ENOENT" ? "找不到插件、目录或解锁码文件" : error.message);
  process.exitCode = 1;
});
