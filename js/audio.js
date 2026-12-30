'use strict';
// Sound for Manic Muncher on the web.
//
// Web Audio rather than <audio> tags, for two reasons: the music loops can repeat without a gap (an <audio> tag pauses
// at the loop point), and a sound can be started at an exact moment, so the count-in hands over to the game music
// right on the beat. Browsers keep all sound off until the player taps or presses a key, so nothing plays until
// Sound.unlock() is called from one of those.
//
// The two music loops come with a second of themselves wrapped round either side (see tools/build_assets.py), and
// loops.json says where the loop window starts and how long it is.

const Sound = (() => {
    const NAMES = ['back', 'boss_tune', 'bump', 'game_medley', 'game_over', 'high_score', 'hover', 'last_life', 'life_lost',
        'menu_tune', 'munch_1', 'munch_2', 'munch_3', 'munch_wrong', 'name_key', 'new_target', 'pause', 'ready_go',
        'round_clear', 'score_tick', 'select', 'step', 'streak_1', 'streak_2', 'streak_3', 'streak_4', 'streak_5',
        'streak_6', 'streak_7', 'streak_8', 'unpause'];
    let ctx = null, master = null;
    const raw = {};        // name -> the MP3's bytes, fetched as soon as the page loads
    const buffers = {};    // name -> decoded sound, once the player has tapped
    let loops = {};
    let muted = localStorage.getItem('mm_muted') === '1';
    let music = null;      // what's playing: {name, loop, src, startTime (the moment its start would have played), pausedAt}

    // Start downloading straight away, so the sounds are ready by the time anyone taps
    const fetched = Promise.all([
        fetch('assets/audio/loops.json').then(r => r.json()).then(j => { loops = j; }).catch(() => {}),
        ...NAMES.map(n => fetch(`assets/audio/${n}.mp3`).then(r => r.arrayBuffer()).then(b => { raw[n] = b; }).catch(() => {}))
    ]);

    function decode(bytes) {   // the callback form, which older Safari needs
        return new Promise((resolve, reject) => ctx.decodeAudioData(bytes, resolve, reject));
    }

    async function unlock() {
        if (ctx) {
            if (ctx.state === 'suspended') await ctx.resume();
            return;
        }
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 1;
        master.connect(ctx.destination);
        await fetched;
        // the short sounds first, so the game is responsive while the long music is still decoding
        const order = NAMES.slice().sort((a, b) => (raw[a] ? raw[a].byteLength : 0) - (raw[b] ? raw[b].byteLength : 0));
        for (const n of order) {
            if (!raw[n]) continue;
            try {
                buffers[n] = await decode(raw[n]);
            } catch (e) { /* a sound that won't decode just stays silent */ }
            delete raw[n];
            if (music && music.name === n && !music.src && music.pausedAt === null) startMusic();   // it was waiting
        }
    }

    function play(name, when = 0) {
        if (!ctx || !buffers[name]) return;
        const src = ctx.createBufferSource();
        src.buffer = buffers[name];
        src.connect(master);
        src.start(when);
    }

    // Starts `music` playing from `offset` seconds in, at `when` (0 = now)
    function startMusic(offset = 0, when = 0) {
        if (!ctx || !buffers[music.name]) return;          // not decoded yet: unlock() starts it when it is
        const src = ctx.createBufferSource();
        src.buffer = buffers[music.name];
        src.connect(master);
        const at = when || ctx.currentTime;
        const L = loops[music.name];
        if (music.loop && L) {
            src.loop = true;
            src.loopStart = L.start;
            src.loopEnd = L.start + L.length;
            src.start(at, L.start + (offset % L.length));
        } else {
            if (offset >= src.buffer.duration) return;
            src.start(at, offset);
        }
        music.src = src;
        music.startTime = at - offset;
        music.pausedAt = null;
    }

    function setMusic(name, loop, when = 0) {
        stopMusic();
        music = {name, loop, src: null, startTime: 0, pausedAt: null};
        startMusic(0, when);
    }

    function stopMusic() {
        if (music && music.src) {
            try { music.src.stop(); } catch (e) { /* already stopped */ }
        }
        music = null;
    }

    function pauseMusic() {
        if (!music || !ctx) return;
        const pos = Math.max(0, ctx.currentTime - music.startTime);   // negative if it hadn't started yet: from 0
        if (music.src) {
            try { music.src.stop(); } catch (e) { /* fine */ }
        }
        music.src = null;
        music.pausedAt = pos;
    }

    function resumeMusic() {
        if (!music || music.pausedAt === null) return;
        startMusic(music.pausedAt);
    }

    function setMuted(m) {
        muted = m;
        localStorage.setItem('mm_muted', m ? '1' : '0');
        if (master) master.gain.value = m ? 0 : 1;
    }

    return {
        unlock, play, setMusic, stopMusic, pauseMusic, resumeMusic, setMuted,
        get muted() { return muted; },
        get now() { return ctx ? ctx.currentTime : 0; },
        get ready() { return !!ctx; },
    };
})();
