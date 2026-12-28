'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

const PLUGIN_PATH = path.resolve(__dirname, '..', 'plugins', 'bilibili', 'plugin.js');

function jsonResponse(payload, opts) {
  const o = opts || {};
  return {
    status: o.status || 200,
    headers: o.headers || {},
    body: JSON.stringify(payload),
  };
}

function createPlugin(handler, initialState) {
  const logs = [];
  const calls = [];
  let store = Object.assign({}, initialState || {});
  const host = {
    state: store,
    saveState(next) {
      store = Object.assign({}, next);
      host.state = store;
    },
    log(msg) {
      logs.push(String(msg));
    },
    async request(opts) {
      calls.push(opts);
      const url = new URL(opts.url);
      const res = await handler({
        url: url,
        opts: opts,
        cookie: (opts.headers && (opts.headers.Cookie || opts.headers.cookie)) || '',
      });
      if (res === undefined) throw new Error('unmocked request: ' + opts.url);
      return res;
    },
  };
  global.musicHost = host;
  delete require.cache[require.resolve(PLUGIN_PATH)];
  const plugin = require(PLUGIN_PATH);
  return {
    plugin: plugin,
    logs: logs,
    calls: calls,
    getState: () => store,
  };
}

const WBI_IMG = 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png';
const WBI_SUB = 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png';

function viewPayload() {
  return {
    aid: 1001,
    bvid: 'BV1xx411c7mD',
    cid: 2002,
    title: '测试音乐视频',
    duration: 200,
    owner: { mid: 9, name: '音乐UP', face: 'https://i0.hdslb.com/face.jpg' },
    tname: '音乐',
    tid: 3,
    pic: 'https://i0.hdslb.com/cover.jpg',
    stat: { view: 123 },
    pubdate: 1700000000,
    pages: [{ cid: 2002, duration: 200 }],
  };
}

function favoriteInfoPayload(mediaCount) {
  return {
    id: 4898674543,
    fid: 48986745,
    mid: 10001,
    attr: 0,
    title: '默认收藏夹',
    cover: 'http://i1.hdslb.com/fav.jpg',
    upper: { mid: 10001, name: '测试用户', face: 'https://i1.hdslb.com/up.jpg' },
    intro: '',
    media_count: mediaCount,
    state: 0,
    fav_state: 0,
  };
}

function favoriteMediaPayload(overrides) {
  return Object.assign({
    id: 1001,
    type: 2,
    title: '测试收藏视频',
    cover: '//i1.hdslb.com/cover.jpg',
    duration: 200,
    upper: { mid: 9, name: '音乐UP', face: '//i1.hdslb.com/face.jpg' },
    tid: 3,
    tname: '音乐',
    bvid: 'BV1fav1001',
    ugc: { first_cid: 2002 },
  }, overrides || {});
}

function baseHandler(extra) {
  const routes = extra || {};
  return async ({ url, opts, cookie }) => {
    const p = url.pathname;
    if (routes[p]) return await routes[p]({ url: url, opts: opts, cookie: cookie });
    if (p === '/x/frontend/finger/spi') {
      return jsonResponse({ code: 0, data: { b_3: 'B3TEST', b_4: 'B4TEST' } });
    }
    if (p === '/x/internal/gaia-gateway/ExClimbWuzhi') {
      return jsonResponse({ code: 0 });
    }
    if (p === '/x/web-interface/nav') {
      const m = /(?:^|;\s*)SESSDATA=([^;]+)/.exec(cookie);
      const sess = m ? m[1] : '';
      const wbi = { wbi_img: { img_url: WBI_IMG, sub_url: WBI_SUB } };
      if (sess && sess !== 'bad-sess' && sess !== 'expired-sess') {
        return jsonResponse({
          code: 0,
          data: Object.assign({
            isLogin: true,
            mid: 10001,
            uname: '测试用户',
            face: 'https://i0.hdslb.com/face.jpg',
            vipStatus: 0,
          }, wbi),
        });
      }
      return jsonResponse({ code: -101, message: '账号未登录', data: Object.assign({ isLogin: false }, wbi) });
    }
    if (p === '/x/web-interface/view') {
      return jsonResponse({ code: 0, data: viewPayload() });
    }
    if (p === '/login/exit/v2') {
      return jsonResponse({ code: 0, data: {} });
    }
    return undefined;
  };
}

function cookieSet(list) {
  return { 'set-cookie': list.join(', ') };
}

function loggedInState() {
  return {
    cookies: { SESSDATA: 'good-sess', buvid3: 'B3TEST', b_nut: '1' },
    buvidActivated: true,
  };
}

test('handshake 声明登录能力与只读收藏夹，不声明每日推荐与 FM', async () => {
  const ctx = createPlugin(baseHandler());
  const hs = await ctx.plugin.dispatch('handshake', {});
  assert.equal(hs.plugin.version, '2026.12.28.1');
  assert.equal(hs.protocol, 1);
  assert.ok(hs.capabilities.includes('auth.qr'));
  assert.ok(hs.capabilities.includes('auth.sms'));
  assert.ok(hs.capabilities.includes('auth.password'));
  assert.ok(hs.capabilities.includes('auth.cookie'));
  assert.ok(!hs.capabilities.includes('recommend.daily'));
  assert.ok(!hs.capabilities.includes('fm'));
  assert.ok(hs.capabilities.includes('recommend'));
  assert.ok(hs.capabilities.includes('chart'));
  assert.ok(hs.capabilities.includes('playlist'));
  assert.ok(hs.capabilities.includes('playlist.readOnly'));
  assert.ok(hs.capabilities.includes('playlist.sections'));
  assert.ok(hs.capabilities.includes('playlist.collected'));
  assert.ok(!hs.capabilities.includes('playlist.created'));
  assert.ok(!hs.capabilities.includes('playlist.liked'));
  assert.ok(hs.capabilities.includes('user.follows'));
  assert.ok(hs.capabilities.includes('user.followers'));
  assert.ok(hs.capabilities.includes('user.events'));
  await assert.rejects(
    () => ctx.plugin.dispatch('recommend.fm', {}),
    /哔哩哔哩没有私人FM/,
  );
});

test('auth.cookie.help 返回 single 结构、中英文步骤与 SESSDATA 占位示例', async () => {
  const ctx = createPlugin(baseHandler());
  const help = await ctx.plugin.dispatch('auth.cookie.help', {});
  assert.deepEqual(help, {
    mode: 'single',
    fields: ['SESSDATA'],
    summary: 'Cookie 登录只需要 SESSDATA | 也可以粘贴整串 Cookie',
    steps: ['登录哔哩哔哩后打开「开发者工具 / DevTools」→「网络 / Network」→ 刷新并选中任意请求 →「标头 / Headers」→「请求标头 / Request Headers」→ 复制「Cookie / Copy Cookie」整串；也可以只填 SESSDATA 的值'],
    placeholder: '例如 SESSDATA=xxxxxx | 也可以粘贴整串 Cookie',
  });
  assert.equal(help.mode, 'single');
  assert.deepEqual(help.fields, ['SESSDATA']);
  assert.match(help.summary, /SESSDATA/);
  assert.match(help.summary, /整串 Cookie/);
  for (const label of ['开发者工具 / DevTools', '网络 / Network', '标头 / Headers', '请求标头 / Request Headers', 'Cookie / Copy Cookie']) {
    assert.ok(help.steps.join('\n').includes(label), '缺少步骤标签：' + label);
  }
  assert.match(help.placeholder, /SESSDATA/);
  for (const other of ['MUSIC_U', 'qm_keyst', 'uin=', 'KuGoo', '__Secure-3PAPISID']) {
    assert.ok(!help.placeholder.includes(other), 'placeholder 不应包含其他音源字段：' + other);
  }
});

test('auth.cookie.export 未登录报明确错误，登录后可导出全部 Cookie 且不落日志', async () => {
  const ctx = createPlugin(baseHandler());
  await assert.rejects(
    () => ctx.plugin.dispatch('auth.cookie.export', {}),
    (err) => err && err.message === '当前未登录，无法导出 Cookie',
  );
  const rawCookie = 'SESSDATA=cookie-sess; bili_jct=cookie-csrf; DedeUserID=123456; DedeUserID__ckMd5=ckmd5-val; refresh_token=refresh-val';
  const login = await ctx.plugin.dispatch('auth.login.cookie', { raw: rawCookie });
  assert.equal(login.ok, true);
  assert.equal(ctx.getState().cookies.SESSDATA, 'cookie-sess');
  const exported = (await ctx.plugin.dispatch('auth.cookie.export', {})).cookie;
  for (const part of [
    'SESSDATA=cookie-sess',
    'bili_jct=cookie-csrf',
    'DedeUserID=123456',
    'DedeUserID__ckMd5=ckmd5-val',
    'refresh_token=refresh-val',
  ]) {
    assert.ok(exported.split('; ').includes(part), '导出 Cookie 缺少：' + part);
  }
  const secrets = ['cookie-sess', 'cookie-csrf', 'ckmd5-val', 'refresh-val'];
  assert.ok(ctx.logs.every((line) => secrets.every((s) => !line.includes(s))), '日志不得包含完整 Cookie');

  await ctx.plugin.dispatch('auth.logout', {});
  assert.equal(ctx.getState().cookies.SESSDATA, undefined);
  assert.equal(ctx.getState().cookies.bili_jct, undefined);
  await assert.rejects(
    () => ctx.plugin.dispatch('auth.cookie.export', {}),
    /当前未登录，无法导出 Cookie/,
  );
  assert.ok(ctx.logs.every((line) => secrets.every((s) => !line.includes(s))), '日志不得包含完整 Cookie');

  const singleCtx = createPlugin(baseHandler());
  const singleLogin = await singleCtx.plugin.dispatch('auth.login.cookie', { raw: 'single-sess' });
  assert.equal(singleLogin.ok, true);
  assert.equal(singleCtx.getState().cookies.SESSDATA, 'single-sess');
  const singleExport = (await singleCtx.plugin.dispatch('auth.cookie.export', {})).cookie;
  assert.ok(singleExport.split('; ').includes('SESSDATA=single-sess'));
  assert.ok(singleCtx.logs.every((line) => !line.includes('single-sess')));
});

