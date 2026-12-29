'use strict';
// The junk planet around the game board: the web version of the desktop game's scrapyard.h.
//
// Where numbers, sums and letters go when they're used up: an alien planet piled with heaps of big chunky cast-off
// characters in chrome, gunmetal, brass and copper, some still glowing neon, heaped up like wrecked cars among a
// crashed satellite, a broken radar dish and a dead robot. On a wide screen a strip of space runs along the top with a
// ringed planet setting behind the horizon. The board sits on a metal landing pad fenced in by a shimmering force
// field. Now and then a piece slides off a heap and tumbles to the ground, and the munchers scavenging the planet (other
// munchers, in other colours) race to eat it.
//
// The rock, sky, pad and glows are drawn once into a picture whenever the screen changes size, and each heap once into
// its own picture. The heaps, munchers, falling scrap, force field, twinkling stars and dust are drawn every frame,
// heaps and munchers sorted by how far down the screen they stand, so a muncher behind a heap is hidden by it.

const Yard = (() => {
    const rnd = (a, b) => a + (b - a) * Math.random();
    const irnd = (a, b) => Math.floor(a + (b - a + 1) * Math.random());   // a to b, both included
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
    const darker = (c, f) => c.map(v => v * 100 / f);
    const lighter = (c, f) => c.map(v => Math.min(255, v * f / 100));
    const OUTLINE = [18, 16, 14];
    const FONT = px => `900 ${px}px "Arial Black", "Arial Bold", Arial, sans-serif`;

    // One piece of scrap: a digit, a letter (for the letter mode to come) or a sign
    const SIGNS = ['+', '\u2212', '\u00D7', '\u00F7', '='];
    function pieceText() {
        const k = irnd(0, 9);
        if (k < 4) return String(irnd(0, 9));
        if (k < 8) return String.fromCharCode(65 + irnd(0, 25));
        return pick(SIGNS);
    }

    // Space junk: chrome, gunmetal, brass, copper and steel, or now and then a neon colour (neon pieces glow)
    const METALS = [[165, 170, 182], [90, 96, 110], [182, 150, 80], [170, 102, 62], [100, 120, 152], [130, 128, 140]];
    const NEONS = [[255, 80, 170], [90, 255, 130], [80, 220, 255], [170, 100, 255]];
    function paint() {
        const neon = irnd(0, 4) === 0;
        let c = neon ? pick(NEONS) : pick(METALS);
        if (!neon) {
            const f = irnd(-15, 10);
            c = c.map(v => clamp(v + f, 0, 255));
        }
        return {c, neon};
    }

    function makeCanvas(w, h, dpr) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.ceil(w * dpr));
        c.height = Math.max(1, Math.ceil(h * dpr));
        const g = c.getContext('2d');
        g.scale(dpr, dpr);
        c.cssW = w;
        c.cssH = h;
        return [c, g];
    }

    const measure = document.createElement('canvas').getContext('2d');
    const faceLayer = document.createElement('canvas');

    // A big chunky character pressed out of metal: a dark extruded side, the face with a shine along its top-left
    // edge, scorch marks and patina, a dent or two; a neon one glows. The picture is centred on the character.
    function makePiece(text, px, col, glow, dpr) {
        measure.font = FONT(px);
        const m = measure.measureText(text);
        const left = m.actualBoundingBoxLeft || 0, right = m.actualBoundingBoxRight || m.width;
        const asc = m.actualBoundingBoxAscent || px * 0.75, desc = m.actualBoundingBoxDescent || 0;
        const tw = left + right, th = asc + desc;
        const depth = Math.max(3, Math.floor(px / 9));
        const pad = depth + (glow ? 12 : 4);
        const W = tw + 2 * pad, H = th + 2 * pad;
        const [c, g] = makeCanvas(W, H, dpr);
        const ox = pad + left, oy = pad + asc;
        g.font = FONT(px);
        if (glow) {                                   // the neon glow, soft and wide behind it
            g.shadowColor = css(col, 0.9);
            g.shadowBlur = 14;
            g.fillStyle = css(col);
            g.fillText(text, ox, oy);
            g.shadowBlur = 0;
        }
        const side = darker(col, 260);
        for (let i = depth; i >= 1; --i) {           // the extruded side, stepping down-right
            g.fillStyle = i === depth ? css(OUTLINE) : css(side);
            g.fillText(text, ox + i, oy + i);
        }
        // the face, built on its own layer so the shine and marks stay on it
        faceLayer.width = c.width;
        faceLayer.height = c.height;
        const f = faceLayer.getContext('2d');
        f.setTransform(dpr, 0, 0, dpr, 0, 0);
        f.font = FONT(px);
        f.fillStyle = css(lighter(col, 150));
        f.fillText(text, ox, oy);
        f.globalCompositeOperation = 'source-atop';
        f.fillStyle = css(col);
        f.fillText(text, ox + 2, oy + 2);            // shine left showing along the top-left edge
        if (!glow) {
            const marks = Math.floor(tw * th / 160);
            for (let i = 0; i < marks; ++i) {
                f.fillStyle = irnd(0, 1) ? 'rgb(40,34,46)' : 'rgb(70,140,130)';   // scorch marks and patina
                const s = rnd(2, 5);
                f.fillRect(rnd(pad, pad + tw), rnd(pad, pad + th), s, s);
            }
        }
        f.fillStyle = css(darker(col, 130));          // a dent or two
        for (let i = irnd(0, 2); i > 0; --i) {
            f.beginPath();
            f.ellipse(rnd(pad, pad + tw), rnd(pad, pad + th), px / 9, px / 12, 0, 0, Math.PI * 2);
            f.fill();
        }
        g.drawImage(faceLayer, 0, 0, W, H);
        g.strokeStyle = css(OUTLINE);
        g.lineWidth = 1.5;
        g.strokeText(text, ox, oy);
        return c;
    }

    // A piece as it lies in a heap or on the ground: turned any way, and now and then squashed or bent like a crushed car
    function scatterPiece(x, y, px, wild, dpr) {
        const pc = {x, y, rot: rnd(0, 360), sx: 1, sy: 1, shear: 0};
        if (!wild && irnd(0, 2) > 0) pc.rot = rnd(-50, 50);
        if (irnd(0, 3) === 0) { pc.sx = rnd(0.6, 1.4); pc.sy = rnd(0.5, 1.1); }   // crushed
        if (irnd(0, 4) === 0) pc.shear = rnd(-0.5, 0.5);                          // bent
        let {c, neon} = paint();
        if (!neon && irnd(0, 3) === 0) c = darker(c, irnd(130, 190));            // grimy
        pc.pix = makePiece(pieceText(), px, c, neon, dpr);
        return pc;
    }

    function drawPlaced(g, pc, ox, oy) {
        g.save();
        g.translate(ox + pc.x, oy + pc.y);
        g.rotate(pc.rot * Math.PI / 180);
        g.scale(pc.sx, pc.sy);
        g.transform(1, 0, pc.shear, 1, 0, 0);
        g.drawImage(pc.pix, -pc.pix.cssW / 2, -pc.pix.cssH / 2, pc.pix.cssW, pc.pix.cssH);
        g.restore();
    }

    // A heap: two or three lumpy mounds mashed together, pieces of every size at every angle, the low ones in front,
    // a few big ones jutting out of the top, and junk spilled round the foot
    function makeHeap(base, radius, band, k, dpr) {
        const height = radius * rnd(0.8, 1.2);
        const lumps = [{x: 0, r: radius, h: height}];
        for (let i = irnd(1, 2); i > 0; --i)
            lumps.push({x: rnd(-0.6, 0.6) * radius, r: radius * rnd(0.4, 0.7), h: height * rnd(0.5, 0.95)});
        const pieces = [];
        for (const l of lumps) {
            const n = Math.floor(l.r * l.r / (140 * k * k));
            for (let i = 0; i < n; ++i) {
                let u, v;                             // anywhere under the lump's dome (a parabola), picked evenly
                do { u = rnd(-1, 1); v = rnd(0, 1); } while (v > 1 - u * u);
                const big = irnd(0, 9);
                const px = (big === 0 ? irnd(70, 95) : big < 4 ? irnd(18, 30) : (1 - v) * rnd(44, 70) + v * rnd(28, 46)) * k;
                pieces.push(scatterPiece(l.x + u * l.r, -v * l.h + rnd(-6, 6), Math.round(px), true, dpr));
            }
        }
        pieces.sort((a, b) => a.y - b.y);
        for (let i = irnd(1, 3); i > 0; --i) {        // big pieces jutting out of the top at a slant
            const l = pick(lumps);
            const pc = scatterPiece(l.x + rnd(-0.4, 0.4) * l.r, -l.h * rnd(0.75, 1.0), Math.round(irnd(60, 90) * k), false, dpr);
            pc.rot = (irnd(0, 1) ? 1 : -1) * rnd(20, 70);
            pieces.splice(irnd(0, Math.floor(pieces.length / 3)), 0, pc);   // behind most of the heap
        }
        for (let i = Math.floor(radius / (6 * k)); i > 0; --i)              // junk spilled round the foot
            pieces.push(scatterPiece(rnd(-1.35, 1.35) * radius, rnd(-6, 14), Math.round(irnd(14, 34) * k), true, dpr));
        const margin = 70 * k;
        const [c, g] = makeCanvas(2.7 * radius + 2 * margin, height + 2 * margin, dpr);
        const ax = 1.35 * radius + margin, ay = height + margin;
        for (const pc of pieces) drawPlaced(g, pc, ax, ay);
        return {pix: c, x: base.x, y: base.y, ax, ay, radius, height, band};
    }

    // Bigger junk among the heaps: 0 a crashed satellite, 1 a broken radar dish, 2 a dead robot
    function makeProp(type, base, band, k, dpr) {
        const W = 170, H = 140;
        const [c, g] = makeCanvas(W * k, H * k, dpr);
        g.scale(k, k);
        g.translate(W / 2, H - 14);
        g.lineWidth = 2;
        g.strokeStyle = css([16, 14, 22]);
        const rect = (x, y, w, h, fill) => { g.fillStyle = fill; g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); };
        const deg = d => d * Math.PI / 180;
        if (type === 0) {
            g.rotate(deg(rnd(-25, 25)));
            const panel = (x, y, w, h, rot) => {       // a solar panel wing: blue cells in a grid
                g.save();
                g.rotate(deg(rot));
                rect(x, y, w, h, 'rgb(40,70,140)');
                g.strokeStyle = 'rgba(120,170,230,0.63)';
                g.lineWidth = 1;
                g.beginPath();
                for (let px = x + 8; px < x + w; px += 8) { g.moveTo(px, y); g.lineTo(px, y + h); }
                for (let py = y + 7; py < y + h; py += 7) { g.moveTo(x, py); g.lineTo(x + w, py); }
                g.stroke();
                g.restore();
            };
            panel(-72, -42, 48, 22, 0);
            panel(22, -48, 48, 22, rnd(15, 35));       // this wing snapped
            rect(-24, -54, 46, 38, 'rgb(200,165,70)'); // the gold-foil body
            g.strokeStyle = 'rgb(150,115,40)';
            g.lineWidth = 1;
            g.beginPath();
            for (let i = 0; i < 5; ++i) { g.moveTo(-22 + i * 9, -52); g.lineTo(-18 + i * 9, -18); }
            g.stroke();
            g.strokeStyle = css([16, 14, 22]);
            g.lineWidth = 2;
            g.beginPath(); g.moveTo(0, -54); g.lineTo(0, -62); g.stroke();
            g.fillStyle = 'rgb(180,185,195)';          // its little dish
            g.beginPath(); g.ellipse(0, -64, 11, 5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        } else if (type === 1) {
            rect(-5, -46, 10, 46, 'rgb(80,84,96)');    // the mast
            g.save();
            g.translate(0, -50);
            g.rotate(deg(rnd(-60, -20)));              // the dish, knocked askew
            g.fillStyle = 'rgb(175,180,190)';
            g.beginPath();
            g.moveTo(-44, 0);
            g.quadraticCurveTo(0, 36, 44, 0);
            g.quadraticCurveTo(0, 14, -44, 0);
            g.fill(); g.stroke();
            g.beginPath(); g.moveTo(0, 12); g.lineTo(0, -20); g.stroke();   // the feed arm
            g.fillStyle = 'rgb(255,80,80)';
            g.beginPath(); g.arc(0, -22, 3, 0, Math.PI * 2); g.fill(); g.stroke();
            g.restore();
            rect(-20, -6, 40, 8, 'rgb(110,115,128)');  // the base
        } else {
            g.rotate(deg(rnd(-15, 15)));
            const metal = [110, 116, 130];
            rect(-26, -16, 14, 16, css(darker(metal, 130)));   // legs folded under
            rect(12, -16, 14, 16, css(darker(metal, 130)));
            rect(-38, -54, 12, 36, css(metal));                // an arm hanging down
            g.fillStyle = css(metal);
            g.beginPath(); g.roundRect ? g.roundRect(-24, -60, 48, 46, 6) : g.rect(-24, -60, 48, 46); g.fill(); g.stroke();
            rect(-14, -50, 28, 14, 'rgb(60,64,74)');           // its chest panel
            g.save();
            g.translate(0, -60);
            g.rotate(deg(rnd(18, 35)));                        // the head, lolling to one side
            g.fillStyle = css(darker(metal, 115));
            g.beginPath(); g.roundRect ? g.roundRect(-18, -30, 36, 28, 5) : g.rect(-18, -30, 36, 28); g.fill(); g.stroke();
            g.fillStyle = 'rgb(20,20,26)';
            g.beginPath(); g.arc(-8, -16, 5, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.arc(8, -16, 5, 0, Math.PI * 2); g.fill();
            g.fillStyle = 'rgba(255,60,60,0.67)';             // one eye still faintly on
            g.beginPath(); g.arc(8, -16, 2.5, 0, Math.PI * 2); g.fill();
            g.restore();
        }
        return {pix: c, x: base.x, y: base.y, ax: (W / 2) * k, ay: (H - 14) * k, radius: 60 * k, height: 90 * k, band};
    }

    // ------------------------------------------------------------------ the munchers' colours
    // The player is green; the others are the same pictures with the green turned another colour.
    function rgb2hsv(r, g, b) {
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
        let h = 0;
        if (d) {
            if (mx === r) h = ((g - b) / d) % 6;
            else if (mx === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h *= 60;
            if (h < 0) h += 360;
        }
        return [h, mx ? d / mx * 255 : 0, mx];
    }
    function hsv2rgb(h, s, v) {
        s /= 255;
        const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
        const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
        return [r + m, g + m, b + m];
    }
    function makeTints(sprites, size, dpr) {
        const shifts = [150, -90, 60, 200, -55];   // purple, orange, cyan, pink, yellow
        const order = ['up', 'up', 'down', 'down_open', 'left', 'left_open', 'right', 'right_open'];
        return shifts.map(shift => order.map(name => {
            const img = sprites[name];
            const sc = Math.min(size / img.width, size / img.height);
            const w = img.width * sc, h = img.height * sc;
            const [c, g] = makeCanvas(w, h, dpr);
            g.drawImage(img, 0, 0, w, h);
            try {
                const data = g.getImageData(0, 0, c.width, c.height);
                const p = data.data;
                for (let i = 0; i < p.length; i += 4) {
                    if (!p[i + 3]) continue;
                    const [hh, ss, vv] = rgb2hsv(p[i], p[i + 1], p[i + 2]);
                    if (hh < 70 || hh > 170 || ss < 60) continue;   // greens only
                    const [r, gg, b] = hsv2rgb((hh + shift + 360) % 360, ss, vv);
                    p[i] = r; p[i + 1] = gg; p[i + 2] = b;
                }
                g.putImageData(data, 0, 0);
            } catch (e) { /* opened from a file rather than a web server: they stay green */ }
            return c;
        }));
    }

    // ------------------------------------------------------------------ the yard
    function create(sprites) {
        let W = 0, H = 0, dpr = 1, k = 1;
        let board = null, keepOut = null, field = null, horizon = 0, bands = [];
        let ground = null, heaps = [], munchers = [], scraps = [], crumbs = [], dust = [], twinkles = [];
        let tints = null, msize = 70;
        let nextFall = 2, nextId = 1, lastT = 0;
        const FALL_S = 1.0, SCRAP_LIFE = 30;

        const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
        const intersects = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        const grow = (r, d) => ({x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d});
        const randomIn = r => ({x: rnd(r.x, r.x + r.w), y: rnd(r.y, r.y + r.h)});

        // w, h: the screen; rect: where the board's panel sits; scale: how big the board is drawn (1 = desktop size);
        // sky: whether there's room for the strip of space along the top
        function layout(w, h, ratio, rect, scale, sky) {
            W = w; H = h; dpr = ratio; board = rect;
            k = clamp(scale, 0.55, 1.25);
            keepOut = grow(board, 56 * k);
            field = grow(board, 48 * k);
            horizon = sky ? Math.max(0, keepOut.y - 12) : 0;
            msize = 70 * k;
            tints = makeTints(sprites, msize, dpr);
            const m = msize / 2 + 8;
            const top = Math.max(40, horizon + 45);
            bands = [{x: m, y: top, w: keepOut.x - 2 * m, h: H - top - 20},
                     {x: keepOut.x + keepOut.w + m, y: top, w: W - keepOut.x - keepOut.w - 2 * m, h: H - top - 20}]
                .map(b => (b.w >= 40 && b.h >= 100 ? b : null));
            placeHeaps();
            drawGround();
            placeMunchers();
            scraps = []; crumbs = [];
            dust = Array.from({length: Math.floor(W * H / 40000)}, () => ({x: rnd(0, W), y: rnd(0, H), ph: rnd(0, 6.28), sp: rnd(4, 12)}));
            twinkles = horizon > 10 ? Array.from({length: Math.floor(W / 50)}, () => ({x: rnd(0, W), y: rnd(2, horizon - 8), ph: rnd(0, 6.28)})) : [];
        }

        function placeHeaps() {
            heaps = [];
            const cell = 160 * k;
            for (let row = 0, y = 30 * k; y < H + 80; y += cell, ++row) {
                for (let x = (row % 2) * cell / 2 - 40; x < W + 60; x += cell) {
                    if (irnd(0, 9) < 2) continue;
                    let radius = rnd(70, 135) * k;
                    const base = {x: x + rnd(-50, 50) * k, y: y + rnd(40, 120) * k};
                    if (base.y < horizon + 30) continue;               // not up in the sky
                    const foot = () => ({x: base.x - radius * 1.2, y: base.y - radius * 1.1, w: radius * 2.4, h: radius * 1.1 + 15});
                    // not over the board, and not piled so high it covers the sky
                    while (radius > 30 * k && (intersects(foot(), keepOut) || base.y - radius * 1.25 < horizon - 15)) radius *= 0.75;
                    if (radius <= 30 * k || intersects(foot(), keepOut)) continue;
                    const band = bands[0] && base.x < keepOut.x ? bands[0] : bands[1] && base.x > keepOut.x + keepOut.w ? bands[1] : null;
                    heaps.push(makeHeap(base, radius, band, k, dpr));
                }
            }
            let type = irnd(0, 2);
            for (const band of bands) {
                if (!band || band.w < 120 * k) continue;
                for (let i = 0; i < 2; ++i, type = (type + 1) % 3) {
                    const base = {x: rnd(band.x + 40 * k, band.x + band.w - 40 * k), y: rnd(band.y + 90 * k, band.y + band.h)};
                    heaps.push(makeProp(type, base, band, k, dpr));
                }
            }
        }

        // Purple-grey alien rock with craters and glowing crystals, junk strewn about, coloured glows from the heaps,
        // the strip of space along the top, a metal landing pad round the board with hazard stripes, and the force
        // field's emitter posts (the field itself shimmers, so it's drawn every frame)
        function drawGround() {
            const [c, g] = makeCanvas(W, H, dpr);
            ground = c;
            g.fillStyle = 'rgb(46,40,58)';
            g.fillRect(0, 0, W, H);
            for (let y = 0; y < H; y += 6)                   // rock in little blocks of slightly different shades
                for (let x = 0; x < W; x += 6) {
                    const v = irnd(-6, 6);
                    g.fillStyle = `rgb(${46 + v},${40 + v},${58 + v + irnd(-3, 3)})`;
                    g.fillRect(x, y, 6, 6);
                }
            for (let i = W * H / 600; i > 0; --i) {           // grit
                const v = irnd(70, 100);
                g.fillStyle = `rgb(${v},${v - 6},${v + 12})`;
                g.fillRect(rnd(0, W), rnd(0, H), 2, 2);
            }
            for (let i = W * H / 45000; i > 0; --i) {         // craters: dark hollow, lit lower rim, shadowed upper lip
                const cx = rnd(0, W), cy = rnd(horizon + 20, H), r = rnd(12, 50) * k;
                g.fillStyle = 'rgb(30,26,40)';
                g.beginPath(); g.ellipse(cx, cy, r, r * 0.55, 0, 0, Math.PI * 2); g.fill();
                g.lineWidth = 2;
                g.strokeStyle = 'rgb(98,90,122)';
                g.beginPath(); g.ellipse(cx, cy, r + 2, r * 0.55 + 2, 0, Math.PI / 9, Math.PI * 8 / 9); g.stroke();
                g.strokeStyle = 'rgb(20,16,28)';
                g.beginPath(); g.ellipse(cx, cy, r - 3, r * 0.55 - 2, 0, Math.PI * 10 / 9, Math.PI * 17 / 9); g.stroke();
            }
            const GLOWS = [[80, 220, 255], [255, 80, 170], [90, 255, 130]];
            for (let i = W * H / 40000; i > 0; --i) {         // glowing crystals poking out of the rock
                const cx = rnd(0, W), cy = rnd(horizon + 20, H);
                if (inside(keepOut, cx, cy)) continue;
                const col = pick(GLOWS);
                const halo = g.createRadialGradient(cx, cy, 0, cx, cy, 14);
                halo.addColorStop(0, css(col, 0.27));
                halo.addColorStop(1, css(col, 0));
                g.fillStyle = halo;
                g.beginPath(); g.arc(cx, cy, 14, 0, Math.PI * 2); g.fill();
                const s = rnd(3, 6);
                g.fillStyle = css(col);
                g.strokeStyle = css(lighter(col, 150));
                g.lineWidth = 1;
                g.beginPath();
                g.moveTo(cx, cy - 2 * s); g.lineTo(cx + s, cy); g.lineTo(cx, cy + s * 0.8); g.lineTo(cx - s, cy);
                g.closePath(); g.fill(); g.stroke();
            }
            for (let i = W * H / (9000 * k * k); i > 0; --i) {  // junk strewn all over, some half sunk in the rock
                const ax = rnd(-20, W + 20), ay = rnd(horizon + 10, H + 20);
                const clump = irnd(0, 5) === 0 ? irnd(3, 7) : 1;
                for (let j = 0; j < clump; ++j) {
                    const sx = ax + (clump > 1 ? rnd(-25, 25) * k : 0), sy = ay + (clump > 1 ? rnd(-15, 15) * k : 0);
                    if (inside(grow(keepOut, 10), sx, sy)) continue;
                    const pc = scatterPiece(0, 0, Math.round(irnd(12, 40) * k), true, dpr);
                    const sunk = irnd(0, 3) === 0;
                    if (sunk) { g.save(); g.beginPath(); g.rect(sx - 60, sy - 60, 120, 60); g.clip(); }
                    drawPlaced(g, pc, sx, sy);
                    if (sunk) g.restore();
                }
            }
            for (let i = W * H / 1500; i > 0; --i) {          // metal chips and scorch flakes
                const x = rnd(0, W), y = rnd(horizon, H);
                if (inside(keepOut, x, y)) continue;
                g.fillStyle = irnd(0, 2) ? css(darker(paint().c, 140)) : 'rgb(60,50,72)';
                const s = rnd(1.5, 3.5);
                g.fillRect(x, y, s, s);
            }
            for (const h of heaps) {                          // shadows under the heaps
                g.fillStyle = 'rgba(0,0,0,0.43)';
                g.beginPath(); g.ellipse(h.x + 8, h.y + 4, h.radius * 1.4, 20 * k, 0, 0, Math.PI * 2); g.fill();
            }
            const LIGHTS = [[90, 255, 130], [255, 80, 170], [80, 220, 255], [170, 100, 255]];
            for (const h of heaps) {                          // coloured light from the neon in some of them
                if (irnd(0, 9) > 4) continue;
                const cx = h.x, cy = h.y - h.height * 0.3, r = h.radius * 1.8, col = pick(LIGHTS);
                const glow = g.createRadialGradient(cx, cy, 0, cx, cy, r);
                glow.addColorStop(0, css(col, 0.16));
                glow.addColorStop(1, css(col, 0));
                g.fillStyle = glow;
                g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
            }
            if (horizon > 0) drawSky(g);
            // the landing pad round the board: steel plates, rivets, hazard stripes round the edge
            const pad = grow(board, 40 * k);
            g.fillStyle = 'rgb(44,48,58)';
            g.fillRect(pad.x, pad.y, pad.w, pad.h);
            const plate = 50 * k;
            g.strokeStyle = 'rgb(28,30,38)';
            g.lineWidth = 2;
            g.beginPath();
            for (let x = pad.x; x < pad.x + pad.w; x += plate) { g.moveTo(x, pad.y); g.lineTo(x, pad.y + pad.h); }
            for (let y = pad.y; y < pad.y + pad.h; y += plate) { g.moveTo(pad.x, y); g.lineTo(pad.x + pad.w, y); }
            g.stroke();
            g.fillStyle = 'rgb(110,116,130)';
            for (let x = pad.x; x < pad.x + pad.w; x += plate)
                for (let y = pad.y; y < pad.y + pad.h; y += plate)
                    for (const [dx, dy] of [[5, 5], [45, 5], [5, 45], [45, 45]]) g.fillRect(x + dx * k - 1, y + dy * k - 1, 2, 2);
            g.save();
            g.beginPath();
            g.rect(pad.x, pad.y, pad.w, pad.h);
            g.rect(pad.x + 10 * k, pad.y + 10 * k, pad.w - 20 * k, pad.h - 20 * k);
            g.clip('evenodd');                                // the ring between the two
            g.fillStyle = 'rgb(25,25,30)';
            g.fillRect(pad.x, pad.y, pad.w, pad.h);
            g.fillStyle = 'rgb(230,190,40)';
            const span = pad.w + pad.h, sw = 10 * k;
            for (let q = -span; q < span; q += 2 * sw) {
                g.beginPath();
                g.moveTo(pad.x + q, pad.y); g.lineTo(pad.x + q + sw, pad.y);
                g.lineTo(pad.x + q + sw + pad.h, pad.y + pad.h); g.lineTo(pad.x + q + pad.h, pad.y + pad.h);
                g.closePath(); g.fill();
            }
            g.restore();
            g.strokeStyle = 'rgb(16,16,22)';
            g.lineWidth = 2;
            g.strokeRect(pad.x, pad.y, pad.w, pad.h);
            const emitter = (x, y) => {                       // the force field's emitter posts
                g.fillStyle = 'rgb(70,76,92)';
                g.strokeStyle = 'rgb(16,16,22)';
                g.lineWidth = 1.5;
                g.beginPath(); g.arc(x, y, 6 * k, 0, Math.PI * 2); g.fill(); g.stroke();
                g.fillStyle = 'rgb(80,220,255)';
                g.beginPath(); g.arc(x, y, 2.5 * k, 0, Math.PI * 2); g.fill();
            };
            for (let i = 0; i <= 10; ++i) { emitter(field.x + field.w * i / 10, field.y); emitter(field.x + field.w * i / 10, field.y + field.h); }
            for (let i = 1; i < 10; ++i) { emitter(field.x, field.y + field.h * i / 10); emitter(field.x + field.w, field.y + field.h * i / 10); }
        }

        function drawSky(g) {
            const sky = g.createLinearGradient(0, 0, 0, horizon);
            sky.addColorStop(0, 'rgb(4,2,12)');
            sky.addColorStop(1, 'rgb(34,16,54)');
            g.fillStyle = sky;
            g.fillRect(0, 0, W, horizon + 2);
            for (let i = W * horizon / 700; i > 0; --i) {
                g.fillStyle = `rgba(255,255,255,${rnd(0.3, 1)})`;
                g.fillRect(rnd(0, W), rnd(0, horizon), irnd(1, 2), irnd(1, 2));
            }
            const mx = W * rnd(0.08, 0.2), my = horizon * 0.42, mr = Math.min(16, horizon * 0.3);   // a little moon
            g.fillStyle = 'rgb(200,196,210)';
            g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.fill();
            g.fillStyle = 'rgb(160,154,176)';
            g.beginPath(); g.arc(mx - mr * 0.3, my - mr * 0.2, mr * 0.25, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.arc(mx + mr * 0.35, my + mr * 0.3, mr * 0.18, 0, Math.PI * 2); g.fill();
            // the ringed planet, half set behind the horizon: clipped there, so none of it shows on the ground
            const px = W * rnd(0.74, 0.86), py = horizon + 6, pr = Math.min(70, horizon * 1.05);
            g.save();
            g.beginPath(); g.rect(0, 0, W, horizon); g.clip();
            g.translate(px, py);
            g.rotate(-12 * Math.PI / 180);
            g.lineWidth = 4;
            g.strokeStyle = 'rgba(230,196,150,0.67)';
            g.beginPath(); g.ellipse(0, 0, pr * 1.9, pr * 0.35, 0, Math.PI, Math.PI * 2); g.stroke();   // ring behind
            const body = g.createRadialGradient(-pr * 0.35, -pr * 0.35, 0, -pr * 0.35, -pr * 0.35, pr * 1.3);
            body.addColorStop(0, 'rgb(230,130,180)');
            body.addColorStop(0.6, 'rgb(150,70,140)');
            body.addColorStop(1, 'rgb(50,20,60)');
            g.fillStyle = body;
            g.beginPath(); g.arc(0, 0, pr, 0, Math.PI * 2); g.fill();
            g.strokeStyle = 'rgba(240,210,160,0.82)';
            g.beginPath(); g.ellipse(0, 0, pr * 1.9, pr * 0.35, 0, 0, Math.PI); g.stroke();             // ring in front
            g.restore();
            // the horizon: a ragged line of rocks against the sky, lit along the top
            const ridge = [[0, horizon + 12]];
            for (let x = 0; x <= W + 12; x += 12) ridge.push([x, horizon - rnd(0, 9)]);
            ridge.push([W, horizon + 12]);
            g.fillStyle = 'rgb(40,34,52)';
            g.beginPath();
            ridge.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
            g.closePath(); g.fill();
            g.strokeStyle = 'rgb(110,96,140)';
            g.lineWidth = 1;
            g.beginPath();
            ridge.slice(1, -1).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
            g.stroke();
        }

        function placeMunchers() {
            munchers = [];
            let tint = 0;
            for (const band of bands) {
                if (!band) continue;
                const count = clamp(Math.floor(band.w * band.h / 110000), 1, 4);
                for (let i = 0; i < count; ++i) {
                    const p = randomIn(band);
                    munchers.push({x: p.x, y: p.y, tx: rnd(band.x, band.x + band.w), ty: rnd(band.y, band.y + band.h), band,
                                   speed: rnd(40, 70) * k, tint: tint++ % 5, dir: 1, state: 0, until: 0, nextScan: 0,
                                   nextTurn: 0, step: 0, scrap: -1});
                }
            }
        }

        // ------------------------------------------------------------------ moving things
        const landed = (s, t) => t - s.born >= FALL_S;
        function scrapPos(s, t) {   // thrown off the heap in an arc, a small bounce at the end, spinning all the way
            const q = Math.min(1, (t - s.born) / FALL_S);
            const rot = s.rot0 + (s.rot1 - s.rot0) * Math.min(1, q / 0.8);
            const hop = (q < 0.8 ? Math.sin(Math.PI * q / 0.8) * 50 : Math.sin(Math.PI * (q - 0.8) / 0.2) * 10) * k;
            return {x: s.fx + (s.tx - s.fx) * q, y: s.fy + (s.ty - s.fy) * q - hop, rot};
        }
        const facing = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 2 : 3) : (dy < 0 ? 0 : 1));

        function tick(t) {
            const dt = Math.min(0.05, t - lastT);
            lastT = t;
            if (t > nextFall && scraps.length < 10) {         // a piece slides off a heap now and then
                const side = heaps.filter(h => h.band);
                if (side.length) {
                    const h = pick(side), dir = irnd(0, 1) ? 1 : -1;
                    let tx = h.x + dir * (h.radius + rnd(15, 60) * k), ty = h.y + rnd(10, 45) * k;
                    tx = clamp(tx, h.band.x, h.band.x + h.band.w);
                    ty = clamp(ty, h.band.y, h.band.y + h.band.h);
                    const {c, neon} = paint();
                    const rot0 = rnd(-40, 40);
                    scraps.push({id: nextId++, pix: makePiece(pieceText(), Math.round(irnd(26, 34) * k), c, neon, dpr), col: c,
                                 fx: h.x + rnd(-0.3, 0.3) * h.radius, fy: h.y - h.height * rnd(0.5, 0.8), tx, ty, born: t,
                                 rot0, rot1: rot0 + dir * rnd(300, 600)});
                }
                nextFall = t + rnd(1.5, 3.0);
            }
            scraps = scraps.filter(s => t - s.born <= SCRAP_LIFE);
            for (const mu of munchers) moveMuncher(mu, t, dt);
            crumbs = crumbs.filter(c => t - c.born <= 0.7);
        }

        function moveMuncher(mu, t, dt) {
            // looking for food: every so often, the nearest piece on the ground on its side that nobody else is after
            if ((mu.state === 0 || mu.state === 1) && t > mu.nextScan) {
                mu.nextScan = t + 0.4;
                let best = null, bestD = 450 * k;
                for (const s of scraps) {
                    if (!landed(s, t) || !inside(mu.band, s.tx, s.ty)) continue;
                    if (munchers.some(o => o !== mu && o.scrap === s.id)) continue;
                    const d = Math.hypot(s.tx - mu.x, s.ty - mu.y);
                    if (d < bestD) { bestD = d; best = s; }
                }
                if (best) { mu.state = 2; mu.scrap = best.id; mu.tx = best.tx; mu.ty = best.ty + 14 * k; }
            }
            if (mu.state === 1) {                             // looking around: turning this way and that
                if (t > mu.nextTurn) { mu.dir = irnd(0, 3); mu.nextTurn = t + rnd(0.35, 0.8); }
                if (t > mu.until) { mu.state = 0; const p = randomIn(mu.band); mu.tx = p.x; mu.ty = p.y; }
                return;
            }
            if (mu.state === 3) {                             // eating
                if (t > mu.until) { mu.state = irnd(0, 1); mu.until = t + rnd(0.8, 1.6); const p = randomIn(mu.band); mu.tx = p.x; mu.ty = p.y; }
                return;
            }
            if (mu.state === 2 && !scraps.some(s => s.id === mu.scrap)) {   // it faded away first
                mu.state = 0; mu.scrap = -1;
                const p = randomIn(mu.band); mu.tx = p.x; mu.ty = p.y;
            }
            const dx = mu.tx - mu.x, dy = mu.ty - mu.y, dist = Math.hypot(dx, dy);
            const step = mu.speed * (mu.state === 2 ? 1.5 : 1) * dt;
            if (dist > 0.5) mu.dir = facing(dx, dy);
            if (dist <= Math.max(step, 6)) {
                if (mu.state === 2) chomp(mu, t);
                else if (irnd(0, 9) < 4) { mu.state = 1; mu.until = t + rnd(1, 2.5); mu.nextTurn = t; }
                else { const p = randomIn(mu.band); mu.tx = p.x; mu.ty = p.y; }
                return;
            }
            mu.x += dx / dist * step;
            mu.y += dy / dist * step;
            mu.step += step / (5 * k);
        }

        function chomp(mu, t) {
            const s = scraps.find(x => x.id === mu.scrap);
            if (s) {
                scraps = scraps.filter(x => x !== s);
                for (let i = 0; i < 14; ++i) {
                    const a = rnd(3.4, 6.0), sp = rnd(40, 110) * k;            // mostly upward
                    crumbs.push({x: s.tx, y: s.ty, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, born: t,
                                 col: irnd(0, 2) ? css(s.col) : 'rgb(255,240,180)', size: rnd(2, 5) * k});   // chips, sparks
                }
            }
            mu.scrap = -1;
            mu.state = 3;
            mu.until = t + 0.7;
            mu.dir = 1;                                       // facing you, mouth going
        }

        // ------------------------------------------------------------------ drawing
        function draw(g, t) {
            if (!ground) return;
            g.drawImage(ground, 0, 0, W, H);
            for (const s of twinkles) {                       // twinkling stars
                const a = Math.sin(t * 2.5 + s.ph * 4);
                if (a <= 0.3) continue;
                g.fillStyle = `rgba(255,255,255,${a})`;
                g.fillRect(s.x - 1, s.y, 3, 1);
                g.fillRect(s.x, s.y - 1, 1, 3);
            }
            drawField(g, t);
            for (const s of scraps) if (landed(s, t)) drawScrap(g, s, t);
            const items = heaps.map(h => ({y: h.y, h})).concat(munchers.map(m => ({y: m.y, m})));
            items.sort((a, b) => a.y - b.y);
            for (const it of items) {
                if (it.h) g.drawImage(it.h.pix, it.h.x - it.h.ax, it.h.y - it.h.ay, it.h.pix.cssW, it.h.pix.cssH);
                else drawMuncher(g, it.m, t);
            }
            for (const s of scraps) if (!landed(s, t)) drawScrap(g, s, t);   // still tumbling: in front of all
            for (const c of crumbs) {
                const age = t - c.born;
                g.globalAlpha = Math.max(0, 1 - age / 0.7);
                g.fillStyle = c.col;
                g.fillRect(c.x + c.vx * age, c.y + c.vy * age + 0.5 * 300 * k * age * age, c.size, c.size);
            }
            g.globalAlpha = 1;
            for (const m of dust) {                           // space dust drifting across, catching the neon
                const x = ((m.x + m.sp * t) % (W + 20)) - 10, y = m.y + Math.sin(t * 0.5 + m.ph) * 15;
                const a = 0.5 + 0.5 * Math.sin(t * 0.8 + m.ph * 2);
                g.fillStyle = Math.floor(m.ph * 10) % 2 ? `rgba(120,220,255,${0.31 * a})` : `rgba(255,140,210,${0.27 * a})`;
                g.fillRect(x, y, 2, 2);
            }
        }

        function aroundField(sp) {
            const w = field.w, h = field.h;
            if (sp < w) return [field.x + sp, field.y];
            sp -= w;
            if (sp < h) return [field.x + w, field.y + sp];
            sp -= h;
            if (sp < w) return [field.x + w - sp, field.y + h];
            sp -= w;
            return [field.x, field.y + h - sp];
        }

        function drawField(g, t) {   // a pulsing glow on the line between the emitters, and sparks running round it
            const pulse = 0.65 + 0.35 * Math.sin(t * 2.2);
            for (const [w, a] of [[12, 26], [6, 55], [2, 190]]) {
                g.strokeStyle = `rgba(80,220,255,${a * pulse / 255})`;
                g.lineWidth = w * k;
                g.strokeRect(field.x, field.y, field.w, field.h);
            }
            const per = 2 * (field.w + field.h);
            for (let i = 0; i < 12; ++i) {
                const [x, y] = aroundField((t * 140 * k + i * per / 12) % per);
                g.fillStyle = 'rgba(80,220,255,0.27)';
                g.beginPath(); g.arc(x, y, 7 * k, 0, Math.PI * 2); g.fill();
                g.fillStyle = 'rgb(220,250,255)';
                g.beginPath(); g.arc(x, y, 2.5 * k, 0, Math.PI * 2); g.fill();
            }
        }

        function drawScrap(g, s, t) {
            const p = scrapPos(s, t);
            const age = t - s.born;
            if (landed(s, t)) {
                g.fillStyle = 'rgba(0,0,0,0.27)';
                g.beginPath(); g.ellipse(s.tx + 3, s.ty + 8 * k, 16 * k, 5 * k, 0, 0, Math.PI * 2); g.fill();
            }
            g.save();
            g.globalAlpha = Math.max(0, Math.min(1, (SCRAP_LIFE - age) / 2));   // fades away at the end
            g.translate(p.x, p.y);
            g.rotate(p.rot * Math.PI / 180);
            g.drawImage(s.pix, -s.pix.cssW / 2, -s.pix.cssH / 2, s.pix.cssW, s.pix.cssH);
            g.restore();
        }

        function drawMuncher(g, mu, t) {
            const walking = mu.state === 0 || mu.state === 2;
            const open = mu.state === 3 && Math.floor((mu.until - t) / 0.12) % 2 === 0;
            const bob = walking ? Math.abs(Math.sin(mu.step)) * 3 * k : 0;
            g.fillStyle = 'rgba(0,0,0,0.39)';
            g.beginPath(); g.ellipse(mu.x, mu.y - 4 * k, 20 * k, 5 * k, 0, 0, Math.PI * 2); g.fill();
            const pm = tints[mu.tint][mu.dir * 2 + (open ? 1 : 0)];
            g.drawImage(pm, mu.x - pm.cssW / 2, mu.y - pm.cssH - bob, pm.cssW, pm.cssH);
        }

        return {layout, tick, draw};
    }

    return {create};
})();
