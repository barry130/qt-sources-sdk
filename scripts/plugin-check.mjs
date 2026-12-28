#!/usr/bin/env node
import { readFileSync } from "node:fs";
import "../src/plugin-host.js";

if (!process.argv[2]) throw new Error("用法：qt-plugin-check <文件.qtplugin>");
const bytes = readFileSync(process.argv[2]);
if (bytes.length > 65536) throw new Error("HTTP 插件最多 64 KiB");
const manifest = JSON.parse(bytes.toString("utf8"));
if (manifest.format !== "http") throw new Error("作者工具仅验证声明式 HTTP 插件");
globalThis.QuietMusicHost.validateManifest(manifest);
console.log(manifest.id, manifest.versionName, manifest.lines.length, "条线路");
console.log("请求域名", manifest.domains.join(", "));
