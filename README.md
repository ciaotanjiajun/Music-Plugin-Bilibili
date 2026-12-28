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

- **免登录可用 + 可选登录**：无需账号即可搜索、取流播放、浏览榜单、评论与百科；登录开放「扫码 | 短信验证码 | 账号密码 | Cookie（SESSDATA）」四种方式，登录后可读到账号昵称、头像、会员态、最近在听、字幕歌词与只读收藏夹；收藏夹写操作、歌单管理、红心、发评论等能力不宣称。
- **只读收藏夹**：声明 `playlist`、`playlist.readOnly`、`playlist.sections`、`playlist.collected`，歌单页只展示「收藏的歌单」页签。`playlist.user` 要求登录，调用 `/x/v3/fav/folder/created/list-all` 读取当前账号真实收藏夹列表并把默认收藏夹置顶，按统一歌单契约返回 `id`、`name`、`coverUrl`、`trackCount`、`creatorName`、`subscribed`、`kind=collected`；未登录、Cookie 失效、接口失败或结构异常均抛可读错误，不返回空数组冒充成功。`playlist.get` 与 `playlist.tracks` 按收藏夹 id 调用 `/x/v3/fav/resource/list` 读取真实内容，保留 `media_count` 真实总数，支持 `offset / limit` 与 `pn / ps` 分页续拉；收藏夹内视频不按音乐分区过滤，统一映射为曲目并补齐 `aid`、`bvid`、`cid`，优先取 `ugc.first_cid`，通过绑定缓存直接进入 `stream.resolve` 与 `lyric.get` 播放歌词链路。失效、不可见或缺少映射的条目保留 `unavailable` 与 `unavailableReason` 可读说明，不伪造曲目；接口未返回封面时 `coverUrl` 留空，由宿主回退应用图标。
- **在线搜索**：搜索不再限制 `tids=3`，允许全站检索视频后统一用 `isMusicRelated` 过滤：音乐分区「`tid / tid_v2 / tname`」直接通过，非音乐分区则检查视频标签是否包含音乐关键词「音乐 | 歌曲 | 翻唱 | 纯音乐 | 演奏 | 乐器 | 说唱 | RAP | 摇滚 | 民谣 | 古风 | VOCALOID | BGM | OST | MV | LIVE | REMIX | DJ 等」；搜索接口返回 `tag` 时优先使用，缺失时按 `bvid` 补查标签接口并按 `aid` 内存缓存，保持接口原始顺序，并连续取原始搜索页按过滤结果切片以正确支持 `offset` 翻页；UP 主「作为歌手」与用户结果均调用真实 `bili_user` 搜索并分别映射 `SourceArtist` 与 `SourceUserInfo`，支持分页；歌单搜索与播客搜索明确报不支持，不再返回空占位数组。
- **最近在听**：`user.detail` 的 `recentSongs` 读取当前登录账号的 B 站观看历史「`/x/web-interface/history/cursor`，最多 2 页、最近 20 首」，按 `history.oid` 映射 `aid`，读取 `bvid / title / cover / duration / author_name / author_mid / view_at`，经 `isMusicRelated` 过滤掉非音乐视频，按 `aid` 去重并按最近观看顺序返回；标签通过 `/x/tag/archive/tags?bvid=` 获取并按 `aid` 缓存；未登录、接口失败或没有音乐历史时返回空列表并记录日志，不影响账号资料加载。
- **账号信息与等级**：`user.level` 调用 `/x/web-interface/nav` 读取真实 `level_info` 并计算经验进度；未登录、登录失效或接口失败均抛明确错误，不再吞错返回假 `Lv.0`；B 站没有听歌量与升级所需听歌数接口，因此不返回伪造的 `listenSongs / nextPlayCount` 字段。`user.detail` 对当前登录本人通过 `/x/member/web/account` 读取完整生日，其他账号仅在 `card.birthday` 为完整 `YYYY-MM-DD` 时解析，否则省略 `birthdayMs`；B 站没有原生地区码与听歌量字段，同样不写假 0，由宿主按缺省值展示。
- **关注 | 粉丝 | 动态**：`user.follows` 调用真实关注列表接口 `/x/relation/followings`，按 `uid / limit / offset` 换算 `pn / ps` 与 `order=desc`「单次最多 50 条，宿主请求 100 条时自动跨页」，映射 `SourceUserInfo` 的 `userId / nickname / avatarUrl / signature`；`user.followers` 调用 `/x/relation/followers`，同样映射并处理分页；两个方法与 `/x/relation/stat` 的 `following / follower` 核对并记录日志，未登录、隐私限制或接口失败都抛明确错误，不用空数组占位。`user.events` 调用 `/x/polymer/web-dynamic/v1/feed/space` 读取真实用户动态，映射 `SourceEvent` 的 `id / type / text / timeMs / imageUrls`，按数字 `offset` 分页并缓存游标；`user.detail` 的 `follows / followeds` 取自 `/x/relation/stat`，`eventCount` 取自 `/x/space/navnum` 的真实动态数「`opus`」，拿不到时省略该字段而不硬编码 0；`user.subscribedArtists / user.subscribedAlbums` 因 B 站没有订阅歌手或专辑数据，明确抛不支持错误。
- **播放取流**：先走无签名 `bvid + cid` 请求 `/x/player/playurl`「不依赖 WBI 签名，避开 -352 风控」取 DASH 音轨，按音质优先级「`30280 / 30232 / 30216` 与码率」选流，并按域名优先级在 `baseUrl / backupUrl` 里挑候选地址「`bilivideo / hdslb` 优先、Akamai 镜像靠后」；没有 DASH 音轨时回退 `durl` 与 `platform=html5` 整段 mp4，无签名接口失败再回退 WBI playurl；详情统一走无签名 `view`，失败才回退 WBI。自动附带 `User-Agent` 与 `Referer` 请求头。取流失败时把可读文案抛给宿主展示——「该视频不可见（可能已失效、审核中或仅 UP 主可见）」「该视频为充电专属视频，需给 UP 主充电后才能观看」「该视频为付费内容，暂不支持播放」「该视频受地区限制，无法播放」「该视频没有可用的音频流 | 可能受版权限制、需要大会员或充电专属」，单曲失败不再静默返回空。
- **风控处理**：首次调用 `finger/spi` 获取并持久化 `buvid3 / buvid4 / b_nut`，并用生成的指纹载荷调用一次 `ExClimbWuzhi` 激活 `buvid`；遇到 HTTP 412 或 code `-412 / -352` 自动刷新 `buvid` 与 WBI 密钥后重试一次；WBI `img_key / sub_key` 从 `/x/web-interface/nav` 获取，按 mixin 表生成 32 位签名 key，缓存 8 小时。
- **账号登录**：声明 `auth / auth.qr / auth.sms / auth.password / auth.cookie` 能力——网页扫码登录「`qrcode/generate` + `qrcode/poll`」并回写 `SESSDATA / bili_jct` 等 Cookie 到本机 `state.json`；短信验证码登录「`sms/send` + `login/sms`」由插件保存 `captcha_key`；账号密码登录「`web/key` 取 RSA 公钥，`web/login` 提交 `hash + 密码` 的 RSA 加密值」；Cookie 登录直接粘贴含 `SESSDATA` 的 Cookie 串「或只填 `SESSDATA`」，先经 `nav` 校验有效再落盘。遇到极验人机验证、风控或额外验证时返回可读提示并引导改用扫码或 Cookie。`auth.cookie.help` 返回 `mode: single`、`fields: ['SESSDATA']`、中英文并列的开发者工具获取步骤与 `SESSDATA` 示例 placeholder；`auth.cookie.export` 已登录返回 `{ cookie }` 完整 Cookie 字符串、未登录报「当前未登录，无法导出 Cookie」；退出登录调用 `login/exit/v2` 并清空插件内登录 Cookie，只保留 `buvid` 设备指纹；所有日志均不打印完整 Cookie。
- **发现 | 榜单**：当前发现页先下线每日推荐，不声明 `recommend.daily` 与 `fm`，避免发现页显示每日推荐和私人 FM；`recommend.fm` 仍明确不支持；保留 `recommend` 发现页入口与 `chart` 音乐榜。`recommend.daily` 方法保留音乐内容过滤实现「`newlist?rid=3` 为主、旧版音乐分区榜与 `dailyCache` 补足，条目统一用 `isMusicRelated` 检查分区或标签」，待后续改名「音乐区最新」后再声明能力；榜单只保留音乐榜，不伪造热门歌单或私人 FM，不混入全站 | 鬼畜 | 舞蹈 | 游戏等非音乐榜单，排序与音乐榜以 B 站接口返回为准。
- **音乐榜详情**：`playlist.get` 的 `trackCount` 返回实际曲目数「`tracks.length`」，不再写死 0；`charts.list` 与伪歌单详情的 `coverUrl` 统一返回空字符串「不再下发自制的 `rank_cover.jpg`，仓库内封面资产已移除」，由软件侧按「空封面」统一回退显示软件应用图标；WBI 音乐榜接口失败时回退旧版分区榜「`ranking/region`」兜底，不整页报错。
- **MV 视频播放**：声明 `mv` 能力，每条曲目 `mvId = aid`「B 站每条曲目本身就是视频」；`mv.detail` 按 `id = aid` 取无签名 `view` 详情与单文件 mp4 播放地址「`/x/player/playurl` 带 `platform=html5 + high_quality=1 + qn=80` 取 `durl` 整段 mp4，非分离 DASH 音轨；无签名失败再回退 WBI `playurl`」，返回 `{ id, name, artistName, artistId, coverUrl, durationMs, playCount, publishTime, url, urls, headers }`，其中 `url` 为可直接播放的 mp4 直链、`urls` 为质量标签与 `backup` 候选地址、`headers` 为 `User-Agent` 与视频页 `Referer`；充电专属、付费、地区限制、不可见或取不到 `durl` 时抛出明确错误。
- **UP 主**：主页信息卡「`card`」；`artist.detail` 热门视频优先走 WBI 空间投稿接口 `/x/space/wbi/arc/search?order=click`，`artist.songs` 走同接口 `order=pubdate`，按真实 `page.count` 返回总数并按 `offset / limit` 精确切片，条目统一归属当前 UP 主 `mid`；空间接口触发风控时回退「UP 主名称搜索 + 严格按 `mid` 过滤」，不塞入其他 UP 主视频，也不把部分匹配数或全局搜索条数冒充投稿总数。
- **评论**：只读浏览热门与最新评论「WBI 主楼接口」，按 `offset` 与 `cursor.pagination_reply.next_offset` 游标续页，加载更多不重复第一页；首版不支持发布或撤回评论，宿主内对应输入框呈只读态。
- **字幕歌词**：按 PiliPlus 方式只用 WBI 签名的 `/x/player/wbi/v2`「自动附带登录 Cookie，含 `SESSDATA`」，参数同时绑定当前视频 `bvid + aid + cid`，`cid` 与 `stream.resolve` 当前播放使用同一套解析「支持显式 `cid` 并建立 `aid + cid` 稳定映射」；每次 `lyric.get` 只读取本次响应的 `data.subtitle.subtitles` 并下载本次选中字幕项的 `subtitle_url`，不跨歌曲或分 P 缓存字幕列表。字幕选择按 `lan` 包含 `zh` 优先、人工字幕优先于 AI 字幕「`type === 1` 识别为 AI 字幕」，并转 LRC；每次请求在插件日志记录接口、`aid / bvid / cid`、HTTP status、code、字幕条数、选中字幕的 `id / lan / type` 与 `subtitle_url` 域名路径「不打印 Cookie」，未登录且无字幕时 `message` 返回「登录后可获取视频字幕歌词」，已登录但视频无字幕时返回「该视频没有字幕，暂无歌词」，不编造假歌词。
- **歌曲百科**：从视频详情生成「视频信息 | UP 主 | 数据 | 简介」栏目。
- **纯 JavaScript**：脚本内置 UTF-8 | MD5 等工具，无任何宿主扩展依赖；联网统一走宿主提供的 `musicHost.request`。

