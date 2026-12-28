/**
 * ═══════════════════════════════════════════════════════════════════════════
 * 镜像声明：本文件是构建仓 `src/contract.ts` 的逐字副本（唯一的真源在构建仓）。
 *
 * 公开面只有类型与常量，没有任何平台端点、签名参数或线路配置，因此可以随本仓
 * 分发。修改流程：改构建仓那份 → 跑构建仓的 `pnpm sync:sdk`（复制）+ `pnpm check:sdk`
 * （校验无漂移）。契约发版后**只增不改**：新字段一律可选，否则已按旧契约写好的
 * 作者包会在新契约下编不过。
 * ═══════════════════════════════════════════════════════════════════════════
 */
/** 公共音乐数据类型。在线平台标识来自已安装插件，只有 local 由宿主处理。 */
export type Source = string;
export const LOCAL_SOURCE = "local";
export type Quality = string;

/** Playback evidence is account/quality scoped and expires; never persist on a song. */
export interface SourceAvailability {
  state: "unknown" | "playable" | "preview" | "auth-required" | "unavailable";
  checkedAt: number;
  expiresAt: number;
  requestedSource: Source;
  actualSource: Source;
  quality: Quality;
  actualQuality: Quality;
  reason: string;
}

/**
 * 官方取链线路的单个音质档（v11 契约）。
 *
 * id 直接用官方 level 值（standard/exhigh/lossless/hires/jyeffect/jymaster…，
 * 与官方接口的 level 参数同名——请求哪个 id 就向官方发哪个 level，不再经
 * 宿主音质档别名换算）；name 是**官方展示名**（网易云 App 口径：标准/极高/
 * 无损/高解析度无损/高清臻音/超清母带），宿主登录态下切换音质菜单时照抄，
 * 不要用第三方档位的「128K/320K/FLAC」叫法。
 *
 * min = 拿到该档需要的最低会员档（2026-10-25 用户需求：VIP 展示到 VIP 级
 * 档位，SVIP 展示到 SVIP 级档位）：
 *   · "none"   = 登录即可（标准/较高）
 *   · "vip"    = 黑胶 VIP（极高/无损/高解析度无损）
 *   · "svip"   = 黑胶 SVIP（高清臻音/超清母带）
 * 宿主按账号实测会员档过滤展示；账号档未知（会员接口没打成功等）时按「多
 * 展示不隐藏」处理——官方接口拿不到的档会降档/试听回落，功能上不会坏。
 */
export interface OfficialQuality {
  id: Quality;
  name: string;
  min: "none" | "vip" | "svip";
}

/** 曲目：qt-pc Track / qt-uniappx Song 的公共超集（两端各写少量字段映射） */
export interface MusicInfo {
  id: string;
  name: string;
  singer: string;
  album: string;
  picUrl: string;
  /** 秒（两端同口径；蓝本字段名 duration） */
  interval: number;
  musicId?: string | null;
  /** Optional recording identity; absence keeps older records compatible. */
  version?: string;
  isrc?: string;
  /** false for durations inferred from byte size rather than platform metadata. */
  durationReliable?: boolean;
}

/** Opaque source-defined choices; hosts render catalogs without platform branches. */
export type AccountFmSelection = { mode: string; scene?: string };
export type AccountFmOption = { id: string; name: string; description?: string };
export interface AccountFmModeOption extends AccountFmOption {
  defaultScene?: string;
  sceneLabel?: string;
  scenes?: AccountFmOption[];
}
export type AccountFmOptions = {
  defaultMode: string;
  modes: AccountFmModeOption[];
};

/** Account-scoped platform song supply; unrelated to public playlist recommendations. */
export interface AccountRecommendationBatch {
  source: Source;
  kind: "daily" | "fm";
  accountId: string;
  items: MusicInfo[];
  fetchedAt: number;
  cursor?: string;
  expiresAt?: number;
  exhausted?: boolean;
  /** Echoed only for an explicitly selected, normalized FM request. */
  selection?: AccountFmSelection;
}

/** 歌单（广场卡片；契约模型） */
export interface ContractPlaylist {
  id: string;
  platform: Source;
  name: string;
  picUrl: string;
  playCount: string;
}

/** 歌单详情（含曲目；蓝本 playlist() 返回结构） */
export interface ContractPlaylistDetail extends ContractPlaylist {
  description: string | null;
  tracks: MusicInfo[];
  /** Explicit full snapshot evidence; absent/false must not drive destructive sync. */
  complete?: boolean;
}

/** 歌单广场分类 */
export interface ContractPlaylistCategory {
  id: string;
  name: string;
  group: string | null;
}

/** 歌手 */
export interface ContractArtist {
  id: string;
  platform: Source;
  name: string;
  picUrl: string;
}

/**
 * 歌手详情（v6 契约，2026-10-06 新增）。
 *
 * 各平台能力不齐：酷我/酷狗有真实的详情端点（简介 + 作品数），网易云只有作品计数，
 * QQ 连详情端点都没有 —— 缺的字段一律留空/0（"宁缺勿造"），宿主据此决定是否渲染。
 */
export interface ContractArtistDetail {
  /** 歌手 id，回显入参 */
  id: string;
  platform: Source;
  name: string;
  picUrl: string;
  /** 简介；无则空串 */
  description: string;
  /** 歌曲总数；未知 0 */
  musicNum: number;
  /** 专辑总数；未知 0 */
  albumNum: number;
  /** MV 总数；未知 0 */
  mvNum: number;
  /** 粉丝数；未知 0 */
  fans: number;
}

