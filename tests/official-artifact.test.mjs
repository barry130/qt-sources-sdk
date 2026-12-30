import assert from "node:assert/strict";
import { createCipheriv, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import test from "node:test";
import { digest, receiptBody, receiptText, verifyArtifact, verifyInner } from "../scripts/official-artifact.mjs";
import { context, openSealed } from "../src/compat/sealed.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const issuer = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
const signature = data => sign(null, Buffer.from(data), privateKey).toString("base64");
const meta = {
  id: "quietmusic.demo", name: "示例 🎵", platform: "demo", format: "script", apiVersion: 2,
  versionCode: 2026123002, versionName: "2026.12.30.2", systems: [1101, 1103], permissions: ["network"],
};
const body = "/*__QT_PLUGIN__" + JSON.stringify({ ...meta, lines: [{ id: "demo:play" }] }) +
  "*/\nthrow new Error('verification must never run this script');\n";
const signed = body + "/*__QT_SIGN__" + JSON.stringify({ alg: "ed25519", sig: signature(body) }) + "*/\n";

function receipt(bytes, envelope = {}) {
  const entry = {
    ...meta, file: meta.id + ".qtplugin", url: "https://example.org/demo.qtplugin", size: bytes.length,
    sha256: digest(bytes), revision: digest(body), seal: "QTENC1", keyId: "a".repeat(32), ...envelope,
  };
  entry.proof = receiptBody(entry);
  entry.receipt = signature(receiptText(entry.proof));
  return entry;
}

test("the recipient and sealed file grant must be signed together or both absent on legacy files", () => {
  const payload = randomBytes(70);
  const bytes = Buffer.from("QTENC1." + payload.toString("base64url"));
  const recipient = digest("test recipient");
  const grant = randomBytes(256).toString("base64");
  const entry = receipt(bytes, { recipient, grant });
  assert.deepEqual(verifyArtifact(bytes, entry, issuer), payload);
  for (const invalid of [
    receipt(bytes, { recipient }), receipt(bytes, { grant }),
    receipt(bytes, { recipient, grant: "A".repeat(344) }),
    receipt(bytes, { recipient: "invalid", grant }),
    { ...entry, grant: randomBytes(256).toString("base64") },
    { ...entry, recipient: digest("other") },
  ]) {
    assert.throws(() => verifyArtifact(bytes, invalid, issuer), /签名/);
  }
});

test("the SDK independently verifies public receipts and the signed script inside QTENC1", () => {
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(context));
  const payload = Buffer.concat([nonce, cipher.update(signed), cipher.final(), cipher.getAuthTag()]);
  const bytes = Buffer.from("QTENC1." + payload.toString("base64url"));
  const entry = receipt(bytes);
  assert.deepEqual(verifyArtifact(bytes, entry, issuer), payload);
  assert.throws(() => verifyArtifact(bytes, entry), /签名/);
  const opened = openSealed(bytes.toString(), "qt1_" + key.toString("base64url"));
  assert.equal(verifyInner(opened, entry, issuer).lines[0].id, "demo:play");
  assert.throws(() => verifyInner(opened.replace("demo:play", "demo:other"), entry, issuer), /签名/);
  assert.throws(() => verifyInner(opened, { ...entry, permissions: [] }, issuer), /不一致/);
});

test("an edited receipt, a modified payload and cleartext masquerading as a sealed file are rejected", () => {
  const bytes = Buffer.from("QTENC1." + randomBytes(50).toString("base64url"));
  const entry = receipt(bytes);
  for (const change of [{ proof: entry.proof + " " }, { receipt: signature(entry.proof) }, { name: "其他" },
    { permissions: ["account"] }, { url: "https://example.org/other" }, { lines: [] }, { versionCode: 1 }]) {
    assert.throws(() => verifyArtifact(bytes, { ...entry, ...change }, issuer), /签名/);
  }
  const altered = Buffer.from(bytes);
  altered[15] ^= 1;
  assert.throws(() => verifyArtifact(altered, entry, issuer), /不符/);
  const clear = Buffer.from(signed);
  assert.throws(() => verifyArtifact(clear, receipt(clear), issuer), /加密/);
  const padded = Buffer.from(bytes + "=");
  assert.throws(() => verifyArtifact(padded, receipt(padded), issuer), /格式/);
});