## 支持的在线源

| 在线源 | 标识 | 搜索 \| 详情 | 登录 | 歌单 | 推荐 \| 榜单 | 歌词 | MV | 评论 | 百科 |
|---|---|---|---|---|---|---|---|---|
| **哔哩哔哩** | `bilibili` | ✅ 全站音乐相关视频 \| UP 主 | ✅ 扫码 \| 短信 \| 密码 \| Cookie | 👁 只读收藏夹 \| 音乐榜 | ✅ 音乐榜 \| 发现页保留入口 | ✅ 登录后 CC / AI 字幕 | ✅ 单文件 mp4 | 👁 只读浏览 | ✅ |

说明：

- 当前源码：[`plugins/bilibili/plugin.js`](plugins/bilibili/plugin.js)，`@capabilities`：`search, track, stream, mv, lyric, recommend, recommend.public, artist, chart, playlist, playlist.readOnly, playlist.sections, playlist.collected, user, user.follows, user.followers, user.events, wiki, auth, auth.qr, auth.sms, auth.password, auth.cookie`；不声明 `recommend.daily` 与 `fm`，发现页暂不展示每日推荐与私人 FM；不声明 `playlist.created` 与 `playlist.liked`，歌单页只通过 `playlist.collected` 展示只读收藏夹；`playlist.hot` 与 `recommend.playlists` 继续返回空列表隐藏入口；账号页关注、粉丝列表与用户动态使用真实接口，动态总数来自 B 站投稿统计。
- 插件版本仅由 tag 与 GitHub Pre-release 标记区分：未标记 Pre-release 的 Release 可通过 GitHub Latest 地址安装与更新；标记 Pre-release 的 Release 需按对应 tag 手动下载导入。
- 音轨实际可用清晰度取决于视频本身与 B 站返回的 DASH 音轨；需要登录才可看的视频或字幕不会绕开限制。

