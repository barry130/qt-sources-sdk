// css-select 5 expects the type guards formerly re-exported by domutils 3.
// Keep the patched domutils 4 implementation and use domhandler's public guards.
export * from "domutils";
export { isTag, isCDATA, isText, isComment, isDocument, hasChildren } from "domhandler";
