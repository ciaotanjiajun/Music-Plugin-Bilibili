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

test('handshake 声明登录能力，不声明每日推荐与 FM', async () => {
  const ctx = createPlugin(baseHandler());
  const hs = await ctx.plugin.dispatch('handshake', {});
  assert.equal(hs.protocol, 1);
  assert.ok(hs.capabilities.includes('auth.qr'));
  assert.ok(hs.capabilities.includes('auth.sms'));
  assert.ok(hs.capabilities.includes('auth.password'));
  assert.ok(hs.capabilities.includes('auth.cookie'));
  assert.ok(!hs.capabilities.includes('recommend.daily'));
  assert.ok(!hs.capabilities.includes('fm'));
  assert.ok(hs.capabilities.includes('recommend'));
  assert.ok(hs.capabilities.includes('chart'));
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

test('lyric.get：未登录返回明确提示并记录接口/status/字幕条数', async () => {
  const ctx = createPlugin(baseHandler({
    '/x/player/v2': async () => jsonResponse({
      code: 0,
      data: { need_login_subtitle: true, subtitle: { subtitles: [] } },
    }),
    '/x/player/wbi/v2': async () => jsonResponse({
      code: 0,
      data: { need_login_subtitle: true, subtitle: { subtitles: [] } },
    }),
  }));
  const res = await ctx.plugin.dispatch('lyric.get', { id: 1001 });
  assert.equal(res.lrc, '');
  assert.equal(res.message, '登录后可获取视频字幕歌词');
  const text = ctx.logs.join('\n');
  assert.match(text, /\/x\/player\/v2/);
  assert.match(text, /status=200/);
  assert.match(text, /字幕=0 条/);
});

test('lyric.get：已登录无字幕提示，有 CC/AI 字幕时下载并转 LRC', async () => {
  const state = { cookies: { SESSDATA: 'lyric-sess', buvid3: 'B3TEST', b_nut: '1' } };
  const emptyCtx = createPlugin(baseHandler({
    '/x/player/v2': async () => jsonResponse({
      code: 0,
      data: { subtitle: { subtitles: [] } },
    }),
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
    '/x/player/v2': async () => jsonResponse({
      code: 0,
      data: {
        subtitle: {
          subtitles: [{
            lan: 'ai-zh',
            lan_doc: '中文（AI生成）',
            subtitle_url: '//sub.example/music.json',
          }],
        },
      },
    }),
    '/music.json': async () => jsonResponse({
      body: [{ from: 1.5, to: 3, content: '歌词测试' }],
    }),
  }), state);
  const got = await subCtx.plugin.dispatch('lyric.get', { id: 1001 });
  assert.equal(got.message, '');
  assert.equal(got.lrc, '[00:01.50]歌词测试');
  const text = subCtx.logs.join('\n');
  assert.match(text, /\/x\/player\/v2/);
  assert.match(text, /status=200/);
  assert.match(text, /字幕=1 条/);
  assert.ok(subCtx.logs.every((line) => !line.includes('lyric-sess')));
});