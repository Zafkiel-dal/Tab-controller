const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const contentScriptSource = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'content', 'content.js'),
    'utf8'
);

let settlePlayback;

function createMockEnv({ pageOrigin = 'https://site.example', initialPreset = { volume: 100, speed: 100, mode: 'none' }, videos = [], deferReplies = false }) {
    const capturedSources = [];
    const gainCalls = [];
    let audioContextCreated = 0;
    let messageListener = null;
    let finishInitialLoad;
    const persisted = [];
    const replies = [];
    const timers = [];
    const observers = [];

    class MockGainNode {
        constructor() {
            this.gain = {
                value: 1,
                setTargetAtTime: (val) => {
                    this.gain.value = val;
                    gainCalls.push(val);
                }
            };
        }
        connect() {}
    }

    class MockAudioContext {
        constructor() {
            audioContextCreated++;
            this.state = 'running';
            this.currentTime = 0;
            this.destination = {};
        }
        createGain() {
            return new MockGainNode();
        }
        createMediaElementSource(media) {
            capturedSources.push(media);
            return { connect() {} };
        }
        resume() {
            this.state = 'running';
            return Promise.resolve();
        }
    }

    function createMockElement(tag) {
        const attrs = new Map();
        const listeners = new Map();
        const el = {
            tagName: tag.toUpperCase(),
            nodeName: tag.toUpperCase(),
            nodeType: 1,
            isConnected: true,
            dataset: {},
            style: { cssText: '', setProperty() {} },
            className: '',
            classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
            children: [],
            parentElement: null,
            appendChild(child) {
                child.parentElement = el;
                el.children.push(child);
                return child;
            },
            append(...nodes) { nodes.forEach(n => el.appendChild(n)); },
            remove() {},
            setAttribute(k, v) { attrs.set(k, v); },
            getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
            addEventListener(type, fn) {
                if (!listeners.has(type)) listeners.set(type, []);
                listeners.get(type).push(fn);
            },
            removeEventListener() {},
            dispatchEvent(evt) {
                (listeners.get(evt.type) || []).forEach(fn => fn(evt));
            },
            attachShadow() {
                const shadow = createMockElement('shadow-root');
                el.shadowRoot = shadow;
                return shadow;
            },
            getBoundingClientRect() {
                return { left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360 };
            },
            querySelectorAll() { return []; },
            querySelector() { return null; }
        };
        return el;
    }

    const mediaElements = videos.map((cfg) => {
        const el = createMockElement(cfg.tag || 'video');
        el.src = cfg.src || '';
        el.currentSrc = cfg.currentSrc !== undefined ? cfg.currentSrc : (cfg.src || '');
        el.crossOrigin = cfg.crossOrigin !== undefined ? cfg.crossOrigin : null;
        el.srcObject = cfg.srcObject || null;
        el.volume = cfg.volume !== undefined ? cfg.volume : 1.0;
        el.playbackRate = 1.0;
        el.readyState = cfg.readyState !== undefined ? cfg.readyState : 4;
        if (cfg.sourceChildSrc) {
            el.querySelector = (sel) => (sel === 'source[src]' ? { src: cfg.sourceChildSrc } : null);
        }
        return el;
    });

    const body = createMockElement('body');
    const document = {
        body,
        documentElement: body,
        fullscreenElement: null,
        createElement: (tag) => createMockElement(tag),
        createElementNS: (_ns, tag) => createMockElement(tag),
        addEventListener() {},
        removeEventListener() {},
        querySelectorAll(sel) {
            if (sel === 'video, audio' || sel === 'video') return mediaElements.slice();
            return [];
        }
    };

    const parsedOrigin = new URL(pageOrigin);
    const windowObj = {
        location: {
            href: pageOrigin + '/player/test',
            origin: parsedOrigin.origin,
            hostname: parsedOrigin.hostname
        },
        innerWidth: 1280,
        innerHeight: 720,
        AudioContext: MockAudioContext,
        getComputedStyle: () => ({ visibility: 'visible', display: 'block', opacity: '1' }),
        matchMedia: () => ({ matches: false }),
        addEventListener() {},
        removeEventListener() {},
        URL
    };

    const chrome = {
        runtime: {
            sendMessage(msg, cb) {
                if (msg.action === 'persistState') persisted.push(msg.speed);
                if (msg.action === 'requestInitialState' && typeof cb === 'function') {
                    if (deferReplies) replies.push(cb);
                    else cb(initialPreset);
                } else if (typeof cb === 'function') {
                    cb({ success: true });
                }
                return Promise.resolve();
            },
            onMessage: {
                addListener(fn) { messageListener = fn; }
            }
        }
    };

    const sandbox = {
        window: windowObj,
        location: windowObj.location,
        document,
        chrome,
        URL,
        MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} disconnect() {} },
        ResizeObserver: class { observe() {} disconnect() {} },
        setTimeout: (fn, ms) => {
            if (ms === 3000) finishInitialLoad = fn;
            if (ms === 250) settlePlayback = fn;
            return timers.push({ fn, ms });
        },
        clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; },
        setInterval: () => 1,
        clearInterval: () => {},
        requestAnimationFrame: () => 1,
        Promise,
        WeakMap,
        WeakSet,
        Set,
        Map,
        Math,
        Number,
        Array,
        Object,
        String,
        parseInt,
        parseFloat,
        console
    };
    windowObj.document = document;
    windowObj.window = windowObj;

    vm.runInNewContext(contentScriptSource, sandbox);

    return {
        mediaElements,
        finishInitialLoad,
        settlePlayback: () => settlePlayback(),
        persisted,
        replies,
        timers,
        // Simulate an SPA navigation as seen by the URL-watching observer.
        navigate: (href) => { windowObj.location.href = href; observers.forEach(fn => fn([])); },
        capturedSources,
        gainCalls,
        getAudioContextCreated: () => audioContextCreated,
        sendVolume: (value) => {
            assert(messageListener, 'onMessage listener should be registered');
            messageListener({ action: 'setVolume', value }, {}, () => {});
        },
        getState: () => {
            let reply;
            messageListener({ action: 'getState' }, {}, (r) => { reply = r; });
            return reply;
        }
    };
}

