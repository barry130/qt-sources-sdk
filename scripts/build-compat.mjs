import { build } from "esbuild";
import { utsSource } from "./uts-source.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const config = {
  absWorkingDir: root, bundle: true, write: false, minify: true, target: "es2020",
  platform: "browser", format: "iife", charset: "ascii", legalComments: "inline",
  // These JS bundles are embedded verbatim in both clients. Do not inherit
  // implicit directives from the TypeScript declaration project's tsconfig.
  tsconfigRaw: {},
  metafile: true,
};

export function buildGuest() {
  const adapter = resolve(root, "src/compat/dom-adapter.js");
  return build({ ...config, entryPoints: ["src/compat/guest.js"], external: ["crypto"], plugins: [{
    name: "css-select-adapter",
    setup(builder) {
      builder.onResolve({ filter: /^domutils$/ }, args => args.importer === adapter ? undefined : { path: adapter });
    },
  }] });
}

async function licenses(inputs) {
  const packages = new Set(inputs.map(path => path.match(/^(?:node_modules\/(?:@[^/]+\/)?[^/]+\/)*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean));
  const result = [];
  for (const dir of [...packages].sort()) {
    const pkg = JSON.parse(await readFile(resolve(root, dir, "package.json"), "utf8"));
    let license;
    for (const file of ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE-MIT", "LICENSE-MIT.txt", "LICENCE", "License.md"]) {
      try { license = await readFile(resolve(root, dir, file), "utf8"); break; }
      catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    if (!license && pkg.name === "boolbase" && pkg.version === "1.0.0") {
      // The npm tarball omits the ISC license from github.com/fb55/boolbase.
      license = await readFile(resolve(root, "scripts/licenses/boolbase.txt"), "utf8");
    }
    if (!license) throw new Error("Missing license: " + pkg.name);
    result.push(pkg.name + " " + pkg.version + "\n\n" + license.replaceAll("\r\n", "\n").replace(/[ \t]+$/gm, "").trim());
  }
  return result.join("\n\n----------------------------------------\n\n") + "\n";
}

export async function bundle() {
  const guest = await buildGuest();
  // Single-file QuickJS stores WASM in a multiline literal. Avoid newline conversion
  // in Git, the HTML parser and native source generators.
  const runtime = await build({ ...config, entryPoints: ["src/compat/browser.js"],
    supported: { "template-literal": false },
    define: { QT_GUEST_SOURCE: JSON.stringify(guest.outputFiles[0].text) } });
  const script = runtime.outputFiles[0].text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g,
    ch => "\\x" + ch.charCodeAt(0).toString(16).padStart(2, "0"));
  if (/<\/script/i.test(script)) throw new Error("Unsafe HTML script terminator");
  const notices = await licenses([...Object.keys(guest.metafile.inputs), ...Object.keys(runtime.metafile.inputs)]);
  const file = resolve(root, "dist/compat-runtime.js");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, script);
  await writeFile(resolve(root, "dist/plugin-compat.uts"), utsSource(script, "pluginCompatSource"));
  await writeFile(resolve(root, "dist/compat-licenses.txt"), notices);
  console.log("QuickJS guest", guest.outputFiles[0].contents.length, "bytes, runtime", script.length, "bytes");
  return script;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await bundle();
