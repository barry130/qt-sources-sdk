/**
 * @name 示例播放线路
 * @author 示例作者
 * @version 1.0.0
 */
const { on, send, EVENT_NAMES } = globalThis.lx;

on(EVENT_NAMES.request, async ({ action, source, info }) => {
  if (action !== "musicUrl" || source !== "wy") throw new Error("不支持的请求");
  const id = encodeURIComponent(info.musicInfo.songmid);
  return "https://music.example.org/media/" + id + "?quality=" + encodeURIComponent(info.type);
});

send(EVENT_NAMES.inited, {
  status: true,
  sources: { wy: { actions: ["musicUrl"], qualitys: ["128k", "320k"] } },
});