// 1. Cross-origin video without crossorigin (site.example -> cdn.example):
//    must NEVER call createMediaElementSource at 100%, 50%, or 250%.
{
    const env = createMockEnv({
        pageOrigin: 'https://site.example',
        videos: [{
            src: 'https://cdn.example/f/1/video.mp4',
            crossOrigin: null,
            volume: 0.9
        }]
    });
    const video = env.mediaElements[0];

    assert.strictEqual(env.capturedSources.length, 0, 'Must not capture cross-origin no-CORS video on load');
    assert.strictEqual(env.getAudioContextCreated(), 0, 'Must not create AudioContext at default 100%');
    assert.strictEqual(video.volume, 0.9, 'Must preserve player volume at default 100%');

    env.sendVolume(0.5);
    assert.strictEqual(env.capturedSources.length, 0, 'Must not capture cross-origin video at 50%');
    assert(Math.abs(video.volume - 0.45) < 1e-6, `Expected native scaled volume 0.45, got ${video.volume}`);

    env.sendVolume(2.5);
    assert.strictEqual(env.capturedSources.length, 0, 'Must NOT capture cross-origin no-CORS video even at 250%');
    assert.strictEqual(video.volume, 1.0, 'Cross-origin no-CORS video should cap native volume at 1.0');

    env.sendVolume(1.0);
    assert(Math.abs(video.volume - 0.9) < 1e-6, `Expected restored player volume 0.9, got ${video.volume}`);
}

// 2. Cross-origin no-CORS video with saved 200% preset on load: must stay uncaptured.
{
    const env = createMockEnv({
        pageOrigin: 'https://site.example',
        initialPreset: { volume: 200, speed: 100, mode: 'global' },
        videos: [{
            src: 'https://cdn.example/f/1/video.mp4',
            crossOrigin: null,
            volume: 0.8
        }]
    });
    assert.strictEqual(env.capturedSources.length, 0, 'Must not capture cross-origin no-CORS video on 200% preset load');
    assert.strictEqual(env.mediaElements[0].volume, 1.0);
}

// 3. Same-origin / blob / CORS videos: lazy at <=100%, capture on >100% boost,
//    and restore pre-native volume when upgrading from native scaling to Web Audio.
{
    const env = createMockEnv({
        pageOrigin: 'https://www.youtube.com',
        videos: [
            { src: 'blob:https://www.youtube.com/abc-123', crossOrigin: null, volume: 0.8 },
            { src: 'https://cdn.example.com/v.mp4', crossOrigin: 'anonymous', volume: 1.0 }
        ]
    });

    assert.strictEqual(env.capturedSources.length, 0, 'Should stay lazy at 100%');
    env.sendVolume(0.5);
    assert.strictEqual(env.capturedSources.length, 0, 'Should stay native at 50%');
    assert(Math.abs(env.mediaElements[0].volume - 0.4) < 1e-6);

    env.sendVolume(2.0);
    assert.strictEqual(env.capturedSources.length, 2, 'Both CORS-safe videos should hook Web Audio at 200%');
    assert(Math.abs(env.mediaElements[0].volume - 0.8) < 1e-6, 'Should restore original player volume before Web Audio boost');
    assert.strictEqual(env.gainCalls[env.gainCalls.length - 1], 2.0);
}

// 4. Mixed page (one same-origin + one cross-origin no-CORS):
//    only same-origin hooks Web Audio; cross-origin still responds to native volume changes.
{
    const env = createMockEnv({
        pageOrigin: 'https://site.example',
        videos: [
            { src: 'https://site.example/local.mp4', crossOrigin: null, volume: 1.0 },
            { src: 'https://cdn.example/remote.mp4', crossOrigin: null, volume: 1.0 }
        ]
    });

    env.sendVolume(2.0);
    assert.strictEqual(env.capturedSources.length, 1, 'Only same-origin video should be captured');
    assert.strictEqual(env.capturedSources[0], env.mediaElements[0]);
    assert.strictEqual(env.mediaElements[1].volume, 1.0);

    env.sendVolume(0.25);
    assert.strictEqual(env.gainCalls[env.gainCalls.length - 1], 0.25, 'Hooked video should follow gainNode');
    assert.strictEqual(env.mediaElements[1].volume, 0.25, 'Unhooked cross-origin video should still follow native volume');
}

