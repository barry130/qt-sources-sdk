import type { MusicInfo, OfficialQuality, RequestBuiltin, SourceAvailability, SourcePolicy } from "./contract";

export const HOST_API_VERSION = 2;
export const OFFICIAL_PLATFORMS = ["wyy", "qq", "kw", "kg", "bili", "migu", "bd", "qs"] as const;
export type PluginSystem = 1101 | 1102 | 1103 | 1104 | 1105 | 1106;

export interface QtHost {
  /**
   * 唯一的网络出口。语义与 PC 的 Rust `builtin_request` 同契约：
   * 响应头名统一小写（酷我 Cookie 流程依赖 Set-Cookie 透传），
   * 默认 body 由宿主先尝试按 JSON 解析、失败则原样字符串；
   * responseEncoding="base64" 时返回原始字节的 base64 字符串——
   * **不能依赖 content-type 判断**（上游普遍用 text/plain 携 JSON 体）。
   */
  request: RequestBuiltin;
  /** 宿主日志通道；PC 可见，安卓不落盘。插件排障用它，别用 console。 */
  log?: (message: string) => void;
  /** 宿主平台号：1101 安卓 / 1102 iOS / 1103 Windows / 1104 Linux / 1105 macOS / 1106 HarmonyOS；缺省按安卓处理。 */
  platform?: number;
}

/** `host.request` 的签名来自契约面，见 contract.ts 的 RequestBuiltin。 */

/** `getPlayUrl` 的入参（宿主按当前播放曲目映射而来）。 */
export interface QtGetPlayUrlArgs {
  /** 源 id（`local` 是宿主硬编码的本地曲目，不会走到取链）。 */
  platform: string;
  id: string;
  name: string;
  singer: string;
  album?: string;
  /** 音质档位 id；宿主按已保存的线路策略选择等价档与降档。 */
  quality: string;
  /** 秒。 */
  duration?: number;
  /** 宿主原始资源标识；缺省时按 id 处理。 */
  musicId?: string | null;
  /** 录音版本（如 live / remix）；用于避免跨源匹配到另一版本。 */
  version?: string;
  /** 国际标准录音代码；有值时可辅助匹配同一录音。 */
  isrc?: string;
  /** false 表示时长来自估算，不宜当作精确录音匹配证据。 */
  durationReliable?: boolean;
  purpose?: PlayPurpose;
  preferred?: PreferredLine;
  strictQuality?: boolean;
  refresh?: boolean;
  /** 已知专辑的最高档，仅默认自动策略使用。 */
  ceiling?: string;
}

/** 取链命中线路的可选自述；宿主据此在播放页展示「命中线路」。 */
export interface QtPlayUrlHitLine {
  id: string;
  name: string;
  kind?: string;
  platform?: string;
  lineId?: string;
  /** 跨源命中的曲目对象；目标源由 id="cross:<source>" 指明。
   * string 仅保留旧 SDK 源码兼容，当前宿主不会把该字符串解析成曲目。
   */
  targetSong?: MusicInfo | null | string;
}

/** `getPlayUrl` 的成功返回体（JSON 字符串）。字段名即此处的键名。 */
export interface QtPlayUrlResult {
  url: string;
  source: string;
  quality: string;
  resolvedQuality?: string;
  line?: QtPlayUrlHitLine | null;
  /** 播放请求所需的 Referer；无则省略。 */
  referer?: string;
  /** 实测总字节数；无法测量时 null 或省略。 */
  size?: number | null;
  /** 实际音质；测量缺失时不要编造比请求档更高的音质。 */
  actualQuality?: string;
  /** 可展示的官方线路诊断；不得含登录凭据。 */
  officialNote?: string;
  /** 有过期时间的可播性证据；账号或音质变化后不可复用。 */
  availability?: SourceAvailability;
  bits?: number | null;
  format?: string;
}

export type PlayPurpose = "play" | "download" | "preload";
export type DataCapability = "search" | "lyric" | "cover" | "hotWords" | "charts" | "playlists" | "artist" | "album" | "latest" | "account";

export interface HttpEndpoint {
  url: string;
  method?: "GET" | "POST";
  body?: Record<string, string>;
  path?: string;
  fields?: Record<string, string>;
  qualityMap?: Record<string, string>;
}

