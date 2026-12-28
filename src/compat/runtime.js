import { sha256 } from "@noble/hashes/sha2.js";
import { Buffer } from "buffer";
import { publicUrl, sandbox } from "./sandbox.js";
import { maxBytes, openSealed, prefix } from "./sealed.js";

const systems = [1101, 1102, 1103, 1104, 1105, 1106];
const devices = ["android", "ios", "windows", "linux", "macos", "harmony"];
const lxPlatforms = { wy: "wyy", tx: "qq", kw: "kw", kg: "kg", mg: "migu" };
const lxTiers = { "128": "128k", "320": "320k", flac: "flac", flac24bit: "flac24bit" };
const mfTiers = { "128": "low", "320": "standard", flac: "high", flac24bit: "super" };
const searchTypes = { search: "music", searchArtists: "artist", searchAlbums: "album", searchPlaylists: "playlist" };
const list = value => Array.isArray(value) ? value : [];
const text = (value, length = 512) => typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, length) : "";
const required = (value, message) => { if (!value) throw new Error(message); };
const digest = value => Buffer.from(sha256(Buffer.from(value))).toString("hex");

function headerOf(source) {
  const head = source.slice(0, 8192);
  const field = name => text(new RegExp("(?:^|[\\s*])@" + name + "[ \\t]+([^\\r\\n*]+)", "i").exec(head)?.[1], 128);
  return { name: field("name"), version: field("version"), author: field("author"), description: field("description"), homepage: field("homepage") };
}

function versionNumber(name) {
  const parts = /^v?(\d{1,8})(?:\.(\d{1,3}))?(?:\.(\d{1,3}))?/i.exec(name);
  if (!parts) return 1;
  return Math.max(1, Number(parts[1]) * 1000000 + Number(parts[2] || 0) * 1000 + Number(parts[3] || 0));
}

function tiers(map, declared) {
  const formats = list(declared).map(item => text(item).toLowerCase());
  return Object.keys(map).filter(key => !formats.length || formats.includes(key) || formats.includes(map[key]));
}

function manifest(result, header) {
  const lx = result?.format === "lx";
  required(lx || result?.format === "musicfree", "未识别到 LX 或 MusicFree 接口");
  const kind = lx ? "lx" : "mf";
  const name = text(lx ? header.name || result.name : result.name, 90);
  required(name, "插件缺少名称，LX 请填写 @name");
  const author = text(result.author || header.author, 120);
  const hash = digest(JSON.stringify([kind, name, author])).slice(0, 20);
  const versionName = text(result.version || header.version, 64) || "1.0.0";
  const id = kind + "." + hash;
  const platform = kind + "_" + hash;
  const meta = { format: result.format, id, platform, name, short: name.slice(0, 8), apiVersion: 2,
    versionCode: versionNumber(versionName), versionName, author, permissions: ["network"], systems,
    notes: header.description ? [header.description] : [], features: {}, lines: [], latestUsesOffset: false };
  if (lx) {
    for (const [source, targetPlatform] of Object.entries(lxPlatforms)) {
      const config = result.sources?.[source];
      if (!config || !list(config.actions).includes("musicUrl")) continue;
      const qualities = tiers(lxTiers, config.qualitys || config.qualities);
      if (qualities.length) meta.lines.push({ id: "lx:" + hash + ":" + targetPlatform, kind: "lx", name: "LX · " + name,
        targetPlatform, lxSource: source, qualities });
    }
    required(meta.lines.length, "该 LX 插件没有可用的播放线路");
    return meta;
  }
  const methods = list(result.methods);
  const has = method => methods.includes(method);
  const search = type => has("search") && (!list(result.types).length || result.types.includes(type));
  const hasPlaylist = has("getPlaylistInfo") || has("getMusicSheetInfo");
  const categories = has("getRecommendPlaylistTags") || has("getRecommendSheetTags");
  const recommend = has("getRecommendPlaylistsByTag") || has("getRecommendSheetsByTag");
  meta.methods = methods;
  meta.features = { search: search("music"), lyric: has("getLyric"), cover: true, hotWords: false, latest: false,
    charts: has("getTopLists") && has("getTopListDetail"), playlists: hasPlaylist && (search("playlist") || recommend),
    artist: search("artist") && has("getArtistWorks"), album: search("album") && has("getAlbumInfo") };
  meta.data = { search: meta.features.search, lyric: meta.features.lyric, cover: true,
    searchPlaylists: hasPlaylist && search("playlist"), playlistDetail: hasPlaylist, playlistCategories: categories,
    recommendations: recommend, searchArtists: meta.features.artist, artistSongs: has("getArtistWorks"),
    searchAlbums: meta.features.album, albumDetail: has("getAlbumInfo"), charts: meta.features.charts, chartDetail: has("getTopListDetail") };
  required(has("getMediaSource") || has("search") || meta.features.charts || recommend, "该 MusicFree 插件缺少数据或播放接口");
  const qualities = tiers(mfTiers, result.qualitys);
  required(qualities.length, "MusicFree 音质不受支持");
  meta.lines.push({ id: "mf:" + hash, kind: "musicfree", name: "MusicFree · " + name, qualities });
  return meta;
}

