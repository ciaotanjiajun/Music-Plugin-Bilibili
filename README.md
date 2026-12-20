# 哔哩哔哩插件 | Music-Plugin-Bilibili

**「音乐」播放器的哔哩哔哩「B 站」在线源插件仓库**：与主程序仓库 [`ciaotanjiajun/Music`](https://github.com/ciaotanjiajun/Music) 完全分离，只维护哔哩哔哩「`bilibili`」这一个在线源，源码位于 `plugins/bilibili/plugin.js`。单文件 JavaScript，同一份脚本在 Windows 与 Android 宿主「QuickJS 运行时」上运行。

其他在线源不在本仓库 | 每个在线源独立一个插件仓库，互不牵连。

> [!IMPORTANT]
> ### 免责与分发来源声明
>
> 1. **零中转服务器**：本仓库只分发 JavaScript 插件脚本，**不设立、不运营、不持有任何用于存储、托管或分发视频、音频流、字幕、封面或元数据的服务器**。
> 2. **数据源直连**：插件在运行时由用户本机**直接向哔哩哔哩公开接口请求**曲目信息、封面、字幕与音频流；匿名访问所需的 `buvid` 与登录后的账号 Cookie「`SESSDATA` 等」只保存在用户本机「宿主数据目录 `<数据根>/plugins/bilibili/state.json`」。
> 3. **原包与安全**：插件不对在线源返回的任何内容做二次打包、注入或篡改。
> 4. **版权与合规**：所有视频、音频、字幕、封面、商标的版权均归各自权利人所有。用户需自行判断使用场景的合法性，并遵守哔哩哔哩的服务条款与版权规范。本仓库与插件均与哔哩哔哩官方无任何隶属关系。

## 目录

- [哔哩哔哩插件 | Music-Plugin-Bilibili](#哔哩哔哩插件--music-plugin-bilibili)
  - [目录](#目录)
  - [特性概览](#特性概览)
  - [支持的在线源](#支持的在线源)
  - [安装](#安装)
  - [插件协议](#插件协议)
  - [发布与 CI](#发布与-ci)
  - [已知限制](#已知限制)
  - [免责声明](#免责声明)

## 特性概览

- **免登录可用 + 可选登录**：无需账号即可搜索、取流播放、浏览推荐、榜单、评论与百科；登录开放「扫码 | Cookie（`SESSDATA`）」两种方式，登录后可读到账号昵称 / 头像 / 会员态与字幕歌词；收藏夹、歌单管理、红心、发评论等能力仍不宣称。
- **在线搜索**：WBI 签名接口仅在音乐主分区「`tids=3`」检索视频作为曲目，不返回全站非音乐视频；UP 主「作为歌手」独立检索，支持分页；搜索歌单 | 播客 | 用户结果为空，不伪造数据。
- **播放取流**：先走无签名 `bvid + cid` 请求 `/x/player/playurl`「不依赖 WBI 签名，避开 -352 风控」取 DASH 音轨，按音质优先级「`30280 / 30232 / 30216` 与码率」选流，并按域名优先级在 `baseUrl / backupUrl` 里挑候选地址「`bilivideo / hdslb` 优先、Akamai 镜像靠后」；没有 DASH 音轨时回退 `durl` 与 `platform=html5` 整段 mp4，无签名接口失败再回退 WBI playurl；详情统一走无签名 `view`，失败才回退 WBI。自动附带 `User-Agent` 与 `Referer` 请求头。取流失败时把可读文案抛给宿主展示——「该视频不可见（可能已失效、审核中或仅 UP 主可见）」「该视频为充电专属视频，需给 UP 主充电后才能观看」「该视频为付费内容，暂不支持播放」「该视频受地区限制，无法播放」「该视频没有可用的音频流 | 可能受版权限制、需要大会员或充电专属」，单曲失败不再静默返回空。
- **风控处理**：首次调用 `finger/spi` 获取并持久化 `buvid3 / buvid4 / b_nut`，并用生成的指纹载荷调用一次 `ExClimbWuzhi` 激活 `buvid`；遇到 HTTP 412 或 code `-412 / -352` 自动刷新 `buvid` 与 WBI 密钥后重试一次；WBI `img_key / sub_key` 从 `/x/web-interface/nav` 获取，按 mixin 表生成 32 位签名 key，缓存 8 小时。
- **账号登录**：声明 `auth / auth.qr / auth.cookie` 能力——网页扫码登录「`qrcode/generate` + `qrcode/poll`」并回写 `SESSDATA / bili_jct` 等 Cookie 到本机 `state.json`；Cookie 登录直接粘贴含 `SESSDATA` 的 Cookie 串「或只填 `SESSDATA`」，先经 `nav` 校验有效再落盘；退出登录调用 `login/exit/v2` 并清掉登录 Cookie，只保留 `buvid` 设备指纹。手机号 / 短信验证码登录明确不支持。
- **发现 | 榜单**：每日推荐只返回音乐区视频，并压进发现页 15 秒超时红线——并行只发 2 个无签名、无 WBI 的轻请求：「音乐区最新投稿 `newlist?rid=3&ps=50&pn=1`」为主「按条目 `tid / tid_v2` 属音乐分区或 `tname` 含「音乐」逐条过滤，非音乐分区直接丢弃」，「旧版音乐分区榜 `ranking/region?rid=3&day=3`」并行兜底；主来源够 20 条按日轮换直接返回、不等慢请求，不足或部分失败时按「newlist → 旧版分区榜 → 上次成功缓存 `dailyCache`」去重合并补足，不走 WBI、不做风控刷新重试，风控 / 部分失败也能在超时前返回可用结果，全空才报错；声明 `recommend.public`，未登录也可加载；榜单只保留音乐榜，不伪造热门歌单或私人 FM，不混入全站 | 鬼畜 | 舞蹈 | 游戏等非音乐榜单。
- **音乐榜详情**：`playlist.get` 的 `trackCount` 返回实际曲目数「`tracks.length`」，不再写死 0；封面换成仓库自绘 1024×1024 扁平图标 `assets/rank_cover.jpg`「B 站粉 `#FB7299` 单一纯色底 + 白色双八分音符，无渐变、无立体阴影；固定 tag `bilibili-cover` 的 Pre-release 资产」，替代原先 72×72 的 `icon_rank.png`；WBI 音乐榜接口失败时回退旧版分区榜「`ranking/region`」兜底，不整页报错。
- **UP 主**：主页信息卡「`card`」；UP 主作品因 Space WBI 风控，走「UP 主名称搜索 + 尽量按 mid 过滤」只读兜底。
- **评论**：只读浏览热门 | 最新评论「WBI 主楼接口」；首版不支持发布或撤回评论，宿主内对应输入框呈只读态。
- **字幕歌词**：读取 `player/v2` 字幕列表，语言码统一按小写比对，按 `zh-CN → zh-Hans → ai-zh → zh-Hant → zh-TW → zh-HK → zh → en-US → ai-en → en` 顺序挑选「人工 CC 与 AI 自动字幕都支持」并转 LRC；匿名请求下 B 站不下发字幕列表「`need_login_subtitle`」，此时返回空并在 `message` 与插件日志里写明原因「该视频没有字幕 | 未登录时 B 站也不下发字幕列表，登录后可获取 CC / AI 字幕」或「该视频的字幕需要登录后查看 | 请先登录哔哩哔哩账号」，登录后且视频上传了字幕时可正常取到，不编造假歌词。
- **歌曲百科**：从视频详情生成「视频信息 | UP 主 | 数据 | 简介」栏目。
- **纯 JavaScript**：脚本内置 UTF-8 | MD5 等工具，无任何宿主扩展依赖；联网统一走宿主提供的 `musicHost.request`。

## 支持的在线源

| 在线源 | 标识 | 搜索 \| 详情 | 登录 | 歌单 | 推荐 \| 榜单 | 歌词 | 评论 | 百科 |
|---|---|---|---|---|---|---|---|---|
| **哔哩哔哩** | `bilibili` | ✅ 音乐区视频 \| UP 主 | ✅ 扫码 \| Cookie | ⛔ 仅只读榜单 | ✅ 每日推荐 \| 音乐榜 | ⚠️ 匿名通常为空 | 👁 只读浏览 | ✅ |

说明：

- 当前源码：[`plugins/bilibili/plugin.js`](plugins/bilibili/plugin.js)，`@capabilities`：`search, track, stream, lyric, recommend, recommend.public, artist, chart, user, wiki, auth, auth.qr, auth.cookie`。
- 插件分正式版 | 测试版双通道，随宿主「设置 → 更新渠道」切换；稳定版只接收正式版本，测试版可额外接收测试版更新。
- 音轨实际可用清晰度取决于视频本身与 B 站返回的 DASH 音轨；需要登录才可看的视频或字幕不会绕开限制。

## 安装

- 应用内「设置 → 插件管理」或插件页的「官方插件」卡片一键安装 | 更新：宿主会从本仓库最新 Release 下载 `bilibili.js` 并比较 `@version`。
- 手动安装地址：<https://github.com/ciaotanjiajun/Music-Plugin-Bilibili/releases/latest/download/bilibili.js>
- 也可以在播放器插件页「＋」里「从地址导入」或「从文件导入」该 `.js`「Android 走 SAF」。
- 安装后落盘在宿主数据目录 `<数据根>/plugins/bilibili/`「`plugin.js` | `manifest.json` | `state.json`」；Windows 与 Android 完全同构。

## 插件协议

- 单文件 JavaScript，头部 JSDoc 声明 `@id` | `@name` | `@version` | `@description` | `@author` | `@capabilities` | `@updateUrl`；
- 导出 `module.exports = { dispatch(method, params) }`；
- 当前 `bilibili` 插件实现的方法：`handshake`、`search.tracks` | `search.artists`「`search.users` | `search.playlists` | `search.podcastShows` 返回空」、`track.detail`、`stream.resolve`、`lyric.get`、`track.wiki`、`recommend.daily` | `recommend.fm` | `recommend.playlists`、`playlist.hot` | `playlist.get`、`charts.list`、`artist.detail` | `artist.songs`、`comments.get`「`comments.add` | `comments.delete` 明确提示不支持」、`auth.state` | `auth.account` | `auth.qr.create` | `auth.qr.poll` | `auth.login.cookie` | `auth.logout`「`auth.login.phone` | `auth.login.sms` | `auth.sms.send` 明确提示改用扫码或 Cookie」、`user.detail` | `user.level`、`shutdown` 等；
- 完整协议与宿主 API 见主程序仓库的 [`docs/PLUGIN_PROTOCOL.md`](https://github.com/ciaotanjiajun/Music/blob/main/docs/PLUGIN_PROTOCOL.md)。
- 第三方可以按同一协议自写在线源插件，通过宿主插件页导入即可运行。

## 发布与 CI

推送 `main` 后由 GitHub Actions 自动发布，产物为 `bilibili.js`「内容与 `plugins/bilibili/plugin.js` 完全一致」。正式版发布为普通 Release，测试版发布为 Pre-release；宿主的「检查更新」与「一键更新」只接收正式版本。测试版仅供手动下载与测试，不进入正式版在线更新通道。

每次发布还会把 `assets/rank_cover.jpg` 上传到固定 tag `bilibili-cover` 的 Pre-release「音乐榜封面静态资源」，供插件 `RANK_ICON` 引用；它是 Pre-release 不影响 `latest`，tag 也不是 `bilibili-v<版本>` 形状，宿主插件更新会直接跳过它。

## 已知限制

- **字幕需登录**：B 站匿名 `player/v2` 不下发字幕列表「`need_login_subtitle`」且字幕列表为空，匿名只能看到「暂无歌词」；登录后（扫码 / Cookie）会按语言优先级挑选 CC / AI 字幕并转 LRC；视频本身没有字幕时歌词返回空，`lyric.get` 的 `message` 字段与插件日志会明确写出「该视频没有字幕」，不伪造内容。
- **账号能力范围**：登录开放「扫码」与「Cookie（`SESSDATA`）」，手机号 / 短信验证码登录不支持；收藏夹、歌单管理、红心、发布评论与撤回评论仍未实现，宿主会按插件声明的能力隐藏对应入口或给出明确提示。
- **每日推荐只含音乐区**：`recommend.daily` 按条目分区字段过滤——`tid / tid_v2` 属音乐分区「主分区 3 / 1003 及全部子分区」，或 `tname` 含「音乐」才纳入；每日推荐不再使用首页综合推荐流「`wbi/index/top/feed/rcmd`」与 WBI 音乐榜「`ranking/v2`」，全部走无签名、无 WBI 的轻接口并行两次请求内返回「不走 `ensureRequest` 的风控刷新重试」，不足时用旧版音乐分区榜与上次成功缓存「`state.json` 的 `dailyCache`」补足，不返回空列表；`charts.list` / `playlist.get` 的音乐榜接口不变。
- **UP 主作品列表**：Space WBI 接口存在额外风控，当前通过搜索 UP 主名称并按 `mid` 过滤兜底，结果可能少于 UP 主主页实际投稿。
- **音质**：匿名与登录状态下可取的音轨取决于视频本身与 B 站返回的 DASH 音轨；需要登录才可看的视频或字幕不会绕开限制。

## 免责声明

1. **用途限制**：本仓库及插件仅供技术研究学习及交流使用，严禁用于任何商业用途或非法牟利行为。
2. **商标与版权**：文中提及的 哔哩哔哩、B站 等商标及产品名称，其商标权与著作权均归其合法所有者所有。
3. **第三方实现**：本插件与哔哩哔哩官方无任何隶属关系；在线接口为个人学习实现，不保证可用性与持续兼容，使用风险由使用者自行承担。