test('auth.login.phone：RSA 加密密码、保存 Cookie 并返回账号', async () => {
  const pair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 1024,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  let decrypted = '';
  let loginBody = null;
  const handler = baseHandler({
    '/x/passport-login/web/key': async () => jsonResponse({
      code: 0,
      data: { hash: 'salt-hash', key: pair.publicKey },
    }),
    '/x/passport-login/web/login': async ({ opts }) => {
      loginBody = new URLSearchParams(opts.body);
      decrypted = crypto.privateDecrypt(
        { key: pair.privateKey, padding: crypto.constants.RSA_PKCS1_PADDING },
        Buffer.from(loginBody.get('password'), 'base64'),
      ).toString('utf8');
      return jsonResponse(
        { code: 0, data: { status: 0, message: '', url: '' } },
        { headers: cookieSet([
          'SESSDATA=pass%2Csess; Path=/; HttpOnly',
          'bili_jct=pass-csrf; Path=/',
        ]) },
      );
    },
  });
  const ctx = createPlugin(handler);
  const res = await ctx.plugin.dispatch('auth.login.phone', {
    phone: '13800138000',
    password: 'pass123',
  });
  assert.equal(res.ok, true);
  assert.equal(res.account.userId, 10001);
  assert.equal(decrypted, 'salt-hashpass123');
  assert.equal(loginBody.get('username'), '13800138000');
  assert.equal(loginBody.get('source'), 'main_web');
  assert.equal(ctx.getState().cookies.SESSDATA, 'pass%2Csess');
  assert.equal(ctx.getState().cookies.bili_jct, 'pass-csrf');
  const state = await ctx.plugin.dispatch('auth.state', {});
  assert.equal(state.hasSession, true);
  const exported = (await ctx.plugin.dispatch('auth.cookie.export', {})).cookie;
  assert.match(exported, /SESSDATA=pass%2Csess/);
  assert.ok(ctx.logs.every((line) => !line.includes('pass%2Csess') && !line.includes('pass-csrf') && !line.includes('pass123')));
});

test('auth.sms.send + auth.login.sms：发送验证码、携带 captcha_key 登录并持久化 Cookie', async () => {
  let sendBody = null;
  let smsLoginBody = null;
  const handler = baseHandler({
    '/x/passport-login/web/sms/send': async ({ opts }) => {
      sendBody = new URLSearchParams(opts.body);
      return jsonResponse({ code: 0, data: { captcha_key: 'sms-key-9' } });
    },
    '/x/passport-login/web/login/sms': async ({ opts }) => {
      smsLoginBody = new URLSearchParams(opts.body);
      return jsonResponse(
        { code: 0, data: { status: 0, message: '', url: '' } },
        { headers: cookieSet(['SESSDATA=sms-sess; Path=/; HttpOnly']) },
      );
    },
  });
  const ctx = createPlugin(handler);
  const sent = await ctx.plugin.dispatch('auth.sms.send', { phone: '13800138000' });
  assert.equal(sent.ok, true);
  assert.equal(sendBody.get('tel'), '13800138000');
  assert.equal(sendBody.get('cid'), '1');
  assert.equal(sendBody.get('source'), 'main_web');
  assert.equal(ctx.getState().smsCaptcha.key, 'sms-key-9');

  const login = await ctx.plugin.dispatch('auth.login.sms', {
    phone: '13800138000',
    captcha: '123456',
  });
  assert.equal(login.ok, true);
  assert.equal(login.account.userId, 10001);
  assert.equal(smsLoginBody.get('tel'), '13800138000');
  assert.equal(smsLoginBody.get('code'), '123456');
  assert.equal(smsLoginBody.get('captcha_key'), 'sms-key-9');
  assert.equal(ctx.getState().cookies.SESSDATA, 'sms-sess');
  assert.equal(ctx.getState().smsCaptcha, undefined);
  const exported = (await ctx.plugin.dispatch('auth.cookie.export', {})).cookie;
  assert.match(exported, /SESSDATA=sms-sess/);
  assert.ok(ctx.logs.every((line) => !line.includes('sms-sess')));
});

test('扫码登录：从 data.url query 兜底保存 Cookie 并持久化', async () => {
  const handler = baseHandler({
    '/x/passport-login/web/qrcode/generate': async () => jsonResponse({
      code: 0,
      data: { url: 'https://www.bilibili.com/h5/login', qrcode_key: 'qr-key' },
    }),
    '/x/passport-login/web/qrcode/poll': async () => jsonResponse({
      code: 0,
      data: {
        code: 0,
        message: '',
        url: 'https://passport.biligame.com/x/passport-login/web/crossDomain?DedeUserID=888&bili_jct=qr-csrf&SESSDATA=qr%2Csess',
      },
    }),
  });
  const ctx = createPlugin(handler);
  const created = await ctx.plugin.dispatch('auth.qr.create', {});
  assert.equal(created.key, 'qr-key');
  const poll = await ctx.plugin.dispatch('auth.qr.poll', { key: created.key });
  assert.equal(poll.status, 'authorized');
  assert.equal(poll.account.userId, 10001);
  assert.equal(ctx.getState().cookies.SESSDATA, 'qr%2Csess');
  const exported = (await ctx.plugin.dispatch('auth.cookie.export', {})).cookie;
  assert.match(exported, /SESSDATA=qr%2Csess/);
  assert.ok(ctx.logs.every((line) => !line.includes('qr%2Csess')));
});

test('登录风控 / 极验失败文案可读并引导扫码或 Cookie', async () => {
  const pair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 1024,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const geetestCtx = createPlugin(baseHandler({
    '/x/passport-login/web/key': async () => jsonResponse({
      code: 0,
      data: { hash: 'salt-hash', key: pair.publicKey },
    }),
    '/x/passport-login/web/login': async () => jsonResponse({ code: -105, message: '验证码错误' }),
  }));
  await assert.rejects(
    () => geetestCtx.plugin.dispatch('auth.login.phone', { phone: '13800138000', password: 'x' }),
    (err) => err.message.includes('极验') && err.message.includes('扫码或 Cookie') && !err.message.includes('暂不支持'),
  );

  const smsRiskCtx = createPlugin(baseHandler({
    '/x/passport-login/web/sms/send': async () => jsonResponse({ code: -412, message: '请求被拦截' }),
  }));
  await assert.rejects(
    () => smsRiskCtx.plugin.dispatch('auth.sms.send', { phone: '13800138000' }),
    (err) => err.message.includes('风控') && err.message.includes('扫码或 Cookie'),
  );

  const smsExpiredCtx = createPlugin(baseHandler({
    '/x/passport-login/web/login/sms': async () => jsonResponse({ code: 86205, message: '验证码失效，请重新获取' }),
  }));
  await assert.rejects(
    () => smsExpiredCtx.plugin.dispatch('auth.login.sms', { phone: '13800138000', captcha: '000000' }),
    /短信验证码已过期/,
  );
});

test('lyric.get：只走 WBI /x/player/wbi/v2，参数绑定 bvid+aid+cid，未登录返回明确空态', async () => {
  let lyricUrl = null;
  const ctx = createPlugin(baseHandler({
    '/x/player/wbi/v2': async ({ url }) => {
      lyricUrl = url;
      return jsonResponse({
        code: 0,
        data: { need_login_subtitle: true, subtitle: { subtitles: [] } },
      });
    },
  }));
  const res = await ctx.plugin.dispatch('lyric.get', { id: 1001 });
  assert.equal(res.lrc, '');
  assert.equal(res.message, '登录后可获取视频字幕歌词');
  assert.ok(lyricUrl);
  assert.equal(lyricUrl.searchParams.get('bvid'), 'BV1xx411c7mD');
  assert.equal(lyricUrl.searchParams.get('aid'), '1001');
  assert.equal(lyricUrl.searchParams.get('cid'), '2002');
  assert.ok(lyricUrl.searchParams.get('w_rid'));
  assert.ok(lyricUrl.searchParams.get('wts'));
  assert.equal(ctx.calls.some((c) => new URL(c.url).pathname === '/x/player/v2'), false);
  const text = ctx.logs.join('\n');
  assert.match(text, /\/x\/player\/wbi\/v2/);
  assert.match(text, /aid=1001 bvid=BV1xx411c7mD cid=2002/);
  assert.match(text, /status=200/);
  assert.match(text, /字幕=0 条/);
});

