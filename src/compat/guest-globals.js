// Initialize before CommonJS packages that reference these globals at import time.
import { Buffer } from "buffer";

globalThis.Buffer = Buffer;
globalThis.global = globalThis;
globalThis.TextEncoder = class {
  encode(value = "") { return new Uint8Array(Buffer.from(String(value), "utf8")); }
};
globalThis.TextDecoder = class {
  constructor(encoding = "utf-8") { this.encoding = encoding; }
  decode(value) { return Buffer.from(value || []).toString(this.encoding); }
};
