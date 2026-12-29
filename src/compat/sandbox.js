import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";

let moduleReady;
let active = 0;
const waiting = [];
const maxParallel = 3;
const maxMessage = 2 * 1024 * 1024;
const acceptedHeaders = new Set(["accept", "accept-language", "content-type", "user-agent", "referer", "origin", "x-requested-with"]);
const responseHeaders = new Set(["content-type", "content-length", "date", "last-modified", "etag"]);

// Native clients independently check DNS and each redirect. Never copy host credentials
// or forward arbitrary request options from the guest.
export function publicUrl(text) {
  if (typeof text !== "string" || text.length > 16384 || /[\s\\\x00-\x1f]/.test(text)) return "";
  const parts = /^(https?):\/\/([a-z0-9.-]+)(?::(\d+))?(?:[/?#]|$)/i.exec(text);
  if (!parts || (parts[3] && parts[3] !== (parts[1].toLowerCase() === "https" ? "443" : "80"))) return "";
  const host = parts[2].toLowerCase();
  if (!/\.[a-z]{2,63}$/.test(host) || /\.(?:local|internal|localhost|lan|home|localdomain|arpa|invalid)$/.test(host)) return "";
  if (host.split(".").some(label => !label || /^-|-$/.test(label))) return "";
  return text;
}

function headersFrom(input, allow) {
  const out = {};
  for (const [name, value] of Object.entries(input || {})) {
    const lower = name.toLowerCase();
    if (allow.has(lower) && typeof value === "string" && value.length <= 2048 && !/[\r\n]/.test(value)) out[lower] = value;
  }
  return out;
}

async function anonymous(input, request) {
  const url = publicUrl(input.url);
  const method = String(input.method || "GET").toUpperCase();
  if (!url || !["GET", "POST", "HEAD"].includes(method) || !request) throw new Error();
  const options = { method, headers: headersFrom(input.headers, acceptedHeaders), timeoutMs: 4500, redirect: "manual" };
  if (input.body != null && method === "POST") {
    if (typeof input.body !== "string" || input.body.length > 256 * 1024) throw new Error();
    options.body = input.body;
  }
  const response = await request(url, options);
  return { statusCode: response.statusCode, headers: headersFrom(response.headers, responseHeaders), body: response.body };
}

// Each operation gets a new QuickJS heap. No guest objects or functions cross the VM
// boundary. In particular, property getters, stringification and promise callbacks run
// under the same interrupt and memory limits as the plugin source.
async function runVM(module, guest, source, input, request) {
  const runtime = module.newRuntime();
  runtime.setMemoryLimit(32 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  const deadline = Date.now() + (request ? 8000 : 3500);
  // Large MusicFree bundles can spend over 900 ms initializing a cold VM.
  // Only the initial evaluation gets a longer slice, charged to this call.
  const bundled = source.length >= 128 * 1024;
  let cpu = bundled ? 2400 : 1500;
  let slice = 0;
  let stopped = false;
  runtime.setInterruptHandler(() => stopped || Date.now() >= slice || Date.now() >= deadline);
  slice = deadline;
  const vm = runtime.newContext();
  const timers = new Map();
  let watchdog;
  let networkCount = 0;
  let inFlight = 0;
  let messages = 0;
  let result;
  let failed = "";
  let settle;
  let reject;
  const task = new Promise((resolve, fail) => { settle = resolve; reject = fail; });
  const stop = reason => {
    if (stopped) return;
    stopped = true;
    if (reason) reject(new Error(reason));
    else settle(result);
  };
  function step(code, sliceLimit = 900) {
    if (stopped) return;
    const start = Date.now();
    slice = start + Math.min(cpu, sliceLimit);
    try {
      if (code !== undefined) {
        const run = vm.evalCode(code, "plugin.js", { type: "global" });
        if (run.error) {
          run.error.dispose();
          return stop(Date.now() >= slice ? "插件执行超时" : "插件初始化失败，请检查语法和依赖");
        }
        run.value.dispose();
      }
      const jobs = runtime.executePendingJobs(32);
      if (jobs.error) {
        jobs.error.dispose();
        return stop("插件异步处理失败");
      }
      cpu -= Date.now() - start;
      if (failed) return stop(failed);
      if (result !== undefined) return stop();
      if (cpu <= 0 || Date.now() >= deadline) return stop("插件执行超时");
      if (runtime.hasPendingJob()) setTimeout(() => step(), 0);
    } catch {
      stop("插件运行超限或格式不兼容");
    }
  }
  function deliver(id, data) {
    if (stopped) return;
    const payload = JSON.stringify(data);
    const json = payload && payload.length <= maxMessage ? payload : '{"error":true}';
    step("globalThis.__receive(" + id + ",JSON.parse(" + JSON.stringify(json) + "))");
  }
  function accept(message) {
    if (++messages > 256) throw new Error();
    if (message.op === "finish") {
      if (message.error) failed = message.error === "module" ? "插件依赖当前不支持的模块" : "插件未提供该能力或处理失败";
      else result = message.value ?? null;
      return;
    }
    const id = message.id;
    if (!Number.isSafeInteger(id) || id < 1) throw new Error();
    if (message.op === "cancel") {
      clearTimeout(timers.get(id));
      timers.delete(id);
    } else if (message.op === "delay") {
      if (timers.size >= 32 || timers.has(id)) throw new Error();
      timers.set(id, setTimeout(() => {
        timers.delete(id);
        deliver(id, {});
      }, Math.min(5000, Math.max(0, Number(message.ms) || 0))));
    } else if (message.op === "http") {
      if (!request || ++networkCount > 12 || inFlight >= 4) {
        Promise.resolve().then(() => deliver(id, { error: true }));
        return;
      }
      inFlight++;
      anonymous(message, request).then(value => {
        inFlight--;
        deliver(id, value);
      }, () => {
        inFlight--;
        deliver(id, { error: true });
      }).catch(() => stop("插件响应无效"));
    } else throw new Error();
  }
  try {
    const entropy = vm.newFunction("entropy", () => {
      if (++messages > 256 || !globalThis.crypto?.getRandomValues) return vm.undefined;
      const bytes = globalThis.crypto.getRandomValues(new Uint8Array(256));
      return vm.newString(Array.from(bytes, x => x.toString(16).padStart(2, "0")).join(""));
    });
    vm.setProp(vm.global, "__entropy", entropy);
    entropy.dispose();
    const emit = vm.newFunction("post", handle => {
      try {
        if (vm.typeof(handle) !== "string") throw new Error();
        const raw = vm.getString(handle);
        if (raw.length > maxMessage) throw new Error();
        accept(JSON.parse(raw));
      } catch { failed = "插件消息无效或超出限制"; }
    });
    vm.setProp(vm.global, "__post", emit);
    emit.dispose();
    watchdog = setTimeout(() => stop("插件执行超时"), Math.max(1, deadline - Date.now()));
    step(guest);
    if (!stopped) step("__prepare(JSON.parse(" + JSON.stringify(JSON.stringify(input)) + ")," + JSON.stringify(source) + ");");
    if (!stopped) step("(function(){\n" + source + "\n}).call(globalThis);\n__run();", bundled ? 2000 : 900);
    return await task;
  } finally {
    stopped = true;
    clearTimeout(watchdog);
    for (const timer of timers.values()) clearTimeout(timer);
    vm.dispose();
    runtime.dispose();
  }
}

export async function sandbox(guest, source, input, request) {
  if (typeof WebAssembly !== "object") throw new Error("此系统 WebView 不支持隔离执行，请更新系统 WebView");
  if (active >= maxParallel) {
    if (waiting.length >= 16) throw new Error("插件任务繁忙，请稍后重试");
    await new Promise(resolve => waiting.push(resolve));
  }
  active++;
  try {
    moduleReady ??= newQuickJSWASMModuleFromVariant(variant).catch(error => {
      moduleReady = undefined;
      throw error;
    });
    return await runVM(await moduleReady, guest, source, input, request);
  } finally {
    active--;
    waiting.shift()?.();
  }
}