test('lyric.get：已登录无字幕提示，中文字幕优先且人工字幕优先于 AI 字幕', async () => {
  const state = { cookies: { SESSDATA: 'lyric-sess', buvid3: 'B3TEST', b_nut: '1' } };
  const emptyCtx = createPlugin(baseHandler({
    '/x/player/wbi/v2': async () => jsonResponse({
      code: 0,
      data: { subtitle: { subtitles: [] } },
    }),
  }), state);
  const empty = await emptyCtx.plugin.dispatch('lyric.get', { id: 1001 });
  assert.equal(empty.lrc, '');
  assert.equal(empty.message, '该视频没有字幕，暂无歌词');
  assert.ok(emptyCtx.logs.every((line) => !line.includes('lyric-sess')));

  const subCtx = createPlugin(baseHandler({
    '/x/player/wbi/v2': async () => jsonResponse({
      code: 0,
      data: {
        subtitle: {
          subtitles: [
            { id: 201, lan: 'ai-zh', lan_doc: '中文（AI生成）', type: 1, subtitle_url: '//sub.example/ai-zh.json' },
            { id: 202, lan: 'en-US', type: 0, subtitle_url: '//sub.example/en.json' },
            { id: 203, lan: 'zh-CN', lan_doc: '中文', type: 0, subtitle_url: '//sub.example/human-zh.json' },
          ],
        },
      },
    }),
    '/human-zh.json': async () => jsonResponse({
      body: [{ from: 1.5, to: 3, content: '人工中文歌词' }],
    }),
  }), state);
  const got = await subCtx.plugin.dispatch('lyric.get', { id: 1001 });
  assert.equal(got.message, '');
  assert.equal(got.lrc, '[00:01.50]人工中文歌词');
  const text = subCtx.logs.join('\n');
  assert.match(text, /\/x\/player\/wbi\/v2/);
  assert.match(text, /aid=1001 bvid=BV1xx411c7mD cid=2002/);
  assert.match(text, /id=203 lan=zh-CN type=0/);
  assert.match(text, /sub\.example\/human-zh\.json/);
  assert.ok(subCtx.calls.some((c) => new URL(c.url).pathname === '/human-zh.json'));
  assert.ok(subCtx.calls.every((c) => !new URL(c.url).pathname.includes('ai-zh')));
  assert.ok(subCtx.logs.every((line) => !line.includes('lyric-sess')));

  // type === 1 识别为 AI 字幕；没有人工中文时仍优先 lan 含 zh 的 AI 中文字幕。
  const aiCtx = createPlugin(baseHandler({
    '/x/player/wbi/v2': async () => jsonResponse({
      code: 0,
      data: {
        subtitle: {
          subtitles: [
            { id: 301, lan: 'en-US', type: 0, subtitle_url: '//sub.example/human-en.json' },
            { id: 302, lan: 'zh-CN', type: 1, subtitle_url: '//sub.example/ai-zh-type1.json' },
          ],
        },
      },
    }),
    '/ai-zh-type1.json': async () => jsonResponse({
      body: [{ from: 2, to: 4, content: 'AI中文歌词' }],
    }),
  }), state);
  const aiGot = await aiCtx.plugin.dispatch('lyric.get', { id: 1001 });
  assert.equal(aiGot.lrc, '[00:02.00]AI中文歌词');
  const aiLogs = aiCtx.logs.join('\n');
  assert.match(aiLogs, /id=302 lan=zh-CN type=1/);
  assert.match(aiLogs, /sub\.example\/ai-zh-type1\.json/);
});

test('lyric.get：切换不同 aid 不沿用上一条字幕', async () => {
  const handler = baseHandler({
    '/x/web-interface/view': async ({ url }) => {
      const aid = Number(url.searchParams.get('aid'));
      return jsonResponse({
        code: 0,
        data: Object.assign(viewPayload(), {
          aid: aid,
          bvid: 'BV' + aid,
          cid: 2000 + aid,
          title: '视频' + aid,
        }),
      });
    },
    '/x/player/wbi/v2': async ({ url }) => {
      const aid = Number(url.searchParams.get('aid'));
      const cid = Number(url.searchParams.get('cid'));
      return jsonResponse({
        code: 0,
        data: {
          subtitle: {
            subtitles: [{
              id: aid,
              lan: 'zh-CN',
              type: 0,
              subtitle_url: '//sub.example/a' + aid + '-c' + cid + '.json',
            }],
          },
        },
      });
    },
    '/a1001-c3001.json': async () => jsonResponse({ body: [{ from: 1.5, to: 3, content: '第一首歌词' }] }),
    '/a1002-c3002.json': async () => jsonResponse({ body: [{ from: 2, to: 4, content: '第二首歌词' }] }),
  });
  const ctx = createPlugin(handler);
  const first = await ctx.plugin.dispatch('lyric.get', { id: 1001 });
  const second = await ctx.plugin.dispatch('lyric.get', { id: 1002 });
  assert.equal(first.lrc, '[00:01.50]第一首歌词');
  assert.equal(second.lrc, '[00:02.00]第二首歌词');
  assert.match(ctx.logs.join('\n'), /a1002-c3002\.json/);
});

test('lyric.get 与 stream.resolve：同一 aid 不同 cid 不串字幕，播放与歌词绑定同一 cid', async () => {
  const playUrls = [];
  const ctx = createPlugin(baseHandler({
    '/x/web-interface/view': async () => jsonResponse({
      code: 0,
      data: Object.assign(viewPayload(), {
        pages: [{ cid: 2002, duration: 200 }, { cid: 3003, duration: 180 }],
      }),
    }),
    '/x/player/wbi/v2': async ({ url }) => {
      const cid = Number(url.searchParams.get('cid'));
      return jsonResponse({
        code: 0,
        data: {
          subtitle: {
            subtitles: [{
              id: cid,
              lan: 'zh-CN',
              type: 0,
              subtitle_url: '//sub.example/cid-' + cid + '.json',
            }],
          },
        },
      });
    },
    '/cid-2002.json': async () => jsonResponse({ body: [{ from: 1, to: 2, content: '歌词2002' }] }),
    '/cid-3003.json': async () => jsonResponse({ body: [{ from: 3, to: 4, content: '歌词3003' }] }),
    '/x/player/playurl': async ({ url }) => {
      playUrls.push(url);
      return jsonResponse({
        code: 0,
        data: {
          dash: {
            audio: [{
              id: 30280,
              bandwidth: 192000,
              baseUrl: 'https://upos-sz-mirrorcos.bilivideo.com/audio.m4s',
            }],
          },
        },
      });
    },
  }));
  const p1 = await ctx.plugin.dispatch('lyric.get', { id: 1001, cid: 2002 });
  const p2 = await ctx.plugin.dispatch('lyric.get', { id: 1001, cid: 3003 });
  assert.equal(p1.lrc, '[00:01.00]歌词2002');
  assert.equal(p2.lrc, '[00:03.00]歌词3003');
  const stream = await ctx.plugin.dispatch('stream.resolve', { ids: [1001], br: 320000, cid: 3003 });
  assert.ok(stream['1001'].url.includes('bilivideo.com'));
  assert.ok(playUrls.length > 0);
  assert.equal(playUrls[0].searchParams.get('cid'), '3003');
  assert.equal(playUrls[0].searchParams.get('bvid'), 'BV1xx411c7mD');
  const p3 = await ctx.plugin.dispatch('lyric.get', { id: 1001, cid: 3003 });
  assert.equal(p3.lrc, '[00:03.00]歌词3003');
});

test('search.tracks：放开全站搜索，保留音乐分区与标签命中视频并过滤无关标签', async () => {
  let searchUrl = null;
  const tagCalls = [];
  const tagsByBvid = {
    BV3004: ['纯音乐'],
    BV3005: ['游戏', '科技'],
  };
  const route = baseHandler({
    '/x/web-interface/wbi/search/type': async ({ url }) => {
      searchUrl = url;
      return jsonResponse({
        code: 0,
        data: {
          numResults: 6,
          numPages: 1,
          result: [
            { aid: 3001, bvid: 'BV3001', title: '音乐分区视频', tid: 3, tname: '音乐', duration: 120, pic: '//cover1', author: 'UP1' },
            { aid: 3002, bvid: 'BV3002', title: '标签翻唱', tid: 21, tname: '日常', tag: '音乐,翻唱', duration: 121, pic: '//cover2', author: 'UP2' },
            { aid: 3003, bvid: 'BV3003', title: '科普视频', tid: 21, tname: '知识', tag: '科普,科技', duration: 122, pic: '//cover3', author: 'UP3' },
            { aid: 3004, bvid: 'BV3004', title: '补查纯音乐', tid: 21, tname: '日常', duration: 123, pic: '//cover4', author: 'UP4' },
            { aid: 3005, bvid: 'BV3005', title: '补查游戏', tid: 21, tname: '日常', duration: 124, pic: '//cover5', author: 'UP5' },
            { aid: 3006, bvid: 'BV3006', title: '大写RAP', tid: 21, tname: '日常', tag: 'RAP', duration: 125, pic: '//cover6', author: 'UP6' },
          ],
        },
      });
    },
    '/x/tag/archive/tags': async ({ url }) => {
      const bvid = url.searchParams.get('bvid');
      tagCalls.push(bvid);
      return jsonResponse({
        code: 0,
        data: (tagsByBvid[bvid] || []).map((name) => ({ tag_name: name })),
      });
    },
  });
  const ctx = createPlugin(route);
  const page = await ctx.plugin.dispatch('search.tracks', { q: '测试', limit: 50, offset: 0 });
  assert.ok(searchUrl);
  assert.equal(searchUrl.searchParams.get('tids'), null);
  assert.deepEqual(page.items.map((item) => item.id), [3001, 3002, 3004, 3006]);
  assert.deepEqual(tagCalls.slice().sort(), ['BV3004', 'BV3005']);

  const beforeCalls = tagCalls.length;
  const again = await ctx.plugin.dispatch('search.tracks', { q: '测试', limit: 50, offset: 0 });
  assert.deepEqual(again.items.map((item) => item.id), [3001, 3002, 3004, 3006]);
  assert.equal(tagCalls.length, beforeCalls, '标签补查结果应按 aid 缓存复用');
});

