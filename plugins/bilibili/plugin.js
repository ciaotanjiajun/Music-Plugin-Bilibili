/**
 * @id bilibili
 * @name 哔哩哔哩
 * @version 2026.12.28.1
 * @description 哔哩哔哩在线源
 * @author ciaotanjiajun
 * @capabilities search,track,stream,mv,lyric,recommend,recommend.public,artist,chart,playlist,playlist.readOnly,playlist.sections,playlist.collected,user,user.follows,user.followers,user.events,wiki,auth,auth.qr,auth.sms,auth.password,auth.cookie
 * @updateUrl https://github.com/ciaotanjiajun/Music-Plugin-Bilibili/releases/latest/download/bilibili.js
 */

// 插件版本号单一来源：头部的 @version 与 handshake 返回值都从 PLUGIN_VERSION 取。
// 口径与主程序一致：YYYY.MM.DD（只有日期，发普通 GitHub Release）；
// YYYY.MM.DD.N（日期后加 .N，发 Pre-release；日期不递增，N 当天递增且不复用）。
const PLUGIN_VERSION = '2026.12.28.1';

const API_HOST = 'https://api.bilibili.com';
const PASSPORT_HOST = 'https://passport.bilibili.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REFERER = 'https://www.bilibili.com/';
const COOKIE_KEY = 'cookies';
const WBI_KEY = 'wbi';
const SMS_CAPTCHA_KEY = 'smsCaptcha';
// 每日推荐上次成功的曲目缓存：只作两个实时来源都失败时的兜底，保证发现页不报错、不返回空列表。
const DAILY_CACHE_KEY = 'dailyCache';
const DEVICE_COOKIE_KEYS = new Set([
  'buvid3', 'buvid4', 'b_nut', 'buvid_fp', 'b_lsid', '_uuid',
]);
// 登录态 Cookie 名称：扫码 / 短信 / 密码登录响应有时只把登录 Cookie 放在 data.url query 里，需要从这里兜底提取。
const LOGIN_COOKIE_KEYS = new Set([
  'SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid', 'refresh_token',
]);
const COOKIE_ATTRS = new Set([
  'max-age', 'expires', 'path', 'domain', 'secure', 'httponly',
  'samesite', 'priority', 'version',
]);
const WBI_INDEX = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5,
  49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55,
  40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57,
  62, 11, 36, 20, 34, 44, 52,
];
const WBI_TTL_MS = 8 * 60 * 60 * 1000;
const SEARCH_PAGE_MAX = 50;
// 音乐榜不再下发自制封面（原 rank_cover.jpg 已移除）：charts.list 与伪歌单详情的 coverUrl 统一为空字符串，
// 由软件侧统一回退显示软件应用图标。
// B 站音乐主分区 tid：音乐区流、音乐榜仍以该分区为准；搜索已放开全站，由 isMusicRelated 过滤。
const MUSIC_TID = 3;
// 音乐区全部分区：旧编号 tid（主分区 3 + 子分区）与 v2 编号 tid_v2（主分区 1003 + 子分区 2016–2027）。
const MUSIC_TIDS = new Set([3, 28, 29, 30, 31, 59, 130, 193, 194, 243, 244, 265, 266, 267]);
const MUSIC_TIDS_V2 = new Set([1003, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027]);
// 非音乐分区视频的标签关键词：标签名包含其中任意词即认定为音乐相关内容，匹配不区分大小写。
const MUSIC_TAG_KEYWORDS = [
  '音乐', '歌曲', '歌', '曲', '唱', '翻唱', '弹唱', '演奏', '纯音乐', '伴奏', '合唱',
  '乐器', '钢琴', '吉他', '小提琴', '古筝', '二胡', '笛', '鼓', '贝斯', '说唱',
  'rap', '电音', '摇滚', '民谣', '古风', '国风', 'vocaloid', '虚拟歌姬',
  'bgm', 'ost', 'mv', 'live', '现场', '翻弹', 'remix', 'dj',
];
// 最近在听：观看历史最多抓取 2 页，目标填满最近 20 首，硬上限 30 首。
const RECENT_MUSIC_TARGET = 20;
const RECENT_MUSIC_MAX = 30;
const HISTORY_PAGE_SIZE = 30;
const VIDEO_TAG_CACHE_MAX = 500;
// 关注 / 粉丝 / 动态列表：宿主通常一次请求 100 条；B 站关系接口每页最多 50 条，动态流每页约 12 条。
const RELATION_PAGE_SIZE = 50;
const RELATION_LIST_MAX = 100;
const USER_EVENTS_MAX = 100;
const USER_EVENTS_MAX_PAGES = 3;
const DYNAMIC_FEED_FEATURES = 'itemOpusStyle,listOnlyfans,opusBigCover,onlyfansVote';
// 收藏夹：B 站收藏夹内容接口每页最多 20 条；列表接口本地分页，详情默认最多拉取 500 条避免过长阻塞。
const FAVORITE_PAGE_SIZE = 20;
const FAVORITE_LIST_DEFAULT_LIMIT = 100;
const FAVORITE_LIST_MAX_LIMIT = 200;
const FAVORITE_DETAIL_MAX = 500;

// ---------------------------------------------------------------------------
// 基础工具：UTF-8 / MD5（纯 JS，无任何宿主扩展依赖）
// ---------------------------------------------------------------------------

function utf8Bytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return out;
}

const B64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64FromBytes(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] & 0xff;
    const b1 = i + 1 < bytes.length ? bytes[i + 1] & 0xff : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] & 0xff : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length
      ? B64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET[b2 & 0x3f] : '=';
  }
  return out;
}

function bytesFromBase64(text) {
  const clean = toStr(text).replace(/[^A-Za-z0-9+/=]/g, '');
  const out = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '=') break;
    const v = B64_ALPHABET.indexOf(ch);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return out;
}

function md5hex(str) {
  const msg = utf8Bytes(str);
  const len = msg.length;
  const total = (((len + 8) >> 6) + 1) << 6;
  const buf = new Array(total).fill(0);
  for (let i = 0; i < len; i++) buf[i] = msg[i];
  buf[len] = 0x80;
  const bitLen = len * 8;
  buf[total - 8] = bitLen & 0xff;
  buf[total - 7] = (bitLen >>> 8) & 0xff;
  buf[total - 6] = (bitLen >>> 16) & 0xff;
  buf[total - 5] = (bitLen >>> 24) & 0xff;

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = [];
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }
  const add = (a, b) => (a + b) >>> 0;
  const rol = (x, c) => ((x << c) | (x >>> (32 - c))) >>> 0;
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < total; off += 64) {
    const M = [];
    for (let j = 0; j < 16; j++) {
      M[j] = (buf[off + j * 4] | (buf[off + j * 4 + 1] << 8) |
        (buf[off + j * 4 + 2] << 16) | (buf[off + j * 4 + 3] << 24)) >>> 0;
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = add(add(add(F, A), K[i]), M[g]);
      A = D; D = C; C = B; B = add(B, rol(F, S[i]));
    }
    a0 = add(a0, A); b0 = add(b0, B); c0 = add(c0, C); d0 = add(d0, D);
  }
  const hx = (n) => {
    let s = '';
    for (let i = 0; i < 4; i++) {
      s += ((n >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    }
    return s;
  };
  return hx(a0) + hx(b0) + hx(c0) + hx(d0);
}

// ---------------------------------------------------------------------------
// 宿主接口：musicHost.request / state / saveState / log
// ---------------------------------------------------------------------------

function hostLog(msg) {
  try { musicHost.log('[bili] ' + msg); } catch (_) {}
}
function msgOf(e) {
  return e && e.message ? String(e.message) : String(e);
}

async function httpRequest(opts) {
  try {
    return await musicHost.request(opts);
  } catch (e) {
    throw new Error('网络请求失败：' + (e && e.message ? e.message : e));
  }
}

function asMap(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
function asList(v) { return Array.isArray(v) ? v : []; }
function toInt(v, d) {
  if (typeof v === 'number' && isFinite(v)) return Math.trunc(v);
  if (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v))) {
    return Math.trunc(Number(v));
  }
  return d === undefined ? 0 : d;
}
function toStr(v, d) {
  if (v === null || v === undefined) return d === undefined ? '' : d;
  const s = String(v).trim();
  return s === '' ? (d === undefined ? '' : d) : s;
}
function fixUrl(u) {
  let s = toStr(u);
  if (!s) return '';
  if (s.indexOf('//') === 0) s = 'https:' + s;
  else if (s.indexOf('http://') === 0) s = 'https://' + s.slice(7);
  return s;
}
function buildQuery(params) {
  const m = asMap(params);
  const keys = Object.keys(m).sort();
  const out = [];
  for (const k of keys) {
    const v = m[k];
    if (v === undefined || v === null) continue;
    out.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
  }
  return out.join('&');
}
function apiMessage(r) {
  const m = asMap(r);
  return toStr(m.message, toStr(m.msg, '错误码 ' + toInt(m.code, -1)));
}
function parseJsonResponse(resp) {
  const text = resp && resp.body ? String(resp.body) : '';
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : {};
  } catch (_) {
    const status = resp && resp.status ? resp.status : -1;
    return { code: status === 412 ? -412 : -1, message: '接口返回异常 | HTTP ' + status };
  }
}

// ---------------------------------------------------------------------------
// 会话状态（buvid 指纹 / WBI key / 登录 Cookie）
// ---------------------------------------------------------------------------

let state = {};
let cookies = {};
let wbiCache = null;
let buvidPending = null;
let wbiPending = null;
let viewCache = {};
let viewCidCache = {};
let artistNameCache = {};
let videoTagCache = new Map();
let dynamicCursorCache = new Map();
let commentCursorCache = new Map();
// 收藏夹曲目映射出的 bvid / aid / cid 绑定：播放取流与歌词优先复用，避免重复请求视频详情。
let favoriteBindingCache = {};

function loadState() {
  state = musicHost.state && typeof musicHost.state === 'object'
    ? Object.assign({}, musicHost.state) : {};
  cookies = {};
  const c = asMap(state[COOKIE_KEY]);
  for (const k of Object.keys(c)) {
    if (c[k] !== undefined && c[k] !== null && String(c[k]) !== '') {
      cookies[k] = String(c[k]);
    }
  }
  wbiCache = asMap(state[WBI_KEY]);
}
function saveState() {
  state[COOKIE_KEY] = Object.assign({}, cookies);
  if (wbiCache && wbiCache.key) state[WBI_KEY] = wbiCache;
  else delete state[WBI_KEY];
  musicHost.state = state;
  musicHost.saveState(state);
}
function cookieHeader() {
  return Object.keys(cookies).map((k) => k + '=' + cookies[k]).join('; ');
}
function hasLoginCookie() {
  return !!toStr(cookies.SESSDATA);
}
function csrfToken() {
  return toStr(cookies.bili_jct);
}
function mergeCookieString(raw) {
  let text = toStr(raw);
  if (!text) return;
  if (/^cookie\s*:/i.test(text)) text = text.replace(/^cookie\s*:/i, '');
  for (const part of text.split(/[;\r\n]+/)) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name || name.indexOf(' ') >= 0 || !value || value === 'deleted') continue;
    if (COOKIE_ATTRS.has(name.toLowerCase())) continue;
    cookies[name] = value;
  }
}
function captureCookies(setCookie) {
  const text = toStr(setCookie);
  if (!text) return false;
  let changed = false;
  const parts = text.split(/,(?=\s*[A-Za-z_][A-Za-z0-9_]*=)/);
  for (const part of parts) {
    const first = part.trim().split(';')[0].trim();
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !value || value === 'deleted') continue;
    if (cookies[name] !== value) {
      cookies[name] = value;
      changed = true;
    }
  }
  if (changed) saveState();
  return changed;
}
// 扫码 / 短信 / 密码登录成功后的 data.url 可能带登录 query：只提取登录相关 Cookie，避免写入无关参数。
function captureCookiesFromQuery(rawUrl) {
  const u = toStr(rawUrl);
  const q = u.indexOf('?');
  if (q < 0) return false;
  let end = u.indexOf('#', q);
  if (end < 0) end = u.length;
  let changed = false;
  for (const part of u.slice(q + 1, end).split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    let name = '';
    let value = '';
    try {
      name = decodeURIComponent(part.slice(0, eq).replace(/\+/g, ' '));
    } catch (_) {
      continue;
    }
    // Cookie 值保留原样：SESSDATA 等字段本身含 %2C 等编码字符，不能二次解码成逗号。
    value = part.slice(eq + 1).trim();
    if (!LOGIN_COOKIE_KEYS.has(name) || !value) continue;
    if (cookies[name] !== value) {
      cookies[name] = value;
      changed = true;
    }
  }
  if (changed) saveState();
  return changed;
}
function clearLoginCookies() {
  for (const k of Object.keys(cookies)) {
    if (!DEVICE_COOKIE_KEYS.has(k)) delete cookies[k];
  }
  delete state[SMS_CAPTCHA_KEY];
  saveState();
}
function rawRequest(url, opts) {
  const extra = opts && opts.headers ? opts.headers : {};
  const headers = Object.assign({
    'User-Agent': UA,
    'Referer': REFERER,
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.7',
  }, extra);
  if (Object.keys(cookies).length && !headers.Cookie && !headers.cookie) {
    headers.Cookie = cookieHeader();
  }
  return httpRequest({
    url: url,
    method: (opts && opts.method) || 'GET',
    headers: headers,
    body: opts && opts.body !== undefined ? opts.body : undefined,
  });
}

function randomFingerprintPayload() {
  const bytes = [];
  for (let i = 0; i < 32; i++) bytes.push(Math.floor(Math.random() * 256));
  bytes.push(0, 0, 0, 0, 73, 69, 78, 68);
  for (let i = 0; i < 4; i++) bytes.push(Math.floor(Math.random() * 256));
  const b64 = base64FromBytes(bytes);
  return JSON.stringify({
    3064: 1,
    '39c8': '333.1387.fp.risk',
    '3c43': { adca: 'Linux', bfe9: b64.slice(-50) },
  });
}

// 参照 PiliPlus：buvid3 生成后需激活一次（ExClimbWuzhi），否则部分网络出口会被判定为 -352 风控。
async function activateBuvid() {
  if (state.buvidActivated) return;
  state.buvidActivated = true;
  saveState();
  try {
    const resp = await rawRequest(API_HOST + '/x/internal/gaia-gateway/ExClimbWuzhi', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://www.bilibili.com',
      },
      body: JSON.stringify({ payload: randomFingerprintPayload() }),
    });
    const j = parseJsonResponse(resp);
    hostLog('buvid 激活结果：HTTP ' + toInt(resp.status, 0) + ' code=' + toInt(j.code, -1));
  } catch (e) {
    hostLog('buvid 激活失败：' + (e && e.message ? e.message : e));
  }
}

async function ensureBuvid(force) {
  const ready = !!(cookies.buvid3 && cookies.b_nut);
  if (!force && ready) {
    if (!state.buvidActivated) await activateBuvid();
    return;
  }
  if (buvidPending) return buvidPending;
  buvidPending = (async () => {
    try {
      const resp = await rawRequest(API_HOST + '/x/frontend/finger/spi', { headers: {} });
      const j = parseJsonResponse(resp);
      const d = asMap(j.data);
      if (toInt(j.code, -1) === 0 && d.b_3) {
        cookies.buvid3 = String(d.b_3);
        if (d.b_4) cookies.buvid4 = String(d.b_4);
        cookies.b_nut = String(Math.floor(Date.now() / 1000));
        state.buvidActivated = false;
        saveState();
        await activateBuvid();
      }
    } catch (e) {
      hostLog('获取 buvid 失败：' + (e && e.message ? e.message : e));
    } finally {
      buvidPending = null;
    }
  })();
  return buvidPending;
}

function mixinKey(raw) {
  let out = '';
  for (const i of WBI_INDEX) {
    if (i < raw.length) out += raw[i];
  }
  return out.slice(0, 32);
}
function extractWbiName(url) {
  const s = toStr(url);
  const slash = s.lastIndexOf('/');
  const file = slash >= 0 ? s.slice(slash + 1) : s;
  const dot = file.indexOf('.');
  return dot > 0 ? file.slice(0, dot) : file;
}

function isRiskResponse(resp, j) {
  const code = toInt(j && j.code, 0);
  return toInt(resp && resp.status, 0) === 412 || code === -412 || code === -352;
}
function isRiskError(e) {
  const code = e && typeof e.code === 'number' ? e.code : 0;
  return code === -412 || code === -352;
}

async function ensureRequestMeta(url, opts) {
  let resp = await rawRequest(url, opts);
  let j = parseJsonResponse(resp);
  if (isRiskResponse(resp, j)) {
    hostLog('触发风控 HTTP ' + toInt(resp.status, 0) + ' code=' + toInt(j.code, 0)
      + '，刷新 buvid / WBI 后重试一次');
    wbiCache = null;
    delete state[WBI_KEY];
    state.buvidActivated = false;
    await ensureBuvid(true);
    resp = await rawRequest(url, opts);
    j = parseJsonResponse(resp);
  }
  if (isRiskResponse(resp, j)) {
    const err = new Error('哔哩哔哩风控校验失败，请稍后重试');
    err.code = toInt(j.code, toInt(resp && resp.status, -352));
    err.httpStatus = toInt(resp && resp.status, 0);
    throw err;
  }
  if (toInt(j.code) === -799 || toInt(j.code) === -509) {
    const err = new Error('哔哩哔哩请求过于频繁，请稍后再试');
    err.code = toInt(j.code, -1);
    err.httpStatus = toInt(resp && resp.status, 0);
    throw err;
  }
  return { status: toInt(resp && resp.status, 0), json: j };
}

