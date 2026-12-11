const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(process.env.ANIMATED_BACKGROUND_SOURCE || path.join(__dirname, '../dist/animated-background.js'), 'utf8')
  .replace(/\nrun\(\);/, '\n');

function setup(storage = new Map()) {
  const entries = new Map();
  const elements = new Map();
  const frames = new Map();
  let frameID = 0;
  const stepFrame = (now = 100) => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach(callback => callback(now));
  };
  const revoked = [];
  function makeCache(storage) {
    return {
      async match(key) { return storage.get(key.url || key)?.clone(); },
      async put(key, response) { storage.set(key.url || key, response); },
      async keys() { return [...storage.keys()].map(url => ({ url })); },
      async delete(key) { return storage.delete(key.url || key); }
    };
  }
  const cache = makeCache(entries);
  const posterEntries = new Map();
  const posterCache = makeCache(posterEntries);
  const document = {
    baseURI: 'https://ha.example/dashboard/home',
    head: { appendChild(element) { elements.set(element.id, element); } },
    getElementById(id) { return elements.get(id); },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(), style: {}, listeners: {}, paused: true,
        readyState: 2, videoWidth: 1920, videoHeight: 1080, currentTime: 0,
        drawCalls: 0,
        toBlob(callback) { callback(new Blob(['jpeg'], { type: 'image/jpeg' })); },
        getContext() { return { drawImage: () => { this.drawCalls++; } }; },
        setAttribute() {}, removeAttribute() {}, remove() { this.removed = true; elements.delete(this.id); },
        addEventListener(event, callback) { this.listeners[event] = callback; },
        pause() { this.paused = true; }, load() {},
        play() { this.paused = false; return Promise.resolve(); },
        requestVideoFrameCallback(callback) { this.frame = callback; }
      };
    }
  };
  class TestURL extends URL {}
  TestURL.createObjectURL = () => 'blob:test';
  TestURL.revokeObjectURL = url => revoked.push(url);
  const ctx = vm.createContext({
    console: { log() {}, info() {} }, document,
    window: {
      isSecureContext: true, caches: {}, location: { pathname: '/dashboard/home' },
      localStorage: {
        getItem: key => storage.get(key) || null,
        setItem: (key, value) => storage.set(key, value)
      }
    },
    caches: { async open(name) { return name === "animated-background-posters-v1" ? posterCache : cache; } },
    MutationObserver: class {}, URL: TestURL, Response, Blob, AbortController,
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: callback => { frames.set(++frameID, callback); return frameID; },
    cancelAnimationFrame: id => frames.delete(id),
    fetch: async () => new Response('video', { headers: { 'Content-Type': 'video/mp4' } })
  });
  vm.runInContext(source, ctx);
  return { ctx, entries, revoked, cache, frames, stepFrame, posterEntries, posterCache };
}

test('fresh video is reused across loads without another network request', async () => {
  const { ctx } = setup();
  let requests = 0;
  ctx.fetch = async () => { requests++; return new Response('video', { headers: { 'Content-Type': 'video/mp4' } }); };
  assert.equal(await (await ctx.cachedVideo('/clip.mp4', {})).text(), 'video');
  assert.equal(await (await ctx.cachedVideo('/clip.mp4', {})).text(), 'video');
  assert.equal(requests, 1);
});

test('expired cache plays immediately, refreshes for next load, keeps stale data on failure', async () => {
  const { ctx, cache } = setup();
  await cache.put('https://ha.example/clip.mp4', new Response('old', { headers: { 'X-Animated-Cached-At': '1' } }));
  let finish;
  ctx.fetch = () => new Promise(resolve => { finish = resolve; });
  assert.equal(await (await ctx.cachedVideo('/clip.mp4', {})).text(), 'old');
  finish(new Response('new', { headers: { 'Content-Type': 'video/mp4' } }));
  await vm.runInContext('Video_Downloads.get("https://ha.example/clip.mp4")', ctx);
  assert.equal(await (await ctx.cachedVideo('/clip.mp4', {})).text(), 'new');
  await cache.put('https://ha.example/clip.mp4', new Response('offline', { headers: { 'X-Animated-Cached-At': '1' } }));
  ctx.fetch = async () => { throw new Error('offline'); };
  assert.equal(await (await ctx.cachedVideo('/clip.mp4', {})).text(), 'offline');
});

