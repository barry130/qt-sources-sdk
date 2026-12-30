import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { bundle } from "./build-compat.mjs";
import { utsSource } from "./uts-source.mjs";

await bundle();
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8").replaceAll("\r\n", "\n").trimEnd();
const source = read("src/plugin-host.js");
const notices = read("dist/compat-licenses.txt");
const mirrors = [
  ["qt-pc/src-tauri/src/plugin_host.js", source],
  ["qt-uniappx/services/plugin-host.uts", utsSource(source, "pluginHostSource").trimEnd()],
  ["qt-pc/src-tauri/src/compat_runtime.js", read("dist/compat-runtime.js")],
  ["qt-uniappx/services/plugin-compat.uts", read("dist/plugin-compat.uts")],
  ["qt-pc/src-tauri/licenses/plugin-compat.txt", notices],
  ["qt-uniappx/static/plugin-compat-licenses.txt", notices],
];
for (const [relative, body] of mirrors) {
  const path = fileURLToPath(new URL("../../" + relative, import.meta.url));
  if (process.argv.includes("--check")) {
    if (readFileSync(path, "utf8").replaceAll("\r\n", "\n").trimEnd() !== body) throw new Error("需同步 " + relative);
  } else writeFileSync(path, body + "\n");
}