async function ensureRequest(url, opts) {
  return (await ensureRequestMeta(url, opts)).json;
}

async function getJsonMeta(path, params, opts) {
  await ensureBuvid();
  const q = buildQuery(params || {});
  return await ensureRequestMeta(API_HOST + path + (q ? '?' + q : ''), opts);
}

async function getJson(path, params, opts) {
  return (await getJsonMeta(path, params, opts)).json;
}

async function loadWbiKey() {
  const now = Date.now();
  if (wbiCache && wbiCache.key && now - toInt(wbiCache.ts) < WBI_TTL_MS) {
    return wbiCache.key;
  }
  if (wbiPending) return wbiPending;
  wbiPending = (async () => {
    try {
      const nav = await getJson('/x/web-interface/nav');
      const wbi = asMap(asMap(nav.data).wbi_img);
      const img = extractWbiName(wbi.img_url);
      const sub = extractWbiName(wbi.sub_url);
      if (!img || !sub) throw new Error('未取到 WBI 签名密钥');
      const key = mixinKey(img + sub);
      wbiCache = { key: key, ts: Date.now() };
      saveState();
      return key;
    } finally {
      wbiPending = null;
    }
  })();
  return wbiPending;
}

function signWbi(params, key) {
  const p = {};
  const src = asMap(params);
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (v !== undefined && v !== null) p[k] = v;
  }
  p.wts = Math.floor(Date.now() / 1000);
  const keys = Object.keys(p).sort();
  const parts = [];
  for (const k of keys) {
    let v = String(p[k]).replace(/[!'()*]/g, '');
    parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
  }
  const query = parts.join('&');
  return query + '&w_rid=' + md5hex(query + key);
}

async function getWbiJsonMeta(path, params, opts) {
  await ensureBuvid();
  const run = async () => {
    const key = await loadWbiKey();
    const q = signWbi(params, key);
    return await ensureRequestMeta(API_HOST + path + '?' + q, opts);
  };
  try {
    return await run();
  } catch (e) {
    if (!isRiskError(e)) throw e;
    hostLog('WBI 请求仍被风控，强制刷新 WBI 密钥后再试一次');
    wbiCache = null;
    delete state[WBI_KEY];
    saveState();
    return await run();
  }
}

async function getWbiJson(path, params, opts) {
  return (await getWbiJsonMeta(path, params, opts)).json;
}

// ---------------------------------------------------------------------------
// DTO：把 B 站视频字段翻译成协议 v1 领域模型
// ---------------------------------------------------------------------------

function decodeHtml(s) {
  let t = toStr(s);
  t = t.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
    try { return String.fromCharCode(parseInt(h, 16)); } catch (_) { return ''; }
  });
  t = t.replace(/&#([0-9]+);/g, (_, n) => {
    try { return String.fromCharCode(parseInt(n, 10)); } catch (_) { return ''; }
  });
  return t
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
}
function cleanTitle(s) {
  let t = toStr(s).replace(/<[^>]*>/g, '');
  t = decodeHtml(t).replace(/\s+/g, ' ').trim();
  return t || '未命名视频';
}
function parseDuration(v) {
  if (typeof v === 'number' && isFinite(v)) return Math.max(0, Math.trunc(v));
  const s = toStr(v);
  if (!s) return 0;
  if (/^\d+$/.test(s)) return toInt(s);
  const parts = s.split(':');
  let sec = 0;
  for (const p of parts) sec = sec * 60 + toInt(p);
  return Math.max(0, sec);
}
// 解析账号生日字符串（仅接受完整 YYYY-MM-DD；MM-DD 或空串缺少年份，不能伪造）。
function parseBirthdayMs(value) {
  const s = toStr(value).trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) return 0;
  const y = toInt(m[1]);
  const mo = toInt(m[2]);
  const d = toInt(m[3]);
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return 0;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return 0;
  return dt.getTime();
}
function fmtDuration(sec) {
  const n = Math.max(0, toInt(sec));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = n % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? h + ':' + mm + ':' + ss : m + ':' + ss;
}
function fmtDate(sec) {
  const n = toInt(sec);
  if (n <= 0) return '';
  try {
    const d = new Date(n * 1000);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  } catch (_) { return ''; }
}
function lrcTime(sec) {
  const ms = Math.max(0, Math.round(Number(sec || 0) * 1000));
  const minute = Math.floor(ms / 60000);
  const second = Math.floor((ms % 60000) / 1000);
  const cent = Math.floor((ms % 1000) / 10);
  return String(minute).padStart(2, '0') + ':' +
    String(second).padStart(2, '0') + '.' + String(cent).padStart(2, '0');
}

function ownerOf(v, fallback) {
  const m = asMap(v);
  const owner = asMap(m.owner);
  const fb = asMap(fallback);
  return {
    mid: toInt(owner.mid, toInt(m.mid, toInt(fb.mid))),
    name: toStr(owner.name, toStr(m.author, toStr(fb.name, '未知UP主'))),
    face: fixUrl(toStr(owner.face, toStr(fb.face))),
  };
}

function dtoTrackFromSearch(v, fallbackOwner) {
  const m = asMap(v);
  const aid = toInt(m.aid);
  const bvid = toStr(m.bvid);
  const owner = ownerOf(m, fallbackOwner);
  const cover = fixUrl(toStr(m.pic, toStr(m.cover, toStr(m.artwork))));
  const durSec = parseDuration(m.duration);
  return {
    id: aid,
    name: cleanTitle(toStr(m.title, toStr(m.name))),
    artists: [{ id: owner.mid, name: owner.name }],
    albumId: 0,
    albumName: bvid ? ('B站视频 ' + bvid) : '哔哩哔哩',
    coverUrl: cover,
    durationMs: durSec * 1000,
    // B 站每条曲目本身就是视频：mvId 统一设为 aid，mv.detail 用 aid 取单文件 mp4 直链。
    mvId: aid > 0 ? aid : 0,
    tags: [],
  };
}

function dtoTrackFromView(d) {
  const m = asMap(d);
  const aid = toInt(m.aid);
  const bvid = toStr(m.bvid);
  const owner = ownerOf(m);
  const durSec = parseDuration(m.duration);
  return {
    id: aid,
    name: cleanTitle(m.title),
    artists: [{ id: owner.mid, name: owner.name }],
    albumId: 0,
    albumName: bvid ? ('B站视频 ' + bvid) : '哔哩哔哩',
    coverUrl: fixUrl(m.pic),
    durationMs: durSec * 1000,
    mvId: aid > 0 ? aid : 0,
    tags: [],
  };
}

function dtoTrackFromRawVideo(raw) {
  const view = rememberView(raw);
  return dtoTrackFromView(view || raw);
}

function rememberView(d) {
  const m = asMap(d);
  const aid = toInt(m.aid);
  if (!aid) return null;
  const pages = asList(m.pages);
  const firstPage = asMap(pages[0]);
  const out = Object.assign({}, m);
  out.aid = aid;
  out.bvid = toStr(m.bvid);
  out.cid = toInt(m.cid, toInt(firstPage.cid));
  out.duration = toInt(m.duration, toInt(firstPage.duration));
  out.owner = asMap(m.owner);
  delete out.partial;
  const key = String(aid);
  const existing = viewCache[key];
  if (out.cid > 0) {
    // 建立 aid + cid 的稳定映射：同一 aid 的不同分 P 各自留档，不能只用一个 aid 缓存互相覆盖。
    viewCidCache[key + ':' + out.cid] = out;
    if (!existing || !existing.cid || toInt(existing.cid) === out.cid) viewCache[key] = out;
  } else if (!existing) {
    viewCache[key] = out;
  }
  return out;
}

function videoReferer(d) {
  const m = asMap(d);
  return 'https://www.bilibili.com/video/' + (toStr(m.bvid) || ('av' + toInt(m.aid)));
}

function isGoneCode(code) {
  return code === -404 || code === 62002 || code === 62004 || code === 62012;
}

function viewErrorMessage(r) {
  const code = toInt(r && r.code, -1);
  if (isGoneCode(code)) return '该视频不可见（可能已失效、审核中或仅 UP 主可见）';
  return '获取视频信息失败：' + apiMessage(r);
}

// 无签名 view（带 buvid Cookie 即可）优先：不依赖 WBI 签名，避开 WBI 接口的 -352 风控。
// 返回 null 表示网络/风控类失败、需要回退 WBI；稿件确实不存在（62002 等）直接抛明确文案。
async function fetchViewUnsigned(aid) {
  await ensureBuvid();
  let r;
  try {
    r = await ensureRequest(API_HOST + '/x/web-interface/view?aid=' + encodeURIComponent(String(aid)), {});
  } catch (e) {
    hostLog('view 无签名接口失败：' + msgOf(e));
    return null;
  }
  if (toInt(r.code) === 0 && r.data) return rememberView(r.data);
  if (isGoneCode(toInt(r.code, -1))) {
    const err = new Error(viewErrorMessage(r));
    err.code = toInt(r.code, -1);
    throw err;
  }
  hostLog('view 无签名接口返回 code=' + toInt(r.code, -1) + ' ' + apiMessage(r));
  return null;
}

async function ensureView(aid) {
  const id = toInt(aid);
  if (!id) throw new Error('无效的视频 ID');
  const key = String(id);
  const cached = viewCache[key];
  if (cached && cached.cid && cached.bvid) return cached;
  try {
    const v = await fetchViewUnsigned(id);
    if (v && v.cid) return v;
  } catch (e) {
    if (isGoneCode(toInt(e && e.code, 0))) throw e;
    hostLog('view 无签名接口异常，回退 WBI：' + msgOf(e));
  }
  const r = await getWbiJson('/x/web-interface/wbi/view', { aid: id });
  if (toInt(r.code) !== 0 || !r.data) {
    throw new Error(viewErrorMessage(r));
  }
  const view = rememberView(r.data);
  if (!view) throw new Error('视频信息为空');
  return view;
}

// stream.resolve 与 lyric.get 共用同一套 cid 解析：默认取 view 的首个分 P cid；
// 如果调用方显式传入 cid（为后续按分 P 播放预留），则优先使用该 cid 并绑定同一 bvid / aid。
async function resolveVideoBinding(aid, requestedCid) {
  const id = toInt(aid);
  const wantCid = toInt(requestedCid);
  const favorite = favoriteBindingCache[String(id)];
  if (favorite && toInt(favorite.aid) === id && toStr(favorite.bvid)
    && toInt(favorite.cid) > 0) {
    const cid = wantCid > 0 ? wantCid : toInt(favorite.cid);
    return {
      video: Object.assign({}, favorite, { aid: id, bvid: toStr(favorite.bvid), cid: cid }),
      aid: id,
      bvid: toStr(favorite.bvid),
      cid: cid,
    };
  }
  const view = await ensureView(id);
  const cid = wantCid > 0 ? wantCid : toInt(view.cid);
  if (toInt(view.aid) <= 0 || !toStr(view.bvid) || cid <= 0) {
    throw new Error('获取视频信息失败：缺少视频 bvid / cid');
  }
  const cached = wantCid > 0 ? viewCidCache[String(toInt(view.aid)) + ':' + cid] : null;
  const merged = Object.assign({}, view, cached || {}, {
    aid: toInt(view.aid),
    bvid: toStr(view.bvid),
    cid: cid,
  });
  return { video: merged, aid: toInt(merged.aid), bvid: toStr(merged.bvid), cid: cid };
}

// ---------------------------------------------------------------------------
// B 站接口：搜索 / 详情 / 取流 / 歌词 / 视频百科
// ---------------------------------------------------------------------------

async function searchVideos(keyword, page, pageSize) {
  const kw = toStr(keyword);
  if (!kw) throw new Error('搜索关键词不能为空');
  const ps = Math.max(1, Math.min(SEARCH_PAGE_MAX, toInt(pageSize, 30) || 30));
  const pn = Math.max(1, toInt(page, 1) || 1);
  // 不再硬限制 tids：允许全站搜索，再按分区或音乐相关标签过滤，保留接口原始顺序。
  const r = await getWbiJson('/x/web-interface/wbi/search/type', {
    search_type: 'video',
    keyword: kw,
    page: pn,
    page_size: ps,
    order: 'totalrank',
    platform: 'pc',
  }, { headers: { Referer: 'https://search.bilibili.com/' } });
  if (toInt(r.code) !== 0) throw new Error('搜索失败：' + apiMessage(r));
  const data = asMap(r.data);
  const raw = asList(data.result);
  const items = [];
  for (const e of raw) {
    const m = asMap(e);
    const aid = toInt(m.aid);
    if (aid <= 0) continue;
    const embedded = extractVideoTags(m);
    if (embedded.length) rememberVideoTags(aid, embedded);
    let musicOk = isMusicRelated(m, embedded);
    if (!musicOk && !embedded.length) {
      const fetched = await fetchVideoTagsByAid(aid, toStr(m.bvid));
      musicOk = isMusicRelated(m, fetched);
    }
    if (musicOk) items.push(m);
  }
  return {
    items: items,
    total: toInt(data.numResults, raw.length),
    pages: toInt(data.numPages, 1),
    page: pn,
    pageSize: ps,
    rawCount: raw.length,
  };
}

// 全站搜索结果按音乐相关过滤后，单页条数可能少于 limit；宿主按 offset=已加载条数翻页。
// 这里连续取原始搜索页并按过滤后的列表切片，避免 offset 对不齐导致重复返回第一页。
async function searchTracksPage(keyword, offset, limit) {
  const start = Math.max(0, toInt(offset));
  const want = Math.max(1, Math.min(SEARCH_PAGE_MAX, toInt(limit, 30) || 30));
  const rawPs = 50;
  const filtered = [];
  let pn = 1;
  let pages = 1;
  let fetchedPages = 0;
  const maxPages = 8;
  while (filtered.length < start + want && pn <= pages && fetchedPages < maxPages) {
    const sr = await searchVideos(keyword, pn, rawPs);
    if (pn === 1) pages = Math.max(1, sr.pages);
    fetchedPages++;
    for (const e of sr.items) filtered.push(e);
    if (toInt(sr.rawCount, 0) === 0) break;
    pn++;
  }
  const items = filtered.slice(start, start + want);
  const hasMore = (pn <= pages && fetchedPages < maxPages) || filtered.length > start + want;
  return { items: items, hasMore: hasMore && items.length > 0 };
}

async function searchUploaders(keyword, page, pageSize) {
  const kw = toStr(keyword);
  if (!kw) throw new Error('搜索关键词不能为空');
  const ps = Math.max(1, Math.min(SEARCH_PAGE_MAX, toInt(pageSize, 30) || 30));
  const pn = Math.max(1, toInt(page, 1) || 1);
  const r = await getWbiJson('/x/web-interface/wbi/search/type', {
    search_type: 'bili_user',
    keyword: kw,
    page: pn,
    page_size: ps,
  }, { headers: { Referer: 'https://search.bilibili.com/' } });
  if (toInt(r.code) !== 0) throw new Error('搜索失败：' + apiMessage(r));
  const data = asMap(r.data);
  const raw = asList(data.result);
  return {
    items: raw,
    total: toInt(data.numResults, raw.length),
    pages: toInt(data.numPages, 1),
    page: pn,
    pageSize: ps,
  };
}

function pickAudio(audios, br) {
  const list = asList(audios).slice().sort((a, b) =>
    toInt(asMap(a).bandwidth) - toInt(asMap(b).bandwidth));
  if (!list.length) return null;
  const want = toInt(br, 320000);
  if (want >= 192000) return list[list.length - 1];
  if (want >= 128000) {
    let picked = null;
    for (const a of list) {
      if (toInt(asMap(a).id) === 30232) picked = a;
    }
    return picked || list[Math.min(1, list.length - 1)];
  }
  let picked = null;
  for (const a of list) {
    if (toInt(asMap(a).id) === 30216) picked = a;
  }
  return picked || list[0];
}

