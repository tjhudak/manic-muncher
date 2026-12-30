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
    const GX = 20, GY = 132;            // the board: 600px wide at (20, 132); cell size is 600 / boardSize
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
    let state = 'loading';     // loading, splash, menu, mode, math, words, settings, scores, game, over
    let grid = [], addGrid = [], algebraGrid = [], ooGrid = [], wordGrid = [];
    let additionMode = false, subtractionMode = false, algebraMode = false, ooMode = false, wordMode = false, targetNumber = 0, primesEaten = 0, additionRound = 0;
    let boardSize = 4;   // 4 for all math modes, 2 for sight words
    let wordSentence = '', wordTarget = null, wordCorrectWord = '';
    let workOverlay = null, pendingGameOver = false;
    let maxTarget = Math.min(20, Math.max(5, parseInt(localStorage.getItem('mm_maxTarget') || '10', 10)));
    let incrementalMode = localStorage.getItem('mm_incremental') !== 'false';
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
            if (wrongMid % a !== 0 || wrongMid / a === x) return null;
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
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${mid}`, note: b >= 0 ? `Subtract ${b} from both sides` : `Add ${-b} to both sides`, bad: false},
                {text: `x = ${claimed}`, note: `Division slip: ${mid} ÷ ${a} is ${x}, not ${claimed}`, bad: true},
            ];
        } else return null;
        return {a, b, c, x, correctX: x, claimedX: claimed, eq, steps, mutation};
    }

    // Incremental tier 1: a(x + b) = c — distribute first, then undo as before.
    function makeAlgebraTier1(a, x, b, mutation) {
        const c = a * (x + b);
        const eq = `${a}(x${b >= 0 ? '+' + b : '-' + Math.abs(b)})=${c}`;
        const expanded = `${a}x${b >= 0 ? '+' + a * b : '-' + a * Math.abs(b)}=${c}`;
        const mid = c - a * b; // a*x
        const subNote = b >= 0 ? `Subtract ${a * b} from both sides` : `Add ${-a * b} to both sides`;
        let claimed, steps;
        if (mutation === 'correct') {
            claimed = x;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: expanded, note: `Distribute ${a}`, bad: false},
                {text: `${a}x = ${mid}`, note: subNote, bad: false},
                {text: `x = ${x}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'forgotDistribute') {
            if ((c - b) % a !== 0 || (c - b) / a === x) return null;
            claimed = (c - b) / a;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${c - b}`, note: `Treated ${a}(x${b >= 0 ? '+' + b : '-' + Math.abs(b)}) as ${a}x${b >= 0 ? '+' + b : '-' + Math.abs(b)} — forgot to distribute`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'signFlip') {
            const wrongMid = c + a * b;
            if (wrongMid % a !== 0 || wrongMid / a === x) return null;
            claimed = wrongMid / a;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: expanded, note: `Distribute ${a}`, bad: false},
                {text: `${a}x = ${wrongMid}`, note: b >= 0 ? `Should subtract ${a * b}, not add it` : `Should add ${-a * b}, not subtract it`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'forgotDivide') {
            claimed = mid;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: expanded, note: `Distribute ${a}`, bad: false},
                {text: `${a}x = ${mid}`, note: subNote, bad: false},
                {text: `x = ${claimed}`, note: `Forgot to divide by ${a}`, bad: true},
            ];
        } else if (mutation === 'offByOne') {
            claimed = x + (irnd(0, 1) ? 1 : -1);
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: expanded, note: `Distribute ${a}`, bad: false},
                {text: `${a}x = ${mid}`, note: subNote, bad: false},
                {text: `x = ${claimed}`, note: `Division slip: ${mid} ÷ ${a} is ${x}, not ${claimed}`, bad: true},
            ];
        } else return null;
        return {a, b, c, x, correctX: x, claimedX: claimed, eq, steps, mutation};
    }

    // Incremental tier 2: ax + b = dx + e — variable on both sides, combine first.
    function makeAlgebraTier2(a, d, x, b, mutation) {
        if (a <= d) return null;
        const diff = a - d;
        const e = diff * x + b;
        const eq = `${a}x${b >= 0 ? '+' + b : '-' + Math.abs(b)}=${d}x${e >= 0 ? '+' + e : '-' + Math.abs(e)}`;
        const combined = `${diff}x${b >= 0 ? '+' + b : '-' + Math.abs(b)}=${e}`;
        const mid = e - b; // diff*x
        const subNote = b >= 0 ? `Subtract ${b} from both sides` : `Add ${-b} to both sides`;
        let claimed, steps;
        if (mutation === 'correct') {
            claimed = x;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: combined, note: `Subtract ${d}x from both sides`, bad: false},
                {text: `${diff}x = ${mid}`, note: subNote, bad: false},
                {text: `x = ${x}`, note: `Divide both sides by ${diff}`, bad: false},
            ];
        } else if (mutation === 'forgotDx') {
            if ((e - b) % a !== 0 || (e - b) / a === x) return null;
            claimed = (e - b) / a;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${e - b}`, note: `Skipped subtracting ${d}x — forgot the variable on the right`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'forgotCombine') {
            if (e % a !== 0 || e / a === x) return null;
            claimed = e / a;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${e}`, note: `Skipped subtracting ${d}x and ${b}`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'signFlip') {
            const wrongMid = e + b;
            if (wrongMid % diff !== 0 || wrongMid / diff === x) return null;
            claimed = wrongMid / diff;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: combined, note: `Subtract ${d}x from both sides`, bad: false},
                {text: `${diff}x = ${wrongMid}`, note: b >= 0 ? `Should subtract ${b}, not add it` : `Should add ${-b}, not subtract it`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${diff}`, bad: false},
            ];
        } else if (mutation === 'forgotDivide') {
            claimed = mid;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: combined, note: `Subtract ${d}x from both sides`, bad: false},
                {text: `${diff}x = ${mid}`, note: subNote, bad: false},
                {text: `x = ${claimed}`, note: `Forgot to divide by ${diff}`, bad: true},
            ];
        } else if (mutation === 'offByOne') {
            claimed = x + (irnd(0, 1) ? 1 : -1);
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: combined, note: `Subtract ${d}x from both sides`, bad: false},
                {text: `${diff}x = ${mid}`, note: subNote, bad: false},
                {text: `x = ${claimed}`, note: `Division slip: ${mid} ÷ ${diff} is ${x}, not ${claimed}`, bad: true},
            ];
        } else return null;
        return {a, d, b, c: e, x, correctX: x, claimedX: claimed, eq, steps, mutation};
    }

    // Incremental tier 3: (ax + b)/d = e — divide first, then undo. d divides ax+b by construction.
    function makeAlgebraTier3(a, d, x, b, mutation) {
        const num = a * x + b;
        if (num % d !== 0) return null;
        const e = num / d;
        const eq = `(${a}x${b >= 0 ? '+' + b : '-' + Math.abs(b)})/${d}=${e}`;
        const mid = num; // ax + b
        let claimed, steps;
        if (mutation === 'correct') {
            claimed = x;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x${b >= 0 ? '+' + b : '-' + Math.abs(b)} = ${mid}`, note: `Multiply both sides by ${d}`, bad: false},
                {text: `${a}x = ${mid - b}`, note: b >= 0 ? `Subtract ${b} from both sides` : `Add ${-b} to both sides`, bad: false},
                {text: `x = ${x}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'forgotMultiply') {
            if (e % a !== 0 || e / a === x) return null;
            claimed = e / a;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x = ${e}`, note: `Skipped multiplying by ${d} — treated the fraction as ${a}x = ${e}`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'signFlip') {
            const wrongMid = mid + b;
            if (wrongMid % a !== 0 || wrongMid / a === x) return null;
            claimed = wrongMid / a;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x${b >= 0 ? '+' + b : '-' + Math.abs(b)} = ${mid}`, note: `Multiply both sides by ${d}`, bad: false},
                {text: `${a}x = ${wrongMid}`, note: b >= 0 ? `Should subtract ${b}, not add it` : `Should add ${-b}, not subtract it`, bad: true},
                {text: `x = ${claimed}`, note: `Divide both sides by ${a}`, bad: false},
            ];
        } else if (mutation === 'forgotDivide') {
            claimed = mid - b;
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x${b >= 0 ? '+' + b : '-' + Math.abs(b)} = ${mid}`, note: `Multiply both sides by ${d}`, bad: false},
                {text: `${a}x = ${mid - b}`, note: b >= 0 ? `Subtract ${b} from both sides` : `Add ${-b} to both sides`, bad: false},
                {text: `x = ${claimed}`, note: `Forgot to divide by ${a}`, bad: true},
            ];
        } else if (mutation === 'offByOne') {
            claimed = x + (irnd(0, 1) ? 1 : -1);
            steps = [
                {text: eq, note: 'Start', bad: false},
                {text: `${a}x${b >= 0 ? '+' + b : '-' + Math.abs(b)} = ${mid}`, note: `Multiply both sides by ${d}`, bad: false},
                {text: `${a}x = ${mid - b}`, note: b >= 0 ? `Subtract ${b} from both sides` : `Add ${-b} to both sides`, bad: false},
                {text: `x = ${claimed}`, note: `Division slip: ${mid - b} ÷ ${a} is ${x}, not ${claimed}`, bad: true},
            ];
        } else return null;
        return {a, d, b, c: e, x, correctX: x, claimedX: claimed, eq, steps, mutation};
    }

    // Boss mix: pick one of the four algebra forms at random, with wider ranges.
    function makeAlgebraBoss(mutation) {
        const form = irnd(0, 3);
        if (form === 0) {
            const a = irnd(2, 6); let x = irnd(-6, 10); if (x === 0) x = 3;
            let b = irnd(-6, 8); if (b === 0) b = 2;
            return makeAlgebraProblem(a, x, b, mutation);
        } else if (form === 1) {
            const a = irnd(2, 6); let x = irnd(-5, 9); if (x === 0) x = 3;
            let b = irnd(-5, 7); if (b === 0) b = 2;
            return makeAlgebraTier1(a, x, b, mutation);
        } else if (form === 2) {
            const a = irnd(4, 7); const d = irnd(2, 3); if (a <= d) return null;
            let x = irnd(-5, 9); if (x === 0) x = 3;
            let b = irnd(-5, 7); if (b === 0) b = 2;
            return makeAlgebraTier2(a, d, x, b, mutation);
        } else {
            const a = irnd(2, 5); const d = irnd(2, 4);
            let x = irnd(-5, 9); if (x === 0) x = 3;
            let b = irnd(-5, 7); if (b === 0) b = 2;
            return makeAlgebraTier3(a, d, x, b, mutation);
        }
    }

    // Order of Operations: one expression, a claimed answer. 'correct' follows PEMDAS;
    // 'wrong' works left to right or ignores parentheses, and the bad step is marked.
    function makeOOProblem(t, a, b, c, d, mutation) {
        const S = (text, note, bad = false) => ({text, note, bad});
        let expr, correct, wrong, cSteps, wSteps;
        if (t === 0) { // a + b*c
            expr = `${a}+${b}*${c}`; correct = a + b * c; wrong = (a + b) * c;
            cSteps = [S(expr, 'Start'), S(`${b}*${c} = ${b * c}`, 'Multiplication first'), S(`${a}+${b * c} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`${a}+${b} = ${a + b}`, 'Added first — wrong order', true), S(`${a + b}*${c} = ${wrong}`, 'Then multiplied')];
        } else if (t === 1) { // a - b*c, keep the answer positive
            if (a <= b * c) return null;
            expr = `${a}-${b}*${c}`; correct = a - b * c; wrong = (a - b) * c;
            cSteps = [S(expr, 'Start'), S(`${b}*${c} = ${b * c}`, 'Multiplication first'), S(`${a}-${b * c} = ${correct}`, 'Then subtract')];
            wSteps = [S(expr, 'Start'), S(`${a}-${b} = ${a - b}`, 'Subtracted first — wrong order', true), S(`${a - b}*${c} = ${wrong}`, 'Then multiplied')];
        } else if (t === 2) { // (a+b)*c
            expr = `(${a}+${b})*${c}`; correct = (a + b) * c; wrong = a + b * c;
            cSteps = [S(expr, 'Start'), S(`${a}+${b} = ${a + b}`, 'Parentheses first'), S(`${a + b}*${c} = ${correct}`, 'Then multiply')];
            wSteps = [S(expr, 'Start'), S(`${b}*${c} = ${b * c}`, 'Ignored the parentheses, multiplied first', true), S(`${a}+${b * c} = ${wrong}`, 'Then added')];
        } else if (t === 3) { // (a-b)*c
            if (a <= b) return null;
            expr = `(${a}-${b})*${c}`; correct = (a - b) * c; wrong = a - b * c;
            cSteps = [S(expr, 'Start'), S(`${a}-${b} = ${a - b}`, 'Parentheses first'), S(`${a - b}*${c} = ${correct}`, 'Then multiply')];
            wSteps = [S(expr, 'Start'), S(`${b}*${c} = ${b * c}`, 'Ignored the parentheses, multiplied first', true), S(`${a}-${b * c} = ${wrong}`, 'Then subtracted')];
        } else if (t === 4) { // a + b*c - d
            expr = `${a}+${b}*${c}-${d}`; correct = a + b * c - d; wrong = (a + b) * c - d;
            cSteps = [S(expr, 'Start'), S(`${b}*${c} = ${b * c}`, 'Multiplication first'), S(`${a}+${b * c} = ${a + b * c}`, 'Then add'), S(`${a + b * c}-${d} = ${correct}`, 'Then subtract')];
            wSteps = [S(expr, 'Start'), S(`${a}+${b} = ${a + b}`, 'Added first — wrong order', true), S(`${a + b}*${c} = ${(a + b) * c}`, 'Then multiplied'), S(`${(a + b) * c}-${d} = ${wrong}`, 'Then subtracted')];
        } else if (t === 5) { // a*b + c*d
            expr = `${a}*${b}+${c}*${d}`; correct = a * b + c * d; wrong = (a * b + c) * d;
            cSteps = [S(expr, 'Start'), S(`${a}*${b} = ${a * b}`, 'First multiplication'), S(`${c}*${d} = ${c * d}`, 'Second multiplication'), S(`${a * b}+${c * d} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`${a}*${b} = ${a * b}`, 'First multiplication'), S(`${a * b}+${c} = ${a * b + c}`, 'Added before the second multiplication — wrong order', true), S(`${a * b + c}*${d} = ${wrong}`, 'Then multiplied')];
        } else if (t === 6) { // (a+b)*c + d
            expr = `(${a}+${b})*${c}+${d}`; correct = (a + b) * c + d; wrong = a + b * c + d;
            cSteps = [S(expr, 'Start'), S(`${a}+${b} = ${a + b}`, 'Parentheses first'), S(`${a + b}*${c} = ${(a + b) * c}`, 'Then multiply'), S(`${(a + b) * c}+${d} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`${b}*${c} = ${b * c}`, 'Ignored the parentheses, multiplied first', true), S(`${a}+${b * c} = ${a + b * c}`, 'Then added'), S(`${a + b * c}+${d} = ${wrong}`, 'Then added')];
        } else if (t === 7) { // a + b/c, b divisible by c
            if (b % c !== 0) return null;
            expr = `${a}+${b}/${c}`; correct = a + b / c; wrong = Math.round((a + b) / c);
            if (wrong === correct) return null;
            cSteps = [S(expr, 'Start'), S(`${b}/${c} = ${b / c}`, 'Division first'), S(`${a}+${b / c} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`${a}+${b} = ${a + b}`, 'Added first — wrong order', true), S(`${a + b}/${c} = ${wrong}`, 'Then divided')];
        } else if (t === 8) { // a^b + c: exponent first, then add
            if (a ** b === a * b) return null;
            expr = `${a}^${b}+${c}`; correct = a ** b + c; wrong = a * b + c;
            cSteps = [S(expr, 'Start'), S(`${a}^${b} = ${a ** b}`, 'Exponent first'), S(`${a ** b}+${c} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`${a}^${b} = ${a * b}`, 'Exponent treated as multiplication — wrong', true), S(`${a * b}+${c} = ${wrong}`, 'Then added')];
        } else if (t === 9) { // a + b^c: exponent first, then add
            if (b ** c === b * c) return null;
            expr = `${a}+${b}^${c}`; correct = a + b ** c; wrong = a + b * c;
            cSteps = [S(expr, 'Start'), S(`${b}^${c} = ${b ** c}`, 'Exponent first'), S(`${a}+${b ** c} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`${b}^${c} = ${b * c}`, 'Exponent treated as multiplication — wrong', true), S(`${a}+${b * c} = ${wrong}`, 'Then added')];
        } else if (t === 10) { // (a+b)^c: parentheses first, then exponent
            expr = `(${a}+${b})^${c}`; correct = (a + b) ** c; wrong = a + b ** c;
            if (correct === wrong) return null;
            cSteps = [S(expr, 'Start'), S(`${a}+${b} = ${a + b}`, 'Parentheses first'), S(`${a + b}^${c} = ${correct}`, 'Then exponent')];
            wSteps = [S(expr, 'Start'), S(`${b}^${c} = ${b ** c}`, 'Exponent before parentheses — wrong order', true), S(`${a}+${b ** c} = ${wrong}`, 'Then added')];
        } else if (t === 11) { // a^b + c*d: exponent and multiplication first, then add
            if (a ** b === a * b) return null;
            expr = `${a}^${b}+${c}*${d}`; correct = a ** b + c * d; wrong = a * b + c * d;
            cSteps = [S(expr, 'Start'), S(`${a}^${b} = ${a ** b}`, 'Exponent first'), S(`${c}*${d} = ${c * d}`, 'Then multiplication'), S(`${a ** b}+${c * d} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`${a}^${b} = ${a * b}`, 'Exponent treated as multiplication — wrong', true), S(`${c}*${d} = ${c * d}`, 'Then multiplied'), S(`${a * b}+${c * d} = ${wrong}`, 'Then added')];
        } else if (t === 12) { // a + (negative)*c: negative operand, multiplication first
            expr = `${a}+(${b})*${c}`; correct = a + b * c; wrong = (a + b) * c;
            cSteps = [S(expr, 'Start'), S(`(${b})*${c} = ${b * c}`, 'Multiplication first'), S(`${a}+${b * c} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`${a}+(${b}) = ${a + b}`, 'Added first — wrong order', true), S(`${a + b}*${c} = ${wrong}`, 'Then multiplied')];
        } else if (t === 13) { // a - (negative)/c: division first, subtracting a negative adds
            if (b % c !== 0) return null;
            expr = `${a}-(${b})/${c}`; correct = a - b / c; wrong = Math.round((a - b) / c);
            if (wrong === correct) return null;
            cSteps = [S(expr, 'Start'), S(`(${b})/${c} = ${b / c}`, 'Division first'), S(`${a}-${b / c} = ${correct}`, 'Then subtract (a negative, so it adds)')];
            wSteps = [S(expr, 'Start'), S(`${a}-(${b}) = ${a - b}`, 'Subtracted first — wrong order', true), S(`${a - b}/${c} = ${wrong}`, 'Then divided')];
        } else if (t === 14) { // (negative)^2 + c: exponent first, a negative squared is positive
            if (a ** b === a * b) return null;
            expr = `(${a})^${b}+${c}`; correct = a ** b + c; wrong = a * b + c;
            cSteps = [S(expr, 'Start'), S(`(${a})^${b} = ${a ** b}`, 'Exponent first — negative squared is positive'), S(`${a ** b}+${c} = ${correct}`, 'Then add')];
            wSteps = [S(expr, 'Start'), S(`(${a})^${b} = ${a * b}`, 'Exponent treated as multiplication — wrong', true), S(`${a * b}+${c} = ${wrong}`, 'Then added')];
        } else if (t === 15) { // (a + negative)*c: parentheses first
            expr = `(${a}+(${b}))*${c}`; correct = (a + b) * c; wrong = a + b * c;
            cSteps = [S(expr, 'Start'), S(`${a}+(${b}) = ${a + b}`, 'Parentheses first'), S(`${a + b}*${c} = ${correct}`, 'Then multiply')];
            wSteps = [S(expr, 'Start'), S(`(${b})*${c} = ${b * c}`, 'Ignored the parentheses, multiplied first', true), S(`${a}+${b * c} = ${wrong}`, 'Then added')];
        } else return null;
        if (correct === wrong) return null;
        return {expr, correct, claimed: mutation === 'correct' ? correct : wrong, steps: mutation === 'correct' ? cSteps : wSteps, mutation};
    }
    // Sight words: pre-K animals. Each picture is the device's own emoji for the word, drawn small
    // and blown up blocky (see drawPixelArt), so it reads as pixel art yet every child recognises it.
    // Hand-typed character grids were tried first: at 14 x 10 they all came out as the same box face.
    // To add a word, add a line here; a word that is not an animal needs sentences that fit it too.
    const ANIMALS = [
        {name: 'cat',  pic: '\u{1F408}'},   // cat, whole body
        {name: 'dog',  pic: '\u{1F415}'},   // dog, whole body
        {name: 'pig',  pic: '\u{1F416}'},   // pig, whole body
        {name: 'hen',  pic: '\u{1F413}'},   // chicken, whole body
        {name: 'duck', pic: '\u{1F986}'},
        {name: 'cow',  pic: '\u{1F404}'},   // cow, whole body
        {name: 'fish', pic: '\u{1F41F}'},
        {name: 'bird', pic: '\u{1F426}'},
    ];
    const WORD_SENTENCES = ['The ___ sat on the floor.', 'I see a ___.', 'The ___ is on the floor.', 'Look at the ___.'];

    // Draw one word's picture as pixel art: the emoji is drawn at PIC_SRC pixels into a small canvas, then
    // copied up with smoothing off. The copy is done in device pixels, a whole number of them per block,
    // so every block is the same size on a phone too. cx, cy: the centre, in panel pixels; size: panel pixels.
    const PIC_SRC = 24, picCache = {};
    function drawPixelArt(g, word, cx, cy, size) {
        if (!word || !word.pic) return;
        let src = picCache[word.name];
        if (!src) {
            src = document.createElement('canvas');
            src.width = src.height = PIC_SRC;
            const sg = src.getContext('2d');
            sg.font = Math.round(PIC_SRC * 0.84) + 'px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
            sg.textAlign = 'center';
            sg.textBaseline = 'middle';
            sg.fillText(word.pic, PIC_SRC / 2, PIC_SRC / 2 + 1);
            picCache[word.name] = src;
        }
        const block = Math.max(1, Math.round(size / PIC_SRC * s * dpr));
        const side = block * PIC_SRC;
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.imageSmoothingEnabled = false;
        g.drawImage(src, Math.round((px + cx * s) * dpr - side / 2), Math.round((py + cy * s) * dpr - side / 2), side, side);
        g.restore();
    }

    function initGameData() {
        const N = boardSize;   // 4 for all math modes, 2 for sight words
        grid = Array.from({length: N}, () => Array(N).fill(0));
        addGrid = Array.from({length: N}, () => Array(N).fill(''));
        primesEaten = 0;
        const effectiveMax = incrementalMode && (additionMode || subtractionMode) ? Math.min(40, 10 * (additionRound + 1)) : maxTarget;
        if (additionMode) {
            // every target must be a sum of two digits, ensure ten right answers can be placed
            if (incrementalMode) {
                const minTarget = additionRound === 0 ? 2 : 10 * additionRound + 1;
                const maxTargetRound = Math.min(40, 10 * (additionRound + 1));
                targetNumber = irnd(minTarget, maxTargetRound);
                const maxDigit = Math.max(9, maxTargetRound * 2);
                for (let y = 0; y < N; ++y)
                    for (let x = 0; x < N; ++x) addGrid[x][y] = `${irnd(1, maxDigit)}+${irnd(1, maxDigit)}`;
                const used = new Set();
                let right = 0;
                while (right < 10) {
                    const xPos = irnd(0, N - 1), yPos = irnd(0, N - 1), key = xPos + ',' + yPos;
                    if (used.has(key)) continue;
                    const a = irnd(1, targetNumber - 1), b = targetNumber - a;
                    if (b < 1 || b > maxDigit) continue;
                    addGrid[xPos][yPos] = `${a}+${b}`; used.add(key); ++right;
                }
            } else {
                if (additionRound === 0) {
                targetNumber = irnd(2, 5);
            } else {
                targetNumber = irnd(6, Math.max(6, Math.min(18, effectiveMax)));
            }
                const maxDigit = 9;
            for (let y = 0; y < N; ++y)
                for (let x = 0; x < N; ++x) addGrid[x][y] = `${irnd(1, maxDigit)}+${irnd(1, maxDigit)}`;
            const used = new Set();
            let right = 0;
                while (right < 10) {
                const xPos = irnd(0, N - 1), yPos = irnd(0, N - 1), key = xPos + ',' + yPos;
                if (used.has(key)) continue;
                const a = irnd(1, targetNumber - 1), b = targetNumber - a;
                if (b < 1 || b > maxDigit) continue;
                addGrid[xPos][yPos] = `${a}+${b}`; used.add(key); ++right;
                }
            }
        } else if (subtractionMode) {
            // target must be a difference of two digits, ensure ten right answers can be placed
            if (incrementalMode) {
                const minTarget = additionRound === 0 ? 2 : 10 * additionRound + 1;
                const maxTargetRound = Math.min(40, 10 * (additionRound + 1));
                targetNumber = irnd(minTarget, maxTargetRound);
                const maxDigit = Math.max(20, maxTargetRound * 2);
            for (let y = 0; y < N; ++y)
                for (let x = 0; x < N; ++x) addGrid[x][y] = `${irnd(1, maxDigit)}-${irnd(1, maxDigit)}`;
            const used = new Set();
            let right = 0;
            while (right < 10) {
                const xPos = irnd(0, N - 1), yPos = irnd(0, N - 1), key = xPos + ',' + yPos;
                if (used.has(key)) continue;
                const a = irnd(targetNumber + 1, maxDigit), b = a - targetNumber;
                if (b < 1 || b > maxDigit) continue;
                addGrid[xPos][yPos] = `${a}-${b}`; used.add(key); ++right;
                }
            } else {
                if (additionRound === 0) {
                    targetNumber = irnd(2, 5);
                } else {
                    targetNumber = irnd(6, Math.max(6, Math.min(18, effectiveMax)));
                }
                const maxDigit = 20;
                for (let y = 0; y < N; ++y)
                    for (let x = 0; x < N; ++x) addGrid[x][y] = `${irnd(1, maxDigit)}-${irnd(1, maxDigit)}`;
                const used = new Set();
                let right = 0;
                while (right < 10) {
                    const xPos = irnd(0, N - 1), yPos = irnd(0, N - 1), key = xPos + ',' + yPos;
                    if (used.has(key)) continue;
                    const a = irnd(targetNumber + 1, maxDigit), b = a - targetNumber;
                    if (b < 1 || b > maxDigit) continue;
                    addGrid[xPos][yPos] = `${a}-${b}`; used.add(key); ++right;
                }
            }
        } else if (algebraMode) {
            targetNumber = 0;
            algebraGrid = Array.from({length: N}, () => Array(N).fill(null));
            // Incremental: round 0 ax+b=c, round 1 a(x+b)=c, round 2 ax+b=dx+e, round 3 (ax+b)/d=e,
            // round 4+ (boss) mixes all four forms on an 8x8 board. Without Incremental, only the first form.
            const isBoss = incrementalMode && additionRound >= 4;
            const algebraTier = incrementalMode ? Math.min(3, additionRound) : 0;
            const aMax = additionRound === 0 ? 4 : additionRound === 1 ? 5 : 6;
            const xMax = additionRound === 0 ? 6 : additionRound === 1 ? 9 : 10;
            const bMin = additionRound === 0 ? -3 : -5;
            const bMax = additionRound === 0 ? 5 : 6;
            const makeCell = (mutation) => {
                if (isBoss) {
                    for (let tries = 0; tries < 30; ++tries) {
                        const p = makeAlgebraBoss(mutation);
                        if (p) return p;
                    }
                    return null;
                }
                for (let tries = 0; tries < 20; ++tries) {
                    if (algebraTier === 0) {
                    const a = irnd(2, aMax);
                    let x = irnd(-4, xMax); if (x === 0) x = 2;
                    let b = irnd(bMin, bMax);
                    if (b === 0) b = 1;
                    const p = makeAlgebraProblem(a, x, b, mutation);
                    if (p) return p;
                    } else if (algebraTier === 1) {
                        const a = irnd(2, 5);
                        let x = irnd(-4, 9); if (x === 0) x = 2;
                        let b = irnd(-4, 6);
                        if (b === 0) b = 1;
                        const p = makeAlgebraTier1(a, x, b, mutation);
                        if (p) return p;
                    } else if (algebraTier === 2) {
                        const a = irnd(4, 6);
                        const d = irnd(2, 3);
                        if (a <= d) continue;
                        let x = irnd(-4, 9); if (x === 0) x = 2;
                        let b = irnd(-4, 6);
                        if (b === 0) b = 1;
                        const p = makeAlgebraTier2(a, d, x, b, mutation);
                        if (p) return p;
                    } else {
                        const a = irnd(2, 5);
                        const d = irnd(2, 4);
                        let x = irnd(-5, 9); if (x === 0) x = 2;
                        let b = irnd(-5, 7); if (b === 0) b = 2;
                        const p = makeAlgebraTier3(a, d, x, b, mutation);
                        if (p) return p;
                    }
                }
                return null;
            };
            const used = new Set();
            let placed = 0;
            while (placed < 10) {
                const xPos = irnd(0, N - 1), yPos = irnd(0, N - 1);
                const key = xPos + ',' + yPos;
                if (used.has(key)) continue;
                const p = makeCell('correct');
                if (!p) continue;
                algebraGrid[xPos][yPos] = p;
                used.add(key);
                placed++;
            }
            const wrongMutations = isBoss ? ['forgotDivide', 'signFlip', 'forgotB', 'offByOne', 'forgotDistribute', 'forgotDx', 'forgotCombine', 'forgotMultiply']
                : algebraTier === 0 ? ['forgotDivide', 'signFlip', 'forgotB', 'offByOne']
                : algebraTier === 1 ? ['forgotDistribute', 'signFlip', 'forgotDivide', 'offByOne']
                : algebraTier === 2 ? ['forgotDx', 'forgotCombine', 'signFlip', 'forgotDivide', 'offByOne']
                : ['forgotMultiply', 'signFlip', 'forgotDivide', 'offByOne'];
            for (let y = 0; y < N; ++y)
                for (let x = 0; x < N; ++x) {
                    if (algebraGrid[x][y]) continue;
                    let p = null;
                    for (let tries = 0; tries < 20 && !p; ++tries)
                        p = makeCell(wrongMutations[irnd(0, wrongMutations.length - 1)]);
                    if (p) algebraGrid[x][y] = p;
            }
        } else if (ooMode) {
            targetNumber = 0;
            ooGrid = Array.from({length: N}, () => Array(N).fill(null));
            // Incremental tiers are exclusive: round 0 basic (0-3), round 1 4-term & exponents (4-6, 8-9),
            // round 2 negatives, division & exponents (7-15), round 3+ (boss) mixes all templates on 8x8.
            // Without Incremental, stay on tier 0.
            const isBoss = incrementalMode && additionRound >= 4;
            const ooTier = incrementalMode ? Math.min(3, additionRound) : 0;
            const templates = isBoss ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
                : ooTier === 0 ? [0, 1, 2, 3] : ooTier === 1 ? [4, 5, 6, 8, 9] : [7, 8, 9, 10, 11, 12, 13, 14, 15];
            // Cycle through the tier's templates in order, so every board gets each one
            // about equally (16 cells / 5 templates). Random picks let one template
            // crowd out the rest, so a round 3 board could look like round 1.
            let templateIdx = 0;
            const makeCell = (mutation) => {
                // Take the next template in the cycle, then retry only its parameters.
                const t = templates[(templateIdx++) % templates.length];
                for (let tries = 0; tries < 30; ++tries) {
                    let a, b, c, d;
                    if (t === 8) { a = irnd(2, 3); b = irnd(2, 3); c = irnd(2, 9); d = 2; }
                    else if (t === 9) { a = irnd(2, 9); b = irnd(2, 3); c = irnd(2, 3); d = 2; }
                    else if (t === 10) { a = irnd(2, 4); b = irnd(2, 4); c = irnd(2, 3); d = 2; }
                    else if (t === 11) { a = irnd(2, 3); b = irnd(2, 3); c = irnd(2, 4); d = irnd(2, 4); }
                    else if (t === 12) { a = irnd(3, 12); b = -irnd(2, 5); c = irnd(2, 4); d = 2; }
                    else if (t === 13) { c = irnd(2, 5); b = -c * irnd(2, 4); a = irnd(2, 12); d = 2; }
                    else if (t === 14) { a = -irnd(2, 3); b = 2; c = irnd(2, 9); d = 2; }
                    else if (t === 15) { a = irnd(4, 9); b = -irnd(2, 4); c = irnd(2, 4); d = 2; }
                    else if (t === 7) { c = irnd(2, 4); b = c * irnd(2, 4); a = irnd(2, 9); d = 2; } // b divisible by c by construction
                    else if (t === 1) { b = irnd(2, 9); c = irnd(2, 4); a = b * c + irnd(1, 9); d = 2; } // a > b*c by construction
                    else if (t === 3) { b = irnd(2, 9); a = b + irnd(1, 9); c = irnd(2, 4); d = 2; } // a > b by construction
                    else { a = irnd(2, 9); b = irnd(2, 9); c = irnd(2, 4); d = irnd(2, 9); }
                    const p = makeOOProblem(t, a, b, c, d, mutation);
                    if (p) return p;
                }
                return null;
            };
            const used = new Set();
            let placed = 0;
            while (placed < 10) {
                const xPos = irnd(0, N - 1), yPos = irnd(0, N - 1);
                const key = xPos + ',' + yPos;
                if (used.has(key)) continue;
                const p = makeCell('correct');
                if (!p) continue;
                ooGrid[xPos][yPos] = p;
                used.add(key);
                placed++;
            }
            for (let y = 0; y < N; ++y)
                for (let x = 0; x < N; ++x) {
                    if (ooGrid[x][y]) continue;
                    let p = null;
                    for (let tries = 0; tries < 20 && !p; ++tries) p = makeCell('wrong');
                    if (p) ooGrid[x][y] = p;
                }
        } else if (wordMode) {
            // 2 x 2 board: one correct word and three wrong words fill every cell.
            wordGrid = Array.from({length: 2}, () => Array(2).fill(''));
            const target = ANIMALS[irnd(0, ANIMALS.length - 1)];
            wordTarget = target;
            wordCorrectWord = target.name;
            wordSentence = WORD_SENTENCES[irnd(0, WORD_SENTENCES.length - 1)].replace('___', '___');
            const others = ANIMALS.filter(a => a.name !== target.name);
            for (let i = others.length - 1; i > 0; --i) { const j = irnd(0, i); [others[i], others[j]] = [others[j], others[i]]; }
            const words = [target.name, others[0].name, others[1].name, others[2].name];
            const spots = new Set();
            for (const w of words) {
                let xPos, yPos, key;
                do { xPos = irnd(0, 1); yPos = irnd(0, 1); key = xPos + ',' + yPos; } while (spots.has(key));
                spots.add(key);
                wordGrid[xPos][yPos] = w;
            }
        } else {
            // 4x4 has only 16 cells, so random 2-100 would rarely hold ten primes.
            // Fill with composites first, then guarantee ten distinct primes.
            targetNumber = 42;
            const primePool = [];
            for (let n = 2; n <= 100; ++n) if (isPrime(n)) primePool.push(n);
            for (let y = 0; y < N; ++y)
                for (let x = 0; x < N; ++x) {
                    let n = irnd(2, 100);
                    while (isPrime(n)) n = irnd(2, 100);
                    grid[x][y] = n;
                }
            const used = new Set(), usedVals = new Set();
            let placed = 0;
            while (placed < 10) {
                const xPos = irnd(0, N - 1), yPos = irnd(0, N - 1), key = xPos + ',' + yPos;
                if (used.has(key)) continue;
                const p = primePool[irnd(0, primePool.length - 1)];
                if (usedVals.has(p)) continue;
                grid[xPos][yPos] = p; used.add(key); usedVals.add(p); ++placed;
            }
        }
        ++boardVersion;
    }

    function startGame(mode) {
        additionMode = mode === 'addition';
        subtractionMode = mode === 'subtraction';
        algebraMode = mode === 'algebra';
        ooMode = mode === 'order';
        wordMode = mode === 'sight';
        boardSize = wordMode ? 2 : 4;   // boss rounds (round 5+, Incremental, algebra/order) grow to 8 in rightBite
        score = 0; shownScore = 0; lives = 3; streak = 0; primesEaten = 0; additionRound = 0;
        lastEatenNumber = 0; lastEatenExpr = '';
        mx = Math.floor(boardSize / 2); my = Math.floor(boardSize / 2); dir = 0; eatDir = 0; eat = null; paused = false;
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
        if (primesEaten >= 10) {            // ten right ones: a fresh board, with a fanfare
            if (additionMode || subtractionMode || algebraMode || ooMode) additionRound++;
            const bossRound = incrementalMode && additionRound >= 4 && (algebraMode || ooMode);
            boardSize = bossRound ? 8 : (wordMode ? 2 : 4);
            initGameData();
            mx = Math.min(mx, boardSize - 1); my = Math.min(my, boardSize - 1);
            if (bossRound) Sound.setMusic('boss_tune', true);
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
        if (ooMode) {
            problem = ooGrid[mx][my];
            if (!problem) return;
        }
        if (wordMode) {
            const w = wordGrid[mx][my];
            if (!w) return;
            eatDir = dir;
            const right = w === wordCorrectWord;
            lastEatenExpr = w;
            wordGrid[mx][my] = '';
            ++boardVersion;
            startEatAnim(w, right);
            if (right) {
                score += 10; streak++; Sound.play('munch_1');
                initGameData(); // one correct word: next sentence
            } else wrongBite();
            checkGameOver();
            return;
        }
        const text = algebraMode ? `${problem.eq} x=${problem.claimedX}`
            : ooMode ? `${problem.expr} = ${problem.claimed}`
            : additionMode || subtractionMode ? addGrid[mx][my] : (grid[mx][my] ? String(grid[mx][my]) : '');
        if (!text) return;
        eatDir = dir;
        let right;
        if (algebraMode) {
            lastEatenNumber = problem.claimedX;
            lastEatenExpr = `${problem.eq} → x = ${problem.claimedX}`;
            right = problem.claimedX === problem.correctX;
            algebraGrid[mx][my] = null;
        } else if (ooMode) {
            lastEatenNumber = problem.claimed;
            lastEatenExpr = `${problem.expr} = ${problem.claimed}`;
            right = problem.claimed === problem.correct;
            ooGrid[mx][my] = null;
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
        if ((algebraMode || ooMode) && !right) {
            workOverlay = {problem, right};
            if (lives <= 0) pendingGameOver = true;
        } else checkGameOver();
    }

    function move(d, repeat) {
        const dx = [0, 0, -1, 1][d], dy = [-1, 1, 0, 0][d];
        const nx = mx + dx, ny = my + dy;
        const lim = boardSize;
        if (nx < 0 || ny < 0 || nx >= lim || ny >= lim) {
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
    // Exponents: never use Unicode superscripts (¹²³) — phones render them inconsistently.
    // Write them as ^2, ^10, or ^{10} in the string; drawMathText draws the exponent
    // as smaller text raised above the baseline, in the same font, so it is reliable everywhere.
    function parseMathSegments(text) {
        const segs = [];
        let i = 0, buf = '';
        const flush = () => { if (buf) { segs.push({text: buf, sup: false}); buf = ''; } };
        while (i < text.length) {
            if (text[i] === '^' && i + 1 < text.length) {
                if (text[i + 1] === '{') {
                    const end = text.indexOf('}', i + 2);
                    if (end > i + 2) { flush(); segs.push({text: text.slice(i + 2, end), sup: true}); i = end + 1; continue; }
                } else if (/[-0-9]/.test(text[i + 1])) {
                    let j = i + 1;
                    if (text[j] === '-') j++;
                    while (j < text.length && /[0-9]/.test(text[j])) j++;
                    if (j > i + 1) { flush(); segs.push({text: text.slice(i + 1, j), sup: true}); i = j; continue; }
                }
                buf += '^'; i++; continue;   // lone ^ stays as normal text
            }
            buf += text[i]; i++;
        }
        flush();
        return segs;
    }
    function fontWithSize(font, px) {
        return font.replace(/(\d+(?:\.\d+)?)px/, px + 'px');
    }
    // Draw text with ^ exponents as raised, smaller segments. x, y are panel pixels;
    // align is 'left', 'center' or 'right' for the whole string, not each segment.
    function drawMathText(g, text, x, y, font, align = 'center', core = 'rgb(215,250,255)', glow = 'rgba(80,220,255,0.24)') {
        const segs = parseMathSegments(text);
        const m = /(\d+(?:\.\d+)?)px/.exec(font);
        const basePx = m ? parseFloat(m[1]) : 16;
        const supPx = Math.max(8, Math.round(basePx * 0.65));
        const supFont = fontWithSize(font, supPx);
        const supLift = basePx * 0.45;   // panel px above the baseline
        const widths = segs.map(seg => { g.font = seg.sup ? supFont : font; return g.measureText(seg.text).width; });
        const total = widths.reduce((a, b) => a + b, 0);
        const startX = align === 'left' ? x : align === 'right' ? x - total : x - total / 2;
        let cursor = startX;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        const drawSeg = (seg, w, stroke) => {
            g.font = seg.sup ? supFont : font;
            const yy = seg.sup ? y - supLift : y;
            if (stroke) g.strokeText(seg.text, cursor, yy);
            else { g.fillStyle = core; g.fillText(seg.text, cursor, yy); }
            cursor += w;
        };
        if (basePx * s < 13) {   // small text: no glow, draw once
            for (let i = 0; i < segs.length; ++i) drawSeg(segs[i], widths[i], false);
            return;
        }
        g.save();
        g.strokeStyle = glow;
        g.lineJoin = 'round';
        g.lineWidth = 2.5 / Math.max(s, 0.1);    // 2.5 CSS px, any scale
        for (let i = 0; i < segs.length; ++i) drawSeg(segs[i], widths[i], true);
        g.restore();
        cursor = startX;
        for (let i = 0; i < segs.length; ++i) drawSeg(segs[i], widths[i], false);
    }
    function holoText(g, text, x, y, font, align = 'center', core = 'rgb(215,250,255)', glow = 'rgba(80,220,255,0.24)') {
        if (text.includes('^') && parseMathSegments(text).some(seg => seg.sup)) {
            drawMathText(g, text, x, y, font, align, core, glow);
            return;
        }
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

    // Largest bold font from startPx down to minPx that fits maxWidth panel px.
    // The 4x4 cells are 150px, but the font stays small on purpose: long equations
    // shrink to fit instead of being drawn at a size that overflows the box.
    function fitFontForText(g, text, maxWidth, startPx, minPx) {
        for (let px = startPx; px >= minPx; --px) {
            let width = 0;
            if (text.includes('^')) {
                const segs = parseMathSegments(text);
                const supPx = Math.max(8, Math.round(px * 0.65));
                for (const seg of segs) {
                    g.font = seg.sup ? `bold ${supPx}px Arial, sans-serif` : `bold ${px}px Arial, sans-serif`;
                    width += g.measureText(seg.text).width;
                }
            } else {
                g.font = `bold ${px}px Arial, sans-serif`;
                width = g.measureText(text).width;
            }
            if (width <= maxWidth) return `bold ${px}px Arial, sans-serif`;
        }
        return `bold ${minPx}px Arial, sans-serif`;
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
            case 'mode': return [b('math', 'Math', 430), b('words', 'Words / Letters', 496), b('back', 'Back', 562)];
            case 'math': return [b('addition', 'Addition', 430), b('subtraction', 'Subtraction', 490), b('prime', 'Prime Numbers', 550), b('order', 'Order of Operations', 610), b('algebra', 'Linear Equations', 670), b('back', 'Back', 730)];
            case 'words': return [b('sight', 'Sight Words', 430), b('back', 'Back', 496)];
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
            case 'math': state = 'math'; break;
            case 'words': state = 'words'; break;
            case 'prime': startGame('prime'); break;
            case 'addition': startGame('addition'); break;
            case 'subtraction': startGame('subtraction'); break;
            case 'algebra': startGame('algebra'); break;
            case 'order': startGame('order'); break;
            case 'sight': startGame('sight'); break;
            case 'back':
                if (state === 'math' || state === 'words') { state = 'mode'; Sound.play('back'); }
                else if (state === 'mode' || state === 'settings' || state === 'scores') { state = 'menu'; Sound.play('back'); }
                break;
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
        } else if (state === 'math') {
            drawTitle(g, 90, 210);
            holoText(g, 'Math Games', PW / 2, 380, 'bold 24px Arial, sans-serif');
            holoText(g, 'Easiest to hardest', PW / 2, 410, '14px Arial, sans-serif', 'center', 'rgb(170,215,230)');
        } else if (state === 'words') {
            drawTitle(g, 90, 210);
            holoText(g, 'Words / Letters', PW / 2, 380, 'bold 24px Arial, sans-serif');
            holoText(g, 'Pre-k sight words', PW / 2, 410, '14px Arial, sans-serif', 'center', 'rgb(170,215,230)');
        } else if (state === 'settings') {
            holoText(g, 'Settings', PW / 2, 120, 'bold 32px Arial, sans-serif');
            holoText(g, 'Max Target Number', PW / 2, 220, 'bold 22px Arial, sans-serif');
            holoText(g, String(maxTarget), PW / 2, 280, 'bold 48px Arial, sans-serif', 'center', 'rgb(255,240,170)', 'rgba(255,190,60,0.24)');
            holoText(g, 'The highest target in the Addition game', PW / 2, 340, '16px Arial, sans-serif', 'center', 'rgb(170,215,230)');
            if (maxTarget > 18) holoText(g, '(two digits make 18 at most, so above 18 plays as 18)', PW / 2, 370, '14px Arial, sans-serif', 'center', 'rgb(170,215,230)');
            holoText(g, 'Incremental Mode', PW / 2, 540, 'bold 22px Arial, sans-serif');
            holoText(g, incrementalMode ? 'ON' : 'OFF', PW / 2, 600, 'bold 36px Arial, sans-serif', 'center', incrementalMode ? 'rgb(120,255,120)' : 'rgb(255,170,120)');
            holoText(g, incrementalMode ? 'Targets and difficulty grow each round, max target ignored' : 'Use fixed Max Target Number', PW / 2, 640, '16px Arial, sans-serif', 'center', 'rgb(170,215,230)');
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
        holoText(g, ooMode ? `${problem.expr} = ${problem.claimed}` : problem.eq, PW / 2, y + 100, 'bold 28px Arial, sans-serif');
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
        const verdict = ooMode
            ? (right ? `Answer: ${problem.correct} — correct.` : `Correct answer: ${problem.correct}. You ate ${problem.claimed}.`)
            : (right ? `x = ${problem.correctX} — correct.` : `Correct answer: x = ${problem.correctX}. You ate x = ${problem.claimedX}.`);
        holoText(g, verdict, PW / 2, y + 410, 'bold 20px Arial, sans-serif', 'center', right ? 'rgb(120,255,120)' : 'rgb(255,240,170)');
        const hint = touch ? 'Tap to continue' : 'Press any key to continue';
        const a = 0.55 + 0.45 * Math.sin(t * 3);
        holoText(g, hint, PW / 2, y + 470, 'bold 18px Arial, sans-serif', 'center', `rgba(215,250,255,${a})`);
    }

    // Sight Words: 2 x 2 board, sentence with a blank, pixel-art target above it.
    function drawWordBoard(g, t) {
        const GXW = 50, GY = 285, CW = 270;
        if (!boardPix || boardPixVersion !== boardVersion) {
            const [c, d] = panelCanvas(PW, PH);
            d.fillStyle = 'rgb(12,14,20)';
            d.fillRect(GXW - 6, GY - 6, 2 * CW + 12, 2 * CW + 12);
            for (let y = 0; y < 2; ++y)
                for (let x = 0; x < 2; ++x) {
                    const l = GXW + x * CW + 3, tp = GY + y * CW + 3, w = CW - 6;
                    d.fillStyle = 'rgb(24,27,36)';
                    d.fillRect(l, tp, w, w);
                    d.lineWidth = 2;
                    d.strokeStyle = 'rgb(62,68,84)';
                    d.beginPath(); d.moveTo(l, tp + w); d.lineTo(l, tp); d.lineTo(l + w, tp); d.stroke();
                    d.strokeStyle = 'rgb(10,11,16)';
                    d.beginPath(); d.moveTo(l + w, tp); d.lineTo(l + w, tp + w); d.lineTo(l, tp + w); d.stroke();
                    if (wordGrid[x][y]) holoText(d, wordGrid[x][y], GXW + x * CW + CW / 2, GY + y * CW + CW / 2 + 1, 'bold 34px Arial, sans-serif');
                }
            boardPix = c;
            boardPixVersion = boardVersion;
        }
        blit(g, boardPix);
        holoText(g, `Score: ${shownScore}`, 20, 28, 'bold 21px Arial, sans-serif', 'left');
        holoText(g, `High: ${highScore()}`, PW - 20, 28, 'bold 21px Arial, sans-serif', 'right');
        for (let i = 0; i < 3; ++i) {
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
        holoText(g, touch ? 'Move with the pad, Eat to eat.' : 'Move with arrows, Space to eat, P to pause.', PW / 2, 94, '14px Arial, sans-serif', 'center', 'rgb(170,215,230)');
        // sentence with the blank, then the pixel-art target
        const shown = wordSentence.replace('___', '_____');
        holoText(g, shown, PW / 2, 130, 'bold 26px Arial, sans-serif', 'center', 'rgb(255,240,170)');
        if (wordTarget) drawPixelArt(g, wordTarget, PW / 2, 205, 96);
        holoText(g, 'Eat the word that fits the picture!', PW / 2, 260, '14px Arial, sans-serif', 'center', 'rgb(170,215,230)');
        const age = eat ? now() - eat.start : EAT_ANIM_S;
        const animOn = eat && age < EAT_ANIM_S;
        const mouthOpen = animOn && age < 0.25;
        let sx = 1, sy = 1;
        if (animOn && age < 0.4) {
            const wob = Math.cos(2 * Math.PI * age / 0.3) * Math.exp(-age / 0.12);
            sy = 1 - 0.22 * wob; sx = 1 + 0.15 * wob;
        }
        const d = mouthOpen ? eatDir : dir;
        const name = ['up', 'down', 'left', 'right'][d] + (mouthOpen && d !== 0 ? '_open' : '');
        const pic = img[name], size = CW - 4;
        const mxp = GXW + mx * CW + 2, myp = GY + my * CW + 2;
        if (pic && pic.naturalWidth) g.drawImage(pic, mxp + size * (1 - sx) / 2, myp + size * (1 - sy), size * sx, size * sy);
        if (wordGrid[mx] && wordGrid[mx][my]) {
            g.font = 'bold 34px Arial, sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = '#000';
            g.fillText(wordGrid[mx][my], GXW + mx * CW + CW / 2, GY + my * CW + CW / 2 + 1);
        }
        if (animOn) {
            const grav = 7;
            const fade = age < 0.35 ? 1 : Math.max(0, 1 - (age - 0.35) / (EAT_ANIM_S - 0.35));
            const cx = GXW + eat.cellX * CW, cy = GY + eat.cellY * CW;
            g.globalAlpha = fade;
            for (const c of eat.crumbs) {
                const x = c.x + c.vx * age, y = c.y + c.vy * age + 0.5 * grav * age * age, sz = c.size * CW;
                g.fillStyle = c.col;
                g.fillRect(cx + x * CW - sz / 2, cy + y * CW - sz / 2, sz, sz);
            }
            if (eat.spat) {
                g.save();
                g.translate(cx + (0.5 + eat.spatVx * age) * CW, cy + (0.4 - 1.8 * age + 0.5 * grav * age * age) * CW);
                g.rotate(eat.spatVx * 400 * age * Math.PI / 180);
                g.font = 'bold 20px Arial, sans-serif';
                g.textAlign = 'center'; g.textBaseline = 'middle';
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
    }

    // The board: dark plates set into the deck with glowing seams, the HUD lit up, the muncher, the eating animation
    function drawBoard(g, t) {
        if (wordMode) { drawWordBoard(g, t); return; }
        const cell = 600 / boardSize;   // board always fills 600px: 150px at 4x4
        if (!boardPix || boardPixVersion !== boardVersion) {     // plates and numbers: drawn again only when they change
            const [c, d] = panelCanvas(PW, PH);
            const gw = boardSize * cell;
            d.fillStyle = 'rgb(12,14,20)';
            d.fillRect(GX - 6, GY - 6, gw + 12, gw + 12);
            for (let y = 0; y < boardSize; ++y)
                for (let x = 0; x < boardSize; ++x) {
                    const l = GX + x * cell + 3, tp = GY + y * cell + 3, w = cell - 6;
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
            for (let y = 0; y < boardSize; ++y)
                for (let x = 0; x < boardSize; ++x) {
                    if (algebraMode) {
                        const p = algebraGrid[x][y];
                        if (p) {
                            holoText(d, p.eq, GX + x * cell + cell / 2, GY + y * cell + cell / 2 - 20, fitFontForText(d, p.eq, cell - 12, 18, 10));
                            holoText(d, `x = ${p.claimedX}`, GX + x * cell + cell / 2, GY + y * cell + cell / 2 + 20, fitFontForText(d, `x = ${p.claimedX}`, cell - 12, 18, 10));
                        }
                    } else if (ooMode) {
                        const p = ooGrid[x][y];
                        if (p) {
                            holoText(d, p.expr, GX + x * cell + cell / 2, GY + y * cell + cell / 2 - 20, fitFontForText(d, p.expr, cell - 12, 18, 10));
                            holoText(d, `= ${p.claimed}`, GX + x * cell + cell / 2, GY + y * cell + cell / 2 + 20, fitFontForText(d, `= ${p.claimed}`, cell - 12, 18, 10));
                        }
                    } else {
                    const text = (additionMode || subtractionMode) ? addGrid[x][y] : (grid[x][y] ? String(grid[x][y]) : '');
                    if (text) holoText(d, text, GX + x * cell + cell / 2, GY + y * cell + cell / 2 + 1, fitFontForText(d, text, cell - 12, 18, 10));
                    }
                }
            boardPix = c;
            boardPixVersion = boardVersion;
        }
        blit(g, boardPix);
        const gw = boardSize * cell, pulse = 0.75 + 0.25 * Math.sin(t * 1.8);
        for (const [w, a] of [[4, 60], [1.5, 170]]) {
            g.strokeStyle = `rgba(80,220,255,${a * pulse / 255})`;
            g.lineWidth = w;
            g.beginPath();
            for (let i = 0; i <= boardSize; ++i) {
                g.moveTo(GX + i * cell, GY); g.lineTo(GX + i * cell, GY + gw);
                g.moveTo(GX, GY + i * cell); g.lineTo(GX + gw, GY + i * cell);
            }
            g.stroke();
        }

        // the HUD
        holoText(g, `Score: ${shownScore}`, 20, 28, 'bold 21px Arial, sans-serif', 'left');
        holoText(g, `High: ${highScore()}`, PW - 20, 28, 'bold 21px Arial, sans-serif', 'right');
        if (additionMode || subtractionMode) holoText(g, `Target: ${targetNumber}`, PW / 2, 28, 'bold 25px Arial, sans-serif', 'center', 'rgb(255,240,170)', 'rgba(255,190,60,0.24)');
        else if (ooMode || algebraMode) {
            const bossRound = incrementalMode && additionRound >= 4;
            const tier = incrementalMode ? Math.min(3, additionRound) : 0;
            const tierName = bossRound ? 'BOSS — Mixed'
                : ooMode
                ? (tier === 0 ? 'Basic' : tier === 1 ? '4-Term & Exponents' : 'Negatives, Division & Exponents')
                : (tier === 0 ? 'Basic' : tier === 1 ? 'Parentheses' : tier === 2 ? 'Both Sides' : 'Division');
            holoText(g, `Round: ${additionRound + 1} — ${tierName}`, PW / 2, 94, 'bold 20px Arial, sans-serif', 'center', 'rgb(255,240,170)', 'rgba(255,190,60,0.24)');
        }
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
        holoText(g, `${how} ${additionMode ? 'Find sums that make the Target!' : subtractionMode ? 'Find differences that make the Target!' : algebraMode ? 'Eat equations solved correctly!' : ooMode ? 'Eat expressions worked correctly!' : 'Eat prime numbers!'}`, PW / 2, 112, '14px Arial, sans-serif', 'center', 'rgb(170,215,230)');
        if (additionMode || subtractionMode || algebraMode || ooMode) {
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
        const pic = img[name], size = cell - 4;
        const mxp = GX + mx * cell + 2, myp = GY + my * cell + 2;
        if (pic && pic.naturalWidth) g.drawImage(pic, mxp + size * (1 - sx) / 2, myp + size * (1 - sy), size * sx, size * sy);
        if (!additionMode && grid[mx][my]) {
            g.font = 'bold 21px Arial, sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = '#000';
            g.fillText(String(grid[mx][my]), GX + mx * cell + cell / 2, GY + my * cell + cell / 2 + 1);
        }
        if (animOn) {        // the food: thrown out along a curve, fading at the end
            const grav = 7;
            const fade = age < 0.35 ? 1 : Math.max(0, 1 - (age - 0.35) / (EAT_ANIM_S - 0.35));
            const cx = GX + eat.cellX * cell, cy = GY + eat.cellY * cell;
            g.globalAlpha = fade;
            for (const c of eat.crumbs) {
                const x = c.x + c.vx * age, y = c.y + c.vy * age + 0.5 * grav * age * age, sz = c.size * cell;
                g.fillStyle = c.col;
                g.fillRect(cx + x * cell - sz / 2, cy + y * cell - sz / 2, sz, sz);
            }
            if (eat.spat) {  // a wrong answer, spat back out, spinning away
                g.save();
                g.translate(cx + (0.5 + eat.spatVx * age) * cell, cy + (0.4 - 1.8 * age + 0.5 * grav * age * age) * cell);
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
            if (state === 'math' || state === 'words') { state = 'mode'; Sound.play('back'); }
            else if (state === 'mode' || state === 'settings' || state === 'scores') { state = 'menu'; Sound.play('back'); }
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
