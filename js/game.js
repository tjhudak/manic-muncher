'use strict';
// Manic Muncher for the web: the desktop game (manic_muncher.cpp) rebuilt for a browser, so it plays on any computer,
// tablet or phone from a link.
//
// One canvas fills the window. The junk planet (yard.js) is drawn across all of it, and the game's panel sits on the
// landing pad in the middle: the board as dark deck plates with glowing seams while playing, and a hologram over the
// deck for the menus and scores. On a touch screen an on-screen pad and Eat button appear while playing.
//
// Controls: arrows (or WASD) move, Space or Enter eats, P pauses, Esc goes back or pauses, M mutes, F full screen.

(() => {
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const nameBox = document.getElementById('nameBox');
    const nameInput = document.getElementById('nameInput');
    const nameTitle = document.getElementById('nameTitle');

    // The panel is laid out at this size and scaled to fit the screen
    const PW = 640, PH = 840;
    const GRID = 8, CELL = 75, GX = 20, GY = 112;            // the board: 8 x 8 cells of 75, at (20, 112)
    const EAT_ANIM_S = 0.6;
    const HOLO = 'rgb(200,245,255)';

    const rnd = (a, b) => a + (b - a) * Math.random();
    const irnd = (a, b) => Math.floor(a + (b - a + 1) * Math.random());
    const now = () => performance.now() / 1000;

    // ------------------------------------------------------------------ pictures
    const IMAGES = ['up', 'down', 'down_open', 'left', 'left_open', 'right', 'right_open', 'title', 'title_left',
                    'title_right', 'game_over'];
    const img = {};
    const loaded = Promise.all(IMAGES.map(n => new Promise(resolve => {
        const i = new Image();
        i.onload = () => resolve();
        i.onerror = () => resolve();
        i.src = `assets/img/${n}.png`;
        img[n] = i;
    })));

    // ------------------------------------------------------------------ game state
    let state = 'loading';     // loading, splash, menu, mode, settings, scores, game, over
    let grid = [], addGrid = [], algebraGrid = [];
    let additionMode = false, subtractionMode = false, algebraMode = false, targetNumber = 0, primesEaten = 0, additionRound = 0;
    let workOverlay = null, pendingGameOver = false;
    let maxTarget = Math.min(20, Math.max(5, parseInt(localStorage.getItem('mm_maxTarget') || '10', 10)));
    let incrementalMode = localStorage.getItem('mm_incremental') === 'true';
    let score = 0, shownScore = 0, lives = 3, streak = 0;
    let mx = 3, my = 3, dir = 0, eatDir = 0;
    let lastEatenNumber = 0, lastEatenExpr = '';
    let paused = false;
    let musicGen = 0;
    let boardVersion = 0;      // goes up whenever the board changes, so its picture is redrawn
    let highScores = loadScores();
    let eat = null;            // the eating animation: {start, cellX, cellY, crumbs, spat, spatVx}

    function loadScores() {
        try {
            const s = JSON.parse(localStorage.getItem('mm_scores') || '[]');
            return Array.isArray(s) ? s.slice(0, 10) : [];
        } catch (e) { return []; }
    }
    function saveScores() { localStorage.setItem('mm_scores', JSON.stringify(highScores)); }
    const highScore = () => (highScores.length ? highScores[0].score : 0);

    function isPrime(n) {
        if (n <= 1) return false;
        for (let i = 2; i * i <= n; ++i) if (n % i === 0) return false;
        return true;
    }

    function fmtEq(a, b, c) {
        return `${a}x${b >= 0 ? '+' + b : '-' + Math.abs(b)}=${c}`;
    }
    // One linear equation ax + b = c, with a claimed answer built by mutating one step.
    // 'correct' claims x; the others claim a wrong x and name the bad step, so the overlay can show the work.
    function makeAlgebraProblem(a, x, b, mutation) {
        const c = a * x + b;
        const eq = fmtEq(a, b, c);
        const mid = c - b; // a*x
        let claimed, steps;
        if (mutation === 'correct') {
            claimed = x;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${mid}`, note: b >= 0 ? `Subtract ${b} from both sides` : `Add ${-b} to both sides`, bad: false},
                {text: `x = ${x}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'forgotDivide') {
            claimed = mid;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${mid}`, note: b >= 0 ? `Subtract ${b} from both sides` : `Add ${-b} to both sides`, bad: false},
                {text: `x = ${claimed}`, note: `Forgot to divide by ${a}`, bad: true},
            ];
        } else if (mutation === 'signFlip') {
            const wrongMid = c + b;
            if (wrongMid % a !== 0 || wrongMid / a === x || wrongMid <= 0) return null;
            claimed = wrongMid / a;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${wrongMid}`, note: b >= 0 ? `Should subtract ${b}, not add it` : `Should add ${-b}, not subtract it`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'forgotB') {
            if (c % a !== 0 || c / a === x) return null;
            claimed = c / a;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${c}`, note: b >= 0 ? `Skipped subtracting ${b}` : `Skipped adding ${-b}`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'offByOne') {
            claimed = x + (irnd(0, 1) ? 1 : -1);
            if (claimed < 1) claimed = x + 1;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${mid}`, note: b >= 0 ? `Subtract ${b} from both sides` : `Add ${-b} to both sides`, bad: false},
                {text: `x = ${claimed}`, note: `Division slip: ${mid} ÷ ${a} is ${x}, not ${claimed}`, bad: true},
            ];
        } else return null;
        return {a, b, c, x, correctX: x, claimedX: claimed, eq, steps, mutation};
    }

    function initGameData() {
        grid = Array.from({length: GRID}, () => Array(GRID).fill(0));
        addGrid = Array.from({length: GRID}, () => Array(GRID).fill(''));
        primesEaten = 0;
        const effectiveMax = incrementalMode && (additionMode || subtractionMode) ? Math.min(40, 10 * (additionRound + 1)) : maxTarget;
        if (additionMode) {
            // every target must be a sum of two digits, ensure ten right answers can be placed
            if (incrementalMode) {
                const minTarget = additionRound === 0 ? 2 : 10 * additionRound + 1;
                const maxTargetRound = Math.min(40, 10 * (additionRound + 1));
                targetNumber = irnd(minTarget, maxTargetRound);
                const maxDigit = Math.max(9, maxTargetRound * 2);
                for (let y = 0; y < GRID; ++y)
                    for (let x = 0; x < GRID; ++x) addGrid[x][y] = `${irnd(1, maxDigit)}+${irnd(1, maxDigit)}`;
                let right = 0;
                while (right < 10) {
                    const a = irnd(1, maxDigit), b = targetNumber - a;
                    if (b >= 1 && b <= maxDigit) { addGrid[irnd(0, GRID - 1)][irnd(0, GRID - 1)] = `${a}+${b}`; ++right; }
                }
            } else {
                if (additionRound === 0) {
                targetNumber = irnd(2, 5);
            } else {
                targetNumber = irnd(6, Math.max(6, Math.min(18, effectiveMax)));
            }
                const maxDigit = 9;
            for (let y = 0; y < GRID; ++y)
                for (let x = 0; x < GRID; ++x) addGrid[x][y] = `${irnd(1, maxDigit)}+${irnd(1, maxDigit)}`;
            let right = 0;
                while (right < 10) {
                const a = irnd(1, maxDigit), b = targetNumber - a;
                if (b >= 1 && b <= maxDigit) { addGrid[irnd(0, GRID - 1)][irnd(0, GRID - 1)] = `${a}+${b}`; ++right; }
                }
            }
        } else if (subtractionMode) {
            // target must be a difference of two digits, ensure ten right answers can be placed
            if (incrementalMode) {
                const minTarget = additionRound === 0 ? 2 : 10 * additionRound + 1;
                const maxTargetRound = Math.min(40, 10 * (additionRound + 1));
                targetNumber = irnd(minTarget, maxTargetRound);
                const maxDigit = Math.max(20, maxTargetRound * 2);
            for (let y = 0; y < GRID; ++y)
                for (let x = 0; x < GRID; ++x) addGrid[x][y] = `${irnd(1, maxDigit)}-${irnd(1, maxDigit)}`;
            let right = 0;
            while (right < 10) {
                const a = irnd(targetNumber + 1, maxDigit), b = a - targetNumber;
                if (b >= 1 && b <= maxDigit) { addGrid[irnd(0, GRID - 1)][irnd(0, GRID - 1)] = `${a}-${b}`; ++right; }
                }
            } else {
                if (additionRound === 0) {
                    targetNumber = irnd(2, 5);
                } else {
                    targetNumber = irnd(6, Math.max(6, Math.min(18, effectiveMax)));
                }
                const maxDigit = 20;
                for (let y = 0; y < GRID; ++y)
                    for (let x = 0; x < GRID; ++x) addGrid[x][y] = `${irnd(1, maxDigit)}-${irnd(1, maxDigit)}`;
                let right = 0;
                while (right < 10) {
                    const a = irnd(targetNumber + 1, maxDigit), b = a - targetNumber;
                    if (b >= 1 && b <= maxDigit) { addGrid[irnd(0, GRID - 1)][irnd(0, GRID - 1)] = `${a}-${b}`; ++right; }
                }
            }
        } else if (algebraMode) {
            targetNumber = 0;
            algebraGrid = Array.from({length: GRID}, () => Array(GRID).fill(null));
            const aMax = additionRound === 0 ? 4 : additionRound === 1 ? 5 : 6;
            const xMax = additionRound === 0 ? 6 : additionRound === 1 ? 9 : 10;
            const bMin = additionRound === 0 ? -3 : -5;
            const bMax = additionRound === 0 ? 5 : 6;
            const makeCell = (mutation) => {
                for (let tries = 0; tries < 20; ++tries) {
                    const a = irnd(2, aMax);
                    const x = irnd(2, xMax);
                    let b = irnd(bMin, bMax);
                    if (b === 0) b = 1;
                    const p = makeAlgebraProblem(a, x, b, mutation);
                    if (p) return p;
                }
                return null;
            };
            const used = new Set();
            let placed = 0;
            while (placed < 10) {
                const xPos = irnd(0, GRID - 1), yPos = irnd(0, GRID - 1);
                const key = xPos + ',' + yPos;
                if (used.has(key)) continue;
                const p = makeCell('correct');
                if (!p) continue;
                algebraGrid[xPos][yPos] = p;
                used.add(key);
                placed++;
            }
            const wrongMutations = ['forgotDivide', 'signFlip', 'forgotB', 'offByOne'];
            for (let y = 0; y < GRID; ++y)
                for (let x = 0; x < GRID; ++x) {
                    if (algebraGrid[x][y]) continue;
                    let p = null;
                    for (let tries = 0; tries < 20 && !p; ++tries)
                        p = makeCell(wrongMutations[irnd(0, wrongMutations.length - 1)]);
                    if (p) algebraGrid[x][y] = p;
            }
        } else {
            targetNumber = 42;
            for (let y = 0; y < GRID; ++y)
                for (let x = 0; x < GRID; ++x) grid[x][y] = irnd(2, 100);
        }
        ++boardVersion;
    }

    function startGame(mode) {
        additionMode = mode === 'addition';
        subtractionMode = mode === 'subtraction';
        algebraMode = mode === 'algebra';
        score = 0; shownScore = 0; lives = 3; streak = 0; primesEaten = 0; additionRound = 0;
        lastEatenNumber = 0; lastEatenExpr = '';
        mx = 3; my = 3; dir = 0; eatDir = 0; eat = null; paused = false;
        workOverlay = null; pendingGameOver = false;
        initGameData();
        state = 'game';
        // the count-in, then the game music on the beat after it (ready_go is exactly one bar at the music's tempo)
        Sound.stopMusic();
        Sound.play('ready_go');
        const gen = ++musicGen;
        Sound.setMusic('game_medley', true, Sound.now + 2.4);
        setTimeout(() => { if (gen === musicGen && state !== 'game') Sound.stopMusic(); }, 2500);
    }

    function goMenu(withBack = true) {
        state = 'menu';
        paused = false;
        eat = null;
        workOverlay = null; pendingGameOver = false;
        if (withBack) Sound.play('back');
        ++musicGen;
        Sound.setMusic('menu_tune', true);
    }

    // Plays a sound after a moment, if the game is still being played by then
    function playLater(name, ms) {
        setTimeout(() => { if (state === 'game') Sound.play(name); }, ms);
    }

    function rightBite() {
        score += 10;
        primesEaten++;
        streak++;
        Sound.play(`munch_${irnd(1, 3)}`);
        if (primesEaten >= 10) {             // ten right ones: a fresh board, with a fanfare
            if (additionMode || subtractionMode || algebraMode) additionRound++;
            initGameData();
            Sound.play('round_clear');
            if (additionMode || subtractionMode) playLater('new_target', 1700);
        } else if (streak >= 2) {
            Sound.play(`streak_${Math.min(streak - 1, 8)}`);
        }
    }

    function wrongBite() {
        score -= 10;
        if (lives > 0) lives--;
        streak = 0;
        Sound.play('munch_wrong');
        if (lives === 1) playLater('last_life', 450);
        else if (lives > 1) playLater('life_lost', 450);
    }

    function checkGameOver() {
        if (lives > 0) return;
        const record = score > highScore();
        state = 'over';
        paused = false;
        ++musicGen;
        Sound.setMusic(record ? 'high_score' : 'game_over', false);
        askName(record ? 'New High Score!' : 'Game Over');
    }

    function dismissWorkOverlay() {
        if (!workOverlay) return;
        workOverlay = null;
        if (pendingGameOver) { pendingGameOver = false; checkGameOver(); }
    }

    function eatHere() {
        if (workOverlay) return;
        let problem = null;
        if (algebraMode) {
            problem = algebraGrid[mx][my];
            if (!problem) return;
        }
        const text = algebraMode ? `${problem.eq} x=${problem.claimedX}`
            : additionMode || subtractionMode ? addGrid[mx][my] : (grid[mx][my] ? String(grid[mx][my]) : '');
        if (!text) return;
        eatDir = dir;
        let right;
        if (algebraMode) {
            lastEatenNumber = problem.claimedX;
            lastEatenExpr = `${problem.eq} → x = ${problem.claimedX}`;
            right = problem.claimedX === problem.correctX;
            algebraGrid[mx][my] = null;
        } else if (additionMode) {
            const [a, b] = text.split('+').map(Number);
            lastEatenNumber = targetNumber;
            lastEatenExpr = `${a} + ${b} = ${a + b}`;
            right = a + b === targetNumber;
            addGrid[mx][my] = '';
        } else if (subtractionMode) {
            const [a, b] = text.split('-').map(Number);
            lastEatenNumber = targetNumber;
            lastEatenExpr = `${a} - ${b} = ${a - b}`;
            right = a - b === targetNumber;
            addGrid[mx][my] = '';
        } else {
            const n = grid[mx][my];
            lastEatenNumber = n;
            right = isPrime(n);
            grid[mx][my] = 0;
        }
        ++boardVersion;
        startEatAnim(text, right);
        if (right) rightBite();
        else wrongBite();
        if (algebraMode) {
            workOverlay = {problem, right};
            if (lives <= 0) pendingGameOver = true;
        } else checkGameOver();
    }

    function move(d, repeat) {
        const dx = [0, 0, -1, 1][d], dy = [-1, 1, 0, 0][d];
        const nx = mx + dx, ny = my + dy;
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) {
            if (!repeat) Sound.play('bump');           // walked into the edge of the board
            return;
        }
        mx = nx; my = ny; dir = d;
        Sound.play('step');
    }

    function togglePause() {
        paused = !paused;
        if (paused) { Sound.pauseMusic(); Sound.play('pause'); }
        else { Sound.play('unpause'); Sound.resumeMusic(); }
    }

    // ------------------------------------------------------------------ the eating animation
    function startEatAnim(food, right) {
        const mouth = [[0.5, 0.2, 0, -1], [0.5, 0.55, 0, 1], [0.15, 0.5, -1, 0], [0.85, 0.5, 1, 0]][eatDir];
        const base = Math.atan2(mouth[3], mouth[2]);
        const colors = right ? ['rgb(255,220,60)', 'rgb(255,140,30)', 'rgb(255,255,255)', 'rgb(120,255,90)']
                             : ['rgb(150,150,150)', 'rgb(110,160,90)', 'rgb(200,200,200)'];
        const crumbs = [];
        for (let i = right ? 18 : 10; i > 0; --i) {
            const a = base + rnd(-1.1, 1.1), sp = rnd(1.2, 3.0);
            crumbs.push({x: mouth[0], y: mouth[1], vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1,
                         size: 0.08 + irnd(0, 4) * 0.018, col: colors[irnd(0, colors.length - 1)]});
        }
        eat = {start: now(), cellX: mx, cellY: my, crumbs, spat: right ? '' : food,
               spatVx: eatDir === 2 ? -1.5 : eatDir === 3 ? 1.5 : (irnd(0, 1) ? 1.2 : -1.2)};
    }

    // ------------------------------------------------------------------ the name box (an HTML form over the canvas)
    function askName(title) {
        nameTitle.textContent = title;
        nameInput.value = '';
        nameBox.classList.add('show');
        setTimeout(() => nameInput.focus(), 50);
    }
    function closeName(save) {
        if (!nameBox.classList.contains('show')) return;
        nameBox.classList.remove('show');
        const name = nameInput.value.trim().slice(0, 16);
        if (save && name) {
            highScores.push({name, score});
            highScores.sort((a, b) => b.score - a.score);
            highScores = highScores.slice(0, 10);
            saveScores();
        }
        nameInput.blur();
    }
    nameInput.addEventListener('input', () => Sound.play('name_key'));
    nameInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); closeName(true); }
        if (e.key === 'Escape') { e.preventDefault(); closeName(false); }
        e.stopPropagation();
    });
    document.getElementById('nameOk').addEventListener('click', () => closeName(true));
    document.getElementById('nameSkip').addEventListener('click', () => closeName(false));
    const nameOpen = () => nameBox.classList.contains('show');

    // ------------------------------------------------------------------ screen layout
    let W = 0, H = 0, dpr = 1, s = 1, px = 0, py = 0, touch = false, portrait = false;
    let pad = null;            // the touch controls: {dpad: {x, y, r}, eat: {x, y, r}, pause: {x, y, r}}
    let yard = null;
    let deckPix = null, holoPix = null, boardPix = null, boardPixVersion = -1;

    function layout() {
        layouts++;
        // The canvas fills the window by CSS. Its real size can be a fraction of a CSS pixel (1080 / 2.75 = 392.7)
        // while innerWidth says 393; a bitmap 1 px off is stretched by the browser and the whole game goes soft.
        // So take the exact size: the device-pixel box the browser reports, else the fractional CSS box.
        const r = canvas.getBoundingClientRect();
        W = r.width || window.innerWidth;
        H = r.height || window.innerHeight;
        const vvScale = window.visualViewport ? (window.visualViewport.scale || 1) : 1;
        // The box is trusted only when it agrees with size x pixel ratio: Chrome's phone emulation reports the CSS
        // size there (390x844 on a 3x screen), and a bitmap made from it was drawn at 1x and stretched 3x.
        const ratio0 = window.devicePixelRatio || 1;
        const boxOk = devBox && Math.abs(devBox[0] - W * ratio0) < 1.5 && Math.abs(devBox[1] - H * ratio0) < 1.5;
        if (boxOk && Math.abs(vvScale - 1) < 0.01) {
            canvas.width = devBox[0];
            canvas.height = devBox[1];
        } else {                                 // pinched in: draw finer so the zoom stays sharp
            const ratio = Math.min((window.devicePixelRatio || 1) * vvScale, 6);
            canvas.width = Math.round(W * ratio);
            canvas.height = Math.round(H * ratio);
        }
        dpr = canvas.width / W;
        touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
        portrait = H > W;
        let sky = false;
        if (touch && portrait) {               // the pad and Eat button go below the board
            const ch = Math.min(230, H * 0.27);
            s = Math.min((W - 12) / PW, (H - ch - 12) / PH);
            px = (W - PW * s) / 2;
            py = Math.max(6, (H - ch - PH * s) / 2);
            const cy = H - ch / 2;
            const dr = Math.min(ch * 0.44, W * 0.25), er = Math.min(ch * 0.3, W * 0.16);   // kept apart on narrow phones
            pad = {dpad: {x: dr + 10, y: cy, r: dr}, eat: {x: W - er - 16, y: cy, r: er},
                   pause: {x: 34, y: 30, r: 20}};                                              // top left; sound is top right
        } else if (touch) {                     // phone on its side: the pad on the left, Eat on the right
            const cw = Math.min(240, W * 0.25);
            s = Math.min((W - 2 * cw - 12) / PW, (H - 12) / PH);
            px = (W - PW * s) / 2;
            py = (H - PH * s) / 2;
            pad = {dpad: {x: cw / 2, y: H * 0.58, r: Math.min(cw * 0.45, H * 0.3)}, eat: {x: W - cw / 2, y: H * 0.58, r: Math.min(cw * 0.32, H * 0.2)},
                   pause: {x: 34, y: 30, r: 20}};
        } else {                                // a computer: the board fits the height, with space showing at the top
            // the landing pad and force field reach 56 past the panel at this scale, and space wants ~8% of the top
            s = Math.min((W - 40) / (PW + 112), (H * 0.92) / (PH + 112));
            px = (W - PW * s) / 2;
            py = H - PH * s - 60 * s;
            pad = null;
            sky = true;
        }
        deckPix = holoPix = boardPix = null;
        boardPixVersion = -1;
        if (state !== 'loading') {
            if (!yard) yard = Yard.create(img);
            yard.layout(W, H, dpr, {x: px, y: py, w: PW * s, h: PH * s}, s, sky);
        }
    }
    let resizeTimer = 0;
    const scheduleLayout = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 150); };
    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('orientationchange', scheduleLayout);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleLayout);
    let devBox = null;                       // the canvas's size in device pixels, exact (Chrome, Firefox; not Safari)
    try {
        new ResizeObserver(es => {
            const b = es[0].devicePixelContentBoxSize;
            if (b && b[0]) {
                const nb = [b[0].inlineSize, b[0].blockSize];
                if (!devBox || nb[0] !== devBox[0] || nb[1] !== devBox[1]) { devBox = nb; scheduleLayout(); }
            }
        }).observe(canvas, {box: 'device-pixel-content-box'});
    } catch (e) { /* older browser: the fractional CSS box is used */ }

    // A picture to draw into, at the panel's scale and the screen's sharpness
    function panelCanvas(w, h) {
        const c = document.createElement('canvas');
        c.width = Math.ceil(w * s * dpr);
        c.height = Math.ceil(h * s * dpr);
        const g = c.getContext('2d');
        g.scale(s * dpr, s * dpr);
        return [c, g];
    }
    // Put a panelCanvas on screen pixel for pixel. Drawn through the panel transform it lands at a fractional
    // device-pixel offset (px * dpr) and a slightly wrong size (the ceil), so the browser resamples it and the
    // numbers on it go soft. On phones (dpr like 2.625, s ~ 0.6) that happened nearly every time.
    function blit(g, c) {
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(c, Math.round(px * dpr), Math.round(py * dpr));
        g.restore();
    }

    // ------------------------------------------------------------------ drawing helpers (panel coordinates)
    function holoText(g, text, x, y, font, align = 'center', core = 'rgb(215,250,255)', glow = 'rgba(80,220,255,0.24)') {
        g.font = font;
        g.textAlign = align;
        g.textBaseline = 'middle';
        const m = /(\d+(?:\.\d+)?)px/.exec(font);
        const cssSize = (m ? parseFloat(m[1]) : 16) * s;
        if (cssSize < 13) {           // small text: glow copies only smear the glyphs, draw once
            g.fillStyle = core;
            g.fillText(text, x, y);
            return;
        }
        // The glow is a soft outline behind the letters, not copies of them shifted about: shifted copies sit
        // about one stroke-width off on a phone and read as a blurred double edge.
        g.save();
        g.strokeStyle = glow;
        g.lineJoin = 'round';
        g.lineWidth = 2.5 / Math.max(s, 0.1);    // 2.5 CSS px, any scale
        g.strokeText(text, x, y);
        g.restore();
        g.fillStyle = core;
        g.fillText(text, x, y);
    }

    // The steel deck: 50 px plates, rivets, scuffs. Its seams fall where the pad's outside do (the panel's edge sits
    // 40 px into a plate), so the board and the planet read as one floor.
    function drawDeck(g) {
        if (!deckPix) {
            const [c, d] = panelCanvas(PW, PH);
            d.fillStyle = 'rgb(44,48,58)';
            d.fillRect(0, 0, PW, PH);
            d.strokeStyle = 'rgb(28,30,38)';
            d.lineWidth = 2;
            d.beginPath();
            for (let x = 10; x < PW; x += 50) { d.moveTo(x, 0); d.lineTo(x, PH); }
            for (let y = 10; y < PH; y += 50) { d.moveTo(0, y); d.lineTo(PW, y); }
            d.stroke();
            d.fillStyle = 'rgb(110,116,130)';
            for (let x = -40; x < PW; x += 50)
                for (let y = -40; y < PH; y += 50)
                    for (const [dx, dy] of [[5, 5], [45, 5], [5, 45], [45, 45]]) d.fillRect(x + dx - 1, y + dy - 1, 2, 2);
            d.strokeStyle = 'rgb(56,60,72)';
            d.lineWidth = 1;
            for (let i = 0; i < 40; ++i) {
                const x = rnd(0, PW), y = rnd(0, PH);
                d.beginPath(); d.moveTo(x, y); d.lineTo(x + rnd(-15, 15), y + rnd(-3, 3)); d.stroke();
            }
            deckPix = c;
        }
        blit(g, deckPix);
    }

    function roundRect(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r);
        g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r);
        g.arcTo(x, y, x + w, y, r);
        g.closePath();
    }

    // A hologram panel over the deck: dark glass, scan lines, a band of light sweeping down, a glowing frame
    function drawHolo(g, t) {
        const x = 20, y = 20, w = PW - 40, h = PH - 40;
        if (!holoPix) {
            const [c, d] = panelCanvas(PW, PH);
            d.fillStyle = 'rgba(6,16,30,0.9)';
            roundRect(d, x, y, w, h, 14);
            d.fill();
            d.fillStyle = 'rgba(80,220,255,0.05)';
            for (let yy = y + 4; yy < y + h - 4; yy += 3) d.fillRect(x + 4, yy, w - 8, 1);
            holoPix = c;
        }
        blit(g, holoPix);
        g.save();
        roundRect(g, x + 4, y + 4, w - 8, h - 8, 12);
        g.clip();
        const sweep = y + ((t * 110) % (h + 120)) - 60;
        const band = g.createLinearGradient(0, sweep - 50, 0, sweep + 50);
        band.addColorStop(0, 'rgba(80,220,255,0)');
        band.addColorStop(0.5, 'rgba(80,220,255,0.1)');
        band.addColorStop(1, 'rgba(80,220,255,0)');
        g.fillStyle = band;
        g.fillRect(x, sweep - 50, w, 100);
        g.restore();
        const flicker = 0.85 + 0.15 * Math.sin(t * 9) * Math.sin(t * 2.3);
        g.lineWidth = 10;
        g.strokeStyle = `rgba(80,220,255,${0.18 * flicker})`;
        roundRect(g, x, y, w, h, 14);
        g.stroke();
        g.lineWidth = 2;
        g.strokeStyle = `rgba(120,235,255,${0.86 * flicker})`;
        g.stroke();
        g.strokeStyle = 'rgb(200,250,255)';             // corner brackets
        g.lineWidth = 3;
        const k = 26, o = 8;
        for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x + w, y + h, -1, -1], [x, y + h, 1, -1]]) {
            g.beginPath();
            g.moveTo(cx + sx * o + sx * k, cy + sy * o);
            g.lineTo(cx + sx * o, cy + sy * o);
            g.lineTo(cx + sx * o, cy + sy * o + sy * k);
            g.stroke();
        }
    }

    // ------------------------------------------------------------------ buttons
    let hoverId = null;
    function buttons() {
        const b = (id, label, y, x = 220, w = 200, h = 54) => ({id, label, x, y, w, h});
        switch (state) {
            case 'menu': {
                const list = [b('new', 'New Game', 430), b('settings', 'Settings', 496), b('scores', 'High Scores', 562)];
                if (document.fullscreenEnabled) list.push(b('full', document.fullscreenElement ? 'Exit Full Screen' : 'Full Screen', 628));
                return list;
            }
            case 'mode': return [b('prime', 'Prime Numbers', 430), b('addition', 'Addition', 496), b('subtraction', 'Subtraction', 562), b('algebra', 'Linear Equations', 628), b('back', 'Back', 694)];
            case 'settings': return [b('minus', '\u2212', 360, 170, 80, 64), b('plus', '+', 360, 390, 80, 64), b('inc', 'Incremental', 460, 280, 200, 64), b('back', 'Back', 700)];
            case 'scores': return [b('back', 'Back', 740)];
            case 'over': return nameOpen() ? [] : [b('menu', 'Menu', 750)];
            case 'game': return paused ? [b('resume', 'Resume', 400), b('quit', 'Quit to Menu', 470)] : [];
            default: return [];
        }
    }

    function press(id) {
        Sound.play('select');
        switch (id) {
            case 'new': state = 'mode'; break;
            case 'settings': state = 'settings'; break;
            case 'scores': state = 'scores'; break;
            case 'full': toggleFullscreen(); break;
            case 'prime': startGame('prime'); break;
            case 'addition': startGame('addition'); break;
            case 'subtraction': startGame('subtraction'); break;
            case 'algebra': startGame('algebra'); break;
            case 'back': if (state === 'mode' || state === 'settings' || state === 'scores') { state = 'menu'; Sound.play('back'); } break;
            case 'minus': maxTarget = Math.max(5, maxTarget - 1); localStorage.setItem('mm_maxTarget', maxTarget); break;
            case 'plus': maxTarget = Math.min(20, maxTarget + 1); localStorage.setItem('mm_maxTarget', maxTarget); break;
            case 'inc': incrementalMode = !incrementalMode; localStorage.setItem('mm_incremental', incrementalMode); break;
            case 'menu': goMenu(); break;
            case 'resume': togglePause(); break;
            case 'quit': goMenu(); break;
        }
    }

    function drawButton(g, bt, t) {
        const hot = bt.id === hoverId;
        g.fillStyle = hot ? 'rgba(30,85,115,0.92)' : 'rgba(10,30,50,0.85)';
        roundRect(g, bt.x, bt.y, bt.w, bt.h, 7);
        g.fill();
        g.lineWidth = hot ? 6 : 4;
        g.strokeStyle = `rgba(80,220,255,${hot ? 0.3 : 0.15})`;
        g.stroke();
        g.lineWidth = 2;
        g.strokeStyle = hot ? 'rgb(168,240,255)' : 'rgb(80,220,255)';
        g.stroke();
        const big = bt.label.length <= 2;
        holoText(g, bt.label, bt.x + bt.w / 2, bt.y + bt.h / 2 + 1, `bold ${big ? 34 : 19}px Arial, sans-serif`, 'center',
                 hot ? '#ffffff' : 'rgb(200,246,255)');
    }

    function toggleFullscreen() {
        if (!document.fullscreenEnabled) return;
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(() => {});
    }

    // ------------------------------------------------------------------ the screens
    function drawTitle(g, y, size) {
        const l = img.title_left, r = img.title_right, tt = img.title;
        if (l.naturalWidth) g.drawImage(l, PW / 2 - size - 28, y, size, size);
        if (r.naturalWidth) g.drawImage(r, PW / 2 + 28, y, size, size);
        if (tt.naturalWidth) {
            const w = size * 1.4, h = w * tt.naturalHeight / tt.naturalWidth;
            g.drawImage(tt, (PW - w) / 2, y, w, h);
        }
    }

    function drawPanel(g, t) {
        drawDeck(g);
        if (state === 'game') drawBoard(g, t);
        else drawHolo(g, t);
        if (state === 'splash' || state === 'loading') {
            drawTitle(g, 110, 210);
            const msg = state === 'loading' ? 'Loading\u2026' : (touch ? 'Tap to start' : 'Click or press any key to start');
            const a = state === 'loading' ? 1 : 0.55 + 0.45 * Math.sin(t * 3);
            holoText(g, msg, PW / 2, 520, 'bold 26px Arial, sans-serif', 'center', `rgba(215,250,255,${a})`);
            holoText(g, 'Eat the right numbers. Dodge the wrong ones.', PW / 2, 600, '16px Arial, sans-serif', 'center', 'rgb(170,215,230)');
        } else if (state === 'menu') {
            drawTitle(g, 90, 210);
        } else if (state === 'mode') {
            drawTitle(g, 90, 210);
            holoText(g, 'Choose a game', PW / 2, 380, 'bold 24px Arial, sans-serif');
        } else if (state === 'settings') {
            holoText(g, 'Settings', PW / 2, 120, 'bold 32px Arial, sans-serif');
            holoText(g, 'Max Target Number', PW / 2, 220, 'bold 22px Arial, sans-serif');
            holoText(g, String(maxTarget), PW / 2, 280, 'bold 48px Arial, sans-serif', 'center', 'rgb(255,240,170)', 'rgba(255,190,60,0.24)');
            holoText(g, 'The highest target in the Addition game', PW / 2, 340, '16px Arial, sans-serif', 'center', 'rgb(170,215,230)');
            if (maxTarget > 18) holoText(g, '(two digits make 18 at most, so above 18 plays as 18)', PW / 2, 370, '14px Arial, sans-serif', 'center', 'rgb(170,215,230)');
            holoText(g, 'Incremental Mode', PW / 2, 540, 'bold 22px Arial, sans-serif');
            holoText(g, incrementalMode ? 'ON' : 'OFF', PW / 2, 600, 'bold 36px Arial, sans-serif', 'center', incrementalMode ? 'rgb(120,255,120)' : 'rgb(255,170,120)');
            holoText(g, incrementalMode ? 'Targets grow each round, max target ignored' : 'Use fixed Max Target Number', PW / 2, 640, '16px Arial, sans-serif', 'center', 'rgb(170,215,230)');
        } else if (state === 'scores') {
            holoText(g, 'Top 10 High Scores', PW / 2, 80, 'bold 30px Arial, sans-serif');
            for (let i = 0; i < 10; ++i) {
                const e = highScores[i];
                holoText(g, `${i + 1}.`, 150, 150 + i * 52, 'bold 22px Arial, sans-serif', 'right');
                holoText(g, e ? e.name : '---', 170, 150 + i * 52, '22px Arial, sans-serif', 'left');
                holoText(g, e ? String(e.score) : '0', 490, 150 + i * 52, 'bold 22px Arial, sans-serif', 'right');
            }
        } else if (state === 'over') {
            const go = img.game_over;
            let y = 60;
            if (go.naturalWidth) {
                const w = 560, h = w * go.naturalHeight / go.naturalWidth;
                g.drawImage(go, (PW - w) / 2, y, w, h);
                y += h;
            }
            holoText(g, `Final Score: ${score}`, PW / 2, y + 50, 'bold 28px Arial, sans-serif', 'center', 'rgb(255,240,170)', 'rgba(255,190,60,0.24)');
            holoText(g, 'Top 10 High Scores', PW / 2, y + 100, 'bold 20px Arial, sans-serif');
            highScores.forEach((e, i) => holoText(g, `${i + 1}. ${e.name} - ${e.score}`, PW / 2, y + 136 + i * 28, '17px Arial, sans-serif'));
        }
        for (const bt of buttons()) drawButton(g, bt, t);
    }

    // Pause overlay showing the work for the equation just eaten: every step, the bad one in red.
    function drawWorkOverlay(g, t) {
        const {problem, right} = workOverlay;
        g.fillStyle = 'rgba(0,0,0,0.75)';
        g.fillRect(0, 0, PW, PH);
        const x = 40, y = 150, w = PW - 80, h = 540;
        g.fillStyle = 'rgba(6,16,30,0.95)';
        roundRect(g, x, y, w, h, 14); g.fill();
        g.lineWidth = 2; g.strokeStyle = 'rgb(80,220,255)'; g.stroke();
        holoText(g, right ? 'Correct bite!' : 'Wrong bite!', PW / 2, y + 45, 'bold 32px Arial, sans-serif', 'center', right ? 'rgb(120,255,120)' : 'rgb(255,120,120)');
        holoText(g, problem.eq, PW / 2, y + 100, 'bold 28px Arial, sans-serif');
        let sy = y + 160;
        problem.steps.forEach((step, i) => {
            if (step.bad) {
                g.fillStyle = 'rgba(255,60,60,0.18)';
                roundRect(g, x + 30, sy - 24, w - 60, 56, 8); g.fill();
            }
            holoText(g, `${i + 1}. ${step.text}`, x + 50, sy, 'bold 22px Arial, sans-serif', 'left', step.bad ? 'rgb(255,170,170)' : 'rgb(215,250,255)');
            holoText(g, step.note, x + 50, sy + 28, '15px Arial, sans-serif', 'left', step.bad ? 'rgb(255,140,140)' : 'rgb(170,215,230)');
            sy += 62;
        });
        const verdict = right ? `x = ${problem.correctX} — correct.` : `Correct answer: x = ${problem.correctX}. You ate x = ${problem.claimedX}.`;
        holoText(g, verdict, PW / 2, y + 410, 'bold 20px Arial, sans-serif', 'center', right ? 'rgb(120,255,120)' : 'rgb(255,240,170)');
        const hint = touch ? 'Tap to continue' : 'Press any key to continue';
        const a = 0.55 + 0.45 * Math.sin(t * 3);
        holoText(g, hint, PW / 2, y + 470, 'bold 18px Arial, sans-serif', 'center', `rgba(215,250,255,${a})`);
    }

    // The board: dark plates set into the deck with glowing seams, the HUD lit up, the muncher, the eating animation
    function drawBoard(g, t) {
        if (!boardPix || boardPixVersion !== boardVersion) {     // plates and numbers: drawn again only when they change
            const [c, d] = panelCanvas(PW, PH);
            const gw = GRID * CELL;
            d.fillStyle = 'rgb(12,14,20)';
            d.fillRect(GX - 6, GY - 6, gw + 12, gw + 12);
            for (let y = 0; y < GRID; ++y)
                for (let x = 0; x < GRID; ++x) {
                    const l = GX + x * CELL + 3, tp = GY + y * CELL + 3, w = CELL - 6;
                    d.fillStyle = 'rgb(24,27,36)';
                    d.fillRect(l, tp, w, w);
                    d.lineWidth = 2;
                    d.strokeStyle = 'rgb(62,68,84)';          // lit top and left edges
                    d.beginPath(); d.moveTo(l, tp + w); d.lineTo(l, tp); d.lineTo(l + w, tp); d.stroke();
                    d.strokeStyle = 'rgb(10,11,16)';          // shadowed bottom and right
                    d.beginPath(); d.moveTo(l + w, tp); d.lineTo(l + w, tp + w); d.lineTo(l, tp + w); d.stroke();
                    d.fillStyle = 'rgb(70,76,92)';
                    for (const [rx, ry] of [[6, 6], [w - 6, 6], [6, w - 6], [w - 6, w - 6]]) d.fillRect(l + rx - 1, tp + ry - 1, 2, 2);
                }
            for (let y = 0; y < GRID; ++y)
                for (let x = 0; x < GRID; ++x) {
                    if (algebraMode) {
                        const p = algebraGrid[x][y];
                        if (p) {
                            holoText(d, p.eq, GX + x * CELL + CELL / 2, GY + y * CELL + CELL / 2 - 13, 'bold 16px Arial, sans-serif');
                            holoText(d, `x = ${p.claimedX}`, GX + x * CELL + CELL / 2, GY + y * CELL + CELL / 2 + 13, 'bold 16px Arial, sans-serif');
                        }
                    } else {
                    const text = (additionMode || subtractionMode) ? addGrid[x][y] : (grid[x][y] ? String(grid[x][y]) : '');
                    if (text) holoText(d, text, GX + x * CELL + CELL / 2, GY + y * CELL + CELL / 2 + 1, 'bold 21px Arial, sans-serif');
                    }
                }
            boardPix = c;
            boardPixVersion = boardVersion;
        }
        blit(g, boardPix);
        const gw = GRID * CELL, pulse = 0.75 + 0.25 * Math.sin(t * 1.8);
        for (const [w, a] of [[4, 60], [1.5, 170]]) {
            g.strokeStyle = `rgba(80,220,255,${a * pulse / 255})`;
            g.lineWidth = w;
            g.beginPath();
            for (let i = 0; i <= GRID; ++i) {
                g.moveTo(GX + i * CELL, GY); g.lineTo(GX + i * CELL, GY + gw);
                g.moveTo(GX, GY + i * CELL); g.lineTo(GX + gw, GY + i * CELL);
            }
            g.stroke();
        }

        // the HUD
        holoText(g, `Score: ${shownScore}`, 20, 28, 'bold 21px Arial, sans-serif', 'left');
        holoText(g, `High: ${highScore()}`, PW - 20, 28, 'bold 21px Arial, sans-serif', 'right');
        if (additionMode || subtractionMode) holoText(g, `Target: ${targetNumber}`, PW / 2, 28, 'bold 25px Arial, sans-serif', 'center', 'rgb(255,240,170)', 'rgba(255,190,60,0.24)');
        for (let i = 0; i < 3; ++i) {                          // lives: lit pink-red, spent ones dark
            const lx = 20 + i * 30, ly = 52;
            if (i < lives) {
                g.fillStyle = 'rgba(255,70,110,0.27)';
                roundRect(g, lx - 4, ly - 4, 28, 28, 6); g.fill();
                g.fillStyle = 'rgb(255,80,120)';
                roundRect(g, lx, ly, 20, 20, 3); g.fill();
            } else {
                g.fillStyle = 'rgb(20,22,30)';
                roundRect(g, lx, ly, 20, 20, 3); g.fill();
                g.strokeStyle = 'rgb(90,96,112)'; g.lineWidth = 1.5; g.stroke();
            }
        }
        const how = touch ? 'Move with the pad, Eat to eat.' : 'Move with arrows, Space to eat, P to pause.';
        holoText(g, `${how} ${additionMode ? 'Find sums that make the Target!' : subtractionMode ? 'Find differences that make the Target!' : algebraMode ? 'Eat equations solved correctly!' : 'Eat prime numbers!'}`, PW / 2, 94, '14px Arial, sans-serif', 'center', 'rgb(170,215,230)');
        if (additionMode || subtractionMode || algebraMode) {
            if (lastEatenExpr) holoText(g, lastEatenExpr, PW / 2, 760, 'bold 22px Arial, sans-serif');
        } else if (lastEatenNumber) {                          // the factors of what was just eaten, in columns
            const lines = [];
            for (let i = 1; i * i <= lastEatenNumber; ++i)
                if (lastEatenNumber % i === 0) lines.push(`${i} \u00D7 ${lastEatenNumber / i} = ${lastEatenNumber}`);
            holoText(g, `Factors of ${lastEatenNumber}:`, 20, 738, 'bold 15px Arial, sans-serif', 'left');
            lines.forEach((line, i) => holoText(g, line, 20 + Math.floor(i / 4) * 150, 762 + (i % 4) * 19, '14px Arial, sans-serif', 'left'));
        }

        // the muncher, squashing and stretching on a bite
        const age = eat ? now() - eat.start : EAT_ANIM_S;
        const animOn = eat && age < EAT_ANIM_S;
        const mouthOpen = animOn && age < 0.25;
        let sx = 1, sy = 1;
        if (animOn && age < 0.4) {
            const wob = Math.cos(2 * Math.PI * age / 0.3) * Math.exp(-age / 0.12);
            sy = 1 - 0.22 * wob;
            sx = 1 + 0.15 * wob;
        }
        const d = mouthOpen ? eatDir : dir;
        const name = ['up', 'down', 'left', 'right'][d] + (mouthOpen && d !== 0 ? '_open' : '');
        const pic = img[name], size = CELL - 4;
        const mxp = GX + mx * CELL + 2, myp = GY + my * CELL + 2;
        if (pic && pic.naturalWidth) g.drawImage(pic, mxp + size * (1 - sx) / 2, myp + size * (1 - sy), size * sx, size * sy);
        if (!additionMode && grid[mx][my]) {
            g.font = 'bold 21px Arial, sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = '#000';
            g.fillText(String(grid[mx][my]), GX + mx * CELL + CELL / 2, GY + my * CELL + CELL / 2 + 1);
        }
        if (animOn) {        // the food: thrown out along a curve, fading at the end
            const grav = 7;
            const fade = age < 0.35 ? 1 : Math.max(0, 1 - (age - 0.35) / (EAT_ANIM_S - 0.35));
            const cx = GX + eat.cellX * CELL, cy = GY + eat.cellY * CELL;
            g.globalAlpha = fade;
            for (const c of eat.crumbs) {
                const x = c.x + c.vx * age, y = c.y + c.vy * age + 0.5 * grav * age * age, sz = c.size * CELL;
                g.fillStyle = c.col;
                g.fillRect(cx + x * CELL - sz / 2, cy + y * CELL - sz / 2, sz, sz);
            }
            if (eat.spat) {  // a wrong answer, spat back out, spinning away
                g.save();
                g.translate(cx + (0.5 + eat.spatVx * age) * CELL, cy + (0.4 - 1.8 * age + 0.5 * grav * age * age) * CELL);
                g.rotate(eat.spatVx * 400 * age * Math.PI / 180);
                g.font = 'bold 20px Arial, sans-serif';
                g.textAlign = 'center';
                g.textBaseline = 'middle';
                g.fillStyle = 'rgb(255,90,90)';
                g.fillText(eat.spat, 0, 0);
                g.restore();
            }
            g.globalAlpha = 1;
        }
        if (paused) {
            g.fillStyle = 'rgba(0,0,0,0.63)';
            g.fillRect(0, 0, PW, PH);
            holoText(g, 'PAUSED', PW / 2, 320, 'bold 52px Arial, sans-serif');
        }
        if (workOverlay) drawWorkOverlay(g, t);
    }

    // The on-screen pad, Eat and pause buttons, for touch screens while playing
    function drawPad(g) {
        if (!pad || state !== 'game') return;
        const {dpad, eat: e, pause} = pad;
        g.save();
        g.fillStyle = 'rgba(6,16,30,0.7)';
        g.beginPath(); g.arc(dpad.x, dpad.y, dpad.r, 0, Math.PI * 2); g.fill();
        g.lineWidth = 2;
        g.strokeStyle = 'rgba(80,220,255,0.8)';
        g.stroke();
        const arm = dpad.r * 0.62, tri = dpad.r * 0.22;
        g.fillStyle = 'rgb(200,246,255)';
        for (const [ax, ay] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const cx = dpad.x + ax * arm, cy = dpad.y + ay * arm;
            g.beginPath();
            g.moveTo(cx + ax * tri, cy + ay * tri);
            g.lineTo(cx - ay * tri - ax * tri * 0.6, cy + ax * tri - ay * tri * 0.6);
            g.lineTo(cx + ay * tri - ax * tri * 0.6, cy - ax * tri - ay * tri * 0.6);
            g.closePath(); g.fill();
        }
        g.fillStyle = 'rgba(90,255,130,0.25)';
        g.beginPath(); g.arc(e.x, e.y, e.r, 0, Math.PI * 2); g.fill();
        g.lineWidth = 3;
        g.strokeStyle = 'rgb(90,255,130)';
        g.stroke();
        g.font = `bold ${Math.round(e.r * 0.5)}px Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#eaffef';
        g.fillText('EAT', e.x, e.y + 1);
        g.fillStyle = 'rgba(6,16,30,0.7)';
        g.beginPath(); g.arc(pause.x, pause.y, pause.r, 0, Math.PI * 2); g.fill();
        g.lineWidth = 2;
        g.strokeStyle = 'rgba(80,220,255,0.8)';
        g.stroke();
        g.fillStyle = 'rgb(200,246,255)';
        g.fillRect(pause.x - 7, pause.y - 8, 5, 16);
        g.fillRect(pause.x + 2, pause.y - 8, 5, 16);
        g.restore();
    }

    // The sound on/off button, top right of the screen
    const muteBtn = () => ({x: W - 34, y: 30, r: 20});
    function drawMute(g) {
        if (state === 'loading') return;
        const b = muteBtn();
        g.fillStyle = 'rgba(6,16,30,0.7)';
        g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = 'rgba(80,220,255,0.8)';
        g.stroke();
        g.fillStyle = 'rgb(200,246,255)';           // a little speaker
        g.beginPath();
        g.moveTo(b.x - 9, b.y - 4); g.lineTo(b.x - 4, b.y - 4); g.lineTo(b.x + 2, b.y - 9);
        g.lineTo(b.x + 2, b.y + 9); g.lineTo(b.x - 4, b.y + 4); g.lineTo(b.x - 9, b.y + 4);
        g.closePath(); g.fill();
        g.strokeStyle = 'rgb(200,246,255)';
        g.lineWidth = 2;
        if (Sound.muted) {
            g.beginPath(); g.moveTo(b.x + 5, b.y - 5); g.lineTo(b.x + 12, b.y + 5); g.moveTo(b.x + 12, b.y - 5); g.lineTo(b.x + 5, b.y + 5); g.stroke();
        } else {
            g.beginPath(); g.arc(b.x + 3, b.y, 6, -0.9, 0.9); g.stroke();
            g.beginPath(); g.arc(b.x + 3, b.y, 10, -0.9, 0.9); g.stroke();
        }
    }

    // ------------------------------------------------------------------ the loop
    let lastTick = 0;
    // Every frame redraws the whole screen, so hold it to 60 a second: a 240 Hz display would ask for 240 and
    // keep the graphics chip flat out, even at the menu.
    const FRAME_MS = 1000 / 60;
    let nextFrame = 0;
    function frame(ts) {
        requestAnimationFrame(frame);
        if (ts < nextFrame - 2) return;           // not due yet (2 ms of slack, so a 60 Hz screen never skips one)
        nextFrame = ts - nextFrame > FRAME_MS ? ts + FRAME_MS : nextFrame + FRAME_MS;
        const t = now();
        if (t - lastTick >= 0.05) {                // the score counts toward the real one, 2 a tick, with a soft tick
            lastTick = t;
            if (state !== 'game') shownScore = score;
            else if (shownScore !== score) {
                const diff = score - shownScore;
                shownScore += Math.sign(diff) * Math.min(Math.abs(diff), 2);
                Sound.play('score_tick');
            }
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (yard) {
            yard.tick(t);
            yard.draw(ctx, t);
        } else {
            ctx.fillStyle = 'rgb(30,26,40)';
            ctx.fillRect(0, 0, W, H);
        }
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(s, s);
        drawPanel(ctx, t);
        ctx.restore();
        drawPad(ctx);
        drawMute(ctx);
        if (DEBUG) drawDebug(ctx);
    }

    // ?debug=1 in the address: the numbers the screen is built from, to compare blurry vs sharp on a phone
    const DEBUG = /[?&]debug=1/.test(location.search);
    let layouts = 0;
    function drawDebug(g) {
        const vv = window.visualViewport;
        const r = canvas.getBoundingClientRect();
        const lines = [
            `layouts ${layouts}  devBox ${devBox ? devBox.join('x') : 'none'}`,
            `inner ${window.innerWidth}x${window.innerHeight}  rect ${r.width.toFixed(2)}x${r.height.toFixed(2)}`,
            `vv ${vv ? vv.width.toFixed(2) + 'x' + vv.height.toFixed(2) + ' @' + vv.scale.toFixed(3) : 'none'}`,
            `devicePixelRatio ${window.devicePixelRatio}  dpr ${dpr.toFixed(4)}`,
            `canvas ${canvas.width}x${canvas.height}  css ${canvas.clientWidth}x${canvas.clientHeight}`,
            `s ${s.toFixed(4)}  px ${px.toFixed(2)} py ${py.toFixed(2)}`,
        ];
        g.save();
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = 'rgba(0,0,0,0.75)';
        g.fillRect(0, 60, 300, lines.length * 15 + 8);
        g.fillStyle = '#ff0';
        g.font = '11px monospace';
        g.textAlign = 'left';
        g.textBaseline = 'top';
        lines.forEach((l, i) => g.fillText(l, 5, 64 + i * 15));
        g.restore();
    }

    // ------------------------------------------------------------------ input
    const toPanel = (x, y) => [(x - px) / s, (y - py) / s];
    const hit = (bt, x, y) => x >= bt.x && x <= bt.x + bt.w && y >= bt.y && y <= bt.y + bt.h;
    const inCircle = (c, x, y) => Math.hypot(x - c.x, y - c.y) <= c.r;

    function begin() {                 // the first tap or key: sound on, then the menu straight away
        if (state !== 'splash') return;
        Sound.unlock();                // switches sound on now; each sound (the menu tune too) starts once it's decoded
        if (touch && document.fullscreenEnabled && !document.fullscreenElement)
            document.documentElement.requestFullscreen().catch(() => {});
        goMenu(false);
    }

    let repeat = null;                 // holding a direction on the pad repeats it, like holding an arrow key
    function stopRepeat() { if (repeat) { clearTimeout(repeat); repeat = null; } }
    function holdMove(d) {
        stopRepeat();
        move(d, false);
        const again = () => { if (state === 'game' && !paused) move(d, true); repeat = setTimeout(again, 130); };
        repeat = setTimeout(again, 320);
    }

    canvas.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (nameOpen()) return;
        if (workOverlay) { dismissWorkOverlay(); return; }
        Sound.unlock();
        const x = e.clientX, y = e.clientY;
        if (state === 'splash') { begin(); return; }
        if (inCircle(muteBtn(), x, y)) { Sound.setMuted(!Sound.muted); return; }
        if (pad && state === 'game') {
            if (inCircle(pad.pause, x, y)) { togglePause(); return; }
            if (!paused && inCircle(pad.eat, x, y)) { eatHere(); return; }
            if (!paused && inCircle(pad.dpad, x, y)) {
                const dx = x - pad.dpad.x, dy = y - pad.dpad.y;
                holdMove(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 2 : 3) : (dy < 0 ? 0 : 1));
                return;
            }
        }
        const [qx, qy] = toPanel(x, y);
        const bt = buttons().find(b => hit(b, qx, qy));
        if (bt) press(bt.id);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => canvas.addEventListener(n, stopRepeat));
    canvas.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse') return;
        const [qx, qy] = toPanel(e.clientX, e.clientY);
        const bt = buttons().find(b => hit(b, qx, qy));
        const id = bt ? bt.id : null;
        if (id && id !== hoverId) Sound.play('hover');
        hoverId = id;
        canvas.style.cursor = id || inCircle(muteBtn(), e.clientX, e.clientY) ? 'pointer' : 'default';
    });

    window.addEventListener('keydown', e => {
        if (nameOpen()) return;
        const k = e.key;
        if (workOverlay) { dismissWorkOverlay(); e.preventDefault(); return; }
        if (state === 'splash') { begin(); return; }
        if (k === 'm' || k === 'M') { Sound.setMuted(!Sound.muted); return; }
        if (k === 'f' || k === 'F') { toggleFullscreen(); return; }
        if (k === 'Escape') {
            if (state === 'mode' || state === 'settings' || state === 'scores') { state = 'menu'; Sound.play('back'); }
            else if (state === 'over') goMenu();
            else if (state === 'game') togglePause();     // the pause screen has Quit to Menu
            return;
        }
        if (state === 'settings' && (k === 'ArrowUp' || k === 'ArrowDown')) { press(k === 'ArrowUp' ? 'plus' : 'minus'); e.preventDefault(); return; }
        if (state !== 'game') {
            if (k === 'Enter' && state === 'over') goMenu();
            return;
        }
        if ((k === 'p' || k === 'P') && !e.repeat) { togglePause(); return; }
        if (paused) return;
        const dirs = {ArrowUp: 0, w: 0, W: 0, ArrowDown: 1, s: 1, S: 1, ArrowLeft: 2, a: 2, A: 2, ArrowRight: 3, d: 3, D: 3};
        if (k in dirs) { move(dirs[k], e.repeat); e.preventDefault(); return; }
        if (k === ' ' || k === 'Enter') { eatHere(); e.preventDefault(); }
    });

    // ------------------------------------------------------------------ start
    layout();
    requestAnimationFrame(frame);
    loaded.then(() => {
        // give the loading screen a frame to show, then build the planet (the slow part) and wait for a tap
        setTimeout(() => {
            state = 'splash';
            layout();
        }, 30);
    });
})();