// 同一音轨的候选地址：baseUrl / base_url / url 在前，backupUrl / backup_url 在后；
// 域名优先级：B 站自有 CDN（bilivideo / hdslb）> 其他 > Akamai 镜像（部分网络出口不可达）。
function audioCandidateUrls(a) {
  const m = asMap(a);
  const raw = [];
  const push = (u) => {
    const s = fixUrl(u);
    if (s && raw.indexOf(s) < 0) raw.push(s);
  };
  push(m.baseUrl);
  push(m.base_url);
  push(m.url);
  for (const u of asList(m.backupUrl)) push(u);
  for (const u of asList(m.backup_url)) push(u);
  const rank = (u) => {
    const host = u.replace(/^https?:\/\//, '').split('/')[0].toLowerCase();
    if (host.indexOf('akamaized.net') >= 0) return 2;
    if (host.indexOf('bilivideo.com') >= 0 || host.indexOf('hdslb.com') >= 0) return 0;
    return 1;
  };
  return raw.slice().sort((x, y) => rank(x) - rank(y));
}

// 稿件本身不可播的情况先给明确文案（充电专属 / 付费），不要等到没有音轨才报模糊错误。
function assertPlayable(d) {
  const m = asMap(d);
  if (m.is_upower_exclusive === true) {
    throw new Error('该视频为充电专属视频，需给 UP 主充电后才能观看');
  }
  const rights = asMap(m.rights);
  if (toInt(rights.pay) === 1) {
    throw new Error('该视频为付费内容，暂不支持播放');
  }
}

function playUrlError(r) {
  const code = toInt(r && r.code, -1);
  const msg = toStr(r && r.message, toStr(r && r.msg));
  const err = new Error('');
  err.code = code;
  if (code === -10403) {
    err.message = '该视频受地区限制，无法播放';
    err.fatal = true;
  } else if (code === 87007 || code === 87008) {
    err.message = '该视频为充电专属视频，需给 UP 主充电后才能观看';
    err.fatal = true;
  } else if (isGoneCode(code)) {
    err.message = '该视频不可见或已下架，无法播放';
    err.fatal = true;
  } else if (code === -352 || code === -412) {
    err.message = '哔哩哔哩风控校验失败，请稍后重试';
  } else {
    err.message = '获取播放地址失败：' + (msg || ('错误码 ' + code));
  }
  return err;
}

// 取 playurl：① 无签名 `/x/player/playurl`（不依赖 WBI、避开 -352）→ ② 回退 WBI playurl。
// html5=true 时用 `platform=html5`（返回 durl 整段 mp4，给没有 DASH 分轨的老视频兜底）。
async function fetchPlayUrlData(d, html5) {
  const params = { cid: toInt(d.cid), fnval: 16, fnver: 0, fourk: 1 };
  if (toStr(d.bvid)) params.bvid = toStr(d.bvid);
  else params.avid = toInt(d.aid);
  if (html5) {
    delete params.fnval;
    delete params.fnver;
    delete params.fourk;
    params.platform = 'html5';
    params.high_quality = 1;
  }
  const headers = { Referer: videoReferer(d) };
  const attempt = async (fn, label) => {
    try {
      const r = await fn();
      if (toInt(r.code) === 0 && r.data) return { ok: r };
      const err = playUrlError(r);
      hostLog(label + ' 返回 code=' + toInt(r.code, -1) + ' ' + apiMessage(r));
      return { err: err };
    } catch (e) {
      hostLog(label + ' 失败：' + msgOf(e));
      return { err: e };
    }
  };
  let res = await attempt(() => getJson('/x/player/playurl', params, { headers: headers }), 'playurl 无签名');
  if (res.ok) return res.ok;
  if (res.err && res.err.fatal) throw res.err;
  let lastErr = res.err;
  if (!html5) {
    res = await attempt(() => getWbiJson('/x/player/wbi/playurl', params, { headers: headers }), 'playurl WBI');
    if (res.ok) return res.ok;
    if (res.err && res.err.fatal) throw res.err;
    if (res.err) lastErr = res.err;
  }
  throw lastErr || new Error('获取播放地址失败');
}

async function resolveStream(aid, br, requestedCid) {
  const binding = await resolveVideoBinding(aid, requestedCid);
  const d = binding.video;
  assertPlayable(d);
  const r = await fetchPlayUrlData(d, false);
  const data = asMap(r.data);
  const dash = asMap(data.dash);
  const audios = asList(dash.audio);
  let url = '';
  if (audios.length) {
    const cands = audioCandidateUrls(pickAudio(audios, br));
    if (cands.length) url = cands[0];
  }
  if (!url) {
    const dur = asList(data.durl);
    if (dur.length) url = fixUrl(toStr(asMap(dur[0]).url));
  }
  if (!url) {
    // 没有 DASH 音轨（老稿件 / 分轨缺失）：再用 html5 playurl 的 durl 整段 mp4 兜底一次。
    try {
      const r2 = await fetchPlayUrlData(d, true);
      const dur2 = asList(asMap(r2.data).durl);
      if (dur2.length) url = fixUrl(toStr(asMap(dur2[0]).url));
    } catch (e) {
      hostLog('html5 playurl 兜底失败：' + msgOf(e));
    }
  }
  if (!url) throw new Error('该视频没有可用的音频流 | 可能受版权限制、需要大会员或充电专属');
  return {
    url: url,
    headers: {
      'User-Agent': UA,
      'Referer': videoReferer(d),
    },
  };
}

// ---------------------------------------------------------------------------
// MV（B 站每条曲目本身就是视频：mvId = aid，mv.detail 返回单文件 mp4 直链 + headers）
// ---------------------------------------------------------------------------

const MV_QUALITY_LABELS = { 16: '360', 32: '480', 64: '720', 80: '1080', 112: '1080+', 116: '1080P60', 120: '4K' };

// 取单文件 mp4 的 playurl 数据：platform=html5 + high_quality=1 + qn=80 → durl 单文件 mp4（html5 最高 720P，无音视频分轨）。
// ① 无签名 /x/player/playurl → ② WBI /x/player/wbi/playurl → ③ 纯 html5（不带 qn / high_quality）再兜一次。
async function fetchMp4PlayUrl(d) {
  const base = { cid: toInt(d.cid) };
  if (toStr(d.bvid)) base.bvid = toStr(d.bvid);
  else base.avid = toInt(d.aid);
  const headers = { Referer: videoReferer(d) };
  const attempt = async (params, label, useWbi) => {
    try {
      const r = useWbi
        ? await getWbiJson('/x/player/wbi/playurl', params, { headers: headers })
        : await getJson('/x/player/playurl', params, { headers: headers });
      if (toInt(r.code) === 0 && r.data) return { ok: r };
      const err = playUrlError(r);
      hostLog(label + ' 返回 code=' + toInt(r.code, -1) + ' ' + apiMessage(r));
      return { err: err };
    } catch (e) {
      hostLog(label + ' 失败：' + msgOf(e));
      return { err: e };
    }
  };
  const hq = Object.assign({}, base, { platform: 'html5', high_quality: 1, qn: 80 });
  let res = await attempt(hq, 'mv playurl 无签名', false);
  if (res.ok) return res.ok;
  if (res.err && res.err.fatal) throw res.err;
  let lastErr = res.err || null;
  res = await attempt(hq, 'mv playurl WBI', true);
  if (res.ok) return res.ok;
  if (res.err && res.err.fatal) throw res.err;
  if (res.err) lastErr = res.err;
  res = await attempt(Object.assign({}, base, { platform: 'html5' }), 'mv playurl 无签名(html5)', false);
  if (res.ok) return res.ok;
  if (res.err && res.err.fatal) throw res.err;
  throw (res.err || lastErr || new Error('获取视频地址失败'));
}

// 从 durl 结果里取单文件 mp4 候选地址（主地址在前，backup_url 在后）。没有 durl 返回 null。
function mp4UrlsFromDurl(data) {
  const d = asMap(data);
  const durl = asList(d.durl);
  if (!durl.length) return null;
  if (durl.length > 1) hostLog('mv.detail：durl 共 ' + durl.length + ' 段，只取第 1 段（单文件 mp4）');
  const first = asMap(durl[0]);
  const urls = [];
  const addUrl = (v) => {
    if (Array.isArray(v)) {
      for (const x of v) addUrl(x);
      return;
    }
    const s = fixUrl(v);
    if (s && urls.indexOf(s) < 0) urls.push(s);
  };
  addUrl(first.url);
  addUrl(first.backup_url);
  addUrl(first.backupUrl);
  if (!urls.length) return null;
  // 与音频候选地址同一套域名优先级：B 站自有 CDN（bilivideo / hdslb）在前，Akamai 镜像靠后（部分网络出口不可达）。
  const rankHost = (u) => {
    const host = u.replace(/^https?:\/\//, '').split('/')[0].toLowerCase();
    if (host.indexOf('akamaized.net') >= 0) return 2;
    if (host.indexOf('bilivideo.com') >= 0 || host.indexOf('hdslb.com') >= 0) return 0;
    return 1;
  };
  const ordered = urls
    .map((u, idx) => ({ u: u, idx: idx }))
    .sort((a, b) => (rankHost(a.u) - rankHost(b.u)) || (a.idx - b.idx))
    .map((x) => x.u);
  return { urls: ordered, quality: toInt(d.quality), format: toStr(d.format) };
}

// mv.detail：返回 { id, name, artistName, artistId, coverUrl, durationMs, playCount, publishTime, url, urls, headers }。
// url 为可直接播放的单文件 mp4 直链（playurl durl，不是分离的 DASH 音轨）；urls 为质量标签 + backup 候选地址；
// headers 为播放器拉流所需的 Referer（视频页地址）+ User-Agent。版权 / 充电专属 / 地区限制等拿不到视频时抛出可读文案。
async function fetchMvDetail(id) {
  const aid = toInt(id);
  if (aid <= 0) throw new Error('无效的视频 ID');
  // 先取一次完整无签名 view：发现页 / 榜单缓存的条目可能只是列表摘要（缺少 stat.view 等完整字段）。
  let d = null;
  try {
    d = await fetchViewUnsigned(aid);
  } catch (e) {
    if (isGoneCode(toInt(e && e.code, 0))) throw e;
    hostLog('mv.detail view 无签名失败，回退：' + msgOf(e));
  }
  if (!d || !toInt(d.cid)) d = await ensureView(aid);
  assertPlayable(d);
  if (toInt(d.cid) <= 0) throw new Error('获取视频地址失败：缺少分 P 信息');
  const r = await fetchMp4PlayUrl(d);
  const data = asMap(r.data);
  const mp4 = mp4UrlsFromDurl(data);
  if (!mp4) throw new Error('该视频没有可用的视频流 | 可能受版权限制、需要大会员或充电专属');
  const quality = mp4.quality;
  const urls = {};
  const qLabel = MV_QUALITY_LABELS[quality] || (quality > 0 ? String(quality) : 'mp4');
  urls[qLabel] = mp4.urls[0];
  for (let i = 1; i < mp4.urls.length; i++) urls['backup' + i] = mp4.urls[i];
  const owner = ownerOf(d);
  const stat = asMap(d.stat);
  let durMs = parseDuration(d.duration) * 1000;
  if (!durMs) durMs = toInt(data.timelength, 0);
  return {
    id: aid,
    name: cleanTitle(d.title),
    artistName: owner.name,
    artistId: owner.mid,
    coverUrl: fixUrl(d.pic),
    durationMs: durMs,
    playCount: toInt(stat.view),
    publishTime: fmtDate(d.pubdate),
    url: mp4.urls[0],
    urls: urls,
    headers: {
      'User-Agent': UA,
      'Referer': videoReferer(d),
    },
  };
}

function isAiSubtitle(sub) {
  const m = asMap(sub);
  if (toInt(m.type, 0) === 1) return true;
  return /^ai[-_]/i.test(toStr(m.lan));
}

// PiliPlus 字幕选择规则：lan 包含 zh 优先；同语言优先级下人工字幕优先于 AI 字幕（type === 1 识别为 AI）。
function pickSubtitle(list) {
  const arr = asList(list).filter((e) => toStr(asMap(e).subtitle_url));
  if (!arr.length) return null;
  const ranked = arr.map((e, idx) => {
    const m = asMap(e);
    const lan = toStr(m.lan).toLowerCase();
    return { item: m, idx: idx, zh: lan.indexOf('zh') >= 0, ai: isAiSubtitle(m) };
  });
  ranked.sort((a, b) => {
    if (a.zh !== b.zh) return a.zh ? -1 : 1;
    if (a.ai !== b.ai) return a.ai ? 1 : -1;
    return a.idx - b.idx;
  });
  return ranked[0].item;
}

function urlHostPath(rawUrl) {
  const s = fixUrl(rawUrl);
  const m = /^https?:\/\/([^\/?#]+)([^?#]*)/i.exec(s);
  if (!m) return { host: '', path: s };
  return { host: m[1], path: m[2] || '/' };
}

// 从字幕 JSON 地址下载并转成 LRC。返回 { lrc, message }。
async function downloadSubtitleLrc(url, sub, d, label) {
  let resp;
  try {
    resp = await rawRequest(url, { headers: { Referer: videoReferer(d) } });
  } catch (e) {
    return { lrc: '', message: '字幕下载失败：' + msgOf(e) };
  }
  const status = toInt(resp && resp.status, 0);
  if (status !== 200 && status !== 206) {
    return { lrc: '', message: '字幕下载失败：HTTP ' + status };
  }
  const body = asMap(parseJsonResponse(resp));
  const rows = asList(body.body);
  const out = [];
  for (const e of rows) {
    const m = asMap(e);
    const content = toStr(m.content).replace(/\r?\n/g, ' ');
    if (!content) continue;
    out.push('[' + lrcTime(m.from) + ']' + content);
  }
  if (!out.length) return { lrc: '', message: '该视频的字幕内容为空' };
  hostLog('字幕命中（' + label + '）：' + toStr(sub.lan) + (sub.lan_doc ? '（' + toStr(sub.lan_doc) + '）' : '')
    + '，' + out.length + ' 行');
  return { lrc: out.join('\n'), message: '' };
}

// 取字幕歌词：返回 { lrc, message }。message 非空表示「没有拿到字幕」的明确原因（写日志 + 随返回值带给宿主）。
// 按 PiliPlus 方式绑定当前视频：只请求 WBI 签名 /x/player/wbi/v2，参数同时带 bvid + aid + 当前播放 cid，
// 只读取本次响应的 data.subtitle.subtitles，不跨歌曲 / 分 P 缓存字幕列表；下载只使用本次选中字幕项的 subtitle_url。
async function fetchSubtitleInfo(d) {
  const aid = toInt(d.aid);
  const bvid = toStr(d.bvid);
  const cid = toInt(d.cid);
  const params = { aid: aid, bvid: bvid, cid: cid };
  const headers = { Referer: videoReferer(d) };
  const loggedIn = hasLoginCookie();
  const endpoint = '/x/player/wbi/v2';
  hostLog('歌词字幕开始：aid=' + aid + ' bvid=' + bvid + ' cid=' + cid + ' 登录=' + (loggedIn ? '是' : '否'));
  let status = 0;
  let r = {};
  try {
    const got = await getWbiJsonMeta(endpoint, params, { headers: headers });
    status = toInt(got && got.status, 0);
    r = asMap(got && got.json);
  } catch (e) {
    const hs = toInt(e && e.httpStatus, 0);
    hostLog('歌词字幕 ' + endpoint + '：aid=' + aid + ' bvid=' + bvid + ' cid=' + cid
      + ' status=' + hs + ' 请求失败：' + msgOf(e));
    return {
      lrc: '',
      message: loggedIn ? ('字幕获取失败：' + msgOf(e)) : '登录后可获取视频字幕歌词',
    };
  }
  const code = toInt(r.code, -1);
  const data = asMap(r.data);
  const subRoot = asMap(data.subtitle);
  const subs = asList(subRoot.subtitles);
  const needLogin = data.need_login_subtitle === true || subRoot.need_login_subtitle === true;
  hostLog('歌词字幕 ' + endpoint + '：aid=' + aid + ' bvid=' + bvid + ' cid=' + cid
    + ' status=' + status + ' code=' + code + ' 字幕=' + subs.length + ' 条'
    + ' need_login=' + (needLogin ? 'true' : 'false') + ' 登录=' + (loggedIn ? '是' : '否'));
  if (code !== 0) {
    if (!loggedIn) return { lrc: '', message: '登录后可获取视频字幕歌词' };
    return { lrc: '', message: '字幕获取失败：' + apiMessage(r) };
  }
  const sub = pickSubtitle(subs);
  if (!sub) {
    if (!loggedIn) return { lrc: '', message: '登录后可获取视频字幕歌词' };
    return { lrc: '', message: '该视频没有字幕，暂无歌词' };
  }
  const url = fixUrl(sub.subtitle_url);
  if (!url) {
    return {
      lrc: '',
      message: loggedIn ? '该视频没有字幕，暂无歌词' : '登录后可获取视频字幕歌词',
    };
  }
  const hp = urlHostPath(url);
  hostLog('歌词字幕选中：aid=' + aid + ' bvid=' + bvid + ' cid=' + cid
    + ' id=' + toStr(sub.id, toStr(sub.id_str, '')) + ' lan=' + toStr(sub.lan)
    + ' type=' + toInt(sub.type, 0) + ' url=' + hp.host + hp.path);
  const got = await downloadSubtitleLrc(url, sub, d, endpoint);
  if (got.lrc) return got;
  return got;
}

function dtoVideoWiki(d) {
  const m = asMap(d);
  const owner = ownerOf(m);
  const stat = asMap(m.stat);
  const sections = [];
  const base = [];
  if (m.bvid) base.push('BV号：' + toStr(m.bvid));
  if (m.tname) base.push('分区：' + toStr(m.tname));
  if (toInt(m.duration) > 0) base.push('时长：' + fmtDuration(m.duration));
  const pub = fmtDate(m.pubdate);
  if (pub) base.push('发布时间：' + pub);
  if (m.copyright !== undefined) base.push(toInt(m.copyright) === 1 ? '类型：自制' : '类型：转载');
  if (base.length) sections.push({ title: '视频信息', values: base });

  const up = ['UP主：' + owner.name];
  if (owner.mid > 0) up.push('UID：' + owner.mid);
  sections.push({ title: 'UP主', values: up });

  const stats = [];
  if (toInt(stat.view) > 0) stats.push('播放：' + toInt(stat.view));
  if (toInt(stat.danmaku) > 0) stats.push('弹幕：' + toInt(stat.danmaku));
  if (toInt(stat.like) > 0) stats.push('点赞：' + toInt(stat.like));
  if (toInt(stat.coin) > 0) stats.push('投币：' + toInt(stat.coin));
  if (toInt(stat.favorite) > 0) stats.push('收藏：' + toInt(stat.favorite));
  if (toInt(stat.share) > 0) stats.push('分享：' + toInt(stat.share));
  if (stats.length) sections.push({ title: '数据', values: stats });

  const descLines = toStr(m.desc).split(/\r?\n/)
    .map((s) => s.trim()).filter((s) => s.length > 0).slice(0, 8);
  if (descLines.length) sections.push({ title: '简介', values: descLines });
  return { title: 'B站视频百科', sections: sections };
}

// ---------------------------------------------------------------------------
// 发现 / 排行 / 榜单（只保留音乐榜，不伪造热门歌单与私人FM）
// ---------------------------------------------------------------------------

const CHARTS = [
  { rid: MUSIC_TID, name: '音乐榜' },
];

function dtoPseudoPlaylist(p) {
  const m = asMap(p);
  return {
    id: toInt(m.id),
    name: toStr(m.name, '榜单'),
    coverUrl: fixUrl(m.coverUrl),
    trackCount: toInt(m.trackCount, 0),
    creatorName: toStr(m.creatorName, '哔哩哔哩'),
    subscribed: true,
    kind: 'systemDefault',
  };
}

// 旧版分区榜（无签名、带 buvid Cookie）：只在 WBI 音乐榜失败时兜底，避免榜单页整页报错。
async function fetchRankingFallback(rid) {
  for (const day of [3, 1]) {
    try {
      const r = await getJson('/x/web-interface/ranking/region', { rid: toInt(rid), day: day });
      const arr = Array.isArray(r.data) ? r.data : [];
      if (toInt(r.code) === 0 && arr.length) {
        hostLog('旧版分区榜回退成功（day=' + day + '，' + arr.length + ' 条）');
        return arr.map((e) => dtoTrackFromSearch(e));
      }
    } catch (e) {
      hostLog('旧版分区榜回退失败（day=' + day + '）：' + msgOf(e));
    }
  }
  return [];
}

async function fetchRanking(rid, type) {
  try {
    const r = await getWbiJson('/x/web-interface/ranking/v2', {
      rid: toInt(rid),
      type: toStr(type, 'all') || 'all',
    });
    if (toInt(r.code) !== 0 || !r.data) throw new Error('榜单加载失败：' + apiMessage(r));
    const list = asList(asMap(r.data).list).map(dtoTrackFromRawVideo);
    if (list.length) return list;
    hostLog('WBI 音乐榜返回空列表，改用旧版分区榜回退');
  } catch (e) {
    hostLog('WBI 音乐榜失败，改用旧版分区榜回退：' + msgOf(e));
  }
  const fallback = await fetchRankingFallback(rid);
  if (fallback.length) return fallback;
  throw new Error('榜单加载失败：哔哩哔哩接口暂时不可用，请稍后重试');
}

// 音乐区判定：tname 含「音乐」，或 tid / tid_v2 属于音乐分区（主分区 + 全部子分区）。
function isMusicPartition(v) {
  const m = asMap(v);
  const tid = toInt(m.tid, toInt(m.typeid));
  if (tid > 0 && MUSIC_TIDS.has(tid)) return true;
  const tid2 = toInt(m.tid_v2, toInt(m.tidv2));
  if (tid2 > 0 && MUSIC_TIDS_V2.has(tid2)) return true;
  const tname = toStr(m.tname, toStr(m.tname_v2, toStr(m.tnamev2, toStr(m.typename))));
  return tname.indexOf('音乐') >= 0;
}

// 解析标签列表：支持字符串「音乐,翻唱」、字符串数组，以及 { tag_name / name / tag } 对象数组。
function tagNamesFrom(raw) {
  const out = [];
  const addName = (v) => {
    const text = toStr(v);
    if (!text) return;
    for (const part of text.split(/[,，]/)) {
      const name = part.trim();
      if (name && out.indexOf(name) < 0) out.push(name);
    }
  };
  const addOne = (item) => {
    if (item === null || item === undefined) return;
    if (typeof item === 'string' || typeof item === 'number') {
      addName(item);
      return;
    }
    const m = asMap(item);
    addName(m.tag_name);
    addName(m.name);
    addName(m.tag);
  };
  if (Array.isArray(raw)) {
    for (const item of raw) addOne(item);
  } else if (raw && typeof raw === 'object') {
    addOne(raw);
  } else {
    addName(raw);
  }
  return out;
}

function extractVideoTags(video) {
  const m = asMap(video);
  const out = [];
  for (const raw of [m.tag, m.tags]) {
    for (const name of tagNamesFrom(raw)) {
      if (out.indexOf(name) < 0) out.push(name);
    }
  }
  return out;
}

// 统一音乐内容判定：先看音乐分区；分区未命中时再看标签名是否包含音乐关键词，不区分大小写。
function isMusicRelated(video, tags) {
  const m = asMap(video);
  if (isMusicPartition(m)) return true;
  const names = extractVideoTags(m);
  for (const name of tagNamesFrom(tags)) {
    if (names.indexOf(name) < 0) names.push(name);
  }
  for (const name of names) {
    const lower = name.toLowerCase();
    for (const kw of MUSIC_TAG_KEYWORDS) {
      if (lower.indexOf(kw) >= 0) return true;
    }
  }
  return false;
}

function rememberVideoTags(aid, names) {
  const key = String(toInt(aid));
  if (key === '0') return;
  if (videoTagCache.size >= VIDEO_TAG_CACHE_MAX) videoTagCache.clear();
  videoTagCache.set(key, tagNamesFrom(names));
}

// 按 aid 做内存缓存查询 /x/tag/archive/tags?bvid=；失败只记录日志并返回空数组，不阻断上层列表。
async function fetchVideoTagsByAid(aid, bvid) {
  const id = toInt(aid);
  const key = id > 0 ? String(id) : ('bvid:' + toStr(bvid));
  if (videoTagCache.has(key)) return videoTagCache.get(key);
  const bv = toStr(bvid);
  if (!bv) {
    videoTagCache.set(key, []);
    return [];
  }
  try {
    const r = await getJson('/x/tag/archive/tags', { bvid: bv }, {
      headers: { Referer: 'https://www.bilibili.com/video/' + bv },
    });
    if (toInt(r.code) !== 0) {
      hostLog('获取视频标签失败 aid=' + id + ' bvid=' + bv + '：' + apiMessage(r));
      videoTagCache.set(key, []);
      return [];
    }
    const raw = Array.isArray(r.data) ? r.data : asList(asMap(r.data).tags);
    const names = tagNamesFrom(raw);
    if (videoTagCache.size >= VIDEO_TAG_CACHE_MAX) videoTagCache.clear();
    videoTagCache.set(key, names);
    return names;
  } catch (e) {
    hostLog('获取视频标签失败 aid=' + id + ' bvid=' + bv + '：' + msgOf(e));
    videoTagCache.set(key, []);
    return [];
  }
}

// --- 每日推荐（发现页；宿主 discovery_page.dart 的 requestTimeout = 15s） ---
// 时延红线：最多 2 个并行轻请求，总耗时 ≈ 较快的那个成功请求，不串行堆叠、不做风控刷新重试。
// 旧实现串行 4 段（WBI 首页推荐流 → newlist 第 1 页 → WBI 音乐榜 + 旧版分区榜回退 ×2 → newlist 第 2 页），
// 手机网络下必超 15 秒；现在全部换成无签名、无 WBI 的接口，走 rawRequest 直达。
async function quickMusicJson(path, params) {
  const q = buildQuery(params || {});
  const resp = await rawRequest(API_HOST + path + (q ? '?' + q : ''), {});
  return parseJsonResponse(resp);
}

// 主来源：音乐区最新投稿 newlist(rid=3, ps=50, pn=1)。条目自带 tid / tname / tidv2 / tnamev2，
// 逐条按音乐分区字段过滤，非音乐分区一律丢弃；条目带 cid / bvid，顺手写入 viewCache 供后续取流。
async function fetchMusicFeedFast(ps, pn) {
  const size = Math.max(1, Math.min(50, toInt(ps, 50) || 50));
  const page = Math.max(1, toInt(pn, 1) || 1);
  const r = await quickMusicJson('/x/web-interface/newlist', { rid: MUSIC_TID, ps: size, pn: page });
  if (toInt(r.code) !== 0) throw new Error('音乐区最新投稿加载失败：' + apiMessage(r));
  const out = [];
  const seen = new Set();
  for (const raw of asList(asMap(r.data).archives)) {
    const m = asMap(raw);
    if (!isMusicRelated(m, extractVideoTags(m))) continue;
    const t = dtoTrackFromRawVideo(m);
    const id = toInt(t.id);
    if (id > 0 && !seen.has(id)) { seen.add(id); out.push(t); }
  }
  return out;
}

// 兜底来源：旧版音乐分区榜 ranking/region(rid=3, day=3)（day=1 已不可用，会返回 -400）。
// 条目只带 typename 不带 tid；接口本身按音乐区（rid=3）返回（typename 实测为 翻唱 / 演奏 / 乐评盘点 /
// MV / VOCALOID·UTAU / 音乐综合），直接视为音乐区视频。
async function fetchMusicRegionRankFast() {
  const r = await quickMusicJson('/x/web-interface/ranking/region', { rid: MUSIC_TID, day: 3 });
  if (toInt(r.code) !== 0) throw new Error('音乐分区榜加载失败：' + apiMessage(r));
  const out = [];
  const seen = new Set();
  for (const raw of asList(r.data)) {
    const m = asMap(raw);
    // 该接口按 rid=3 音乐分区返回，条目常缺 tid/tname：缺省按音乐分区处理，显式非音乐字段仍走统一过滤。
    const candidate = Object.assign({}, m, {
      tid: toInt(m.tid) > 0 ? toInt(m.tid) : MUSIC_TID,
      tname: toStr(m.tname, toStr(m.typename, '音乐')),
    });
    if (!isMusicRelated(candidate, extractVideoTags(m))) continue;
    const t = dtoTrackFromSearch(raw);
    const id = toInt(t.id);
    if (id > 0 && !seen.has(id)) { seen.add(id); out.push(t); }
  }
  return out;
}

function readDailyCache() {
  const out = [];
  for (const raw of asList(asMap(state[DAILY_CACHE_KEY]).items)) {
    const t = asMap(raw);
    if (toInt(t.id) > 0) out.push(t);
  }
  return out;
}
function writeDailyCache(items) {
  state[DAILY_CACHE_KEY] = { ts: Date.now(), items: items };
  saveState();
}

// 每日推荐：只返回音乐区视频，不混入非音乐视频，也不返回空列表。
// 并行发出 ① 音乐区最新投稿 newlist（主，50 条）② 旧版音乐分区榜（备，11 条）：
// - 主来源返回 ≥ size 条（常态）立刻按日轮换取 size 条返回，不等另一个请求；
// - 否则等两个请求都结束，按 newlist → 旧版分区榜 → 上次成功缓存 的顺序去重合并补足；
// - 风控 / 部分失败（任一请求抛错）只记日志不中断，仍返回可用结果；全空才抛错。
async function fetchMusicRecommend(ps) {
  const size = Math.max(1, Math.min(30, toInt(ps, 20) || 20));
  const startedAt = Date.now();
  const dayIndex = Math.floor(Date.now() / 86400000);
  const feedP = fetchMusicFeedFast(50, 1).then((list) => ({ list: list }), (e) => {
    hostLog('每日推荐 newlist 失败：' + msgOf(e));
    return { list: [] };
  });
  const rankP = fetchMusicRegionRankFast().then((list) => ({ list: list }), (e) => {
    hostLog('每日推荐旧版分区榜失败：' + msgOf(e));
    return { list: [] };
  });
  const feed = await new Promise((resolve) => {
    let settled = 0;
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    feedP.then((r) => {
      settled++;
      if (r.list.length >= size) finish(r.list);
      else if (settled === 2) finish(null);
    });
    rankP.then(() => {
      settled++;
      if (settled === 2) finish(null);
    });
  });
  const out = [];
  const seen = new Set();
  const push = (t) => {
    const id = toInt(asMap(t).id);
    if (id <= 0 || seen.has(id)) return false;
    seen.add(id);
    out.push(t);
    return true;
  };
  const addAll = (list) => {
    for (const t of list) {
      if (out.length >= size) break;
      push(t);
    }
  };
  if (feed) {
    addAll(rotateTracks(feed, dayIndex * size, feed.length));
    writeDailyCache(out);
    hostLog('每日推荐完成：' + out.length + ' 条，全部来自音乐区 newlist（' + (Date.now() - startedAt) + 'ms）');
    return out;
  }
  const feedRes = await feedP;
  const rankRes = await rankP;
  addAll(rotateTracks(feedRes.list, dayIndex * size, feedRes.list.length));
  addAll(rankRes.list);
  if (out.length < size) addAll(readDailyCache());
  if (!out.length) throw new Error('每日推荐暂时没有可用的音乐内容，请稍后重试');
  writeDailyCache(out);
  hostLog('每日推荐完成：' + out.length + ' 条（newlist ' + feedRes.list.length
    + ' / 分区榜 ' + rankRes.list.length + '，' + (Date.now() - startedAt) + 'ms）');
  return out;
}

function rotateTracks(list, start, count) {
  const out = [];
  if (!list.length) return out;
  const offset = ((start % list.length) + list.length) % list.length;
  const total = Math.min(count, list.length);
  for (let i = 0; i < total; i++) out.push(list[(offset + i) % list.length]);
  return out;
}

// ---------------------------------------------------------------------------
// 只读收藏夹：登录账号的 B 站收藏夹映射为只读歌单
// ---------------------------------------------------------------------------

function favoriteReadOnlyError(action) {
  return new Error('哔哩哔哩收藏夹为只读：不支持' + action);
}

function favoriteApiMessage(r, fallback) {
  const code = toInt(r && r.code, -1);
  if (code === -101) return '哔哩哔哩登录状态已失效，请重新登录后查看收藏夹';
  if (code === -403) return '无权访问该收藏夹：可能为私密收藏夹或没有查看权限';
  if (code === -404 || code === 11010) return '收藏夹不存在或已删除';
  if (code === -400) return '收藏夹 ID 无效或请求参数错误';
  if (isGoneCode(code)) return '收藏夹内容不可见或已失效';
  return (fallback || '收藏夹请求失败') + '：' + apiMessage(r);
}

function favoriteDefaultFlag(folder) {
  const f = asMap(folder);
  if (toStr(f.title) === '默认收藏夹') return true;
  if (f.attr === undefined || f.attr === null) return false;
  // attr 二进制位：0 为默认收藏夹，1 为其他收藏夹。
  return (toInt(f.attr) & 2) === 0;
}

function dtoFavoritePlaylist(folder, fallbackCreator, fallbackId) {
  const f = asMap(folder);
  const upper = asMap(f.upper);
  const id = toInt(f.id, toInt(f.mlid, toInt(fallbackId)));
  return {
    id: id,
    name: toStr(f.title, '未命名收藏夹'),
    coverUrl: fixUrl(f.cover),
    trackCount: Math.max(0, toInt(f.media_count, 0)),
    creatorName: toStr(upper.name, toStr(fallbackCreator, '哔哩哔哩用户')),
    subscribed: true,
    kind: 'collected',
  };
}

async function fetchFavoriteFolders() {
  if (!hasLoginCookie()) {
    throw new Error('请先登录哔哩哔哩账号后查看收藏夹');
  }
  let nav;
  try {
    nav = await getJson('/x/web-interface/nav');
  } catch (e) {
    throw new Error('获取当前登录账号失败：' + msgOf(e));
  }
  const navCode = toInt(nav.code, -1);
  if (navCode === -101) {
    clearLoginCookies();
    throw new Error('哔哩哔哩登录状态已失效，请重新登录后查看收藏夹');
  }
  const navData = asMap(nav.data);
  if (navCode !== 0 || navData.isLogin !== true) {
    throw new Error('获取当前登录账号失败：'
      + (navCode === 0 ? '接口未返回登录状态' : apiMessage(nav)));
  }
  const uid = toInt(navData.mid);
  if (uid <= 0) throw new Error('获取当前登录账号失败：账号信息缺少 UID');
  const nickname = toStr(navData.uname, '哔哩哔哩用户');

  let r;
  try {
    r = await getJson('/x/v3/fav/folder/created/list-all', { up_mid: uid });
  } catch (e) {
    throw new Error('获取收藏夹列表失败：' + msgOf(e));
  }
  const code = toInt(r.code, -1);
  if (code === -101) {
    clearLoginCookies();
    throw new Error('哔哩哔哩登录状态已失效，请重新登录后查看收藏夹');
  }
  if (code !== 0) throw new Error(favoriteApiMessage(r, '获取收藏夹列表失败'));
  const data = asMap(r.data);
  if (!Array.isArray(data.list)) {
    throw new Error('收藏夹列表结构异常：接口未返回收藏夹列表');
  }
  const raw = data.list;
  const all = [];
  let skipped = 0;
  for (let idx = 0; idx < raw.length; idx++) {
    const f = asMap(raw[idx]);
    const id = toInt(f.id, toInt(f.mlid));
    if (id <= 0) {
      skipped++;
      continue;
    }
    const dto = dtoFavoritePlaylist(f, nickname, id);
    dto._isDefault = favoriteDefaultFlag(f);
    dto._order = idx;
    all.push(dto);
  }
  if (raw.length > 0 && all.length === 0) {
    throw new Error('收藏夹列表结构异常：没有可用的收藏夹条目');
  }
  if (skipped > 0) hostLog('收藏夹列表：跳过 ' + skipped + ' 条缺少 ID 的条目');
  all.sort((a, b) => {
    const d = Number(b._isDefault) - Number(a._isDefault);
    return d !== 0 ? d : (a._order - b._order);
  });
  for (const p of all) {
    delete p._isDefault;
    delete p._order;
  }
  hostLog('收藏夹列表：读取账号 UID=' + uid + '，共 ' + all.length + ' 个收藏夹');
  return all;
}

function favoritePagingParams(p, defaultLimit, explicitCap) {
  const src = asMap(p);
  const hasVal = (k) => src[k] !== undefined && src[k] !== null
    && String(src[k]).trim() !== '';
  let offset = 0;
  let limit = defaultLimit;
  let explicit = false;
  if (hasVal('offset')) {
    offset = toInt(src.offset, 0);
    explicit = true;
  }
  if (hasVal('limit')) {
    limit = toInt(src.limit, defaultLimit);
    explicit = true;
  }
  const pageKey = hasVal('pn') ? 'pn' : (hasVal('page') ? 'page' : '');
  const sizeKey = hasVal('pageSize') ? 'pageSize'
    : (hasVal('page_size') ? 'page_size' : '');
  if (pageKey) {
    const pn = Math.max(1, toInt(src[pageKey], 1));
    const psValue = hasVal('ps') ? src.ps : (sizeKey ? src[sizeKey] : limit);
    const ps = Math.max(1, toInt(psValue, defaultLimit) || defaultLimit);
    offset = (pn - 1) * ps;
    limit = ps;
    explicit = true;
  } else {
    if (hasVal('ps')) {
      limit = toInt(src.ps, defaultLimit);
      explicit = true;
    }
    if (sizeKey) {
      limit = toInt(src[sizeKey], defaultLimit);
      explicit = true;
    }
  }
  const cap = explicit ? explicitCap : defaultLimit;
  limit = Math.max(1, Math.min(cap, limit || defaultLimit));
  offset = Math.max(0, offset);
  return { offset: offset, limit: limit, explicit: explicit };
}

function favoritePlaylistId(p) {
  const src = asMap(p);
  for (const k of ['pid', 'id', 'playlistId', 'media_id', 'mediaId']) {
    if (src[k] !== undefined && src[k] !== null && String(src[k]).trim() !== '') {
      const id = toInt(src[k]);
      if (id > 0) return id;
    }
  }
  return 0;
}

async function fetchFavoritePage(folderId, page, pageSize) {
  const mediaId = toInt(folderId);
  if (mediaId <= 0) throw new Error('收藏夹 ID 无效');
  const pn = Math.max(1, toInt(page, 1));
  const ps = Math.max(1, Math.min(FAVORITE_PAGE_SIZE,
    toInt(pageSize, FAVORITE_PAGE_SIZE) || FAVORITE_PAGE_SIZE));
  let r;
  try {
    r = await getJson('/x/v3/fav/resource/list', {
      media_id: mediaId,
      pn: pn,
      ps: ps,
      platform: 'web',
      order: 'mtime',
      type: 0,
      tid: 0,
    });
  } catch (e) {
    throw new Error('获取收藏夹内容失败：' + msgOf(e));
  }
  const code = toInt(r.code, -1);
  if (code === -101) {
    clearLoginCookies();
    throw new Error('哔哩哔哩登录状态已失效，请重新登录后查看收藏夹');
  }
  if (code !== 0) throw new Error(favoriteApiMessage(r, '获取收藏夹内容失败'));
  const data = asMap(r.data);
  const infoRaw = asMap(data.info);
  if (!Object.keys(infoRaw).length || toInt(infoRaw.id) <= 0) {
    throw new Error('收藏夹内容结构异常：接口未返回收藏夹信息');
  }
  const totalValue = optionalInt(infoRaw, ['media_count']);
  if (totalValue === null || totalValue < 0) {
    throw new Error('收藏夹内容结构异常：接口未返回收藏夹总数');
  }
  let rawItems;
  const outOfRange = (pn - 1) * ps >= totalValue;
  if (Array.isArray(data.medias)) rawItems = data.medias;
  else if (data.medias === null || data.medias === undefined) {
    if (totalValue === 0 || outOfRange) rawItems = [];
    else throw new Error('收藏夹内容结构异常：接口未返回曲目列表');
  } else {
    throw new Error('收藏夹内容结构异常：曲目列表格式无效');
  }
  let hasMore = data.has_more === true;
  if (data.has_more === undefined || data.has_more === null) {
    hasMore = pn * ps < totalValue;
  }
  return {
    infoRaw: infoRaw,
    total: totalValue,
    rawItems: rawItems,
    hasMore: hasMore,
    page: pn,
    pageSize: ps,
  };
}

function mapFavoriteMedia(raw, index) {
  const m = asMap(raw);
  const aid = toInt(m.id, toInt(m.aid));
  const bvid = toStr(m.bvid, toStr(m.bv_id));
  const ugc = asMap(m.ugc);
  const cid = toInt(ugc.first_cid, toInt(m.cid));
  const rawTitle = toStr(m.title, toStr(m.name));
  const title = cleanTitle(rawTitle);
  const cover = fixUrl(m.cover);
  const upper = asMap(m.upper);
  const upperMid = toInt(upper.mid, toInt(m.mid));
  const upperName = toStr(upper.name, toStr(m.author, '未知UP主'));
  const durSec = parseDuration(m.duration);
  const deletedMarked = /已失效|已删除|已下架/.test(rawTitle);

  if (aid <= 0) {
    return {
      track: null,
      unavailable: {
        index: index,
        aid: 0,
        bvid: bvid,
        cid: cid,
        title: title,
        reason: deletedMarked
          ? '该收藏条目已失效或不可见，无法获取视频 ID'
          : '该收藏条目缺少视频 ID，无法生成可播放曲目',
      },
      note: '',
    };
  }

  const reasons = [];
  if (!bvid) reasons.push('缺少 bvid');
  if (cid <= 0) reasons.push('缺少可用 cid');
  if (deletedMarked) reasons.push('条目显示已失效或已下架');
  const reason = reasons.length
    ? '收藏夹接口' + reasons.join('、') + '，播放时将尝试从视频详情补齐'
    : '';
  const track = {
    id: aid,
    aid: aid,
    bvid: bvid,
    cid: cid,
    name: title,
    artists: [{ id: upperMid, name: upperName }],
    albumId: 0,
    albumName: deletedMarked
      ? '已失效或不可见，无法播放'
      : (bvid ? ('B站视频 ' + bvid) : '哔哩哔哩'),
    coverUrl: cover,
    durationMs: durSec * 1000,
    mvId: aid,
    tags: [],
  };
  if (reason) {
    track.unavailable = true;
    track.unavailableReason = reason;
  }
  if (bvid && cid > 0) {
    favoriteBindingCache[String(aid)] = {
      aid: aid,
      bvid: bvid,
      cid: cid,
      title: title,
      duration: durSec,
      pic: cover,
      owner: { mid: upperMid, name: upperName, face: fixUrl(upper.face) },
      pages: [{ cid: cid, duration: durSec }],
    };
  }
  return { track: track, unavailable: null, note: reason };
}

async function loadFavoriteSlice(folderId, offset, limit) {
  const id = toInt(folderId);
  if (id <= 0) throw new Error('收藏夹 ID 无效');
  const off = Math.max(0, toInt(offset, 0));
  const lim = Math.max(1, Math.min(FAVORITE_DETAIL_MAX,
    toInt(limit, 30) || 30));
  const ps = FAVORITE_PAGE_SIZE;
  let pageNo = Math.floor(off / ps) + 1;
  let skip = off % ps;
  let infoRaw = null;
  let total = 0;
  let hasMore = false;
  let rawRead = 0;
  const tracks = [];
  const unavailable = [];
  const notes = [];
  for (let guard = 0; guard < 100 && rawRead < lim; guard++) {
    const page = await fetchFavoritePage(id, pageNo, ps);
    if (!infoRaw) {
      infoRaw = page.infoRaw;
      total = page.total;
    }
    let raws = page.rawItems;
    if (skip > 0) {
      raws = raws.slice(skip);
      skip = 0;
    }
    const room = lim - rawRead;
    const chunk = raws.slice(0, room);
    const baseIndex = off + rawRead;
    rawRead += chunk.length;
    for (let j = 0; j < chunk.length; j++) {
      const mapped = mapFavoriteMedia(chunk[j], baseIndex + j);
      if (mapped.track) tracks.push(mapped.track);
      if (mapped.unavailable) unavailable.push(mapped.unavailable);
      if (mapped.note) notes.push(mapped.note);
    }
    if (rawRead >= lim) {
      const moreInPage = chunk.length < raws.length;
      hasMore = moreInPage || page.hasMore;
      break;
    }
    if (!page.hasMore) {
      hasMore = false;
      break;
    }
    hasMore = true;
    pageNo++;
  }
  const info = dtoFavoritePlaylist(infoRaw || {}, '', id);
  info.trackCount = total;
  let message = '';
  if (total === 0 && tracks.length === 0 && unavailable.length === 0) {
    message = '该收藏夹暂无收藏内容';
  } else if (unavailable.length && tracks.length === 0) {
    message = '收藏夹内容中的条目均已失效或不可见，无法生成可播放曲目';
  } else if (unavailable.length) {
    message = '收藏夹中有 ' + unavailable.length + ' 条失效或不可见条目，已保留可读说明';
  } else if (notes.length) {
    message = notes[0];
  }
  return {
    info: info,
    tracks: tracks,
    unavailable: unavailable,
    total: total,
    hasMore: !!hasMore,
    offset: off,
    limit: lim,
    rawRead: rawRead,
    message: message,
  };
}

async function pseudoPlaylistDetail(id) {
  const pid = toInt(id);
  if (pid >= 30000 && pid < 40000) {
    const rid = pid - 30000;
    let chart = null;
    for (const c of CHARTS) if (toInt(c.rid) === rid) chart = c;
    if (!chart) throw new Error('未知榜单');
    const tracks = await fetchRanking(rid, 'all');
    const info = {
      id: pid,
      name: chart.name,
      // 封面由软件侧统一回退显示软件应用图标：这里只返回空字符串。
      coverUrl: '',
      trackCount: tracks.length,
      creatorName: '哔哩哔哩',
      subscribed: true,
    };
    return { playlist: info, tracks: tracks };
  }
  throw new Error('未知歌单');
}

// ---------------------------------------------------------------------------
// UP 主（映射到 artist.*）
// ---------------------------------------------------------------------------

async function fetchUserCard(mid) {
  const id = toInt(mid);
  if (!id) throw new Error('无效的 UP 主 ID');
  const r = await getJson('/x/web-interface/card', { mid: id });
  if (toInt(r.code) !== 0 || !r.data) throw new Error('获取 UP 主信息失败：' + apiMessage(r));
  return asMap(r.data);
}

// 当前登录账号的完整资料（仅本人可见，含完整生日 YYYY-MM-DD）；失败或目标不是本人时返回 null，
// 不影响 user.detail 主流程，也不伪造生日。
async function fetchSelfAccountProfile(uid) {
  if (!hasLoginCookie()) return null;
  try {
    const r = await getJson('/x/member/web/account');
    if (toInt(r.code) !== 0) {
      hostLog('读取本人账号资料失败：' + apiMessage(r));
      return null;
    }
    const d = asMap(r.data);
    if (toInt(d.mid) !== toInt(uid)) return null;
    return d;
  } catch (e) {
    hostLog('读取本人账号资料异常：' + msgOf(e));
    return null;
  }
}

function dtoTrackFromSpaceItem(raw, artistId) {
  const m = asMap(raw);
  const ownerMid = toInt(artistId) > 0 ? toInt(artistId) : toInt(m.mid);
  return dtoTrackFromSearch({
    aid: m.aid,
    bvid: m.bvid,
    title: m.title,
    pic: m.pic,
    duration: m.length,
    // 空间投稿接口按 mid 查询，作者归属以当前 UP 主为准（合作稿的 vlist.mid 可能不同）。
    owner: { mid: ownerMid, name: m.author },
  });
}

async function resolveArtistName(id) {
  let name = artistNameCache[String(id)] || '';
  if (!name) {
    const data = await fetchUserCard(id);
    name = toStr(asMap(data.card).name);
    if (name) artistNameCache[String(id)] = name;
  }
  if (!name) throw new Error('未找到该 UP 主');
  return name;
}

// UP 主投稿：优先走 WBI 空间投稿接口（按真实 UP 主 mid 查询，page.count 为投稿总数），
// 支持按 offset/limit 精确切片与 order=pubdate/click；空间接口失败时才退回搜索严格按 mid 过滤，
// 绝不把其他 UP 主的视频塞进结果，也不把全局搜索条数当成 UP 主投稿总数。
async function searchArtistVideos(mid, offset, limit, order) {
  const id = toInt(mid);
  if (id <= 0) throw new Error('无效的 UP 主 ID');
  const start = Math.max(0, toInt(offset));
  const want = Math.max(1, Math.min(100, toInt(limit, 50) || 50));
  const ord = toStr(order, 'pubdate') || 'pubdate';
  const ps = 50;
  try {
    const items = [];
    let total = -1;
    let page = Math.floor(start / ps) + 1;
    let skip = start % ps;
    let guard = 0;
    let moreFromPages = false;
    while (items.length < want && guard < 20) {
      guard++;
      const r = await getWbiJson('/x/space/wbi/arc/search', {
        mid: id,
        pn: page,
        ps: ps,
        order: ord,
      });
      if (toInt(r.code) !== 0) {
        throw new Error('获取 UP 主视频失败：' + apiMessage(r));
      }
      const data = asMap(r.data);
      const list = asMap(data.list);
      const pageInfo = asMap(data.page);
      const count = optionalInt(pageInfo, ['count', 'total']);
      if (total < 0) total = count === null ? 0 : count;
      const vlist = asList(list.vlist);
      for (let i = skip; i < vlist.length && items.length < want; i++) {
        const t = dtoTrackFromSpaceItem(vlist[i], id);
        if (t.id > 0) items.push(t);
      }
      skip = 0;
      const fetchedCount = (page - 1) * ps + vlist.length;
      if (vlist.length === 0 || vlist.length < ps || (total > 0 && fetchedCount >= total)) {
        moreFromPages = false;
        break;
      }
      page++;
      moreFromPages = true;
    }
    const consumed = start + items.length;
    const hasMore = total > 0 ? consumed < total : moreFromPages;
    return {
      items: items,
      total: total > 0 ? total : items.length,
      hasMore: hasMore && items.length > 0,
    };
  } catch (e) {
    hostLog('UP 主投稿接口失败，回退搜索严格过滤 mid=' + id + '：' + msgOf(e));
    const name = await resolveArtistName(id);
    const matched = [];
    let pn = 1;
    let pages = 1;
    let guard = 0;
    while (matched.length < start + want && pn <= pages && guard < 4) {
      guard++;
      const sr = await searchVideos(name, pn, 50);
      if (pn === 1) pages = Math.max(1, sr.pages);
      for (const raw of sr.items) {
        const m = asMap(raw);
        if (toInt(m.mid) === id) matched.push(dtoTrackFromSearch(m));
      }
      if (toInt(sr.rawCount, 0) === 0) break;
      pn++;
    }
    const items = matched.slice(start, start + want);
    return {
      items: items,
      // 搜索回退只能拿到部分投稿，不把部分匹配数冒充 UP 主投稿总数。
      total: 0,
      hasMore: (pn <= pages || matched.length > start + want) && items.length > 0,
    };
  }
}

// ---------------------------------------------------------------------------
// 评论（只读；首版不开放发表与撤回）
// ---------------------------------------------------------------------------

function dtoComment(raw) {
  const m = asMap(raw);
  const member = asMap(m.member);
  const content = asMap(m.content);
  const replyControl = asMap(m.reply_control);
  return {
    commentId: toStr(m.rpid_str, toStr(m.rpid)),
    userId: toInt(member.mid, toInt(m.mid)),
    nickname: toStr(member.uname, '匿名用户'),
    avatarUrl: fixUrl(member.avatar),
    content: toStr(content.message),
    ipLocation: toStr(replyControl.location),
    likedCount: toInt(m.like),
    timeMs: toInt(m.ctime) * 1000,
  };
}

// 评论按 offset 游标翻页：B 站主评论接口用 cursor.pagination_reply.next_offset 作为下一页游标，
// 按 aid+offset 缓存游标，宿主“加载更多”传 offset=已加载条数时可直接续页；缓存缺失时从首页步行重建。
async function fetchComments(aid, limit, offset) {
  const id = toInt(aid);
  if (id <= 0) throw new Error('无效的视频 ID');
  const off = Math.max(0, toInt(offset));
  const lim = Math.max(1, Math.min(20, toInt(limit, 20) || 20));
  const fetchPage = async (cursor) => {
    const r = await getWbiJson('/x/v2/reply/wbi/main', {
      oid: id,
      type: 1,
      mode: 3,
      plat: 1,
      web_location: 1315875,
      pagination_str: JSON.stringify({ offset: cursor }),
    });
    if (toInt(r.code) !== 0) throw new Error('评论加载失败：' + apiMessage(r));
    return asMap(r.data);
  };
  const rememberNext = (nextOffset, nextCursor) => {
    if (!nextCursor) return;
    if (commentCursorCache.size > 200) commentCursorCache.clear();
    commentCursorCache.set(id + ':' + nextOffset, nextCursor);
  };
  let cursor = '';
  if (off > 0) {
    cursor = toStr(commentCursorCache.get(id + ':' + off));
    if (!cursor) {
      let walkCursor = '';
      let walked = 0;
      for (let step = 0; step < 10 && walked < off; step++) {
        const dd = await fetchPage(walkCursor);
        const reps = asList(dd.replies);
        const next = toStr(asMap(asMap(dd.cursor).pagination_reply).next_offset);
        if (!reps.length || !next) break;
        const nextOff = walked + reps.length;
        rememberNext(nextOff, next);
        if (nextOff === off) { cursor = next; break; }
        if (nextOff > off) break;
        walked = nextOff;
        walkCursor = next;
      }
      if (!cursor) {
        hostLog('评论加载更多：找不到 offset=' + off + ' 对应的游标，返回空页');
        return { hot: [], items: [], total: 0 };
      }
    }
  }
  const data = await fetchPage(cursor);
  const rawItems = asList(data.replies);
  const hot = off > 0 ? [] : asList(data.top_replies).map(dtoComment);
  const items = rawItems.slice(0, lim).map(dtoComment);
  const cursorData = asMap(data.cursor);
  const allCount = toInt(cursorData.all_count, items.length);
  const next = toStr(asMap(cursorData.pagination_reply).next_offset);
  if (next && rawItems.length > 0) rememberNext(off + rawItems.length, next);
  return { hot: hot, items: items, total: allCount };
}

// ---------------------------------------------------------------------------
// 账号：Web 扫码 / 短信 / 密码 / Cookie 登录 / Cookie 帮助与导出 / 账号资料 / 退出
// ---------------------------------------------------------------------------

function cookieLoginHelp() {
  return {
    mode: 'single',
    fields: ['SESSDATA'],
    summary: 'Cookie 登录只需要 SESSDATA | 也可以粘贴整串 Cookie',
    steps: ['登录哔哩哔哩后打开「开发者工具 / DevTools」→「网络 / Network」→ 刷新并选中任意请求 →「标头 / Headers」→「请求标头 / Request Headers」→ 复制「Cookie / Copy Cookie」整串；也可以只填 SESSDATA 的值'],
    placeholder: '例如 SESSDATA=xxxxxx | 也可以粘贴整串 Cookie',
  };
}

function exportLoginCookie() {
  if (!hasLoginCookie()) throw new Error('当前未登录，无法导出 Cookie');
  return { cookie: cookieHeader() };
}

function readDerNode(bytes, offset) {
  if (offset >= bytes.length) throw new Error('登录公钥格式错误');
  const tag = bytes[offset];
  let p = offset + 1;
  if (p >= bytes.length) throw new Error('登录公钥格式错误');
  let len = bytes[p++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n <= 0 || n > 4 || p + n > bytes.length) throw new Error('登录公钥格式错误');
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | bytes[p++];
  }
  if (p + len > bytes.length) throw new Error('登录公钥格式错误');
  return { tag: tag, start: p, len: len, end: p + len };
}

function derBigInt(bytes, node) {
  let hex = '';
  for (let i = 0; i < node.len; i++) {
    hex += bytes[node.start + i].toString(16).padStart(2, '0');
  }
  return BigInt('0x' + (hex || '0'));
}

function parseRsaPublicKey(pem) {
  const text = toStr(pem);
  const m = text.match(/-----BEGIN PUBLIC KEY-----([\s\S]*?)-----END PUBLIC KEY-----/);
  if (!m) throw new Error('登录公钥格式错误');
  const der = bytesFromBase64(m[1]);
  const outer = readDerNode(der, 0);
  if (outer.tag !== 0x30) throw new Error('登录公钥格式错误');
  const alg = readDerNode(der, outer.start);
  if (alg.tag !== 0x30) throw new Error('登录公钥格式错误');
  const bit = readDerNode(der, alg.end);
  if (bit.tag !== 0x03 || bit.len < 3) throw new Error('登录公钥格式错误');
  const innerBytes = der.slice(bit.start + 1, bit.end);
  const inner = readDerNode(innerBytes, 0);
  if (inner.tag !== 0x30) throw new Error('登录公钥格式错误');
  const nNode = readDerNode(innerBytes, inner.start);
  const eNode = readDerNode(innerBytes, nNode.end);
  const n = derBigInt(innerBytes, nNode);
  const e = derBigInt(innerBytes, eNode);
  if (n <= 0n || e <= 0n) throw new Error('登录公钥格式错误');
  const size = Math.ceil(n.toString(2).length / 8);
  if (size < 64 || size > 512) throw new Error('登录公钥长度异常');
  return { n: n, e: e, size: size };
}

function bigIntBytes(num, len) {
  const out = new Array(len).fill(0);
  let x = num;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

// B 站密码登录：password = base64(RSA_PKCS1_PUBLIC_ENC(hash + 明文密码))；纯 JS 实现，QuickJS 与 Node 均可运行。
function rsaEncryptPkcs1(plain, pem) {
  const pub = parseRsaPublicKey(pem);
  const data = utf8Bytes(toStr(plain));
  if (data.length > pub.size - 11) throw new Error('登录密码过长');
  const block = [0x00, 0x02];
  const padLen = pub.size - data.length - 3;
  for (let i = 0; i < padLen; i++) block.push(1 + Math.floor(Math.random() * 255));
  block.push(0x00);
  for (const b of data) block.push(b);
  let m = 0n;
  for (const b of block) m = (m << 8n) | BigInt(b);
  let res = 1n;
  let base = m % pub.n;
  let exp = pub.e;
  while (exp > 0n) {
    if (exp & 1n) res = (res * base) % pub.n;
    base = (base * base) % pub.n;
    exp >>= 1n;
  }
  return base64FromBytes(bigIntBytes(res, pub.size));
}

function normalizePhone(v) {
  const phone = toStr(v).replace(/[\s-]/g, '');
  if (!/^1\d{10}$/.test(phone)) throw new Error('请输入正确的手机号');
  return phone;
}

function isAuthRisk(j, resp) {
  const code = toInt(j && j.code, -1);
  const status = toInt(resp && resp.status, 0);
  const msg = apiMessage(j || {});
  return code === -352 || code === -412 || code === -509 || code === -799
    || status === 412 || /风控|风险|请求过于频繁|异常环境/.test(msg);
}

function isGeetestCode(code) {
  return code === -105 || code === 2400 || code === 2406 || code === 86000;
}

function smsSendError(j, resp) {
  const code = toInt(j && j.code, -1);
  const msg = apiMessage(j || {});
  if (isGeetestCode(code)) return new Error('短信验证码发送需要极验人机验证，请改用扫码或 Cookie 登录');
  if (isAuthRisk(j, resp)) return new Error('哔哩哔哩触发风控校验，请稍后重试或改用扫码或 Cookie 登录');
  if (code === 1002) return new Error('手机号格式错误，请检查后重试');
  if (code === 86203) return new Error('短信发送次数已达上限，请稍后再试');
  if (code === 1025) return new Error('该手机号暂时无法登录哔哩哔哩');
  if (code === 1006) return new Error('短信验证码错误，请重新输入');
  if (code === 1007 || code === 86205) return new Error('短信验证码已过期，请重新获取');
  return new Error('发送短信验证码失败：' + (msg || ('错误码 ' + code)));
}

function smsLoginError(j, resp) {
  const code = toInt(j && j.code, -1);
  const msg = apiMessage(j || {});
  if (isGeetestCode(code)) return new Error('登录需要极验人机验证，请改用扫码或 Cookie 登录');
  if (isAuthRisk(j, resp)) return new Error('哔哩哔哩触发风控校验，请稍后重试或改用扫码或 Cookie 登录');
  if (code === 1006) return new Error('短信验证码错误，请重新输入');
  if (code === 1007 || code === 86205) return new Error('短信验证码已过期，请重新获取');
  return new Error('短信验证码登录失败：' + (msg || ('错误码 ' + code)));
}

function passwordLoginError(j, resp) {
  const code = toInt(j && j.code, -1);
  const msg = apiMessage(j || {});
  if (isGeetestCode(code)) return new Error('登录需要极验人机验证，请改用扫码或 Cookie 登录');
  if (isAuthRisk(j, resp)) return new Error('哔哩哔哩触发风控校验，请稍后重试或改用扫码或 Cookie 登录');
  if (code === -629) return new Error('账号或密码错误，请检查后重试');
  if (code === -653) return new Error('请输入手机号或账号和密码');
  if (code === -662) return new Error('提交已超时，请重新尝试');
  if (code === -2100) return new Error('账号登录需要额外验证，请改用扫码或 Cookie 登录');
  return new Error('账号密码登录失败：' + (msg || ('错误码 ' + code)));
}

function captureLoginCookies(resp, data) {
  const changedHeader = captureCookies(asMap(resp && resp.headers)['set-cookie']);
  const changedQuery = captureCookiesFromQuery(asMap(data).url);
  return changedHeader || changedQuery;
}

async function finishLogin(resp, j, label) {
  const data = asMap(j && j.data);
  captureLoginCookies(resp, data);
  if (!hasLoginCookie()) {
    throw new Error('登录成功但未取到 SESSDATA | 请改用扫码或 Cookie 登录');
  }
  saveState();
  hostLog(label + '成功：登录 Cookie 已保存，共 ' + Object.keys(cookies).length + ' 项');
  let acc = null;
  try {
    acc = await fetchAccount();
  } catch (e) {
    hostLog(label + '后读取账号失败：' + msgOf(e));
  }
  return acc && acc.loggedIn ? acc : null;
}

async function sendSmsCaptcha(rawPhone) {
  const tel = normalizePhone(rawPhone);
  await ensureBuvid();
  const resp = await rawRequest(PASSPORT_HOST + '/x/passport-login/web/sms/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://passport.bilibili.com',
      'Referer': REFERER,
    },
    body: buildQuery({ cid: 1, tel: tel, source: 'main_web' }),
  });
  const j = parseJsonResponse(resp);
  const status = toInt(resp && resp.status, 0);
  const code = toInt(j.code, -1);
  hostLog('短信验证码发送：HTTP ' + status + ' code=' + code);
  if (code === 0 || code === 1003) {
    const saved = asMap(state[SMS_CAPTCHA_KEY]);
    const key = toStr(asMap(j.data).captcha_key, code === 1003 ? toStr(saved.key) : '');
    if (key) {
      state[SMS_CAPTCHA_KEY] = { key: key, phone: tel, ts: Date.now() };
      saveState();
    }
    return { ok: true, message: code === 1003 ? '验证码已发送，请稍后输入' : '验证码已发送' };
  }
  throw smsSendError(j, resp);
}

async function loginWithSms(rawPhone, rawCode, rawKey) {
  const tel = normalizePhone(rawPhone);
  const code = toStr(rawCode).replace(/\s+/g, '');
  if (!code) throw new Error('请输入短信验证码');
  const saved = asMap(state[SMS_CAPTCHA_KEY]);
  let captchaKey = toStr(rawKey);
  if (!captchaKey && toStr(saved.phone) === tel) captchaKey = toStr(saved.key);
  await ensureBuvid();
  const resp = await rawRequest(PASSPORT_HOST + '/x/passport-login/web/login/sms', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://passport.bilibili.com',
      'Referer': REFERER,
    },
    body: buildQuery({
      cid: 1,
      tel: tel,
      code: code,
      source: 'main_web',
      captcha_key: captchaKey,
      keep: true,
    }),
  });
  const j = parseJsonResponse(resp);
  const status = toInt(resp && resp.status, 0);
  const apiCode = toInt(j.code, -1);
  hostLog('短信验证码登录：HTTP ' + status + ' code=' + apiCode);
  if (apiCode !== 0) throw smsLoginError(j, resp);
  const smsData = asMap(j.data);
  if (toInt(smsData.status, 0) !== 0) {
    throw new Error('账号登录需要额外验证，请改用扫码或 Cookie 登录');
  }
  const acc = await finishLogin(resp, j, '短信验证码登录');
  delete state[SMS_CAPTCHA_KEY];
  saveState();
  return acc;
}