// Keep only data supplied by the plugin. Never hand the guest an account, a host track
// object, the selected route or the request that led to the lookup.
function sourceItem(item, depth = 0) {
  if (item === null || typeof item !== "object") return item;
  if (depth >= 6) return undefined;
  if (Array.isArray(item)) return item.slice(0, 100).map(value => sourceItem(value, depth + 1));
  const result = {};
  for (const [key, value] of Object.entries(item)) {
    if (/^(?:__proto__|constructor|prototype|musicList|albumList|artistList)$|cookie|headers?|authorization|token|password|secret/i.test(key)) continue;
    result[key] = sourceItem(value, depth + 1);
  }
  return result;
}

function unpack(song, meta) {
  let extra = {};
  if (typeof song.musicId === "string" && song.musicId.startsWith("mf1:") && song.musicId.length <= 8196) {
    try {
      const item = JSON.parse(song.musicId.slice(4));
      if (String(item.id) === String(song.id)) extra = sourceItem(item);
    } catch { /* Legacy records still work by ID. */ }
  }
  return { title: text(song.name), artist: text(song.singer), album: text(song.album), artwork: publicUrl(song.picUrl),
    duration: Number(song.interval || 0), id: text(song.id), ...extra, platform: meta.name };
}

function songOf(item) {
  const extra = JSON.stringify(sourceItem(item));
  const duration = Number(item?.duration);
  return { id: text(item?.id), name: text(item?.title || item?.name), singer: text(item?.artist), album: text(item?.album),
    picUrl: publicUrl(item?.artwork), interval: Number.isFinite(duration) && duration > 0 ? duration : 0,
    musicId: extra.length <= 8192 ? "mf1:" + extra : null, isrc: text(item?.isrc), version: text(item?.version) };
}

function songs(items) {
  return list(items).slice(0, 500).map(songOf).filter(song => song.id && song.name);
}

function collection(item, meta) {
  return { id: text(item?.id), name: text(item?.title || item?.name), platform: meta.platform,
    picUrl: publicUrl(item?.artwork || item?.avatar || item?.coverImg), artist: text(item?.artist),
    playCount: text(item?.playCount), description: text(item?.description, 4096) || null };
}

function lxInfo(source, song, quality) {
  const id = text(song.id);
  const values = text(song.musicId).split("|");
  const hash = source === "kg" ? (values[quality === "320" ? 1 : quality === "flac" ? 2 : 0] || id) : id;
  const interval = Number(song.interval || 0);
  return { id, songmid: id, songId: id, hash, rid: id, copyrightId: source === "mg" ? values[0] || id : id,
    name: text(song.name), singer: text(song.singer), album: text(song.album), albumName: text(song.album),
    picUrl: publicUrl(song.picUrl), interval, duration: interval, source };
}

