# 哔哩哔哩插件 · music-plugin-bilibili

**「音乐」播放器的哔哩哔哩（B 站）在线源插件仓库**：与主程序仓库 [`ciaotanjiajun/music`](https://github.com/ciaotanjiajun/music) 完全分离，只维护哔哩哔哩（`bilibili`）这一个在线源，源码位于 `plugins/bilibili/plugin.js`。单文件 JavaScript，同一份脚本在 Windows 与 Android 宿主（QuickJS 运行时）上运行。

其他在线源不在本仓库——每个在线源独立一个插件仓库，互不牵连。

> [!IMPORTANT]
> ### 免责与分发来源声明
>
> 1. **零中转服务器**：本仓库只分发 JavaScript 插件脚本，**不设立、不运营、不持有任何用于存储、托管或分发视频、音频流、字幕、封面或元数据的服务器**。
> 2. **数据源直连**：插件在运行时由用户本机**直接向哔哩哔哩公开接口请求**曲目信息、封面、字幕与音频流；匿名访问所需的 `buvid` 等 Cookie 只保存在用户本机（宿主数据目录 `<数据根>/plugins/bilibili/state.json`）。
> 3. **原包与安全**：插件不对在线源返回的任何内容做二次打包、注入或篡改。
> 4. **版权与合规**：所有视频、音频、字幕、封面、商标的版权均归各自权利人所有。用户需自行判断使用场景的合法性，并遵守哔哩哔哩的服务条款与版权规范。本仓库与插件均与哔哩哔哩官方无任何隶属关系。

## 目录

- [哔哩哔哩插件 · music-plugin-bilibili](#哔哩哔哩插件--music-plugin-bilibili)
  - [目录](#目录)
  - [特性概览](#特性概览)
  - [支持的在线源](#支持的在线源)
  - [安装](#安装)
  - [插件协议](#插件协议)
  - [发布与 CI](#发布与-ci)
  - [已知限制](#已知限制)
  - [免责声明](#免责声明)

## 特性概览

- **免登录首版**：无需账号即可搜索、取流播放、浏览推荐、榜单、评论与百科；不宣称账号登录、收藏夹、歌单管理、发评论等能力。
- **在线搜索**：WBI 签名接口检索视频（作为曲目）与 UP 主（作为歌手），支持分页；搜索歌单 / 播客 / 用户结果为空，不伪造数据。
- **播放取流**：以 `bvid + cid` 请求 DASH 音轨，按音质优先级（`30280 / 30232 / 30216` 与码率）选流，失败回退 `durl`；自动附带 `User-Agent` 与 `Referer` 请求头。
- **风控处理**：首次调用 `finger/spi` 获取并持久化 `buvid3 / buvid4`，遇到 412 自动刷新 `buvid` 重试一次；WBI `img_key / sub_key` 从 `/x/web-interface/nav` 获取，按 mixin 表生成 32 位签名 key，缓存 8 小时。
- **发现 / 榜单**：热门（每日推荐与私人 FM 按分钟轮换热门页）、4 个伪榜单（音乐区排行 / 全站排行 / 入站必刷 / 每周必看）、9 个分类排行榜（音乐 / 全站 / 鬼畜 / 舞蹈 / 国创 / 游戏 / 知识 / 娱乐 / 影视）。
- **UP 主**：主页信息卡（`card`）；UP 主作品因 Space WBI 风控，走「UP 主名称搜索 + 尽量按 mid 过滤」只读兜底。
- **评论**：只读浏览热门 / 最新评论（WBI 主楼接口）；首版不支持发布或撤回评论，宿主内对应输入框呈只读态。
- **字幕歌词**：读取 `player/v2` 字幕列表，按 `zh-CN / zh-Hans / zh-Hant / ai-zh / zh / en / ai-en` 顺序挑选并转 LRC；匿名请求下 B 站不返回字幕列表，此时歌词为空，不编造假歌词。
- **歌曲百科**：从视频详情生成「视频信息 / UP 主 / 数据 / 简介」栏目。
- **纯 JavaScript**：脚本内置 UTF-8 / MD5 等工具，无任何宿主扩展依赖；联网统一走宿主提供的 `musicHost.request`。

## 支持的在线源

| 在线源 | 标识 | 搜索 / 详情 | 登录 | 歌单 | 推荐 / 榜单 | 歌词 | 评论 | 百科 |
|---|---|---|---|---|---|---|---|---|
| **哔哩哔哩** | `bilibili` | ✅ 视频 / UP 主 | ⛔ 首版未开放 | ⛔ 仅只读榜单 | ✅ 热门 / 分类榜 | ⚠️ 匿名通常为空 | 👁 只读浏览 | ✅ |

说明：

- 当前源码：[`plugins/bilibili/plugin.js`](plugins/bilibili/plugin.js)，`@capabilities`：`search, track, stream, lyric, recommend, artist, chart, user, wiki`。
- 插件分正式版 | 测试版双通道，随宿主「设置 → 更新渠道」切换；稳定版只接收正式版本，测试版可额外接收测试版更新。
- 音轨实际可用清晰度取决于视频本身与 B 站返回的 DASH 音轨；需要登录才可看的视频或字幕不会绕开限制。

## 安装

- 应用内「设置 → 插件管理」或插件页的「官方插件」卡片一键安装 / 更新：宿主会从本仓库最新 Release 下载 `bilibili.js` 并比较 `@version`。
- 手动安装地址：<https://github.com/ciaotanjiajun/music-plugin-bilibili/releases/latest/download/bilibili.js>
- 也可以在播放器插件页「＋」里「从地址导入」或「从文件导入」该 `.js`（Android 走 SAF）。
- 安装后落盘在宿主数据目录 `<数据根>/plugins/bilibili/`（`plugin.js` / `manifest.json` / `state.json`）；Windows 与 Android 完全同构。

## 插件协议

- 单文件 JavaScript，头部 JSDoc 声明 `@id` / `@name` / `@version` / `@description` / `@author` / `@capabilities` / `@updateUrl`；
- 导出 `module.exports = { dispatch(method, params) }`；
- 当前 `bilibili` 插件实现的方法：`handshake`、`search.tracks` / `search.artists`（`search.users` / `search.playlists` / `search.podcastShows` 返回空）、`track.detail`、`stream.resolve`、`lyric.get`、`track.wiki`、`recommend.daily` / `recommend.fm` / `recommend.playlists`、`playlist.hot` / `playlist.get`、`charts.list`、`artist.detail` / `artist.songs`、`comments.get`（`comments.add` / `comments.delete` 明确提示不支持）、`auth.state` / `auth.account`（未登录态）、`user.detail` / `user.level`、`shutdown` 等；
- 完整协议与宿主 API 见主程序仓库的 [`docs/PLUGIN_PROTOCOL.md`](https://github.com/ciaotanjiajun/music/blob/main/docs/PLUGIN_PROTOCOL.md)。
- 第三方可以按同一协议自写在线源插件，通过宿主插件页导入即可运行。

## 发布与 CI

推送 `main` 后由 GitHub Actions 自动发布，产物为 `bilibili.js`（内容与 `plugins/bilibili/plugin.js` 完全一致）。正式版发布为普通 Release，测试版发布为 Pre-release；宿主的「检查更新」与「一键更新」只接收正式版本。测试版仅供手动下载与测试，不进入正式版在线更新通道。

## 已知限制

- **字幕需登录**：B 站匿名 `player/v2` 返回 `need_login_subtitle` 且字幕列表为空，首版不提供歌词；播放器歌词页将显示无歌词，而非伪造内容。
- **账号能力未开放**：扫码登录 / Cookie / 手机登录、收藏夹、歌单管理、红心、发布评论与撤回评论均未在首版实现，宿主会按插件声明的能力隐藏对应入口或给出明确提示。
- **UP 主作品列表**：Space WBI 接口存在额外风控，当前通过搜索 UP 主名称并按 `mid` 过滤兜底，结果可能少于 UP 主主页实际投稿。
- **音质**：匿名环境下可取的音轨受 B 站限制；如需更高清晰度或完整内容，后续版本再评估账号登录支持。

## 免责声明

1. **用途限制**：本仓库及插件仅供技术研究学习及交流使用，严禁用于任何商业用途或非法牟利行为。
2. **商标与版权**：文中提及的 哔哩哔哩、B站 等商标及产品名称，其商标权与著作权均归其合法所有者所有。
3. **第三方实现**：本插件与哔哩哔哩官方无任何隶属关系；在线接口为个人学习实现，不保证可用性与持续兼容，使用风险由使用者自行承担。