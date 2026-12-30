#!/usr/bin/env node
import { readFile, stat } from "node:fs/promises";
import { maxBytes, openSealed, prefix } from "../src/compat/sealed.js";
import { inspectSource } from "./plugin-input.mjs";

const usage = "用法：qt-plugin-check <文件.js|.qtplugin|订阅.json> [--key-file <解锁码文件>]";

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

async function check([file, option, keyFile, ...extra]) {
  if (!file || extra.length || (option && (option !== "--key-file" || !keyFile))) throw new Error(usage);
  let source = await readText(file, maxBytes);
  if (source.startsWith(prefix)) {
    if (!keyFile) throw new Error("加密插件需要 --key-file <解锁码文件>");
    source = openSealed(source, await readText(keyFile, 128));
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
  console.error(error.code === "ENOENT" ? "找不到插件或解锁码文件" : error.message);
  process.exitCode = 1;
});