async function loginWithPassword(rawAccount, rawPassword) {
  const username = toStr(rawAccount);
  const password = toStr(rawPassword);
  if (!username) throw new Error('请输入手机号或账号');
  if (!password) throw new Error('请输入密码');
  await ensureBuvid();
  const keyResp = await rawRequest(PASSPORT_HOST + '/x/passport-login/web/key', {
    headers: { 'Referer': REFERER },
  });
  const keyJson = parseJsonResponse(keyResp);
  const keyData = asMap(keyJson.data);
  hostLog('账号密码登录获取公钥：HTTP ' + toInt(keyResp && keyResp.status, 0)
    + ' code=' + toInt(keyJson.code, -1));
  if (toInt(keyJson.code, -1) !== 0 || !toStr(keyData.hash) || !toStr(keyData.key)) {
    throw new Error('获取登录公钥失败：' + apiMessage(keyJson));
  }
  const encrypted = rsaEncryptPkcs1(toStr(keyData.hash) + password, toStr(keyData.key));
  const resp = await rawRequest(PASSPORT_HOST + '/x/passport-login/web/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://passport.bilibili.com',
      'Referer': REFERER,
    },
    body: buildQuery({
      username: username,
      password: encrypted,
      keep: true,
      source: 'main_web',
    }),
  });
  const j = parseJsonResponse(resp);
  const status = toInt(resp && resp.status, 0);
  const apiCode = toInt(j.code, -1);
  hostLog('账号密码登录：HTTP ' + status + ' code=' + apiCode);
  if (apiCode !== 0) throw passwordLoginError(j, resp);
  const data = asMap(j.data);
  if (toInt(data.status, 0) !== 0) {
    throw new Error('账号登录需要额外验证，请改用扫码或 Cookie 登录');
  }
  const extra = toStr(data.message);
  if (extra && /风险|验证|手机号|邮箱/.test(extra)) {
    throw new Error('账号登录需要额外验证，请改用扫码或 Cookie 登录');
  }
  return await finishLogin(resp, j, '账号密码登录');
}