test('failed downloads fall back, with retry backoff; HTTP and disabled cache do not fetch', async () => {
  const { ctx } = setup();
  let requests = 0;
  ctx.fetch = async () => { requests++; throw new Error('CORS'); };
  assert.equal(await ctx.cachedVideo('/clip.mp4', {}), null);
  assert.equal(await ctx.cachedVideo('/clip.mp4', {}), null);
  assert.equal(requests, 1);
  ctx.window.isSecureContext = false;
  assert.equal(await ctx.cachedVideo('/other.mp4', {}), null);
  ctx.window.isSecureContext = true;
  assert.equal(await ctx.cachedVideo('/other.mp4', { video_cache: { enabled: false } }), null);
  assert.equal(requests, 1);
});

test('cache eviction preserves the newest download', async () => {
  const { ctx, entries } = setup();
  for (const url of ['/a.mp4', '/b.mp4', '/c.mp4']) {
    await ctx.cachedVideo(url, { video_cache: { max_entries: 2 } });
  }
  assert.equal(entries.size, 2);
  assert.ok(entries.has('https://ha.example/c.mp4'));
});

test('native video stays hidden; only decoded canvas frame is revealed; pause and cleanup cancel drawing', async () => {
  const { ctx, revoked, stepFrame, frames } = setup();
  const wrap = { isConnected: true, style: {}, children: [], appendChild(media) { this.children.push(media); this.media = media; } };
  await ctx.setBackgroundMedia(wrap, '/clip.mp4', {});
  const media = wrap.media;
  const canvas = wrap.children.find(element => element.tagName === 'CANVAS');
  assert.equal(media.controls, false);
  assert.equal(media.muted, true);
  assert.match(media.style.cssText, /visibility:hidden!important/);
  assert.equal(canvas.style.visibility, 'hidden');
  media.listeners.playing();
  assert.equal(canvas.style.visibility, 'hidden');
  stepFrame();
  assert.equal(canvas.style.visibility, 'visible');
  assert.equal(canvas.drawCalls, 1);
  assert.equal(canvas.width, 1280);
  assert.match(media.style.cssText, /visibility:hidden!important/);
  media.listeners.pause();
  assert.equal(canvas.style.visibility, 'hidden');
  assert.equal(frames.size, 0);
  ctx.releaseBackgroundMedia();
  assert.ok(media.removed);
  assert.ok(canvas.removed);
  assert.deepEqual(revoked, ['blob:test']);
});

test('view change during download cannot replace the newer media', async () => {
  const { ctx } = setup();
  let finish;
  ctx.cachedVideo = () => new Promise(resolve => { finish = resolve; });
  const wrap = { isConnected: true, style: {}, appendChild(media) { this.media = media; } };
  const pending = ctx.setBackgroundMedia(wrap, '/clip.mp4', {});
  const old = wrap.media;
  await ctx.setBackgroundMedia(wrap, '/still.jpg', {});
  finish(new Blob(['video']));
  await pending;
  assert.equal(wrap.media.src, '/still.jpg');
  assert.equal(old.src, undefined);
  assert.ok(old.removed);
});

test('autoplay rejection leaves background hidden', async () => {
  const { ctx } = setup();
  const create = ctx.document.createElement;
  ctx.document.createElement = tag => {
    const media = create(tag);
    media.play = () => Promise.reject(new Error('NotAllowedError'));
    return media;
  };
  const wrap = { isConnected: true, style: {}, appendChild(media) { this.media = media; } };
  await ctx.setBackgroundMedia(wrap, '/clip.mp4', { video_cache: { enabled: false } });
  await Promise.resolve();
  assert.equal(ctx.Active_Canvas.style.visibility, 'hidden');
});