export interface LineDescriptor {
  id: string;
  name: string;
  qualities: string[];
  kind?: "native" | "official" | "http" | "lx" | "musicfree";
  targetPlatform?: string;
  lxSource?: string;
  systems?: PluginSystem[];
  requiresLogin?: boolean;
  borrow?: boolean;
  download?: boolean;
}

export interface HttpLine extends LineDescriptor {
  kind?: "http";
  requiresLogin?: false;
  request: HttpEndpoint;
}

export interface LineRef {
  platform: string;
  lineId: string;
}

export interface RouteOption extends LineRef {
  platformName: string;
  name: string;
  quality: string;
}

export interface SwitchCandidatesArgs {
  platform: string;
  quality: string;
  song: MusicInfo;
  page?: number;
  size?: number;
}

export interface PreferredLine extends LineRef {
  targetSong?: MusicInfo;
  strict?: boolean;
}

export interface PlatformRoutes {
  strategy?: "original" | "quality" | "strict" | "custom";
  order?: string[];
  byQuality?: Record<string, string[]>;
  byPurpose?: Record<string, string[]>;
  customLines?: HttpLine[];
  disabled?: string[];
  noBorrow?: string[];
  noDownload?: string[];
  disabledData?: DataCapability[];
  hideAggregate?: boolean;
  allowMatch?: boolean;
  fallback?: LineRef[];
  customOrder?: (LineRef & { quality?: string })[];
  dataOrder?: Partial<Record<"lyric" | "cover", string[]>>;
}

interface PluginIdentity {
  apiVersion: 2;
  id: string;
  platform: string;
  name: string;
  short?: string;
  color?: string;
  versionCode: number;
  versionName: string;
  author?: string;
  systems: PluginSystem[];
  notes?: string[];
}

export interface HttpPlugin extends PluginIdentity {
  format: "http";
  permissions: ["network"];
  domains: string[];
  data?: Partial<Record<"search" | "lyric" | "cover", HttpEndpoint>>;
  lines: HttpLine[];
}

export interface OfficialPlugin extends PluginIdentity {
  format: "script";
  permissions: ("network" | "account")[];
  features: Partial<Record<DataCapability, boolean>>;
  lines: LineDescriptor[];
  auth?: {
    /** 仅列出官方实际提供的档位。兼容旧清单中缺省的会员等级。 */
    officialQualities?: (Omit<OfficialQuality, "min"> & { min?: OfficialQuality["min"] })[];
    /** 旧档位到原生档位的映射，不作为可选档展示。 */
    officialAliases?: Record<string, string>;
  };
  sheetHosts?: string[];
}

export interface ExternalPlugin extends PluginIdentity {
  format: "lx" | "musicfree";
  permissions: ["network"];
  lines: LineDescriptor[];
  features: Partial<Record<DataCapability, boolean>>;
  data?: Record<string, boolean>;
  methods?: string[];
}

export type PluginManifest = HttpPlugin | OfficialPlugin | ExternalPlugin;
export type PluginCatalogEntry = PluginIdentity & {
  url: string;
  size: number;
  sha256: string;
  revokedVersions?: number[];
} & (Pick<OfficialPlugin, "format" | "permissions"> | Pick<HttpPlugin | ExternalPlugin, "format" | "permissions">);

export interface PluginCatalog {
  schema: 4;
  hostApiVersion: 2;
  tag?: string;
  revokedVersions?: Record<string, number[]>;
  plugins: PluginCatalogEntry[];
}

/** MusicFree 订阅文件的原始字段。权限和身份来自所选文件的隔离预览。 */
export interface MusicFreeSubscriptionItem {
  name: string;
  url: string;
  version?: string;
  sha256?: string;
}

export interface MusicFreeSubscription {
  plugins: MusicFreeSubscriptionItem[];
  schema?: never;
  hostApiVersion?: never;
  apiVersion?: never;
  format?: never;
}

export interface RouteSnapshot {
  schema: 1;
  revision: number;
  routes: Record<string, Omit<PlatformRoutes, "customLines">>;
}

export interface RuntimePreferences {
  policy: SourcePolicy;
  routes: Record<string, PlatformRoutes>;
}