async function fetchAccount() {
  if (!hasLoginCookie()) return { loggedIn: false };
  const nav = await getJson('/x/web-interface/nav');
  const code = toInt(nav.code, -1);
  if (code === -101) {
    clearLoginCookies();
    return { loggedIn: false };
  }
  const d = asMap(nav.data);
  if (code !== 0 || d.isLogin !== true) return { loggedIn: false };
  const vip = asMap(d.vipInfo);
  const vipOn = toInt(d.vipStatus) === 1 || toInt(vip.vipType) > 0;
  return {
    loggedIn: true,
    userId: toInt(d.mid),
    nickname: toStr(d.uname, '哔哩哔哩用户'),
    avatarUrl: fixUrl(d.face),
    vip: vipOn,
  };
}

function dtoTrackFromHistory(item, aid, bvid) {
  const m = asMap(item);
  const hist = asMap(m.history);
  const authorName = toStr(m.author_name, toStr(hist.author_name, '未知UP主'));
  const authorMid = toInt(m.author_mid, toInt(hist.author_mid, toInt(m.mid)));
  const durSec = parseDuration(m.duration !== undefined ? m.duration : hist.duration);
  const title = toStr(m.title, toStr(hist.title, '未命名视频'));
  const cover = toStr(m.cover, toStr(hist.cover));
  return {
    id: aid,
    name: cleanTitle(title),
    artists: [{ id: authorMid, name: authorName }],
    albumId: 0,
    albumName: bvid ? ('B站视频 ' + bvid) : '哔哩哔哩',
    coverUrl: fixUrl(cover),
    durationMs: durSec * 1000,
    mvId: aid > 0 ? aid : 0,
    tags: [],
  };
}

