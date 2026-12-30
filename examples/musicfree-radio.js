// MusicFree 以 CommonJS 导出平台。仅在用户发起搜索时请求服务。
const axios = require("axios").default;

module.exports = {
  platform: "示例电台",
  author: "示例作者",
  version: "1.0.0",
  supportedSearchType: ["music"],
  qualities: ["low", "standard"],
  async search(query, page, type) {
    if (type !== "music") return { isEnd: true, data: [] };
    const { data } = await axios.get("https://music.example.org/search", { params: { q: query, page } });
    return {
      isEnd: !data.hasMore,
      data: data.results.map(row => ({
        id: String(row.key), title: row.title, artist: row.artist,
        duration: row.seconds, artwork: row.cover,
      })),
    };
  },
  async getMediaSource(song, quality) {
    const id = encodeURIComponent(song.id);
    return { url: "https://music.example.org/media/" + id + "?quality=" + encodeURIComponent(quality) };
  },
};