/**
 * 歌手专辑（v6 契约，2026-10-06 新增）。
 *
 * ContractAlbum 只有 id/platform/name/artist/picUrl，没有发行日期和曲目数；歌手页要展示这两项，
 * 但给旧契约加必填字段会让所有平台模块编译不过，所以另建一个带可选元信息的类型，旧的保持不动。
 */
export interface ContractArtistAlbum {
  id: string;
  platform: Source;
  name: string;
  artist: string;
  picUrl: string;
  /** 发行日期；无则空串 */
  date: string;
  /** 收录曲目数；未知 0 */
  worksNum: number;
}

/** 专辑 */
export interface ContractAlbum {
  id: string;
  platform: Source;
  name: string;
  artist: string;
  picUrl: string;
}

/** 音频节目/有声专辑（兼容旧歌单/榜单模型） */
export interface ContractAudioProgram {
  id: string;
  platform: Source;
  name: string;
  artist: string;
  picUrl: string;
  description: string | null;
  chapterCount: number;
}

/** 榜单；contentType 仅为新增能力提示，老宿主可忽略。 */
export interface ContractChart {
  id: string;
  platform: Source;
  name: string;
  picUrl: string;
  description: string | null;
  contentType?: "music" | "programs";
}

/** 单页节目章节（page 从 1 起，size 是实际请求页大小）。 */
export interface ContractAlbumChapters {
  id: string;
  tracks: MusicInfo[];
  page: number;
  size: number;
  total: number;
  hasMore: boolean;
}

/** 音频节目详情；tracks 里的章节仍使用 MusicInfo，以便直接播放。 */
export interface ContractAudioProgramDetail extends ContractAudioProgram {
  tracks: MusicInfo[];
  hasMore: boolean;
}

/**
 * 歌词（原文 + 翻译；qt-pc Lyric 同构）。
 *
 * 2026-10-06 追加两个**可选**面（借鉴 MusicFree 的逐字歌词 + 罗马音）：
 * - `wordByWord`：逐字歌词，统一用 QRC 行内格式 `[行起点ms,行时长ms]词(词起点ms,词时长ms)…`
 *   （词起点是**行内相对值**，与网易 YRC 一致；酷狗 KRC 原始是行内相对，转出来天然一致）。
 *   取不到就是空串——逐字是锦上添花，缺了必须能正常显示普通歌词。
 * - `romanization`：罗马音翻译（日文/韩文歌的假名注音），普通 LRC 格式 `[mm:ss.xxx]…`。
 *
 * 两者都是 `string` 而非 `string | null`，与既有 lyric/translation 一致：
 * 宿主侧判空即可，不用处理 null 分支。
 */
export interface ContractLyric {
  lyric: string;
  translation: string;
  /** 逐字歌词（QRC 行内格式）；无则空串 */
  wordByWord?: string;
  /** 罗马音/注音歌词；无则空串 */
  romanization?: string;
}

// ---------- 宿主内置方法（注入；本期仅 request 一类） ----------

export interface SourceRequestOptions {
  method?: "GET" | "POST";
  /** 按平台伪造 Referer/UA 等（蓝本 makeHeaders 的头由脚本侧拼装） */
  headers?: Record<string, string>;
  body?: string;
  /** 默认 15000ms */
  timeoutMs?: number;
  /**
   * 重定向策略（v14）：默认 follow（宿主自动跟随，302 中间跳转对脚本不可见）；
   * "manual" = 不跟随，3xx 原样返回，Location 在 headers.location。QQ 扫码的
   * authorize 步骤要从 302 的 Location 里取 code，必须 manual。
   */
  redirect?: "follow" | "manual";
  /**
   * 响应体编码（v14）：默认 text（宿主尝试 JSON 解析，失败原样字符串）；
   * "base64" = 响应按原始字节 base64 串返回（不做 JSON 解析）。QQ 扫码的
   * ptqrshow 返回 PNG 二维码图，文本通道会经 UTF-8 lossy 损坏，必须 base64。
   */
  responseEncoding?: "text" | "base64";
}

export interface SourceResponse {
  statusCode: number;
  /** header 名统一小写；酷我 Cookie 流程依赖 Set-Cookie 透传 */
  headers: Record<string, string>;
  /**
   * 宿主直接尝试按 JSON 解析响应体，失败则原样字符串。
   * 注意不能依赖 content-type 判断：上游普遍回 text/plain、x-javascript
   * 甚至 text/html 却携带 JSON 体（试点实测三平台皆如此，蓝本 http.ts
   * 的 directRequest 同样是无视 content-type 直接解析）。
   */
  body: unknown;
}

export type RequestBuiltin = (
  url: string,
  options?: SourceRequestOptions,
) => Promise<SourceResponse>;

/**
 * 宿主持久化的平台总开关（v1）。与聚合入口的 sources 筛选独立叠加。
 * enabled=null 保持插件的默认全开；[] 明确全部关闭，绝不能当成未配置。
 * known 记录用户/宿主已经见过的平台集合；已配置后首次出现的新平台由宿主
 * 自动加入 enabled（明确全关时保持全关）。未知 id 保留，更新插件后原选择可以恢复。
 * order 只决定同等候选的优先级，不覆盖曲目身份、音质和线路约束。
 */
export interface SourcePolicy {
  version: 1;
  enabled: string[] | null;
  order: string[];
  /** 宿主已见过的平台目录快照；旧策略缺省时由 enabled+order 推导。 */
  known?: string[];
}

export type BuiltinSchemeId = "script";
export type SchemeId = BuiltinSchemeId | (string & {});