// 最近在听：读取当前登录账号的 B 站观看历史（最多 2 页，按最近观看顺序填满 20 首），
// 每条历史按统一 isMusicRelated 过滤，标签按 aid 缓存 /x/tag/archive/tags?bvid=。
// 未登录、接口失败或没有音乐历史时只记录日志并返回空数组，绝不让 user.detail 整体失败。
async function fetchRecentMusicSongs() {
  if (!hasLoginCookie()) {
    hostLog('最近在听：未登录，返回空列表');
    return [];
  }
  const collected = [];
  const seen = new Set();
  let pagesFetched = 0;
  let cursor = { max: 0, view_at: 0 };
  try {
    for (let page = 0; page < 2 && collected.length < RECENT_MUSIC_TARGET; page++) {
      let r;
      try {
        r = await getJson('/x/web-interface/history/cursor', {
          max: toInt(cursor.max),
          view_at: toInt(cursor.view_at),
          business: 'archive',
          ps: HISTORY_PAGE_SIZE,
        });
      } catch (e) {
        hostLog('最近在听：读取观看历史失败：' + msgOf(e));
        break;
      }
      if (toInt(r.code) !== 0 || !r.data) {
        hostLog('最近在听：观看历史接口返回 code=' + toInt(r.code, -1) + ' ' + apiMessage(r));
        break;
      }
      pagesFetched++;
      const data = asMap(r.data);
      const list = asList(data.list);
      for (const raw of list) {
        if (collected.length >= RECENT_MUSIC_TARGET) break;
        const m = asMap(raw);
        const hist = asMap(m.history);
        const aid = toInt(hist.oid, toInt(m.aid));
        if (aid <= 0 || seen.has(aid)) continue;
        seen.add(aid);
        const bvid = toStr(hist.bvid, toStr(m.bvid));
        const video = Object.assign({}, hist, m, { aid: aid, bvid: bvid });
        let tags = extractVideoTags(m);
        if (!tags.length && !isMusicPartition(video)) {
          tags = await fetchVideoTagsByAid(aid, bvid);
        }
        if (!isMusicRelated(video, tags)) continue;
        collected.push({
          track: dtoTrackFromHistory(m, aid, bvid),
          viewAt: toInt(m.view_at),
          seq: collected.length,
        });
      }
      if (collected.length >= RECENT_MUSIC_TARGET) break;
      const next = asMap(data.cursor);
      if (toInt(next.max) <= 0 && toInt(next.view_at) <= 0) break;
      cursor = { max: toInt(next.max), view_at: toInt(next.view_at) };
    }
  } catch (e) {
    hostLog('最近在听：读取观看历史异常：' + msgOf(e));
    return [];
  }
  collected.sort((a, b) => (b.viewAt - a.viewAt) || (a.seq - b.seq));
  const maxCount = Math.min(RECENT_MUSIC_MAX, RECENT_MUSIC_TARGET);
  const tracks = collected.slice(0, maxCount).map((x) => x.track);
  if (!tracks.length) {
    hostLog('最近在听：没有匹配的音乐历史');
  } else {
    hostLog('最近在听：读取 ' + pagesFetched + ' 页，返回 ' + tracks.length + ' 首音乐历史');
  }
  return tracks;
}