test('user.detail recentSongs：读取观看历史、标签过滤、去重排序并缓存标签', async () => {
  const tagCalls = [];
  const tagsByBvid = {
    BV2002: ['翻唱', '日常'],
    BV2003: ['科普', '科技'],
    BV2005: ['吉他'],
  };
  const page1 = [
    {
      title: '音乐分区视频', cover: '//i0.hdslb.com/cover2001.jpg', duration: 210,
      author_name: 'UP2001', author_mid: 3001, view_at: 5000,
      tid: 3, tname: '音乐', history: { oid: 2001, bvid: 'BV2001' },
    },
    {
      title: '标签翻唱视频', cover: '//i0.hdslb.com/cover2002.jpg', duration: 220,
      author_name: 'UP2002', author_mid: 3002, view_at: 4000,
      tid: 21, tname: '日常', history: { oid: 2002, bvid: 'BV2002' },
    },
    {
      title: '科普视频', cover: '//i0.hdslb.com/cover2003.jpg', duration: 230,
      author_name: 'UP2003', author_mid: 3003, view_at: 3000,
      tid: 21, tname: '知识', history: { oid: 2003, bvid: 'BV2003' },
    },
    {
      title: '音乐分区视频', cover: '//i0.hdslb.com/cover2001.jpg', duration: 210,
      author_name: 'UP2001', author_mid: 3001, view_at: 2500,
      tid: 3, tname: '音乐', history: { oid: 2001, bvid: 'BV2001' },
    },
    {
      title: '内嵌纯音乐视频', cover: '//i0.hdslb.com/cover2004.jpg', duration: 240,
      author_name: 'UP2004', author_mid: 3004, view_at: 2000,
      tag: '纯音乐,轻音乐',
      tid: 21, tname: '日常', history: { oid: 2004, bvid: 'BV2004' },
    },
  ];
  const page2 = [
    {
      title: '吉他演奏视频', cover: '//i0.hdslb.com/cover2005.jpg', duration: 250,
      author_name: 'UP2005', author_mid: 3005, view_at: 1000,
      tid: 21, tname: '日常', history: { oid: 2005, bvid: 'BV2005' },
    },
    {
      title: '科普视频', cover: '//i0.hdslb.com/cover2003.jpg', duration: 230,
      author_name: 'UP2003', author_mid: 3003, view_at: 900,
      tid: 21, tname: '知识', history: { oid: 2003, bvid: 'BV2003' },
    },
  ];
  const handler = baseHandler({
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: {
        card: { mid: 10001, name: '历史用户', face: '//face.jpg', sign: '签名' },
        follower: 12,
      },
    }),
    '/x/web-interface/history/cursor': async ({ url }) => {
      const max = url.searchParams.get('max');
      const fromSecond = max === '100';
      return jsonResponse({
        code: 0,
        data: {
          list: fromSecond ? page2 : page1,
          cursor: fromSecond ? { max: 0, view_at: 0 } : { max: 100, view_at: 100 },
        },
      });
    },
    '/x/tag/archive/tags': async ({ url }) => {
      const bvid = url.searchParams.get('bvid');
      tagCalls.push(bvid);
      return jsonResponse({
        code: 0,
        data: (tagsByBvid[bvid] || []).map((name) => ({ tag_name: name })),
      });
    },
  });
  const ctx = createPlugin(handler, {
    cookies: { SESSDATA: 'hist-sess', buvid3: 'B3TEST', b_nut: '1' },
  });
  const detail = await ctx.plugin.dispatch('user.detail', { uid: 10001 });
  assert.equal(detail.nickname, '历史用户');
  assert.deepEqual(detail.recentSongs.map((s) => s.id), [2001, 2002, 2004, 2005]);
  const first = detail.recentSongs[0];
  assert.equal(first.name, '音乐分区视频');
  assert.equal(first.artists[0].name, 'UP2001');
  assert.equal(first.artists[0].id, 3001);
  assert.equal(first.coverUrl, 'https://i0.hdslb.com/cover2001.jpg');
  assert.equal(first.durationMs, 210000);
  assert.equal(first.mvId, 2001);
  assert.equal(first.albumName, 'B站视频 BV2001');
  assert.ok(tagCalls.includes('BV2002'));
  assert.ok(tagCalls.includes('BV2003'));
  assert.ok(tagCalls.includes('BV2005'));
  assert.ok(!tagCalls.includes('BV2001'));
  assert.ok(!tagCalls.includes('BV2004'));

  const beforeCalls = tagCalls.length;
  const second = await ctx.plugin.dispatch('user.detail', { uid: 10001 });
  assert.equal(second.recentSongs.length, 4);
  assert.equal(tagCalls.length, beforeCalls, '同一 aid 的标签应命中内存缓存');
  assert.match(ctx.logs.join('\n'), /最近在听/);
  assert.ok(ctx.logs.every((line) => !line.includes('hist-sess')));
});

test('user.detail recentSongs：最多抓取 2 页并限制最近 20 首', async () => {
  let historyCalls = 0;
  const makeItem = (n) => ({
    title: '音乐' + n,
    cover: '//i0.hdslb.com/c' + n + '.jpg',
    duration: 60,
    author_name: 'UP' + n,
    author_mid: n,
    view_at: 10000 - n,
    tid: 3,
    tname: '音乐',
    history: { oid: 5000 + n, bvid: 'BV' + n },
  });
  const page1 = Array.from({ length: 15 }, (_, i) => makeItem(i));
  const page2 = Array.from({ length: 25 }, (_, i) => makeItem(100 + i));
  const ctx = createPlugin(baseHandler({
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: { card: { mid: 10001, name: '历史用户', face: '//face.jpg' }, follower: 0 },
    }),
    '/x/web-interface/history/cursor': async ({ url }) => {
      historyCalls++;
      const second = url.searchParams.get('max') === '123';
      return jsonResponse({
        code: 0,
        data: {
          list: second ? page2 : page1,
          cursor: second ? { max: 0, view_at: 0 } : { max: 123, view_at: 456 },
        },
      });
    },
  }), { cookies: { SESSDATA: 'hist-sess', buvid3: 'B3TEST', b_nut: '1' } });
  const detail = await ctx.plugin.dispatch('user.detail', { uid: 10001 });
  assert.equal(detail.recentSongs.length, 20);
  assert.equal(historyCalls, 2);
});

test('user.detail recentSongs：未登录或历史接口失败返回空列表且不影响账号资料', async () => {
  const cardHandler = {
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: { card: { mid: 10001, name: '历史用户', face: '//face.jpg' }, follower: 0 },
    }),
  };
  const anonCtx = createPlugin(baseHandler(cardHandler));
  const anon = await anonCtx.plugin.dispatch('user.detail', { uid: 10001 });
  assert.equal(anon.nickname, '历史用户');
  assert.deepEqual(anon.recentSongs, []);
  assert.equal(anonCtx.calls.some((c) => new URL(c.url).pathname === '/x/web-interface/history/cursor'), false);
  assert.match(anonCtx.logs.join('\n'), /最近在听：未登录/);

  const failCtx = createPlugin(baseHandler(Object.assign({}, cardHandler, {
    '/x/web-interface/history/cursor': async () => jsonResponse({ code: -101, message: '账号未登录' }),
  })), { cookies: { SESSDATA: 'hist-sess', buvid3: 'B3TEST', b_nut: '1' } });
  const failed = await failCtx.plugin.dispatch('user.detail', { uid: 10001 });
  assert.equal(failed.nickname, '历史用户');
  assert.deepEqual(failed.recentSongs, []);
  assert.match(failCtx.logs.join('\n'), /最近在听：观看历史接口返回/);
});

test('recommend.daily：每日推荐统一复用 isMusicRelated，保留标签命中音乐的视频', async () => {
  const ctx = createPlugin(baseHandler({
    '/x/web-interface/newlist': async () => jsonResponse({
      code: 0,
      data: {
        archives: [
          {
            aid: 4001, bvid: 'BV4001', cid: 40010, title: '标签纯音乐', tid: 21, tname: '日常',
            tag: '纯音乐', duration: 100, pic: '//cover', owner: { mid: 1, name: 'UP' },
          },
          {
            aid: 4002, bvid: 'BV4002', cid: 40020, title: '科普视频', tid: 21, tname: '知识',
            tag: '科普', duration: 100, pic: '//cover', owner: { mid: 2, name: 'UP2' },
          },
          {
            aid: 4003, bvid: 'BV4003', cid: 40030, title: '音乐分区', tid: 3, tname: '音乐',
            duration: 100, pic: '//cover', owner: { mid: 3, name: 'UP3' },
          },
        ],
      },
    }),
    '/x/web-interface/ranking/region': async () => jsonResponse({ code: 0, data: [] }),
  }));
  const list = await ctx.plugin.dispatch('recommend.daily', {});
  assert.deepEqual(list.map((item) => item.id).sort((a, b) => a - b), [4001, 4003]);
});

test('user.detail：关系统计取 relation/stat，动态数取 navnum，缺失时不伪造 eventCount', async () => {
  const route = {
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: {
        card: { mid: 20001, name: '统计用户', face: '//face.jpg', sign: '签名', attention: 1, fans: 2 },
        follower: 2,
      },
    }),
    '/x/relation/stat': async ({ url }) => jsonResponse({
      code: 0,
      data: { mid: Number(url.searchParams.get('vmid')), following: 5, follower: 6 },
    }),
    '/x/space/navnum': async ({ url }) => jsonResponse({
      code: 0,
      data: { mid: Number(url.searchParams.get('mid')), opus: 42, video: 3 },
    }),
  };
  const ctx = createPlugin(baseHandler(route));
  const detail = await ctx.plugin.dispatch('user.detail', { uid: 20001 });
  assert.equal(detail.follows, 5);
  assert.equal(detail.followeds, 6);
  assert.equal(detail.eventCount, 42);

  const noCountCtx = createPlugin(baseHandler(Object.assign({}, route, {
    '/x/relation/stat': async () => jsonResponse({ code: -400, message: '请求错误' }),
    '/x/space/navnum': async () => jsonResponse({ code: -400, message: '请求错误' }),
  })));
  const fallback = await noCountCtx.plugin.dispatch('user.detail', { uid: 20001 });
  assert.equal(fallback.follows, 1, 'relation/stat 失败时回退卡片关注数');
  assert.equal(fallback.followeds, 2, 'relation/stat 失败时回退卡片粉丝数');
  assert.equal(Object.prototype.hasOwnProperty.call(fallback, 'eventCount'), false,
    '拿不到真实动态数时不应返回硬编码 0');
  assert.match(noCountCtx.logs.join('\n'), /不返回 eventCount/);
});