async function musicFreeData(meta, entry, args, call) {
  const page = Math.max(1, Number(args.page) || 1);
  const item = { id: text(args.chart?.id ?? args.id), title: text(args.chart?.name ?? args.name),
    name: text(args.name), platform: meta.name };
  const method = (current, old) => meta.methods.includes(current) ? current : old;
  const summary = row => collection(row, meta);
  if (entry === "getSourceQualities") return { mode: "platform", qualities: [], aliases: {} };
  if (Object.prototype.hasOwnProperty.call(searchTypes, entry)) {
    const result = await call("search", [text(args.keyword, 1024), page, searchTypes[entry]]);
    const data = list(result?.data ?? result);
    return { list: entry === "search" ? songs(data) : data.slice(0, 200).map(summary).filter(row => row.id && row.name),
      hasMore: result?.isEnd === false };
  }
  if (entry === "lyric" || entry === "cover") {
    const song = unpack(args.song || {}, meta);
    if (entry === "cover") {
      const info = !song.artwork && meta.methods.includes("getMusicInfo") ? await call("getMusicInfo", [song]) : song;
      return { url: publicUrl(info?.artwork) };
    }
    const res = await call("getLyric", [song]);
    return { lyric: text(res?.rawLrc ?? res?.lyric ?? res, 512000), translation: text(res?.translation, 512000),
      romanization: text(res?.romanization, 512000) };
  }
  if (entry === "artistSongs") {
    const result = await call("getArtistWorks", [item, page, "music"]);
    return { songs: songs(result?.data ?? result?.musicList), picUrl: publicUrl(result?.artistItem?.avatar), hasMore: result?.isEnd === false };
  }
  if (entry === "playlistDetail" || entry === "albumDetail") {
    const name = entry === "albumDetail" ? "getAlbumInfo" : method("getPlaylistInfo", "getMusicSheetInfo");
    const result = await call(name, [item, page]);
    const info = result?.albumItem ?? result?.playlistItem ?? result?.sheetItem;
    const tracks = songs(result?.musicList);
    return { detail: { ...summary({ ...item, ...info }), tracks,
      complete: page === 1 && result?.isEnd === true && tracks.length === list(result?.musicList).length } };
  }
  if (entry === "charts") {
    const groups = list(await call("getTopLists", []));
    return { list: groups.flatMap(group => group?.data || group?.topList || [group]).slice(0, 200).map(summary).filter(row => row.id && row.name) };
  }
  if (entry === "chartDetail") {
    const result = await call("getTopListDetail", [item, page]);
    return { list: songs(result?.musicList ?? result?.data ?? result) };
  }
  if (entry === "playlistCategories") {
    const tags = await call(method("getRecommendPlaylistTags", "getRecommendSheetTags"), []);
    const groups = list(tags?.data ?? tags);
    return { list: groups.flatMap(group => list(group?.data ?? group?.tags ?? [group]).map(tag => ({
      id: text(tag?.id), name: text(tag?.title ?? tag?.name), group: text(group?.title) || null,
    }))).filter(tag => tag.id && tag.name).slice(0, 200) };
  }
  if (entry === "recommendations") {
    const result = await call(method("getRecommendPlaylistsByTag", "getRecommendSheetsByTag"), [{ id: text(args.category) }, page]);
    return { list: list(result?.data ?? result).slice(0, 200).map(summary).filter(row => row.id && row.name) };
  }
  throw new Error("当前插件未提供此数据接口");
}

export function createCompat(guest) {
  const invoke = (source, platform, input, request) => {
    required(typeof source === "string" && source.trim() && Buffer.byteLength(source) <= maxBytes && !source.startsWith(prefix), "脚本为空、被锁定或超过 4 MiB");
    const os = devices[systems.indexOf(platform)] || "windows";
    return sandbox(guest, source, { ...input, os, mobile: [1101, 1102, 1106].includes(platform), header: headerOf(source) }, request);
  };
  return Object.freeze({
    openSealed,
    async inspect(source, platform) {
      const result = await invoke(source, platform, { method: "inspect" });
      return manifest(result, headerOf(source));
    },
    async play(source, meta, line, song, quality, request, platform) {
      required(line.qualities.includes(quality), "该线路不支持当前音质");
      const format = meta.format;
      let result;
      if (format === "lx") {
        required(lxPlatforms[line.lxSource] === line.targetPlatform, "LX 平台不匹配");
        result = await invoke(source, platform, { format, method: "musicUrl", source: line.lxSource,
          type: lxTiers[quality], info: lxInfo(line.lxSource, song, quality) }, request);
      } else {
        required(format === "musicfree", "未知的插件类型");
        result = await invoke(source, platform, { format, name: meta.name, method: "getMediaSource",
          args: [unpack(song, meta), mfTiers[quality]] }, request);
      }
      const url = publicUrl(result?.url);
      required(url, "插件未返回有效的播放地址");
      return url;
    },
    data(source, meta, entry, args, request, platform) {
      required(meta.format === "musicfree" && (entry === "getSourceQualities" || meta.data[entry]), "当前插件未提供此数据接口");
      return musicFreeData(meta, entry, args, (method, params) => invoke(source, platform, {
        format: meta.format, name: meta.name, method, args: params,
      }, request));
    },
  });
}