// ---------------------------------------------------------------------------
// 用户社交：关注 / 粉丝 / 动态与统计
// ---------------------------------------------------------------------------

function optionalInt(data, keys) {
  const d = asMap(data);
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(d, k)) continue;
    const v = d[k];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'number' && isFinite(v)) return Math.trunc(v);
    if (typeof v === 'string' && isFinite(Number(v))) return Math.trunc(Number(v));
  }
  return null;
}

async function resolveSocialUid(uid) {
  let id = toInt(uid);
  if (id > 0) return id;
  if (!hasLoginCookie()) throw new Error('无效的用户 ID');
  const acc = await fetchAccount();
  id = toInt(acc && acc.userId);
  if (!id) throw new Error('无效的用户 ID');
  return id;
}

async function fetchRelationStat(uid) {
  const id = toInt(uid);
  if (!id) throw new Error('无效的用户 ID');
  const r = await getJson('/x/relation/stat', { vmid: id });
  if (toInt(r.code) !== 0 || !r.data) {
    throw new Error('获取用户关系统计失败：' + apiMessage(r));
  }
  const d = asMap(r.data);
  return {
    mid: toInt(d.mid, id),
    following: optionalInt(d, ['following']),
    follower: optionalInt(d, ['follower', 'fans']),
  };
}

async function fetchUserNavNum(uid) {
  const id = toInt(uid);
  if (!id) throw new Error('无效的用户 ID');
  const r = await getJson('/x/space/navnum', { mid: id, web_location: '333.999' });
  if (toInt(r.code) !== 0 || !r.data) {
    throw new Error('获取用户投稿统计失败：' + apiMessage(r));
  }
  return asMap(r.data);
}

function relationListError(isFollowers, r) {
  const noun = isFollowers ? '粉丝' : '关注';
  const code = toInt(r && r.code, -1);
  if (code === -101) return new Error('查看' + noun + '列表需要先登录哔哩哔哩账号');
  if (code === 22115) return new Error(noun + '列表受对方隐私设置保护，无法查看');
  if (code === 22007) return new Error('查看' + noun + '列表权限不足，仅本人登录后可查看');
  if (code === -404) return new Error('未找到该用户的' + noun + '列表');
  return new Error('获取' + noun + '列表失败：' + apiMessage(r));
}

function dtoRelationUser(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const u = asMap(raw);
  const mid = optionalInt(u, ['mid', 'uid']);
  return {
    userId: mid === null ? 0 : mid,
    nickname: toStr(u.uname, toStr(u.name)),
    avatarUrl: fixUrl(toStr(u.face, toStr(u.avatar))),
    signature: toStr(u.sign, toStr(u.signature)),
  };
}

async function fetchRelationList(kind, uid, limit, offset) {
  const isFollowers = kind === 'followers';
  const noun = isFollowers ? '粉丝' : '关注';
  if (!hasLoginCookie()) {
    throw new Error('查看' + noun + '列表需要先登录哔哩哔哩账号');
  }
  const targetUid = await resolveSocialUid(uid);
  const want = Math.max(1, Math.min(RELATION_LIST_MAX, toInt(limit, 30) || 30));
  const start = Math.max(0, toInt(offset));
  const ps = Math.min(RELATION_PAGE_SIZE, want);
  let pn = Math.floor(start / ps) + 1;
  let index = (pn - 1) * ps;
  const items = [];
  let total = null;
  let pageCount = 0;
  let statPromise = null;
  if (start === 0) {
    statPromise = fetchRelationStat(targetUid).catch((e) => {
      hostLog(noun + '列表核对 relation/stat 失败：' + msgOf(e));
      return null;
    });
  }
  while (items.length < want && pageCount < 10) {
    const params = { vmid: targetUid, pn: pn, ps: ps };
    if (!isFollowers) params.order = 'desc';
    const r = await getJson(isFollowers ? '/x/relation/followers' : '/x/relation/followings', params);
    if (toInt(r.code, -1) !== 0) throw relationListError(isFollowers, r);
    const data = asMap(r.data);
    if (total === null && data.total !== undefined && data.total !== null) total = toInt(data.total);
    const list = asList(data.list);
    if (pageCount === 0 && list.length === 0 && total !== null && total > 0) {
      throw new Error('获取' + noun + '列表失败：接口总数为 ' + total + ' 但当前页为空');
    }
    for (const raw of list) {
      if (index >= start && items.length < want) {
        const item = dtoRelationUser(raw);
        if (item) items.push(item);
      }
      index++;
    }
    pageCount++;
    if (items.length >= want) break;
    if (list.length < ps) break;
    if (total !== null && index >= total) break;
    pn++;
  }
  if (statPromise) {
    const stat = await statPromise;
    if (stat) {
      const statCount = isFollowers ? stat.follower : stat.following;
      if (total !== null && statCount !== null && statCount !== total) {
        hostLog(noun + '列表数量与 relation/stat 不一致：uid=' + targetUid
          + ' total=' + total + ' stat=' + statCount);
      } else {
        hostLog(noun + '列表数量核对：uid=' + targetUid
          + ' total=' + (total === null ? '未知' : total)
          + ' stat=' + (statCount === null ? '未知' : statCount));
      }
    }
  }
  return items;
}

function dynamicEventText(raw) {
  const item = asMap(raw);
  const modules = asMap(item.modules);
  const dyn = asMap(modules.module_dynamic);
  const major = asMap(dyn.major);
  const desc = asMap(dyn.desc);
  const parts = [];
  const seen = new Set();
  const add = (v) => {
    const text = toStr(v);
    if (!text || seen.has(text)) return;
    seen.add(text);
    parts.push(text);
  };
  add(desc.text);
  const opus = asMap(major.opus);
  add(asMap(opus.summary).text);
  add(opus.title);
  const draw = asMap(major.draw);
  add(draw.text);
  const article = asMap(major.article);
  add(article.title);
  add(article.desc);
  const archive = asMap(major.archive);
  add(archive.title);
  add(archive.desc);
  const common = asMap(major.common);
  add(common.title);
  add(common.desc);
  const pgc = asMap(major.pgc);
  add(pgc.title);
  add(pgc.desc);
  const music = asMap(major.music);
  add(music.title);
  add(music.desc);
  const live = asMap(major.live);
  add(live.title);
  add(live.desc);
  const medialist = asMap(major.medialist);
  add(medialist.title);
  add(medialist.desc);
  const ugc = asMap(major.ugc_season);
  add(ugc.title);
  add(ugc.desc);
  return parts.join('\n');
}

function dynamicEventImages(raw) {
  const item = asMap(raw);
  const modules = asMap(item.modules);
  const dyn = asMap(modules.module_dynamic);
  const major = asMap(dyn.major);
  const out = [];
  const seen = new Set();
  const add = (v) => {
    let s = '';
    if (typeof v === 'string') s = v;
    else if (v && typeof v === 'object') {
      s = toStr(v.url, toStr(v.cover, toStr(v.src)));
    } else s = toStr(v);
    const url = fixUrl(s);
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push(url);
  };
  const opus = asMap(major.opus);
  for (const rawPic of asList(opus.pics)) {
    const pic = asMap(rawPic);
    const nested = asMap(pic.pic);
    const remote = asMap(nested.remote);
    add(toStr(pic.url, toStr(nested.url, toStr(remote.url))));
  }
  const draw = asMap(major.draw);
  for (const rawIt of asList(draw.items)) {
    const it = asMap(rawIt);
    const inner = asMap(it.item);
    add(toStr(it.src, toStr(inner.src, toStr(it.url))));
  }
  const article = asMap(major.article);
  for (const cover of asList(article.covers)) add(cover);
  add(article.cover);
  add(asMap(major.archive).cover);
  add(asMap(major.common).cover);
  add(asMap(major.pgc).cover);
  add(asMap(major.music).cover);
  add(asMap(major.live).cover);
  add(asMap(major.medialist).cover);
  add(asMap(major.ugc_season).cover);
  return out;
}

function dtoDynamicEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = asMap(raw);
  if (Object.keys(item).length === 0) return null;
  const modules = asMap(item.modules);
  const author = asMap(modules.module_author);
  return {
    id: toStr(item.id_str, toStr(item.id)),
    type: toStr(item.type),
    text: dynamicEventText(item),
    timeMs: toInt(author.pub_ts) * 1000,
    imageUrls: dynamicEventImages(item),
  };
}

function dynamicCursorKey(uid, offset) {
  return String(uid) + ':' + String(offset);
}

function dynamicErrorMessage(r) {
  const code = toInt(r && r.code, -1);
  if (code === -101) return '查看用户动态需要先登录哔哩哔哩账号';
  if (code === -404) return '未找到该用户或动态已不可见';
  if (code === 22115) return '该用户的动态受隐私设置保护，无法查看';
  return '获取用户动态失败：' + apiMessage(r);
}

async function fetchDynamicPage(uid, cursor) {
  return await getJson('/x/polymer/web-dynamic/v1/feed/space', {
    host_mid: uid,
    offset: cursor,
    timezone_offset: -480,
    features: DYNAMIC_FEED_FEATURES,
  });
}

async function fetchUserEvents(uid, limit, offset) {
  const targetUid = toInt(uid);
  if (!targetUid) throw new Error('无效的用户 ID');
  const want = Math.max(1, Math.min(USER_EVENTS_MAX, toInt(limit, 30) || 30));
  const start = Math.max(0, toInt(offset));
  const items = [];
  let pageStart = 0;
  let cursor = '';
  let bestOffset = -1;
  const prefix = String(targetUid) + ':';
  for (const entry of dynamicCursorCache.entries()) {
    const key = String(entry[0]);
    if (key.indexOf(prefix) !== 0) continue;
    const off = toInt(key.slice(prefix.length), -1);
    if (off >= 0 && off <= start && off > bestOffset) {
      bestOffset = off;
      pageStart = off;
      cursor = String(entry[1]);
    }
  }
  let pageCount = 0;
  let globalIndex = pageStart;
  while (items.length < want && pageCount < USER_EVENTS_MAX_PAGES) {
    let r;
    try {
      r = await fetchDynamicPage(targetUid, cursor);
    } catch (e) {
      if (pageCount === 0) throw new Error('获取用户动态失败：' + msgOf(e));
      hostLog('用户动态：后续分页失败，返回已获取的 ' + items.length + ' 条：' + msgOf(e));
      break;
    }
    if (toInt(r.code, -1) !== 0) {
      if (pageCount === 0) throw new Error(dynamicErrorMessage(r));
      hostLog('用户动态：后续分页返回 code=' + toInt(r.code, -1) + ' ' + apiMessage(r)
        + '，返回已获取的 ' + items.length + ' 条');
      break;
    }
    let data = asMap(r.data);
    let pageItems = asList(data.items);
    // 首屏偶发风控会返回 code=0 的空列表；重试一次再认定确实没有动态。
    if (pageCount === 0 && pageStart === 0 && start === 0
      && pageItems.length === 0 && data.has_more !== true) {
      try {
        const retry = await fetchDynamicPage(targetUid, '');
        if (toInt(retry.code) === 0) {
          const retryData = asMap(retry.data);
          const retryItems = asList(retryData.items);
          if (retryItems.length > 0) {
            r = retry;
            data = retryData;
            pageItems = retryItems;
          }
        }
      } catch (e) {
        hostLog('用户动态：首屏空列表重试失败：' + msgOf(e));
      }
    }
    if (pageCount === 0 && pageStart === 0 && start === 0 && pageItems.length === 0) {
      return [];
    }
    const nextOffset = globalIndex + pageItems.length;
    const nextCursor = toStr(data.offset);
    const hasMore = data.has_more === true;
    if (hasMore && nextCursor && pageItems.length > 0) {
      if (dynamicCursorCache.size > 200) dynamicCursorCache.clear();
      dynamicCursorCache.set(dynamicCursorKey(targetUid, nextOffset), nextCursor);
    }
    for (const raw of pageItems) {
      const idx = globalIndex++;
      if (idx < start) continue;
      const ev = dtoDynamicEvent(raw);
      if (ev) items.push(ev);
      if (items.length >= want) break;
    }
    pageCount++;
    if (items.length >= want || !hasMore || !nextCursor || pageItems.length === 0) break;
    cursor = nextCursor;
    pageStart = globalIndex;
  }
  return items;
}

async function loginWithCookie(raw) {
  const text = toStr(raw);
  if (!text) throw new Error('请填写 Cookie');
  const prev = Object.assign({}, cookies);
  if (text.indexOf('=') < 0) cookies.SESSDATA = text;
  else mergeCookieString(text);
  if (!hasLoginCookie()) {
    cookies = prev;
    throw new Error('Cookie 中缺少 SESSDATA');
  }
  saveState();
  try {
    const acc = await fetchAccount();
    if (!acc.loggedIn) throw new Error('SESSDATA 无效或已过期，请重新填写');
    hostLog('Cookie 登录成功：登录 Cookie 已保存，共 ' + Object.keys(cookies).length + ' 项');
    return acc;
  } catch (e) {
    cookies = prev;
    saveState();
    throw e;
  }
}

async function logoutAccount() {
  const csrf = csrfToken();
  if (hasLoginCookie() && csrf) {
    try {
      const resp = await rawRequest(PASSPORT_HOST + '/login/exit/v2', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': 'https://www.bilibili.com/',
        },
        body: 'biliCSRF=' + encodeURIComponent(csrf),
      });
      hostLog('退出登录 HTTP ' + toInt(resp && resp.status, 0));
    } catch (e) {
      hostLog('退出登录请求失败：' + (e && e.message ? e.message : e));
    }
  }
  clearLoginCookies();
  hostLog('退出登录完成：已清空插件内登录 Cookie');
  return { ok: true };
}

async function createQrLogin() {
  const resp = await rawRequest(PASSPORT_HOST + '/x/passport-login/web/qrcode/generate', {
    headers: { 'Referer': 'https://www.bilibili.com/' },
  });
  const j = parseJsonResponse(resp);
  const d = asMap(j.data);
  if (toInt(j.code, -1) !== 0 || !toStr(d.url) || !toStr(d.qrcode_key)) {
    throw new Error('获取登录二维码失败：' + apiMessage(j));
  }
  return { key: toStr(d.qrcode_key), url: toStr(d.url) };
}

async function pollQrLogin(key) {
  const k = toStr(key);
  if (!k) return { status: 'failed', message: '缺少二维码 key' };
  const resp = await rawRequest(
    PASSPORT_HOST + '/x/passport-login/web/qrcode/poll?qrcode_key=' + encodeURIComponent(k),
    { headers: { 'Referer': 'https://www.bilibili.com/' } },
  );
  captureCookies(asMap(resp.headers)['set-cookie']);
  const j = parseJsonResponse(resp);
  if (toInt(j.code, -1) !== 0) {
    return { status: 'failed', message: apiMessage(j) };
  }
  const d = asMap(j.data);
  const code = toInt(d.code, -1);
  if (code === 86038) return { status: 'expired', message: '二维码已过期，请刷新' };
  if (code === 86101) return { status: 'waiting', message: '等待扫码' };
  if (code === 86090) return { status: 'scanned', message: '已扫码，请在手机上确认' };
  if (code === 0) {
    captureCookiesFromQuery(d.url);
    if (!hasLoginCookie()) {
      return { status: 'failed', message: '登录成功但未取到 SESSDATA | 请改用 Cookie 登录' };
    }
    saveState();
    hostLog('扫码登录成功：登录 Cookie 已保存，共 ' + Object.keys(cookies).length + ' 项');
    let acc = null;
    try {
      acc = await fetchAccount();
    } catch (e) {
      hostLog('扫码成功后读取账号失败：' + (e && e.message ? e.message : e));
    }
    return {
      status: 'authorized',
      message: '登录成功',
      account: acc && acc.loggedIn ? acc : undefined,
    };
  }
  return { status: 'failed', message: toStr(d.message, apiMessage(j)) };
}

// ---------------------------------------------------------------------------
// 协议 v1 分发
// ---------------------------------------------------------------------------