test('user.follows：调用关注接口、映射 SourceUserInfo、换算分页并与 relation/stat 核对', async () => {
  const calls = [];
  const makeUsers = (start, count) => Array.from({ length: count }, (_, i) => ({
    mid: start + i,
    uname: 'UP' + (start + i),
    face: '//i0.hdslb.com/face' + (start + i) + '.jpg',
    sign: '签名' + (start + i),
  }));
  const ctx = createPlugin(baseHandler({
    '/x/relation/stat': async ({ url }) => jsonResponse({
      code: 0,
      data: { mid: Number(url.searchParams.get('vmid')), following: 120, follower: 8 },
    }),
    '/x/relation/followings': async ({ url }) => {
      const params = Object.fromEntries(url.searchParams.entries());
      calls.push(params);
      const pn = Number(params.pn);
      const ps = Number(params.ps);
      const start = (pn - 1) * ps + 1;
      const count = pn === 1 ? ps : Math.max(0, Math.min(ps, 120 - (pn - 1) * ps));
      return jsonResponse({
        code: 0,
        data: { total: 120, list: makeUsers(start, count) },
      });
    },
  }), { cookies: { SESSDATA: 'social-sess', buvid3: 'B3TEST', b_nut: '1' } });

  const list = await ctx.plugin.dispatch('user.follows', { uid: 10001, limit: 100, offset: 0 });
  assert.equal(list.length, 100, '宿主一次请求 100 条时应跨两页填满');
  assert.deepEqual(calls.map((c) => c.pn), ['1', '2']);
  assert.ok(calls.every((c) => c.ps === '50' && c.vmid === '10001' && c.order === 'desc'));
  assert.deepEqual(list[0], {
    userId: 1,
    nickname: 'UP1',
    avatarUrl: 'https://i0.hdslb.com/face1.jpg',
    signature: '签名1',
  });
  assert.equal(list[99].userId, 100);
  assert.match(ctx.logs.join('\n'), /关注列表数量核对：uid=10001 total=120 stat=120/);
  assert.ok(ctx.logs.every((line) => !line.includes('social-sess')));
});

test('user.followers：调用粉丝接口，分页换算正确，不拿关注列表冒充', async () => {
  const calls = [];
  const paths = [];
  const ctx = createPlugin(baseHandler({
    '/x/relation/stat': async () => jsonResponse({
      code: 0,
      data: { mid: 10001, following: 9, follower: 35 },
    }),
    '/x/relation/followings': async () => {
      throw new Error('不应调用关注列表接口');
    },
    '/x/relation/followers': async ({ url }) => {
      paths.push(url.pathname);
      const params = Object.fromEntries(url.searchParams.entries());
      calls.push(params);
      const pn = Number(params.pn);
      const ps = Number(params.ps);
      return jsonResponse({
        code: 0,
        data: {
          total: 35,
          list: [{
            mid: 700 + pn * 10 + 1,
            uname: '粉丝' + pn,
            face: '//i0.hdslb.com/fan' + pn + '.jpg',
            sign: '粉丝签名' + pn,
          }],
        },
      });
    },
  }), { cookies: { SESSDATA: 'social-sess', buvid3: 'B3TEST', b_nut: '1' } });
  const list = await ctx.plugin.dispatch('user.followers', { uid: 10001, limit: 20, offset: 20 });
  assert.deepEqual(paths, ['/x/relation/followers']);
  assert.deepEqual(calls[0], { vmid: '10001', pn: '2', ps: '20' });
  assert.equal(list.length, 1);
  assert.equal(list[0].userId, 721);
  assert.equal(list[0].nickname, '粉丝2');
  assert.equal(list[0].avatarUrl, 'https://i0.hdslb.com/fan2.jpg');
  assert.equal(list[0].signature, '粉丝签名2');
});

test('user.follows / user.followers：未登录、隐私限制、接口失败都抛明确错误而不是空数组', async () => {
  const anon = createPlugin(baseHandler());
  await assert.rejects(
    () => anon.plugin.dispatch('user.follows', { uid: 10001, limit: 30, offset: 0 }),
    /查看关注列表需要先登录哔哩哔哩账号/,
  );
  await assert.rejects(
    () => anon.plugin.dispatch('user.followers', { uid: 10001, limit: 30, offset: 0 }),
    /查看粉丝列表需要先登录哔哩哔哩账号/,
  );

  const privacy = createPlugin(baseHandler({
    '/x/relation/followings': async () => jsonResponse({ code: 22115, message: '隐私设置' }),
    '/x/relation/followers': async () => jsonResponse({ code: 22115, message: '隐私设置' }),
  }), { cookies: { SESSDATA: 'social-sess', buvid3: 'B3TEST', b_nut: '1' } });
  await assert.rejects(
    () => privacy.plugin.dispatch('user.follows', { uid: 10001 }),
    /关注列表受对方隐私设置保护，无法查看/,
  );
  await assert.rejects(
    () => privacy.plugin.dispatch('user.followers', { uid: 10001 }),
    /粉丝列表受对方隐私设置保护，无法查看/,
  );

  const expired = createPlugin(baseHandler({
    '/x/relation/followings': async () => jsonResponse({ code: -101, message: '账号未登录' }),
  }), { cookies: { SESSDATA: 'expired', buvid3: 'B3TEST', b_nut: '1' } });
  await assert.rejects(
    () => expired.plugin.dispatch('user.follows', { uid: 10001 }),
    /查看关注列表需要先登录哔哩哔哩账号/,
  );

  const broken = createPlugin(baseHandler({
    '/x/relation/stat': async () => jsonResponse({ code: 0, data: { mid: 10001, following: 2, follower: 2 } }),
    '/x/relation/followers': async () => jsonResponse({ code: 0, data: { total: 2, list: [] } }),
  }), { cookies: { SESSDATA: 'social-sess', buvid3: 'B3TEST', b_nut: '1' } });
  await assert.rejects(
    () => broken.plugin.dispatch('user.followers', { uid: 10001 }),
    /接口总数为 2 但当前页为空/,
  );
});

test('user.events：映射 SourceEvent、按 offset 分页并缓存游标', async () => {
  const calls = [];
  const eventItem = (id, type, modules) => ({
    id_str: String(id),
    type: type,
    modules: modules,
  });
  const page1 = [
    eventItem(101, 'DYNAMIC_TYPE_AV', {
      module_author: { pub_ts: '1700000000' },
      module_dynamic: {
        desc: { text: '视频动态' },
        major: { archive: { title: '视频动态', desc: '视频动态', cover: '//i0.hdslb.com/v.jpg' } },
      },
    }),
    eventItem(102, 'DYNAMIC_TYPE_DRAW', {
      module_author: { pub_ts: 1700000100 },
      module_dynamic: {
        major: {
          type: 'MAJOR_TYPE_OPUS',
          opus: {
            summary: { text: '图文动态' },
            pics: [
              { url: 'http://i0.hdslb.com/p1.jpg' },
              { url: '//i0.hdslb.com/p2.jpg' },
            ],
          },
        },
      },
    }),
  ];
  const page2 = [
    eventItem(103, 'DYNAMIC_TYPE_ARTICLE', {
      module_author: { pub_ts: '1700000200' },
      module_dynamic: {
        major: {
          article: {
            title: '专栏标题',
            desc: '专栏摘要',
            covers: ['//i0.hdslb.com/a.jpg'],
          },
        },
      },
    }),
  ];
  const ctx = createPlugin(baseHandler({
    '/x/polymer/web-dynamic/v1/feed/space': async ({ url }) => {
      calls.push(Object.fromEntries(url.searchParams.entries()));
      const offset = url.searchParams.get('offset') || '';
      if (!offset) {
        return jsonResponse({
          code: 0,
          data: { items: page1, has_more: true, offset: 'cursor-2' },
        });
      }
      return jsonResponse({
        code: 0,
        data: { items: page2, has_more: false, offset: '' },
      });
    },
  }));

  const events = await ctx.plugin.dispatch('user.events', { uid: 208259, limit: 10, offset: 0 });
  assert.equal(events.length, 3);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].host_mid, '208259');
  assert.equal(calls[0].offset, '');
  assert.equal(calls[1].offset, 'cursor-2');
  assert.ok(calls[0].features.includes('itemOpusStyle'));
  assert.deepEqual(events[0], {
    id: '101',
    type: 'DYNAMIC_TYPE_AV',
    text: '视频动态',
    timeMs: 1700000000000,
    imageUrls: ['https://i0.hdslb.com/v.jpg'],
  });
  assert.equal(events[1].text, '图文动态');
  assert.deepEqual(events[1].imageUrls, [
    'https://i0.hdslb.com/p1.jpg',
    'https://i0.hdslb.com/p2.jpg',
  ]);
  assert.equal(events[2].id, '103');
  assert.equal(events[2].text, '专栏标题\n专栏摘要');
  assert.deepEqual(events[2].imageUrls, ['https://i0.hdslb.com/a.jpg']);

  const secondPage = await ctx.plugin.dispatch('user.events', { uid: 208259, limit: 10, offset: 2 });
  assert.deepEqual(secondPage.map((e) => e.id), ['103']);
  assert.equal(calls.length, 3, '命中游标缓存后只请求目标页');
  assert.equal(calls[2].offset, 'cursor-2');
});

test('user.events：接口错误抛明确错误；订阅歌手与专辑不再返回空数组占位', async () => {
  const failed = createPlugin(baseHandler({
    '/x/polymer/web-dynamic/v1/feed/space': async () => jsonResponse({ code: -404, message: '啥都木有' }),
  }));
  await assert.rejects(
    () => failed.plugin.dispatch('user.events', { uid: 208259, limit: 10, offset: 0 }),
    /未找到该用户或动态已不可见/,
  );

  const unsupported = createPlugin(baseHandler());
  await assert.rejects(
    () => unsupported.plugin.dispatch('user.subscribedArtists', { limit: 30, offset: 0 }),
    /暂不支持/,
  );
  await assert.rejects(
    () => unsupported.plugin.dispatch('user.subscribedAlbums', { limit: 30, offset: 0 }),
    /暂不支持/,
  );
});

