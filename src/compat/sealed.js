// QTENC1. + unpadded base64url(nonce || authenticated ciphertext || tag).
// The release key is never part of the envelope or the plugin manifest.
import { gcm } from "@noble/ciphers/aes.js";
import { Buffer } from "buffer";

export const prefix = "QTENC1.";
export const context = "QuietMusic/qtplugin/A256GCM/v1";
export const maxBytes = 4194304;

export function encode(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decode(text) {
  if (!/^[\w-]+$/.test(text)) throw new Error("编码无效");
  const bytes = Buffer.from(text, "base64");
  if (encode(bytes) !== text) throw new Error("编码无效");
  return new Uint8Array(bytes);
}

export function openSealed(file, unlockCode) {
  if (!file.startsWith(prefix) || file.length > maxBytes) throw new Error("请选择不超过 4 MiB 的加密插件");
  let key;
  let plaintext;
  try {
    const code = unlockCode.trim();
    if (!/^qt1_[\w-]{43}$/.test(code)) throw new Error();
    key = decode(code.slice(4));
    const bytes = decode(file.slice(prefix.length));
    if (bytes.length <= 28 || key.length !== 32) throw new Error();
    const aad = new Uint8Array(Buffer.from(context));
    plaintext = gcm(key, bytes.subarray(0, 12), aad).decrypt(bytes.subarray(12));
    const buffer = Buffer.from(plaintext.buffer, plaintext.byteOffset, plaintext.byteLength);
    const text = buffer.toString("utf8");
    if (!Buffer.from(text).equals(buffer) || text.startsWith(prefix)) throw new Error();
    return text;
  } catch {
    throw new Error("解锁码不正确或插件已损坏");
  } finally {
    key?.fill(0);
    plaintext?.fill(0);
  }
}