const CAPABILITIES = [
  'search', 'track', 'stream', 'mv', 'lyric', 'recommend', 'recommend.public',
  'artist', 'chart', 'playlist', 'playlist.readOnly', 'playlist.sections',
  'playlist.collected', 'user', 'user.follows', 'user.followers', 'user.events',
  'wiki', 'auth', 'auth.qr', 'auth.sms', 'auth.password', 'auth.cookie',
];

function pageResult(items, total, offset, limit, hasMore) {
  const m = hasMore === undefined ? (total > 0 ? offset + items.length < total : items.length >= limit) : hasMore;
  return { items: items, total: total, hasMore: !!m };
}

async function dispatch(method, p) {
  p = asMap(p);
  const i = (k, d) => p[k] !== undefined && p[k] !== null ? toInt(p[k], d || 0) : (d || 0);
  const s = (k, d) => p[k] !== undefined && p[k] !== null ? String(p[k]) : (d || '');
  const ints = (k) => Array.isArray(p[k]) ? p[k].map((e) => toInt(e)).filter((e) => e > 0) : [];

  switch (method) {
    case 'handshake':
      return {
        protocol: 1,
        plugin: { id: 'bilibili', name: '哔哩哔哩', version: PLUGIN_VERSION },
        capabilities: CAPABILITIES,
      };
    case 'shutdown':
      return { ok: true };

    // ---------------- 搜索 ----------------
    case 'search.tracks': {
      const limit = Math.max(1, Math.min(SEARCH_PAGE_MAX, i('limit', 30) || 30));
      const offset = Math.max(0, i('offset'));
      const r = await searchTracksPage(s('q'), offset, limit);
      const items = r.items.map((e) => dtoTrackFromSearch(e));
      // 全站搜索的全局条数包含非音乐视频，不能当过滤后的总数；total 留 0 让宿主按实际列表计数。
      return { items: items, total: 0, hasMore: r.hasMore && items.length > 0 };
    }
    case 'search.artists': {
      const limit = Math.max(1, Math.min(SEARCH_PAGE_MAX, i('limit', 30) || 30));
      const offset = Math.max(0, i('offset'));
      const pn = Math.floor(offset / limit) + 1;
      const sr = await searchUploaders(s('q'), pn, limit);
      const items = sr.items.slice(0, limit).map((raw) => {
        const m = asMap(raw);
        return {
          id: toInt(m.mid),
          name: toStr(m.uname, '未知UP主'),
          avatarUrl: fixUrl(m.upic),
          briefDesc: toStr(m.usign),
          albumCount: 0,
          mvCount: 0,
        };
      }).filter((e) => e.id > 0);
      return pageResult(items, sr.total, offset, limit, pn < sr.pages && items.length > 0);
    }
    case 'search.users': {
      const limit = Math.max(1, Math.min(SEARCH_PAGE_MAX, i('limit', 30) || 30));
      const offset = Math.max(0, i('offset'));
      const pn = Math.floor(offset / limit) + 1;
      const sr = await searchUploaders(s('q'), pn, limit);
      const seen = new Set();
      const items = [];
      for (const raw of sr.items) {
        const m = asMap(raw);
        const mid = toInt(m.mid);
        if (mid <= 0 || seen.has(mid)) continue;
        seen.add(mid);
        const user = {
          userId: mid,
          nickname: toStr(m.uname, '未知UP主'),
          avatarUrl: fixUrl(m.upic),
          signature: toStr(m.usign),
        };
        const fans = optionalInt(m, ['fans']);
        if (fans !== null) user.followeds = fans;
        items.push(user);
        if (items.length >= limit) break;
      }
      return pageResult(items, sr.total, offset, limit, pn < sr.pages && items.length > 0);
    }
    case 'search.playlists':
      throw new Error('哔哩哔哩不支持歌单搜索');
    case 'search.podcastShows':
      throw new Error('哔哩哔哩不支持播客搜索');

    // ---------------- 曲目 ----------------
    case 'track.detail': {
      const out = [];
      let attempted = 0;
      let lastErr = null;
      for (const id of ints('ids')) {
        attempted++;
        try {
          const d = await ensureView(id);
          out.push(dtoTrackFromView(d));
        } catch (e) {
          lastErr = e;
          hostLog('track.detail 失败 ' + id + '：' + (e && e.message ? e.message : e));
        }
      }
      if (!out.length && attempted > 0 && lastErr) {
        throw new Error('获取歌曲详情失败：' + msgOf(lastErr));
      }
      return out;
    }
    case 'stream.resolve': {
      const br = Math.max(1, i('br', 320000));
      const requestedCid = i('cid');
      const ids = ints('ids');
      const out = {};
      let lastErr = null;
      for (const id of ids) {
        try {
          out[String(id)] = await resolveStream(id, br, requestedCid);
        } catch (e) {
          hostLog('stream.resolve 失败 ' + id + '：' + msgOf(e));
          lastErr = e;
        }
      }
      // 全部失败（含宿主正常播放时的单曲请求）：把带可读文案的错误抛给宿主展示，
      // 不能吞掉后返回空 map——那样宿主只会显示笼统的「无版权或需要会员」并把歌跳过去。
      if (!Object.keys(out).length && lastErr) throw lastErr;
      return out;
    }
    case 'lyric.get': {
      const id = i('id');
      const binding = await resolveVideoBinding(id, i('cid'));
      const info = await fetchSubtitleInfo(binding.video);
      const lines = info.lrc ? info.lrc.split('\n').length : 0;
      hostLog('lyric.get ' + id + '：aid=' + binding.aid + ' bvid=' + binding.bvid
        + ' cid=' + binding.cid + ' 登录=' + (hasLoginCookie() ? '是' : '否')
        + '，歌词行=' + lines + (info.message ? '，message=' + info.message : ''));
      return { lrc: info.lrc, translated: '', romaji: '', message: info.message || '' };
    }
    case 'track.wiki': {
      const d = await ensureView(i('id'));
      return dtoVideoWiki(d);
    }
    case 'mv.detail':
      return await fetchMvDetail(i('id'));

    // ---------------- 发现 / 歌单 / 榜单 ----------------
    case 'recommend.daily':
      return await fetchMusicRecommend(20);
    case 'recommend.fm':
      throw new Error('哔哩哔哩没有私人FM');
    case 'recommend.playlists':
    case 'playlist.hot':
      // 即使已声明只读收藏夹，发现页仍不暴露推荐或热门歌单入口：返回空列表隐藏区块，不伪造歌单。
      hostLog(method + '：哔哩哔哩不支持歌单推荐，返回空列表隐藏入口');
      return [];
    case 'charts.list':
      return CHARTS.map((c) => ({
        playlist: {
          id: 30000 + toInt(c.rid),
          name: c.name,
          coverUrl: '',
          trackCount: 0,
          creatorName: '哔哩哔哩',
          subscribed: true,
          kind: 'systemDefault',
        },
        updateFrequency: '每日更新',
      }));
    case 'playlist.get': {
      const id = favoritePlaylistId(p);
      if (id >= 30000 && id < 40000) {
        const detail = await pseudoPlaylistDetail(id);
        return { info: dtoPseudoPlaylist(detail.playlist), tracks: detail.tracks };
      }
      const paging = favoritePagingParams(p, FAVORITE_DETAIL_MAX, 200);
      const r = await loadFavoriteSlice(id, paging.offset, paging.limit);
      hostLog('playlist.get 收藏夹：id=' + id + ' total=' + r.total
        + ' tracks=' + r.tracks.length + ' hasMore=' + (r.hasMore ? 'true' : 'false')
        + ' offset=' + paging.offset);
      const out = {
        info: r.info,
        tracks: r.tracks,
        total: r.total,
        hasMore: r.hasMore,
        offset: paging.offset,
        limit: paging.limit,
      };
      if (r.unavailable.length) out.unavailable = r.unavailable;
      if (r.message) out.message = r.message;
      return out;
    }
    case 'playlist.user': {
      const all = await fetchFavoriteFolders();
      const paging = favoritePagingParams(p, FAVORITE_LIST_DEFAULT_LIMIT, FAVORITE_LIST_MAX_LIMIT);
      return all.slice(paging.offset, paging.offset + paging.limit);
    }
    case 'playlist.likedIds':
      throw new Error('哔哩哔哩未声明 playlist.liked，不支持读取喜欢的歌曲 ID');
    case 'playlist.create':
      throw favoriteReadOnlyError('新建收藏夹或歌单');
    case 'playlist.subscribe':
      throw favoriteReadOnlyError('收藏或取消收藏歌单');
    case 'playlist.update':
      throw favoriteReadOnlyError('重命名或修改收藏夹');
    case 'playlist.delete':
      throw favoriteReadOnlyError('删除收藏夹');
    case 'playlist.reorder':
      throw favoriteReadOnlyError('排序或移动收藏夹曲目');
    case 'playlist.tracks': {
      if (p.ids !== undefined || p.add !== undefined || p.remove !== undefined
        || p.delete !== undefined || p.action !== undefined || p.op !== undefined) {
        throw favoriteReadOnlyError('添加、移除或排序收藏夹曲目');
      }
      const id = favoritePlaylistId(p);
      if (id >= 30000 && id < 40000) {
        const detail = await pseudoPlaylistDetail(id);
        const paging = favoritePagingParams(p, 30, 100);
        const slice = detail.tracks.slice(paging.offset, paging.offset + paging.limit);
        return {
          items: slice,
          total: detail.tracks.length,
          hasMore: paging.offset + slice.length < detail.tracks.length,
          offset: paging.offset,
          limit: paging.limit,
        };
      }
      const paging = favoritePagingParams(p, 30, 100);
      const r = await loadFavoriteSlice(id, paging.offset, paging.limit);
      const out = {
        items: r.tracks,
        total: r.total,
        hasMore: r.hasMore,
        offset: paging.offset,
        limit: paging.limit,
      };
      if (r.unavailable.length) out.unavailable = r.unavailable;
      if (r.message) out.message = r.message;
      return out;
    }
    case 'like.set':
      throw favoriteReadOnlyError('收藏或取消收藏歌曲');

    // ---------------- UP 主 ----------------
    case 'artist.detail': {
      const mid = i('id');
      const data = await fetchUserCard(mid);
      const card = asMap(data.card);
      const name = toStr(card.name, '未知UP主');
      artistNameCache[String(mid)] = name;
      const artist = {
        id: toInt(card.mid, mid),
        name: name,
        avatarUrl: fixUrl(card.face),
        briefDesc: toStr(card.sign),
        albumCount: 0,
        // B站没有专辑模型，mvCount 映射为该 UP 主真实投稿视频数。
        mvCount: Math.max(0, toInt(data.archive_count, 0)),
      };
      let hotSongs = [];
      try {
        // 热门视频按 B 站空间接口播放量倒序取前 20 条；拿不到时宁可空列表也不塞入其他 UP 主视频。
        const r = await searchArtistVideos(mid, 0, 20, 'click');
        hotSongs = r.items.slice(0, 20);
      } catch (e) {
        hostLog('UP 主热门视频失败：' + msgOf(e));
      }
      return { artist: artist, hotSongs: hotSongs };
    }
    case 'artist.songs': {
      const limit = Math.max(1, Math.min(100, i('limit', 50) || 50));
      const offset = Math.max(0, i('offset'));
      const r = await searchArtistVideos(i('id'), offset, limit, 'pubdate');
      return pageResult(r.items, r.total, offset, limit, r.hasMore);
    }

    // ---------------- 账号（扫码 / 短信 / 密码 / Cookie / 退出） ----------------
    case 'auth.state':
      return { hasSession: hasLoginCookie(), loggedIn: hasLoginCookie() };
    case 'auth.account':
      return await fetchAccount();
    case 'auth.cookie.help':
      return cookieLoginHelp();
    case 'auth.cookie.export':
      return exportLoginCookie();
    case 'auth.qr.create':
      return await createQrLogin();
    case 'auth.qr.poll':
      return await pollQrLogin(s('key'));
    case 'auth.login.cookie': {
      const account = await loginWithCookie(s('raw'));
      return { ok: true, account: account };
    }
    case 'auth.sms.send': {
      return await sendSmsCaptcha(s('phone') || s('tel'));
    }
    case 'auth.login.sms': {
      const account = await loginWithSms(s('phone') || s('tel'), s('captcha') || s('code'), s('captcha_key') || s('captchaKey'));
      return { ok: true, account: account };
    }
    case 'auth.login.phone': {
      const account = await loginWithPassword(s('phone') || s('username') || s('account'), s('password'));
      return { ok: true, account: account };
    }
    case 'auth.logout':
      return await logoutAccount();
    case 'user.detail': {
      const uid = i('uid');
      const data = await fetchUserCard(uid);
      const card = asMap(data.card);
      const results = await Promise.all([
        fetchRelationStat(uid).catch((e) => {
          hostLog('用户关系统计：加载失败，回退卡片数据：' + msgOf(e));
          return null;
        }),
        fetchUserNavNum(uid).catch((e) => {
          hostLog('用户投稿统计：加载失败，不返回 eventCount：' + msgOf(e));
          return null;
        }),
        fetchRecentMusicSongs().catch((e) => {
          hostLog('最近在听：加载失败，返回空列表：' + msgOf(e));
          return [];
        }),
        fetchSelfAccountProfile(uid),
      ]);
      const stat = results[0];
      const nav = results[1];
      const recentSongs = results[2];
      const selfProfile = results[3];
      const follows = stat && stat.following !== null ? stat.following : toInt(card.attention);
      const followeds = stat && stat.follower !== null
        ? stat.follower : toInt(card.fans, toInt(data.follower));
      const eventCount = nav ? optionalInt(nav, ['opus', 'upos', 'dynamic']) : null;
      const detail = {
        userId: toInt(card.mid, uid),
        nickname: toStr(card.name),
        avatarUrl: fixUrl(card.face),
        signature: toStr(card.sign),
        follows: follows,
        followeds: followeds,
        recentSongs: recentSongs,
      };
      // 生日只接受真实完整日期：本人优先 /x/member/web/account，其他账号看卡片 birthday；
      // 拿不到（隐私或字段为空）就不写 birthdayMs，B站不提供原生地区码/listenSongs 也不伪造 0。
      const birthdayText = selfProfile
        ? toStr(selfProfile.birthday, toStr(card.birthday))
        : toStr(card.birthday);
      const birthdayMs = parseBirthdayMs(birthdayText);
      if (birthdayMs > 0) detail.birthdayMs = birthdayMs;
      // 只有从 /x/space/navnum 拿到真实动态数时才写 eventCount，不用 0 伪装未知值。
      if (eventCount !== null) detail.eventCount = eventCount;
      return detail;
    }
    case 'user.level': {
      if (!hasLoginCookie()) {
        throw new Error('查看账号等级需要先登录哔哩哔哩账号');
      }
      let nav;
      try {
        nav = await getJson('/x/web-interface/nav');
      } catch (e) {
        throw new Error('获取账号等级失败：' + msgOf(e));
      }
      const code = toInt(nav.code, -1);
      if (code === -101) throw new Error('登录已失效，请重新登录哔哩哔哩账号');
      if (code !== 0) throw new Error('获取账号等级失败：' + apiMessage(nav));
      const navData = asMap(nav.data);
      if (navData.isLogin !== true) throw new Error('登录已失效，请重新登录哔哩哔哩账号');
      const info = asMap(navData.level_info);
      const level = optionalInt(info, ['current_level']);
      if (level === null || level < 0) throw new Error('获取账号等级失败：缺少等级信息');
      const curExp = toInt(info.current_exp);
      const minExp = toInt(info.current_min);
      const nextExp = toInt(info.next_exp);
      let progress = 0;
      if (nextExp > minExp) {
        progress = Math.max(0, Math.min(1, (curExp - minExp) / (nextExp - minExp)));
      }
      // B站没有听歌量/听歌升级所需次数接口，不返回伪造的 listenSongs / nextPlayCount；
      // 等级与经验进度来自 /x/web-interface/nav 的真实 level_info。
      return { level: level, progress: Number(progress.toFixed(4)) };
    }
    case 'user.follows':
      return await fetchRelationList('followings', i('uid'), i('limit', 30), i('offset'));
    case 'user.followers':
      return await fetchRelationList('followers', i('uid'), i('limit', 30), i('offset'));
    case 'user.events':
      return await fetchUserEvents(i('uid'), i('limit', 30), i('offset'));
    case 'user.subscribedArtists':
      throw new Error('哔哩哔哩没有关注歌手订阅数据，暂不支持');
    case 'user.subscribedAlbums':
      throw new Error('哔哩哔哩没有专辑订阅数据，暂不支持');

    // ---------------- 评论 ----------------
    case 'comments.get': {
      const r = await fetchComments(i('id'), i('limit', 20), i('offset'));
      return r;
    }
    case 'comments.add':
    case 'comments.delete':
      throw new Error('哔哩哔哩评论为只读：不支持发表或删除评论');

    // ---------------- 播客 / 专辑（B站无对应模型，明确报不支持） ----------------
    case 'recommendPodcasts':
    case 'podcast.recommend':
    case 'podcast.episodes':
    case 'podcast.subscribed':
    case 'podcast.recentVoices':
      throw new Error('哔哩哔哩不支持播客功能');
    case 'album.detail':
      throw new Error('哔哩哔哩不支持专辑详情');
    case 'fm.trash':
      throw new Error('哔哩哔哩没有私人FM');
  }
  const err = new Error('method not found: ' + method);
  err.code = -32601;
  throw err;
}

loadState();

module.exports = { dispatch };