test('search.users：调用真实用户搜索、映射 SourceUserInfo 并去重', async () => {
  let searchParams = null;
  const ctx = createPlugin(baseHandler({
    '/x/web-interface/wbi/search/type': async ({ url }) => {
      searchParams = Object.fromEntries(url.searchParams.entries());
      return jsonResponse({
        code: 0,
        data: {
          numResults: 3,
          numPages: 1,
          result: [
            { mid: 1475762, uname: '音乐', usign: '', upic: '//i0.hdslb.com/face.webp', fans: 599 },
            { mid: 32708543, uname: '大家的音乐机', usign: '音乐区官方账号就是在下！', upic: 'http://i0.hdslb.com/face2.jpg', fans: 1605079 },
            { mid: 1475762, uname: '重复用户', usign: '重复', upic: '//dup.jpg' },
          ],
        },
      });
    },
  }));
  const page = await ctx.plugin.dispatch('search.users', { q: '音乐', limit: 30, offset: 0 });
  assert.equal(searchParams.search_type, 'bili_user');
  assert.equal(searchParams.keyword, '音乐');
  assert.equal(searchParams.page, '1');
  assert.equal(page.total, 3);
  assert.equal(page.hasMore, false);
  assert.deepEqual(page.items, [
    {
      userId: 1475762,
      nickname: '音乐',
      avatarUrl: 'https://i0.hdslb.com/face.webp',
      signature: '',
      followeds: 599,
    },
    {
      userId: 32708543,
      nickname: '大家的音乐机',
      avatarUrl: 'https://i0.hdslb.com/face2.jpg',
      signature: '音乐区官方账号就是在下！',
      followeds: 1605079,
    },
  ]);
});

test('user.level：未登录/登录失效/接口失败抛明确错误，成功时映射真实等级与经验进度', async () => {
  const anon = createPlugin(baseHandler());
  await assert.rejects(
    () => anon.plugin.dispatch('user.level', {}),
    /查看账号等级需要先登录哔哩哔哩账号/,
  );

  const state = { cookies: { SESSDATA: 'level-sess', buvid3: 'B3TEST', b_nut: '1' } };
  const ok = createPlugin(baseHandler({
    '/x/web-interface/nav': async () => jsonResponse({
      code: 0,
      data: {
        isLogin: true,
        mid: 10001,
        level_info: { current_level: 5, current_min: 0, current_exp: 500, next_exp: 1000 },
      },
    }),
  }), state);
  const lv = await ok.plugin.dispatch('user.level', {});
  assert.equal(lv.level, 5);
  assert.equal(lv.progress, 0.5);
  assert.equal(Object.prototype.hasOwnProperty.call(lv, 'listenSongs'), false,
    'B站没有听歌量字段时不应返回伪造 0');
  assert.equal(Object.prototype.hasOwnProperty.call(lv, 'nextPlayCount'), false);
  assert.ok(ok.logs.every((line) => !line.includes('level-sess')));

  const expired = createPlugin(baseHandler({
    '/x/web-interface/nav': async () => jsonResponse({ code: -101, message: '账号未登录' }),
  }), state);
  await assert.rejects(
    () => expired.plugin.dispatch('user.level', {}),
    /登录已失效，请重新登录哔哩哔哩账号/,
  );

  const broken = createPlugin(baseHandler({
    '/x/web-interface/nav': async () => jsonResponse({ code: -400, message: '请求错误' }),
  }), state);
  await assert.rejects(
    () => broken.plugin.dispatch('user.level', {}),
    /获取账号等级失败/,
  );
});

test('user.detail：生日只映射真实完整日期，不伪造地区/听歌量假 0', async () => {
  const anon = createPlugin(baseHandler({
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: { card: { mid: 20002, name: '匿名用户', face: '//face.jpg', birthday: '', place: '' } },
    }),
  }));
  const anonDetail = await anon.plugin.dispatch('user.detail', { uid: 20002 });
  assert.equal(anonDetail.nickname, '匿名用户');
  for (const k of ['birthdayMs', 'province', 'city', 'listenSongs']) {
    assert.equal(Object.prototype.hasOwnProperty.call(anonDetail, k), false,
      '拿不到真实字段时不应返回假 0：' + k);
  }

  const state = { cookies: { SESSDATA: 'detail-sess', buvid3: 'B3TEST', b_nut: '1' } };
  const selfCtx = createPlugin(baseHandler({
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: { card: { mid: 10001, name: '本人', face: '//face.jpg', birthday: '' } },
    }),
    '/x/member/web/account': async ({ cookie }) => {
      assert.match(cookie, /SESSDATA=detail-sess/);
      return jsonResponse({
        code: 0,
        data: { mid: 10001, uname: '本人', birthday: '2002-03-05' },
      });
    },
  }), state);
  const selfDetail = await selfCtx.plugin.dispatch('user.detail', { uid: 10001 });
  assert.ok(selfDetail.birthdayMs > 0);
  const bd = new Date(selfDetail.birthdayMs);
  assert.equal(bd.getFullYear(), 2002);
  assert.equal(bd.getMonth(), 2);
  assert.equal(bd.getDate(), 5);
  assert.equal(Object.prototype.hasOwnProperty.call(selfDetail, 'province'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(selfDetail, 'city'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(selfDetail, 'listenSongs'), false);

  const failedBirthday = createPlugin(baseHandler({
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: { card: { mid: 10001, name: '本人', face: '//face.jpg' } },
    }),
    '/x/member/web/account': async () => jsonResponse({ code: -101, message: '账号未登录' }),
  }), state);
  const fallbackDetail = await failedBirthday.plugin.dispatch('user.detail', { uid: 10001 });
  assert.equal(fallbackDetail.nickname, '本人');
  assert.equal(Object.prototype.hasOwnProperty.call(fallbackDetail, 'birthdayMs'), false);
  assert.match(failedBirthday.logs.join('\n'), /读取本人账号资料失败/);
});

test('artist.detail / artist.songs：真实空间投稿、按 offset/limit 分页且不混入其他 UP 主', async () => {
  const spaceCalls = [];
  const vlist = [
    { aid: 9101, bvid: 'BV9101', title: '歌曲1', pic: '//c1.jpg', length: '02:00', mid: 9001, author: '音乐UP' },
    { aid: 9102, bvid: 'BV9102', title: '歌曲2', pic: '//c2.jpg', length: '03:10', mid: 9001, author: '音乐UP' },
    { aid: 9103, bvid: 'BV9103', title: '歌曲3', pic: '//c3.jpg', length: '01:05', mid: 13839125, author: '音乐UP' },
  ];
  const ctx = createPlugin(baseHandler({
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: {
        card: { mid: 9001, name: '音乐UP', face: '//face.jpg', sign: '简介' },
        archive_count: 3,
      },
    }),
    '/x/space/wbi/arc/search': async ({ url }) => {
      const params = Object.fromEntries(url.searchParams.entries());
      spaceCalls.push(params);
      return jsonResponse({
        code: 0,
        data: {
          page: { pn: Number(params.pn), ps: Number(params.ps), count: 3 },
          list: { vlist: params.order === 'click' ? vlist.slice(0, 2) : vlist },
        },
      });
    },
  }));

  const detail = await ctx.plugin.dispatch('artist.detail', { id: 9001 });
  assert.equal(detail.artist.id, 9001);
  assert.equal(detail.artist.name, '音乐UP');
  assert.equal(detail.artist.albumCount, 0);
  assert.equal(detail.artist.mvCount, 3);
  assert.deepEqual(detail.hotSongs.map((t) => t.id), [9101, 9102]);
  assert.ok(detail.hotSongs.every((t) => t.artists[0].id === 9001));
  assert.equal(spaceCalls[0].mid, '9001');
  assert.equal(spaceCalls[0].order, 'click');
  assert.ok(spaceCalls[0].w_rid, '空间投稿接口应走 WBI 签名');

  const first = await ctx.plugin.dispatch('artist.songs', { id: 9001, offset: 0, limit: 2 });
  assert.deepEqual(first.items.map((t) => t.id), [9101, 9102]);
  assert.equal(first.total, 3);
  assert.equal(first.hasMore, true);
  assert.ok(first.items.every((t) => t.artists[0].id === 9001));
  const firstSong = first.items[0];
  assert.equal(firstSong.artists[0].name, '音乐UP');
  assert.equal(firstSong.coverUrl, 'https://c1.jpg');
  assert.equal(firstSong.durationMs, 120000);

  const second = await ctx.plugin.dispatch('artist.songs', { id: 9001, offset: 2, limit: 2 });
  assert.deepEqual(second.items.map((t) => t.id), [9103]);
  assert.equal(second.items[0].artists[0].id, 9001, '空间投稿条目统一归属当前 UP 主');
  assert.equal(second.total, 3);
  assert.equal(second.hasMore, false);
});

test('artist.songs：空间接口失败时回退搜索仍严格按 mid 过滤，不返回其他 UP 主视频', async () => {
  const ctx = createPlugin(baseHandler({
    '/x/web-interface/card': async () => jsonResponse({
      code: 0,
      data: { card: { mid: 9001, name: '音乐UP', face: '//face.jpg' } },
    }),
    '/x/space/wbi/arc/search': async () => jsonResponse({ code: -352, message: '风控校验失败' }),
    '/x/web-interface/wbi/search/type': async () => jsonResponse({
      code: 0,
      data: {
        numResults: 3,
        numPages: 1,
        result: [
          { aid: 9201, bvid: 'BV9201', title: '本人音乐', tid: 3, tname: '音乐', duration: 60, pic: '//c', mid: 9001, author: '音乐UP' },
          { aid: 9202, bvid: 'BV9202', title: '他人音乐', tid: 3, tname: '音乐', duration: 60, pic: '//c', mid: 777, author: '其他UP' },
          { aid: 9203, bvid: 'BV9203', title: '科普', tid: 21, tname: '知识', tag: '科普', duration: 60, pic: '//c', mid: 9001, author: '音乐UP' },
        ],
      },
    }),
  }));
  const page = await ctx.plugin.dispatch('artist.songs', { id: 9001, offset: 0, limit: 20 });
  assert.deepEqual(page.items.map((t) => t.id), [9201]);
  assert.ok(page.items.every((t) => t.artists[0].id === 9001));
  assert.equal(page.total, 0, '搜索回退不能把部分匹配数冒充投稿总数');
  assert.match(ctx.logs.join('\n'), /UP 主投稿接口失败，回退搜索严格过滤 mid=9001/);

  const detail = await ctx.plugin.dispatch('artist.detail', { id: 9001 });
  assert.deepEqual(detail.hotSongs.map((t) => t.artists[0].id), [9001]);
});

