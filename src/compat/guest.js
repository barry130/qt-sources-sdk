// This bundle is evaluated only inside QuickJS. All mutable globals belong to the guest.
import "./guest-globals.js";
import { Buffer } from "buffer";
import CryptoJS from "crypto-js";
import qs from "qs";
import dayjs from "dayjs";
import he from "he";
import bigint from "big-integer";
import * as cheerio from "cheerio/slim";
import { zlibSync, unzlibSync, gzipSync, gunzipSync, inflateSync, deflateSync } from "fflate";

const send = value => globalThis.__post(JSON.stringify(value));
const pending = new Map();
let seq = 0;
let call;
let setup;
let handler;
let loadError = "";
let inited;
const init = new Promise(resolve => { inited = resolve; });
const noop = () => {};
const text = value => value == null ? "" : String(value);

function dispatch(op, payload, done) {
  const id = ++seq;
  pending.set(id, done);
  send({ ...payload, id, op });
  return id;
}

globalThis.__receive = (id, value) => {
  const done = pending.get(id);
  pending.delete(id);
  if (done) done(value);
};
globalThis.setTimeout = (fn, ms, ...args) => dispatch("delay", { ms }, () => fn(...args));
globalThis.clearTimeout = id => {
  if (pending.delete(id)) send({ op: "cancel", id });
};
globalThis.console = { log: noop, info: noop, warn: noop, error: noop, debug: noop, trace: noop, clear: noop };
globalThis.atob = value => Buffer.from(value, "base64").toString("binary");
globalThis.btoa = value => Buffer.from(value, "binary").toString("base64");

function randomBytes(size) {
  if (!Number.isInteger(size) || size < 0 || size > 4096) throw new Error("size");
  const output = Buffer.alloc(size);
  for (let i = 0; i < size; i += 256) {
    const bytes = globalThis.__entropy();
    if (!bytes) throw new Error("entropy unavailable");
    Buffer.from(bytes, "hex").copy(output, i);
  }
  return output;
}
const words = data => CryptoJS.enc.Hex.parse(Buffer.from(data).toString("hex"));
function aesEncrypt(data, mode, key, iv) {
  const alg = String(mode).toLowerCase().split("-").pop();
  if (alg !== "cbc" && alg !== "ecb") throw new Error("unsupported AES mode");
  const options = { mode: alg === "cbc" ? CryptoJS.mode.CBC : CryptoJS.mode.ECB, padding: CryptoJS.pad.Pkcs7 };
  if (alg === "cbc") options.iv = words(iv);
  const encrypted = CryptoJS.AES.encrypt(words(data), words(key), options);
  return Buffer.from(encrypted.ciphertext.toString(CryptoJS.enc.Hex), "hex");
}
const zip = fn => async data => Buffer.from(fn(Buffer.from(data)));
const zlib = { inflate: zip(unzlibSync), deflate: zip(zlibSync), gzip: zip(gzipSync), gunzip: zip(gunzipSync),
  inflateRaw: zip(inflateSync), deflateRaw: zip(deflateSync) };
const bytes = {
  from: (value, encoding) => Buffer.from(value, encoding),
  bufToString: (buf, encoding) => Buffer.from(buf).toString(encoding),
  toHex: buf => Buffer.from(buf).toString("hex"), fromHex: data => Buffer.from(data, "hex"),
  toBase64: buf => Buffer.from(buf).toString("base64"), fromBase64: data => Buffer.from(data, "base64"),
};

function request(url, options, callback) {
  if (typeof options === "function") { callback = options; options = {}; }
  const config = options || {};
  const headers = { ...config.headers };
  let body = config.body ?? config.data;
  if (config.form) {
    body = qs.stringify(config.form);
    headers["content-type"] = "application/x-www-form-urlencoded";
  } else if (body != null && typeof body !== "string") {
    body = JSON.stringify(body);
    headers["content-type"] ??= "application/json";
  }
  const id = dispatch("http", { url, method: config.method, headers, body }, response => {
    if (response.error) return callback(new Error("request failed"));
    callback(null, response, response.body);
  });
  const cancel = () => pending.delete(id);
  cancel.abort = cancel;
  return cancel;
}