{
    const env = createMockEnv({
        videos: [{ src: 'https://cdn.example.com/video.mp4', crossOrigin: null, volume: 0 }]
    });
    for (const value of [0.5, 2, 1]) {
        env.sendVolume(value);
        assert.strictEqual(env.mediaElements[0].volume, 0, 'A silent player must stay silent');
    }
}

async function testResumeSpeed() {
    // Crunchyroll queues a ratechange before play, after paused has flipped to false.
    for (const pageOrigin of ['https://www.crunchyroll.com', 'https://other.example']) {
        const env = createMockEnv({
            pageOrigin,
            initialPreset: { volume: 100, speed: 150, mode: 'domain' },
            videos: [{ src: pageOrigin + '/episode' }]
        });
        const [video] = env.mediaElements;
        const emit = type => video.dispatchEvent({ type });
        await Promise.resolve();
        env.finishInitialLoad();
        video.paused = true;
        emit('pause');
        video.paused = false;
        video.playbackRate = 1;
        emit('ratechange');
        emit('play');
        emit('playing');
        video.playbackRate = 1; // the site resets once more, just after 'playing'
        emit('ratechange');
        env.settlePlayback();
        assert.strictEqual(video.playbackRate, 1.5, 'Resume should restore the selected speed');
        assert.deepStrictEqual(env.persisted, [], 'Resume must not replace the preset');
        await Promise.resolve();
        video.playbackRate = 1;
        emit('ratechange');
        video.playbackRate = 1.5;
        emit('ratechange');
        video.paused = true;
        emit('pause');
        video.playbackRate = 1;
        emit('ratechange');
        assert.deepStrictEqual(env.persisted, [100, 150, 100], 'Accept manual selections during playback and pause');
    }
    console.log('PASS: CORS, Web Audio and resume speed checks');
}

async function testGuards() {
    const preset = { volume: 100, speed: 150, mode: 'domain' };
    const setup = (deferReplies) => {
        const env = createMockEnv({ initialPreset: preset, videos: [{ src: 'https://site.example/a.mp4' }], deferReplies });
        const [video] = env.mediaElements;
        const emit = type => video.dispatchEvent({ type });
        // Yield first so the extension's own-write guard (cleared in a microtask) is gone.
        const rate = async value => { await Promise.resolve(); video.playbackRate = value; emit('ratechange'); };
        return { env, emit, rate };
    };
    const run = (env, ms) => env.timers.filter(t => t.ms === ms && !t.cleared).forEach(t => { t.cleared = true; t.fn(); });

    // A: a src swap resets the rate before 'loadstart'.
    {
        const { env, emit, rate } = setup();
        run(env, 3000);
        run(env, 2000);
        emit('emptied');
        await rate(1);
        assert.deepStrictEqual(env.persisted, [], 'Source swap must not replace the preset');
        emit('loadstart');
        run(env, 2000);
        await rate(2);
        assert.deepStrictEqual(env.persisted, [200], 'Guard must lift after the load');
    }

    // B: rate 0 is never a chosen speed.
    {
        const { env, rate } = setup();
        run(env, 3000);
        await rate(0);
        assert.deepStrictEqual(env.persisted, [], 'Rate 0 must not be saved');
    }

    // L: an older load's callback must not lift a newer load's guard.
    {
        const { env, emit, rate } = setup(true);
        run(env, 3000);
        emit('loadstart');
        const first = env.replies.length - 1;
        emit('loadstart');
        env.replies[first](preset);
        run(env, 2000);
        await rate(1);
        assert.deepStrictEqual(env.persisted, [], 'Older clip must not clear the newer guard');
        env.replies[first + 1](preset);
        run(env, 2000);
        await rate(2);
        assert.deepStrictEqual(env.persisted, [200]);
    }

    // L: a navigation replaces the initial-load timer instead of stacking another.
    {
        const { env } = setup();
        const first = env.timers.find(t => t.ms === 3000);
        env.navigate('https://site.example/next');
        assert(first.cleared, 'Old initial-load timer must be cancelled');
    }

    // I: a command sent after the preset request wins over the reply.
    {
        const { env } = setup(true);
        env.sendVolume(0.5);
        env.replies.forEach(reply => reply(preset));
        assert.strictEqual(env.mediaElements[0].volume, 0.5, 'Late reply must not undo setVolume');
        assert.strictEqual(env.mediaElements[0].playbackRate, 1.5, 'Untouched speed still comes from the reply');
    }
    // Only frames with media answer getState (all_frames: the first reply wins).
    {
        assert.strictEqual(createMockEnv({ videos: [] }).getState(), undefined, 'Frame without media must stay silent');
        const withVideo = createMockEnv({ videos: [{ src: 'blob:https://site.example/a', volume: 1 }] });
        assert.strictEqual(withVideo.getState().volume, 100);
    }
    console.log('PASS: preset guard checks');
}

testGuards();

testResumeSpeed();