test('未支持的方法抛明确错误，不再返回空数组或假成功占位', async () => {
  const ctx = createPlugin(baseHandler());
  const cases = [
    ['search.playlists', { q: '测试' }, /不支持歌单搜索/],
    ['search.podcastShows', { q: '测试' }, /不支持播客搜索/],
    ['playlist.likedIds', { uid: 10001 }, /未声明 playlist\.liked|不支持/],
    ['podcast.recommend', {}, /不支持播客功能/],
    ['podcast.episodes', { id: 1 }, /不支持播客功能/],
    ['podcast.subscribed', {}, /不支持播客功能/],
    ['podcast.recentVoices', {}, /不支持播客功能/],
    ['recommendPodcasts', {}, /不支持播客功能/],
    ['album.detail', { id: 1 }, /不支持专辑详情/],
    ['fm.trash', { id: 1 }, /没有私人FM/],
  ];
  for (const [method, params, pattern] of cases) {
    await assert.rejects(() => ctx.plugin.dispatch(method, params), pattern, method);
  }
  // 发现页会无条件调用这两个方法并以空列表隐藏区块，保留空列表但不伪造歌单。
  assert.deepEqual(await ctx.plugin.dispatch('recommend.playlists', {}), []);
  assert.deepEqual(await ctx.plugin.dispatch('playlist.hot', {}), []);
  assert.match(ctx.logs.join('\n'), /不支持歌单推荐，返回空列表隐藏入口/);
});

test('comments.get：按 offset 游标续页，加载更多不再重复第一页', async () => {
  const cursors = [];
  const makeReply = (id, text) => ({
    rpid_str: String(id),
    member: { mid: id, uname: '用户' + id, avatar: '//face.jpg' },
    content: { message: text },
    reply_control: { location: 'IP属地：广东' },
    like: 1,
    ctime: 1700000000,
  });
  const ctx = createPlugin(baseHandler({
    '/x/v2/reply/wbi/main': async ({ url }) => {
      const ps = JSON.parse(url.searchParams.get('pagination_str'));
      cursors.push(ps.offset);
      if (!ps.offset) {
        return jsonResponse({
          code: 0,
          data: {
            top_replies: [],
            replies: [makeReply(1, '第一条评论')],
            cursor: { all_count: 2, pagination_reply: { next_offset: 'CURSOR-PAGE-2' } },
          },
        });
      }
      if (ps.offset === 'CURSOR-PAGE-2') {
        return jsonResponse({
          code: 0,
          data: {
            replies: [makeReply(2, '第二条评论')],
            cursor: { all_count: 2, pagination_reply: { next_offset: '' } },
          },
        });
      }
      throw new Error('unexpected cursor ' + ps.offset);
    },
  }));
  const first = await ctx.plugin.dispatch('comments.get', { id: 1001, limit: 20, offset: 0 });
  assert.deepEqual(first.items.map((c) => c.commentId), ['1']);
  assert.equal(first.total, 2);
  const more = await ctx.plugin.dispatch('comments.get', { id: 1001, limit: 20, offset: 1 });
  assert.deepEqual(more.items.map((c) => c.commentId), ['2']);
  assert.equal(more.hot.length, 0);
  assert.deepEqual(cursors, ['', 'CURSOR-PAGE-2']);
});

test('playlist.user：要求登录，读取真实收藏夹列表并包含默认收藏夹', async () => {
  const anon = createPlugin(baseHandler());
  await assert.rejects(
    () => anon.plugin.dispatch('playlist.user', { uid: 10001 }),
    /请先登录哔哩哔哩账号后查看收藏夹/,
  );
  assert.equal(anon.calls.length, 0, '未登录不发请求');

  const expired = createPlugin(baseHandler(), {
    cookies: { SESSDATA: 'bad-sess', buvid3: 'B3TEST', b_nut: '1' },
    buvidActivated: true,
  });
  await assert.rejects(
    () => expired.plugin.dispatch('playlist.user', { uid: 10001 }),
    /登录状态已失效.*重新登录/,
  );

  let listUrl = null;
  let listCookie = '';
  const ctx = createPlugin(baseHandler({
    '/x/v3/fav/folder/created/list-all': async ({ url, cookie }) => {
      listUrl = url;
      listCookie = cookie;
      return jsonResponse({
        code: 0,
        data: {
          count: 3,
          list: [
            { id: 2002, fid: 20, mid: 10001, attr: 2, title: '音乐收藏', cover: '//i1.hdslb.com/cover2.jpg', media_count: 4 },
            { id: 2001, fid: 20, mid: 10001, attr: 0, title: '默认收藏夹', cover: 'http://i1.hdslb.com/cover1.jpg', media_count: 7, upper: { mid: 10001, name: '测试用户' } },
            { id: 2003, fid: 20, mid: 10001, attr: 2, title: '游戏收藏', media_count: 0 },
          ],
        },
      });
    },
  }), loggedInState());
  const list = await ctx.plugin.dispatch('playlist.user', { uid: 10001, limit: 100, offset: 0 });
  assert.equal(listUrl.searchParams.get('up_mid'), '10001');
  assert.match(listCookie, /SESSDATA=good-sess/);
  assert.deepEqual(list.map((p) => p.id), [2001, 2002, 2003], '默认收藏夹置顶且不丢其他收藏夹');
  assert.deepEqual(list[0], {
    id: 2001,
    name: '默认收藏夹',
    coverUrl: 'https://i1.hdslb.com/cover1.jpg',
    trackCount: 7,
    creatorName: '测试用户',
    subscribed: true,
    kind: 'collected',
  });
  assert.equal(list[1].coverUrl, 'https://i1.hdslb.com/cover2.jpg');
  assert.equal(list[1].creatorName, '测试用户');
  assert.equal(list[2].trackCount, 0);
  assert.equal(list[2].creatorName, '测试用户');

  const sliced = await ctx.plugin.dispatch('playlist.user', { uid: 10001, limit: 1, offset: 1 });
  assert.deepEqual(sliced.map((p) => p.id), [2002]);

  const expiredAtList = createPlugin(baseHandler({
    '/x/v3/fav/folder/created/list-all': async () => jsonResponse({ code: -101, message: '账号未登录' }),
  }), loggedInState());
  await assert.rejects(
    () => expiredAtList.plugin.dispatch('playlist.user', { uid: 10001 }),
    /登录状态已失效/,
  );

  const malformed = createPlugin(baseHandler({
    '/x/v3/fav/folder/created/list-all': async () => jsonResponse({ code: 0, data: {} }),
  }), loggedInState());
  await assert.rejects(
    () => malformed.plugin.dispatch('playlist.user', { uid: 10001 }),
    /收藏夹列表结构异常/,
  );

  const failed = createPlugin(baseHandler({
    '/x/v3/fav/folder/created/list-all': async () => jsonResponse({ code: -500, message: '服务异常' }),
  }), loggedInState());
  await assert.rejects(
    () => failed.plugin.dispatch('playlist.user', { uid: 10001 }),
    /获取收藏夹列表失败.*服务异常/,
  );
});

test('playlist.get 与 playlist.tracks：读取收藏夹完整曲目、真实总数并保留非音乐分区视频', async () => {
  const pageCalls = [];
  const info = favoriteInfoPayload(3);
  const media1 = favoriteMediaPayload({
    id: 1001, bvid: 'BV1fav1001', title: '音乐视频',
    ugc: { first_cid: 2002 }, tid: 3, tname: '音乐',
  });
  const media2 = favoriteMediaPayload({
    id: 1002, bvid: 'BV1fav1002', title: '游戏区收藏视频',
    ugc: { first_cid: 3003 }, tid: 4, tname: '游戏', tid_v2: 17,
  });
  const media3 = favoriteMediaPayload({
    id: 1003, bvid: 'BV1fav1003', title: '生活区收藏视频',
    ugc: { first_cid: 4004 }, tid: 21, tname: '生活',
  });
  const ctx = createPlugin(baseHandler({
    '/x/v3/fav/resource/list': async ({ url }) => {
      const pn = Number(url.searchParams.get('pn'));
      pageCalls.push({
        pn: pn,
        ps: Number(url.searchParams.get('ps')),
        mediaId: url.searchParams.get('media_id'),
      });
      if (pn === 1) return jsonResponse({ code: 0, data: { info, medias: [media1, media2], has_more: true } });
      if (pn === 2) return jsonResponse({ code: 0, data: { info, medias: [media3], has_more: false } });
      return jsonResponse({ code: 0, data: { info, medias: [], has_more: false } });
    },
  }));
  const detail = await ctx.plugin.dispatch('playlist.get', { id: 4898674543 });
  assert.equal(detail.info.id, 4898674543);
  assert.equal(detail.info.name, '默认收藏夹');
  assert.equal(detail.info.coverUrl, 'https://i1.hdslb.com/fav.jpg');
  assert.equal(detail.info.creatorName, '测试用户');
  assert.equal(detail.info.trackCount, 3);
  assert.equal(detail.info.kind, 'collected');
  assert.equal(detail.info.subscribed, true);
  assert.equal(detail.total, 3);
  assert.equal(detail.hasMore, false);
  assert.deepEqual(detail.tracks.map((t) => t.id), [1001, 1002, 1003]);
  assert.ok(detail.tracks.some((t) => t.id === 1002), '非音乐分区收藏视频不能过滤');
  const first = detail.tracks[0];
  assert.equal(first.aid, 1001);
  assert.equal(first.bvid, 'BV1fav1001');
  assert.equal(first.cid, 2002);
  assert.equal(first.mvId, 1001);
  assert.equal(first.coverUrl, 'https://i1.hdslb.com/cover.jpg');
  assert.equal(first.durationMs, 200000);
  assert.equal(first.artists[0].id, 9);
  assert.equal(first.artists[0].name, '音乐UP');
  assert.equal(first.albumName, 'B站视频 BV1fav1001');
  assert.deepEqual(pageCalls.slice(0, 2).map((c) => c.pn), [1, 2]);
  assert.ok(pageCalls.every((c) => c.mediaId === '4898674543' && c.ps === 20));

  const page = await ctx.plugin.dispatch('playlist.get', { id: 4898674543, offset: 1, limit: 1 });
  assert.deepEqual(page.tracks.map((t) => t.id), [1002]);
  assert.equal(page.total, 3);
  assert.equal(page.hasMore, true);
  assert.equal(page.info.trackCount, 3, '分页返回仍保留接口真实总数');

  const tracksPage = await ctx.plugin.dispatch('playlist.tracks', { pid: 4898674543, offset: 0, limit: 1 });
  assert.deepEqual(tracksPage.items.map((t) => t.id), [1001]);
  assert.equal(tracksPage.total, 3);
  assert.equal(tracksPage.hasMore, true);
  const tracksNext = await ctx.plugin.dispatch('playlist.tracks', { id: 4898674543, pn: 2, ps: 2 });
  assert.deepEqual(tracksNext.items.map((t) => t.id), [1003]);
  assert.equal(tracksNext.total, 3);
  assert.equal(tracksNext.hasMore, false);
});

