import { createCompat } from "../src/compat/runtime.js";
import { publicUrl } from "../src/compat/sandbox.js";
import { maxBytes, prefix } from "../src/compat/sealed.js";
import { buildGuest } from "./build-compat.mjs";
import "../src/plugin-host.js";

// A subscription is a list of download hints, never a trusted manifest. Check the
// common desktop/mobile limits without resolving, downloading or printing URLs.
function subscriptionCount(items) {
  if (!Array.isArray(items) || !items.length || items.length > 128) {
    throw new Error("MusicFree 订阅需包含 1 至 128 个插件");
  }
  const urls = new Set();
  for (const [index, item] of items.entries()) {
    const label = "MusicFree 订阅第 " + (index + 1) + " 项";
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    const url = typeof item?.url === "string" ? item.url.trim() : "";
    if (!name || name.length > 120 || (item.version !== undefined &&
        (typeof item.version !== "string" || item.version.trim().length > 64))) {
      throw new Error(label + "的名称或版本无效");
    }
    if (!/^https:\/\//i.test(url) || !publicUrl(url) || url.includes("#") || Buffer.byteLength(url) > 4096) {
      throw new Error(label + "需要公网 HTTPS 地址");
    }
    if (item.sha256 !== undefined && (typeof item.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(item.sha256))) {
      throw new Error(label + "的 SHA-256 无效");
    }
    urls.add(url);
  }
  return urls.size;
}

function readObject(text) {
  if (!text.startsWith("{")) return null;
  try {
    return JSON.parse(text);
  } catch {
    // JavaScript can start with a block. Only the isolated guest may evaluate it.
    return null;
  }
}

export async function inspectSource(source, { allowSubscription = false } = {}) {
  const text = source.trimStart();
  if (!text || text.startsWith(prefix) || /^\/\*__QT_(?:PACK|PLUGIN)__/.test(text)) {
    throw new Error("请选择未加密的声明式 HTTP、LX 或 MusicFree 插件");
  }
  const bytes = Buffer.byteLength(source);
  if (bytes > maxBytes) throw new Error("插件文件超过 4 MiB");
  let manifest = readObject(text);
  if (manifest) {
    if ("plugins" in manifest && !["schema", "hostApiVersion", "apiVersion", "format"].some(key => key in manifest)) {
      if (!allowSubscription) throw new Error("请逐个加密插件，订阅目录需保留为 JSON");
      return { subscriptions: subscriptionCount(manifest.plugins) };
    }
    if (manifest.format !== "http") throw new Error("请选择声明式 HTTP 插件或 MusicFree 订阅");
    if (bytes > 65536) throw new Error("HTTP 插件最多 64 KiB");
  } else {
    const guest = await buildGuest();
    manifest = await createCompat(guest.outputFiles[0].text).inspect(source, 1103);
  }
  return { manifest: globalThis.QuietMusicHost.validateManifest(manifest) };
}