test('black document floor is installed before HA starts and removed when disabled', () => {
  const { ctx } = setup();
  const style = ctx.document.getElementById('animated-bg-page-style');
  assert.match(style.textContent, /background: #000 none .* !important/);
  ctx.cleanupDOM();
  assert.ok(style.removed);
  assert.equal(ctx.document.getElementById('animated-bg-page-style'), undefined);
});

test('no canvas is revealed before decoded data or when copying a frame fails', async () => {
  const { ctx, stepFrame } = setup();
  const wrap = { isConnected: true, style: {}, appendChild(media) { this.media = media; } };
  await ctx.setBackgroundMedia(wrap, '/clip.mp4', { video_cache: { enabled: false } });
  wrap.media.readyState = 1;
  wrap.media.listeners.playing();
  stepFrame();
  assert.equal(ctx.Active_Canvas.style.visibility, 'hidden');
  wrap.media.readyState = 2;
  stepFrame(150);
  assert.equal(ctx.Active_Canvas.style.visibility, 'visible');
  wrap.media.listeners.waiting();
  assert.equal(ctx.Active_Canvas.style.visibility, 'visible');
  ctx.releaseBackgroundMedia();
  const create = ctx.document.createElement;
  ctx.document.createElement = tag => {
    const element = create(tag);
    if (tag === 'canvas') element.getContext = () => ({ drawImage() { throw new Error('frame not ready'); } });
    return element;
  };
  await ctx.setBackgroundMedia(wrap, '/clip.mp4', { video_cache: { enabled: false } });
  wrap.media.listeners.playing();
  stepFrame(200);
  assert.equal(ctx.Active_Canvas.style.visibility, 'hidden');
});

test('late callbacks from the previous video do not hide or cancel the current canvas', async () => {
  const { ctx, stepFrame, frames } = setup();
  const wrap = { isConnected: true, style: {}, appendChild(media) { this.media = media; } };
  await ctx.setBackgroundMedia(wrap, '/a.mp4', { video_cache: { enabled: false } });
  const old = wrap.media;
  await ctx.setBackgroundMedia(wrap, '/b.mp4', { video_cache: { enabled: false } });
  wrap.media.listeners.playing();
  stepFrame();
  old.listeners.pause();
  old.listeners.playing();
  assert.equal(ctx.Active_Canvas.style.visibility, 'visible');
  assert.equal(frames.size, 1);
});

test('loop seeking and waiting preserve the final frame until the next decoded frame', async () => {
  const { ctx, stepFrame, frames } = setup();
  const wrap = { isConnected: true, style: {}, appendChild(media) { this.media = media; } };
  await ctx.setBackgroundMedia(wrap, '/loop.mp4', { video_cache: { enabled: false } });
  const media = wrap.media;
  const canvas = ctx.Active_Canvas;
  media.currentTime = 9.99;
  media.listeners.playing();
  stepFrame(100);
  assert.equal(canvas.style.visibility, 'visible');
  assert.equal(canvas.drawCalls, 1);
  media.currentTime = 0;
  media.seeking = true;
  stepFrame(150);
  assert.equal(canvas.style.visibility, 'visible');
  assert.equal(canvas.drawCalls, 1);
  media.listeners.waiting();
  assert.equal(frames.size, 0);
  assert.equal(canvas.style.visibility, 'visible');
  media.listeners.ended();
  assert.equal(canvas.style.visibility, 'visible');
  media.seeking = false;
  media.listeners.playing();
  stepFrame(200);
  assert.equal(canvas.drawCalls, 2);
  assert.equal(canvas.style.visibility, 'visible');
  ctx.releaseBackgroundMedia();
  assert.equal(frames.size, 0);
});

test('a temporary failed draw retains the previous frame, but a new source starts hidden', async () => {
  const { ctx, stepFrame } = setup();
  const create = ctx.document.createElement;
  let fail = false;
  ctx.document.createElement = tag => {
    const element = create(tag);
    if (tag === 'canvas') element.getContext = () => ({ drawImage() {
      if (fail) throw new Error('temporary decoder gap');
    } });
    return element;
  };
  const wrap = { isConnected: true, style: {}, appendChild(media) { this.media = media; } };
  await ctx.setBackgroundMedia(wrap, '/a.mp4', { video_cache: { enabled: false } });
  wrap.media.listeners.playing();
  stepFrame(100);
  assert.equal(ctx.Active_Canvas.style.visibility, 'visible');
  fail = true;
  wrap.media.currentTime = 0.1;
  stepFrame(150);
  assert.equal(ctx.Active_Canvas.style.visibility, 'visible');
  await ctx.setBackgroundMedia(wrap, '/b.mp4', { video_cache: { enabled: false } });
  wrap.media.listeners.waiting();
  assert.equal(ctx.Active_Canvas.style.visibility, 'hidden');
});


test('matching poster is read from its own cache without network, with an entry limit', async () => {
  const { ctx, posterEntries } = setup();
  ctx.fetch = () => { throw new Error('poster must not fetch'); };
  for (const url of ['/a.mp4', '/b.mp4', '/c.mp4']) {
    await ctx.storePoster(new Blob([url], { type: 'image/jpeg' }), url, { video_cache: { max_entries: 2 } });
  }
  assert.equal(posterEntries.size, 2);
  vm.runInContext('Math.random = () => 0', ctx);
  const blob = await ctx.loadingPosterFor('/b.mp4', {}, () => true, { cancel: null });
  assert.equal(await blob.text(), '/b.mp4');
  assert.equal(await ctx.loadingPosterFor('/b.mp4', { video_cache: { enabled: false } }, () => true, {}), null);
});

test('loading image appears until the first video frame, and is then removed', async () => {
  const { ctx, stepFrame } = setup();
  ctx.loadingPosterFor = async () => new Blob(['jpeg'], { type: 'image/jpeg' });
  const wrap = { isConnected: true, style: {}, children: [], appendChild(media) { this.children.push(media); this.media = media; } };
  await ctx.setBackgroundMedia(wrap, '/a.mp4', {});
  const poster = wrap.children.find(element => element.id === 'animated-bg-loading-frame');
  assert.equal(poster.src, 'blob:test');
  poster.listeners.load();
  assert.equal(poster.style.visibility, 'visible');
  assert.equal(ctx.Active_Canvas.style.visibility, 'hidden');
  wrap.media.listeners.playing();
  stepFrame(100);
  assert.equal(ctx.Active_Canvas.style.visibility, 'visible');
  assert.ok(poster.removed);
});

test('late loading poster cannot cover playing video or survive a view change', async () => {
  const { ctx, stepFrame } = setup();
  let finish;
  ctx.loadingPosterFor = () => new Promise(resolve => { finish = resolve; });
  const wrap = { isConnected: true, style: {}, children: [], appendChild(media) { this.children.push(media); this.media = media; } };
  await ctx.setBackgroundMedia(wrap, '/a.mp4', {});
  const poster = wrap.children[0];
  wrap.media.listeners.playing();
  stepFrame(100);
  finish(new Blob(['jpeg'], { type: 'image/jpeg' }));
  await Promise.resolve();
  assert.equal(poster.src, undefined);
  assert.ok(poster.removed);
  await ctx.setBackgroundMedia(wrap, '/b.mp4', {});
  const nextPoster = wrap.children.find(element => element.id === 'animated-bg-loading-frame' && !element.removed);
  ctx.releaseBackgroundMedia();
  finish(new Blob(['jpeg'], { type: 'image/jpeg' }));
  await Promise.resolve();
  assert.equal(nextPoster.src, undefined);
  assert.ok(nextPoster.removed);
});

test('random frame can be extracted from previously cached video, with decoder cleanup', async () => {
  const { ctx, cache, revoked } = setup();
  let decoder;
  const create = ctx.document.createElement;
  ctx.document.createElement = tag => {
    const element = create(tag);
    if (tag === 'video') { decoder = element; element.duration = 10; }
    return element;
  };
  await cache.put('https://ha.example/old.mp4', new Response('cached-video'));
  const job = { cancel: null };
  const pending = ctx.loadingPosterFor('/old.mp4', {}, () => true, job);
  for (let i = 0; i < 30 && !decoder; i++) await new Promise(setImmediate);
  assert.ok(decoder);
  decoder.onloadedmetadata();
  assert.ok(decoder.currentTime > 0 && decoder.currentTime < 10);
  decoder.onseeked();
  const blob = await pending;
  assert.equal(blob.type, 'image/jpeg');
  assert.equal(job.cancel, null);
  assert.ok(revoked.includes('blob:test'));
});

test('empty cache and cancelled decoder safely retain the black fallback', async () => {
  const { ctx } = setup();
  assert.equal(await ctx.loadingPosterFor('/missing.mp4', {}, () => true, {}), null);
  const job = { cancel: null };
  const pending = ctx.extractCachedFrame(new Blob(['video']), job);
  job.cancel();
  assert.equal(await pending, null);
  assert.equal(job.cancel, null);
});


test('F5 reads the saved JPEG synchronously before HA or Cache Storage starts', () => {
  const storage = new Map();
  const jpeg = 'data:image/jpeg;base64,YWJj';
  const first = setup(storage);
  const create = first.ctx.document.createElement;
  first.ctx.document.createElement = tag => {
    const element = create(tag);
    if (tag === 'canvas') element.toDataURL = () => jpeg;
    return element;
  };
  // Saving this lightweight image is independent of secure-context Cache Storage.
  first.ctx.window.isSecureContext = false;
  first.ctx.saveStartupPoster({ width: 1920, height: 1080 }, '/a.mp4', {});
  assert.equal(JSON.parse(storage.get('animated-background-startup-v1:/dashboard/home'))[0].data, jpeg);
  const refreshed = setup(storage);
  const style = refreshed.ctx.document.getElementById('animated-bg-page-style');
  assert.ok(style.textContent.includes(jpeg));
  assert.ok(refreshed.ctx.startupBackground().includes(jpeg));
});

test('startup image storage is bounded, handles denial, and rejects invalid data URLs', () => {
  const storage = new Map();
  const { ctx } = setup(storage);
  const create = ctx.document.createElement;
  ctx.document.createElement = tag => {
    const element = create(tag);
    if (tag === 'canvas') element.toDataURL = () => 'data:image/jpeg;base64,YWJj';
    return element;
  };
  for (const url of ['/a.mp4', '/b.mp4', '/c.mp4', '/d.mp4']) {
    ctx.saveStartupPoster({ width: 640, height: 360 }, url, {});
  }
  assert.equal(JSON.parse(storage.values().next().value).length, 3);
  storage.set('animated-background-startup-v1:/dashboard/home', JSON.stringify([{data:'url(https://unexpected.invalid)'}]));
  assert.equal(setup(storage).ctx.Startup_Poster, null);
  ctx.window.localStorage.getItem = () => { throw new Error('storage denied'); };
  assert.equal(ctx.readStartupPoster(), null);
  assert.doesNotThrow(() => ctx.saveStartupPoster({ width:640,height:360 }, '/x.mp4', {}));
});

test('HQ poster captures original video at up to 1920px, uses high JPEG quality, and replaces old previews', () => {
  const storage = new Map();
  const key = 'animated-background-startup-v1:/dashboard/home';
  storage.set(key, JSON.stringify([{url:'/old.mp4',data:'data:image/jpeg;base64,YWJj'}]));
  const { ctx } = setup(storage);
  const create = ctx.document.createElement;
  let capture;
  ctx.document.createElement = tag => {
    const element = create(tag);
    if (tag === 'canvas') {
      element.getContext = () => ({ drawImage(source) { capture.source = source; } });
      element.toDataURL = (type, quality) => {
        capture.width=element.width; capture.height=element.height; capture.quality=quality;
        return 'data:image/jpeg;base64,YWJj';
      };
    }
    return element;
  };
  const video = {videoWidth:3840,videoHeight:2160,width:1280,height:720};
  capture = {};
  ctx.saveStartupPoster(video, '/new.mp4', {});
  assert.equal(capture.source, video);
  assert.equal(capture.width, 1920);
  assert.equal(capture.height, 1080);
  assert.equal(capture.quality, 0.92);
  const stored=JSON.parse(storage.get(key));
  assert.equal(stored.length,1);
  assert.equal(stored[0].quality,2);
  assert.equal(stored[0].url,'/new.mp4');
  video.videoWidth=1280; video.videoHeight=720;
  ctx.saveStartupPoster(video, '/new.mp4', {});
  assert.equal(capture.width,1280);
});

test('quota pressure reduces poster count while retaining the new sharp image', () => {
  const storage = new Map();
  const key = 'animated-background-startup-v1:/dashboard/home';
  storage.set(key, JSON.stringify([{url:'/old.mp4',data:'data:image/jpeg;base64,YWJj',quality:2}]));
  const { ctx } = setup(storage);
  const create = ctx.document.createElement;
  ctx.document.createElement = tag => {
    const element = create(tag);
    if (tag === 'canvas') element.toDataURL=()=> 'data:image/jpeg;base64,YWJj';
    return element;
  };
  ctx.window.localStorage.setItem=(key,value)=> {
    if (key.endsWith('/dashboard/home') && JSON.parse(value).length>1) throw new Error('QuotaExceededError');
    storage.set(key,value);
  };
  ctx.saveStartupPoster({width:1920,height:1080},'/new.mp4',{});
  const stored=JSON.parse(storage.get(key));
  assert.equal(stored.length,1);
  assert.equal(stored[0].url,'/new.mp4');
  assert.equal(stored[0].width,1920);
});


test('unknown video never borrows another video poster', async () => {
  const {ctx} = setup();
  await ctx.storePoster(new Blob(['wrong'], {type:'image/jpeg'}), '/other.mp4', {});
  assert.equal(await ctx.loadingPosterFor('/selected.mp4', {}, () => true, {}), null);
});

test('F5 uses last selected video and changes synchronously to the selected cached poster', () => {
  const key='animated-background-startup-v1:/dashboard/home';
  const a='data:image/jpeg;base64,YQ==', b='data:image/jpeg;base64,Yg==';
  const storage=new Map([[key,JSON.stringify([{url:'/a.mp4',data:a,quality:2},{url:'/b.mp4',data:b,quality:2}])],
    [key+':selected','/a.mp4']]);
  const {ctx}=setup(storage);
  assert.equal(ctx.Startup_Poster,a);
  const wrap={style:{}};
  ctx.showLoadingPoster(wrap,'/b.mp4',{},()=>true);
  assert.ok(wrap.style.background.includes(b));
  assert.ok(!wrap.style.background.includes(a));
  assert.equal(storage.get(key+':selected'),'/b.mp4');
});