test('收藏夹曲目进入播放链路：stream.resolve 直接使用 bvid / aid / cid 映射', async () => {
  const playUrls = [];
  const viewCalls = [];
  const info = favoriteInfoPayload(1);
  const media = favoriteMediaPayload({
    id: 9001, bvid: 'BVFAV9001', title: '收藏夹播放视频',
    ugc: { first_cid: 7777 },
  });
  const ctx = createPlugin(baseHandler({
    '/x/v3/fav/resource/list': async () => jsonResponse({
      code: 0, data: { info, medias: [media], has_more: false },
    }),
    '/x/web-interface/view': async () => {
      viewCalls.push('view');
      return jsonResponse({ code: 0, data: viewPayload() });
    },
    '/x/player/playurl': async ({ url }) => {
      playUrls.push(url);
      return jsonResponse({
        code: 0,
        data: {
          dash: {
            audio: [{
              id: 30280,
              bandwidth: 192000,
              baseUrl: 'https://upos-sz-mirrorcos.bilivideo.com/fav.m4s',
            }],
          },
        },
      });
    },
  }));
  const detail = await ctx.plugin.dispatch('playlist.get', { id: 4898674543 });
  assert.equal(detail.tracks[0].id, 9001);
  assert.equal(detail.tracks[0].aid, 9001);
  assert.equal(detail.tracks[0].bvid, 'BVFAV9001');
  assert.equal(detail.tracks[0].cid, 7777);
  const stream = await ctx.plugin.dispatch('stream.resolve', { ids: [9001], br: 320000 });
  assert.ok(stream['9001'].url.includes('bilivideo.com'));
  assert.equal(playUrls.length, 1);
  assert.equal(playUrls[0].searchParams.get('bvid'), 'BVFAV9001');
  assert.equal(playUrls[0].searchParams.get('cid'), '7777');
  assert.equal(viewCalls.length, 0, '收藏夹映射已提供 bvid / aid / cid，不再重复请求 view');
});

test('收藏夹失效与缺少映射的条目保留可读说明，不伪造曲目或空成功', async () => {
  const valid = favoriteMediaPayload({
    id: 1001, bvid: 'BV1fav1001', ugc: { first_cid: 2002 },
  });
  const gone = { id: 0, type: 2, title: '已失效视频', cover: '', duration: 0, upper: {}, ugc: {} };
  let mode = 'mixed';
  const ctx = createPlugin(baseHandler({
    '/x/v3/fav/resource/list': async () => {
      if (mode === 'mixed') {
        return jsonResponse({
          code: 0,
          data: { info: favoriteInfoPayload(2), medias: [valid, gone], has_more: false },
        });
      }
      return jsonResponse({
        code: 0,
        data: { info: favoriteInfoPayload(1), medias: [gone], has_more: false },
      });
    },
  }));
  const mixed = await ctx.plugin.dispatch('playlist.get', { id: 4898674543 });
  assert.deepEqual(mixed.tracks.map((t) => t.id), [1001]);
  assert.equal(mixed.unavailable.length, 1);
  assert.equal(mixed.unavailable[0].title, '已失效视频');
  assert.match(mixed.unavailable[0].reason, /已失效|无法获取视频 ID/);
  assert.match(mixed.message, /失效|不可见/);

  mode = 'allGone';
  const allGone = await ctx.plugin.dispatch('playlist.get', { id: 4898674543 });
  assert.deepEqual(allGone.tracks, []);
  assert.equal(allGone.unavailable.length, 1);
  assert.match(allGone.message, /均已失效或不可见|无法生成可播放曲目/);

  const partialCtx = createPlugin(baseHandler({
    '/x/v3/fav/resource/list': async () => jsonResponse({
      code: 0,
      data: {
        info: favoriteInfoPayload(1),
        medias: [favoriteMediaPayload({ id: 1004, title: '缺少映射的视频', bvid: '', ugc: {} })],
        has_more: false,
      },
    }),
  }));
  const partial = await partialCtx.plugin.dispatch('playlist.get', { id: 4898674543 });
  assert.equal(partial.tracks.length, 1);
  assert.equal(partial.tracks[0].id, 1004);
  assert.equal(partial.tracks[0].unavailable, true);
  assert.match(partial.tracks[0].unavailableReason, /缺少 bvid.*缺少可用 cid/);
  assert.match(partial.message, /缺少 bvid/);
});

test('playlist.get 错误映射：私密、已删除、无权限与 Cookie 失效均抛明确原因', async () => {
  const info = favoriteInfoPayload(1);
  const ctx = createPlugin(baseHandler({
    '/x/v3/fav/resource/list': async ({ url }) => {
      const id = url.searchParams.get('media_id');
      if (id === '40301') return jsonResponse({ code: -403, message: '访问权限不足' });
      if (id === '40401') return jsonResponse({ code: -404, message: '啥都木有' });
      if (id === '40402') return jsonResponse({ code: 11010, message: '啥都木有' });
      if (id === '10101') return jsonResponse({ code: -101, message: '账号未登录' });
      if (id === '50001') return jsonResponse({ code: 0, data: {} });
      if (id === '50002') {
        return jsonResponse({
          code: 0,
          data: { info: Object.assign({}, info, { media_count: 5 }), medias: null, has_more: false },
        });
      }
      if (id === '50003') {
        return jsonResponse({
          code: 0,
          data: { info: Object.assign({}, info, { media_count: 0 }), medias: [], has_more: false },
        });
      }
      throw new Error('unexpected media_id ' + id);
    },
  }), loggedInState());
  await assert.rejects(
    () => ctx.plugin.dispatch('playlist.get', { id: 40301 }),
    /无权访问该收藏夹.*私密收藏夹.*没有查看权限/,
  );
  await assert.rejects(
    () => ctx.plugin.dispatch('playlist.get', { id: 40401 }),
    /收藏夹不存在或已删除/,
  );
  await assert.rejects(
    () => ctx.plugin.dispatch('playlist.get', { id: 40402 }),
    /收藏夹不存在或已删除/,
  );
  await assert.rejects(
    () => ctx.plugin.dispatch('playlist.get', { id: 10101 }),
    /登录状态已失效.*重新登录/,
  );
  assert.equal(ctx.getState().cookies.SESSDATA, undefined, 'Cookie 失效时清空登录 Cookie');
  await assert.rejects(
    () => ctx.plugin.dispatch('playlist.get', { id: 50001 }),
    /收藏夹内容结构异常/,
  );
  await assert.rejects(
    () => ctx.plugin.dispatch('playlist.get', { id: 50002 }),
    /收藏夹内容结构异常/,
  );
  const empty = await ctx.plugin.dispatch('playlist.get', { id: 50003 });
  assert.equal(empty.info.trackCount, 0);
  assert.deepEqual(empty.tracks, []);
  assert.match(empty.message, /暂无收藏内容/);
});

test('只读边界：歌单写操作明确报只读，热门与推荐歌单仍隐藏，音乐榜保留', async () => {
  const ctx = createPlugin(baseHandler({
    '/x/web-interface/ranking/v2': async () => jsonResponse({
      code: 0,
      data: { list: [viewPayload()] },
    }),
  }));
  const writeCases = [
    ['playlist.create', { name: '新歌单' }],
    ['playlist.subscribe', { id: 1, t: 1 }],
    ['playlist.update', { id: 1, name: '改名' }],
    ['playlist.delete', { id: 1 }],
    ['playlist.reorder', { pid: 1, ids: [1] }],
    ['playlist.tracks', { pid: 1, ids: [1], add: true }],
    ['playlist.tracks', { pid: 1, ids: [], add: false }],
    ['like.set', { id: 1, like: true }],
  ];
  for (const [method, params] of writeCases) {
    await assert.rejects(() => ctx.plugin.dispatch(method, params), /只读/, method);
  }
  await assert.rejects(
    () => ctx.plugin.dispatch('comments.add', { id: 1, content: 'x' }),
    /只读/,
  );
  await assert.rejects(
    () => ctx.plugin.dispatch('comments.delete', { id: 1 }),
    /只读/,
  );
  assert.deepEqual(await ctx.plugin.dispatch('playlist.hot', {}), []);
  assert.deepEqual(await ctx.plugin.dispatch('recommend.playlists', {}), []);
  const charts = await ctx.plugin.dispatch('charts.list', {});
  assert.equal(charts.length, 1);
  assert.equal(charts[0].playlist.id, 30003);
  assert.equal(charts[0].playlist.kind, 'systemDefault');
  const chart = await ctx.plugin.dispatch('playlist.get', { id: 30003 });
  assert.equal(chart.info.kind, 'systemDefault');
  assert.equal(chart.info.name, '音乐榜');
  assert.deepEqual(chart.tracks.map((t) => t.id), [1001]);
});