## 安装

- 应用内「设置 → 插件管理」或插件页的「官方插件」卡片一键安装 | 更新：宿主会从本仓库最新 Release 下载 `bilibili.js` 并比较 `@version`。
- 手动安装地址：<https://github.com/ciaotanjiajun/Music-Plugin-Bilibili/releases/latest/download/bilibili.js>
- 也可以在播放器插件页「＋」里「从地址导入」或「从文件导入」该 `.js`「Android 走 SAF」。
- 安装后落盘在宿主数据目录 `<数据根>/plugins/bilibili/`「`plugin.js` | `manifest.json` | `state.json`」；Windows 与 Android 完全同构。

## 插件协议

- 单文件 JavaScript，头部 JSDoc 声明 `@id` | `@name` | `@version` | `@description` | `@author` | `@capabilities` | `@updateUrl`；
- 导出 `module.exports = { dispatch(method, params) }`；
- 当前 `bilibili` 插件实现的方法：`handshake`、`search.tracks` | `search.artists` | `search.users`「真实分页」，`search.playlists` | `search.podcastShows`「明确不支持」、`track.detail`、`stream.resolve`、`mv.detail`、`lyric.get`、`track.wiki`、`recommend.daily`「方法保留但不声明能力」 | `recommend.fm`「明确不支持」 | `recommend.playlists` | `playlist.hot`「返回空列表用于隐藏入口」、`playlist.user`「登录后读取真实收藏夹列表」 | `playlist.get`「榜单或收藏夹详情，收藏夹支持分页」 | `playlist.tracks`「无写参数时按收藏夹 id 分页读取曲目；带 `ids / add / remove / action / op` 等写参数时返回只读错误」、`playlist.likedIds`「明确不支持」、`playlist.create` | `playlist.subscribe` | `playlist.update` | `playlist.delete` | `playlist.reorder` | `like.set`「只读错误」、`charts.list`、`artist.detail` | `artist.songs`、`comments.get`「游标分页；`comments.add` | `comments.delete` 只读错误」、`auth.state` | `auth.account` | `auth.cookie.help` | `auth.cookie.export` | `auth.qr.create` | `auth.qr.poll` | `auth.sms.send` | `auth.login.sms` | `auth.login.phone` | `auth.login.cookie` | `auth.logout`、`user.detail` | `user.level`、`user.follows` | `user.followers` | `user.events`、`user.subscribedArtists` | `user.subscribedAlbums`「明确不支持」、播客相关方法 | `album.detail` | `fm.trash`「明确不支持」、`shutdown` 等；
- **歌单协议｜只读收藏夹**：`playlist` 与 `playlist.readOnly` 同时声明后宿主按只读音源隐藏新建、编辑、删除、收藏、增删歌曲、排序与喜欢入口；`playlist.sections` 配合单个 `playlist.collected` 只生成「收藏的歌单」页签。收藏夹歌单 DTO 字段为 `id`、`name`、`coverUrl`、`trackCount`、`creatorName`、`subscribed`、`kind=collected`；`playlist.get` 返回 `{ info, tracks, total, hasMore, offset, limit }`，`playlist.tracks` 的只读模式返回 `{ items, total, hasMore, offset, limit }`，总数取自 B 站 `info.media_count`，分页支持 `offset / limit` 与 `pn / ps`；`playlist.user` 返回数组并按宿主 `limit / offset` 本地切片，默认收藏夹置顶。`playlist.likedIds`、`playlist.create`、`playlist.subscribe`、`playlist.update`、`playlist.delete`、`playlist.reorder`、`like.set` 与带写参数的 `playlist.tracks` 均抛明确错误。
- 完整协议与宿主 API 见主程序仓库的 [`docs/PLUGIN_PROTOCOL.md`](https://github.com/ciaotanjiajun/Music/blob/main/docs/PLUGIN_PROTOCOL.md)。
- 第三方可以按同一协议自写在线源插件，通过宿主插件页导入即可运行。

## 发布与 CI

推送 `main` 后由 GitHub Actions 自动发布，产物为 `bilibili.js`「内容与 `plugins/bilibili/plugin.js` 完全一致」。发布类型仅按版本号与 GitHub Pre-release 标记区分：不带 `.N` 的版本发布为普通 Release，带 `.N` 的版本发布为 Pre-release。宿主「检查更新」与「一键更新」读取 GitHub Latest Release，因此只接收未标记 Pre-release 的 Release；标记 Pre-release 的 Release 仅用于手动下载与导入。

版本规则：不带 `.N` 的版本号使用实际发布当天日期 `YYYY.MM.DD`，一天最多一版；带 `.N` 的版本号使用当天日期加 `.N`「`YYYY.MM.DD.N`」，日期不随序号递增，`N` 当天递增且不复用。`2026.12.24` 已发布 `2026.12.24` 与 `2026.12.24.1` 至 `2026.12.24.5`；下一个不带 `.N` 的版本最早为 `2026.12.25`。

> 自 `2026.12.20.8` 起不再发布音乐榜封面资产：仓库内 `assets/rank_cover.jpg` 已移除，`charts.list` 与伪歌单详情的 `coverUrl` 返回空字符串，由软件侧统一回退显示软件应用图标。历史遗留的 `bilibili-cover` Pre-release 不再更新。

## 已知限制

- **字幕需登录**：B 站歌词来自视频 CC 或 AI 字幕，统一走 WBI 签名 `/x/player/wbi/v2` 并绑定当前视频 `bvid + aid + cid`；匿名状态下接口通常不下发字幕列表「`need_login_subtitle`」或列表为空，登录后（扫码 / 短信 / 密码 / Cookie）插件会带登录 Cookie 请求并优先选择 `lan` 含 `zh` 的人工字幕、其次 AI 字幕；确实没有字幕的视频 `lyric.get` 返回空 `lrc`，未登录时 `message` 为「登录后可获取视频字幕歌词」，已登录时为「该视频没有字幕，暂无歌词」，插件日志记录接口、status、绑定信息与选中字幕信息，不伪造内容，也不使用需宿主 gRPC 的额外兜底。
- **MV 清晰度与取流**：`mv.detail` 走 `platform=html5` 单文件 mp4 通道「保证不分轨、单条直链可播」，B 站该通道最高通常为 720P；需要大会员 / 付费 / 充电专属 / 地区限制的视频取不到 `durl`，会抛出明确错误文案；多段 `durl` 时只取第 1 段。播放器拉流需带 `mv.detail` 返回的 `headers`「`User-Agent` + 视频页 `Referer`」。
- **账号能力范围**：登录开放「扫码」「短信验证码」「账号密码」与「Cookie（`SESSDATA`）」；网页密码、短信接口可能要求极验人机验证或触发风控，插件会返回可读提示并引导改用扫码或 Cookie；登录后可只读浏览自己的 B 站收藏夹；歌单管理、红心、发布评论与撤回评论仍未实现，宿主会按插件声明的能力隐藏对应入口或给出明确提示。
- **只读收藏夹**：查看自己的收藏夹需要登录 B 站账号；`playlist.user` 读取账号创建的收藏夹并包含默认收藏夹，`playlist.get` 与 `playlist.tracks` 可按收藏夹 id 读取详情与分页曲目。未声明 `playlist.created` 与 `playlist.liked`，不展示创建歌单与喜欢的歌曲入口；新建、删除、改名、收藏歌单、增删视频、排序与喜欢操作均由插件返回明确的只读错误。收藏夹列表接口不返回文件夹封面时 `coverUrl` 为空，由宿主回退应用图标；音乐区与非音乐区视频均按收藏原样保留，不按音乐分区过滤；条目删除、不可见或缺少 `bvid / cid` 时在 `unavailable` 或曲目的 `unavailableReason` 中保留可读说明，不伪造曲目或返回假成功。`playlist.get` 默认最多拉取前 500 条曲目，超过时可通过 `playlist.tracks` 使用 `offset / limit` 或 `pn / ps` 续拉，`total` 始终保留 B 站接口的真实总数。
- **关注 | 粉丝 | 动态**：查看关注与粉丝列表需要登录 B 站账号，接口受对方隐私设置限制或风控时插件会抛明确错误，不返回空数组；B 站关注接口单页最多 50 条，粉丝接口对非本人可能只返回前 1000 名，插件按 `limit / offset` 换算跨页并记录与 `relation/stat` 的核对日志；用户动态来自公开动态流「每页约 12 条，单次最多抓取 3 页避免风控」，动态总数取 `/x/space/navnum` 的 `opus` 字段，拿不到时 `user.detail` 省略 `eventCount` 而不是硬编码 0；B 站没有订阅歌手与订阅专辑模型，`user.subscribedArtists / user.subscribedAlbums` 明确返回不支持错误。
- **账号信息字段边界**：`user.level` 已区分未登录、登录失效、接口失败并抛明确错误，不再吞错返回 `Lv.0`；但宿主账号页初始加载仍会把接口异常回退为默认对象，刷新时才会提示错误。B 站没有听歌量、升级所需听歌数与原生地区码字段，`user.level` 只返回真实等级与经验进度，`user.detail` 对无法确认的生日/地区/听歌量字段不写假 0，由宿主按缺省值显示「-」或 0。
- **发现页每日推荐暂下线**：当前不声明 `recommend.daily` 与 `fm`，避免发现页展示每日推荐与私人 FM；`recommend.daily` 音乐区过滤方法保留待后续做好过滤并改名「音乐区最新」后再声明能力，`recommend.fm` 保持明确不支持；`charts.list` / `playlist.get` 的音乐榜接口保持不变；`recommend.playlists` 与 `playlist.hot` 返回空列表用于隐藏发现页歌单区块，不伪造歌单。
- **UP 主作品列表**：优先走 WBI 空间投稿接口并返回真实投稿总数与分页；该接口偶发 `-352` 风控，失败时回退搜索按 `mid` 严格过滤，可能少于 UP 主主页实际投稿，此时不冒充总数，也不返回其他 UP 主视频。
- **音质**：匿名与登录状态下可取的音轨取决于视频本身与 B 站返回的 DASH 音轨；需要登录才可看的视频或字幕不会绕开限制。

## 免责声明

1. **用途限制**：本仓库及插件仅供技术研究学习及交流使用，严禁用于任何商业用途或非法牟利行为。
2. **商标与版权**：文中提及的 哔哩哔哩、B站 等商标及产品名称，其商标权与著作权均归其合法所有者所有。
3. **第三方实现**：本插件与哔哩哔哩官方无任何隶属关系；在线接口为个人学习实现，不保证可用性与持续兼容，使用风险由使用者自行承担。