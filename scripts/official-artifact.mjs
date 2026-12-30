// Public verification only. Installing a file also requires verifying the
// signed inner script with the host's pinned key after opening QTENC1.
import { createHash, createPublicKey, verify } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

export const officialKey = "mOti+JoaX2Tn6VaP91E+TaYrth4oGaUqASv9Ot4NDcE=";
export const maxFileBytes = 4 * 1024 * 1024;
export const seal = "QTENC1";
export const digest = input => createHash("sha256").update(input).digest("hex");

const fields = ["id", "name", "platform", "format", "apiVersion", "versionCode",
  "versionName", "systems", "permissions", "notes"];
const receiptFields = [...fields, "file", "url", "size", "sha256", "revision", "seal", "keyId", "recipient", "grant"];

export function publicMetadata(manifest) {
  return Object.fromEntries(fields.filter(field => Object.hasOwn(manifest, field)).map(field => [field, manifest[field]]));
}

// Keep the signed JSON bytes intact across runtimes with different escaping rules.
export function receiptBody(entry) {
  const fields = receiptFields.filter(key => Object.hasOwn(entry, key));
  return JSON.stringify(Object.fromEntries(fields.map(key => [key, entry[key]])));
}

export const receiptText = body => "QuietMusic/official/receipt/v1\n" + body;

function validSignature(data, signature, publicKey) {
  if (typeof signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return false;
  const bytes = Buffer.from(signature, "base64");
  if (bytes.toString("base64") !== signature) return false;
  const key = createPublicKey({ format: "jwk", key: {
    kty: "OKP", crv: "Ed25519", x: Buffer.from(publicKey, "base64").toString("base64url"),
  } });
  return verify(null, Buffer.from(data), key, bytes);
}

// Receipts issued before automatic authorization have neither envelope field.
function validGrant(entry) {
  if (!Object.hasOwn(entry, "grant") && !Object.hasOwn(entry, "recipient")) return true;
  return typeof entry.recipient === "string" && /^[a-f0-9]{64}$/.test(entry.recipient) &&
    typeof entry.grant === "string" && /^[a-zA-Z0-9+/]{342}==$/.test(entry.grant) &&
    Buffer.from(entry.grant, "base64").toString("base64") === entry.grant;
}

export function verifyReceipt(entry, publicKey = officialKey) {
  if (entry?.seal !== seal || entry.format !== "script" || entry.apiVersion !== 2 ||
      !/^[a-z][a-z0-9_-]{0,31}$/.test(entry.platform) || entry.id !== "quietmusic." + entry.platform ||
      entry.file !== entry.id + ".qtplugin" || !Number.isSafeInteger(entry.versionCode) || entry.versionCode <= 0 ||
      !Number.isSafeInteger(entry.size) || entry.size <= 0 || entry.size > maxFileBytes ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) || !/^[a-f0-9]{64}$/.test(entry.revision) ||
      !/^[a-f0-9]{32}$/.test(entry.keyId) || !validGrant(entry) ||
      Object.keys(entry).some(key => !["receipt", "proof"].includes(key) && !receiptFields.includes(key)) ||
      entry.proof !== receiptBody(entry) ||
      !validSignature(receiptText(entry.proof), entry.receipt, publicKey)) {
    throw new Error("官方密文目录签名或字段无效");
  }
}

export function verifyArtifact(bytes, entry, publicKey = officialKey) {
  verifyReceipt(entry, publicKey);
  if (bytes.length !== entry.size || digest(bytes) !== entry.sha256) throw new Error("文件与官方目录不符");
  const text = bytes.toString("utf8");
  if (!text.startsWith(seal + ".")) throw new Error("官方发行文件必须加密");
  const encoded = text.slice(seal.length + 1);
  const data = Buffer.from(encoded, "base64url");
  if (data.length <= 28 || data.toString("base64url") !== encoded) throw new Error("官方密文格式错误");
  return data;
}

export function verifyInner(source, entry, publicKey = officialKey) {
  const start = "/*__QT_PLUGIN__";
  const end = source.indexOf("\n");
  const tail = source.lastIndexOf("/*__QT_SIGN__");
  if (!source.startsWith(start) || end <= start.length + 2 || end > 65536 ||
      !source.startsWith("*/", end - 2) || tail <= end + 1 || !source.endsWith("*/\n")) {
    throw new Error("官方插件签名结构不完整");
  }
  let meta;
  let block;
  try {
    block = JSON.parse(source.slice(tail + "/*__QT_SIGN__".length, -3));
    meta = JSON.parse(source.slice(start.length, end - 2));
  } catch {
    throw new Error("官方插件清单或签名格式错误");
  }
  if (block?.alg !== "ed25519" || !validSignature(source.slice(0, tail), block.sig, publicKey)) {
    throw new Error("官方插件签名无效");
  }
  if (meta?.format !== "script" || meta.apiVersion !== 2 || meta.id !== "quietmusic." + meta.platform ||
      (entry && !isDeepStrictEqual(publicMetadata(meta), publicMetadata(entry)))) {
    throw new Error("官方插件身份与目录不一致");
  }
  return meta;
}
