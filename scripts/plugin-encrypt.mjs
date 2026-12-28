#!/usr/bin/env node
import { createCipheriv, randomBytes } from "node:crypto";
import { readFile, writeFile, stat, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { context, maxBytes, prefix } from "../src/compat/sealed.js";

async function encrypt([input, output, keyFile, ...extra]) {
  if (!input || !output || !keyFile || extra.length) {
    throw new Error("用法：qt-plugin-encrypt <源文件.js|.qtplugin> <输出.qtplugin> <解锁码文件>");
  }
  if (new Set([input, output, keyFile].map(path => resolve(path))).size !== 3 || !output.endsWith(".qtplugin")) {
    throw new Error("请指定独立的输入文件、.qtplugin 输出及解锁码文件");
  }
  if ((await stat(input)).size > maxBytes) throw new Error("插件文件过大");
  const data = await readFile(input);
  const source = new TextDecoder("utf-8", { fatal: true }).decode(data);
  if (!source.trim() || source.trimStart().startsWith(prefix)) throw new Error("请选择未加密的插件");
  const key = randomBytes(32);
  try {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(context));
    const payload = Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
    const envelope = prefix + payload.toString("base64url");
    if (envelope.length > maxBytes) throw new Error("加密后超过 4 MiB，请缩小插件");
    // Never overwrite an existing release or accept a key via process arguments.
    await writeFile(keyFile, "qt1_" + key.toString("base64url") + "\n", { flag: "wx", mode: 0o600 });
    try {
      await writeFile(output, envelope, { flag: "wx", mode: 0o600 });
    } catch (error) {
      await unlink(keyFile);
      throw error;
    }
    console.log("已加密，请单独保管并通过其他渠道交付解锁码文件。");
  } finally {
    key.fill(0);
    data.fill(0);
  }
}

encrypt(process.argv.slice(2)).catch(error => {
  console.error(error.code === "EEXIST" ? "输出文件已存在，请更换路径" : error.message);
  process.exitCode = 1;
});