function axiosClient(defaults = {}) {
  const client = (args, config) => new Promise((resolve, reject) => {
    const spec = typeof args === "string" ? { ...config, url: args } : args;
    const options = { ...defaults, ...spec, headers: { ...defaults.headers, ...spec?.headers } };
    let url = options.url;
    if (options.baseURL && !/^https?:\/\//i.test(url)) url = options.baseURL.replace(/\/$/, "") + "/" + url.replace(/^\//, "");
    const query = qs.stringify(options.params);
    if (query) url += (url.includes("?") ? "&" : "?") + query;
    request(url, options, (error, res) => {
      if (error) return reject(error);
      const data = res.body;
      const response = { data, status: res.statusCode, headers: res.headers, config: options };
      const ok = options.validateStatus ? options.validateStatus(response.status) : response.status >= 200 && response.status < 300;
      if (ok) resolve(response);
      else reject(Object.assign(new Error("http"), { response }));
    });
  });
  client.request = client;
  client.get = (url, options) => client(url, { ...options, method: "GET" });
  client.head = (url, options) => client(url, { ...options, method: "HEAD" });
  client.post = (url, data, options) => client(url, { ...options, method: "POST", data });
  client.create = config => axiosClient({ ...defaults, ...config });
  client.defaults = defaults;
  client.default = client;
  return client;
}
const axios = axiosClient();
globalThis.fetch = async (url, options = {}) => {
  const res = await axios({ ...options, url, data: options.body, validateStatus: () => true });
  const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
  return { ok: res.status >= 200 && res.status < 300, url, status: res.status,
    headers: { get: key => res.headers[key.toLowerCase()] ?? null },
    json: async () => JSON.parse(body), text: async () => body,
    arrayBuffer: async () => Uint8Array.from(Buffer.from(body)).buffer };
};
const modules = new Map(Object.entries({ axios, qs, "querystring": qs, dayjs, he, cheerio, "big-integer": bigint, buffer: { Buffer },
  "crypto-js": CryptoJS, zlib }));
globalThis.require = id => {
  if (modules.has(id)) return modules.get(id);
  if (id.startsWith("crypto-js/")) {
    const name = id.slice(10).toLowerCase();
    const match = Object.keys(CryptoJS).find(key => key.toLowerCase() === name);
    if (match) return CryptoJS[match];
  }
  loadError = "module";
  throw new Error("unsupported module");
};
globalThis.module = { exports: {} };
globalThis.exports = globalThis.module.exports;
globalThis.__prepare = (data, rawScript) => {
  call = data;
  const events = { request: "request", inited: "inited", updateAlert: "updateAlert", showConfigView: "showConfigView" };
  globalThis.lx = {
    EVENT_NAMES: events, version: "2.0.0", apiVersion: "1.3.0", env: data.mobile ? "mobile" : "desktop",
    currentScriptInfo: { ...data.header, rawScript },
    on(name, fn) { if (name === events.request) handler = fn; },
    send(name, value) {
      if (name === events.inited) { setup = value; inited(); }
      return Promise.resolve();
    },
    request,
    utils: {
      crypto: { md5: input => CryptoJS.MD5(words(input)).toString(), randomBytes, aesEncrypt },
      buffer: bytes, zlib, base64: { encode: bytes.toBase64, decode: bytes.fromBase64 },
      serialize: JSON.stringify, deserialize: JSON.parse, parseQuery: url => qs.parse(url.split("?")[1] || ""),
      log: noop, toast: noop,
    },
  };
  globalThis.env = { os: data.os, platform: data.mobile ? "mobile" : "desktop", getUserVariables: () => ({}), appVersion: data.version || "" };
};

async function execute() {
  const plugin = globalThis.module.exports?.default || globalThis.module.exports;
  const method = call.method;
  if (setup || handler || !plugin?.platform) {
    if (!setup && (handler || call.format === "lx" || call.header?.name)) await init;
    if (!setup || setup.status === false || typeof handler !== "function") throw new Error("lx");
    if (method === "inspect") return { format: "lx", sources: setup.sources, name: setup.name, version: setup.version };
    if (call.format !== "lx") throw new Error("identity");
    const { source, type, info } = call;
    globalThis.lx.currentMusicInfo = info;
    const result = await handler({ action: method, source, info: { musicInfo: info, type }, musicInfo: info, type, quality: type });
    if (method === "musicUrl") return { url: typeof result === "string" ? result : result?.url };
    return result;
  }
  if (method === "inspect") {
    const names = ["search", "getMediaSource", "getLyric", "getMusicInfo", "getAlbumInfo", "getMusicSheetInfo", "getPlaylistInfo", "getArtistWorks", "getTopLists", "getTopListDetail", "getRecommendPlaylistTags", "getRecommendPlaylistsByTag", "getRecommendSheetTags", "getRecommendSheetsByTag"];
    return { format: "musicfree", name: text(plugin.platform), author: text(plugin.author), version: text(plugin.version),
      methods: names.filter(key => typeof plugin[key] === "function"), types: plugin.supportedSearchType, qualitys: plugin.qualitys || plugin.qualities };
  }
  if (call.format !== "musicfree" || plugin.platform !== call.name) throw new Error("identity");
  if (method === "getMediaSource") {
    const [song, quality] = call.args;
    const inline = song.source?.[quality] ?? song.qualities?.[quality];
    let res;
    try { res = await plugin.getMediaSource?.(song, quality); }
    catch (error) { if (!inline?.url && !(quality === "low" && song.url)) throw error; }
    const url = (typeof res === "string" ? res : res?.url) || inline?.url || (quality === "low" ? song.url : "");
    return { url, quality: res?.quality || quality };
  }
  if (typeof plugin[method] !== "function") throw new Error("method");
  return plugin[method](...call.args);
}

globalThis.__run = () => execute().then(
  value => send({ op: "finish", value }),
  err => send({ op: "finish", reason: String(err), stack: err?.stack, error: loadError || "failed" }),
);
