// Rubik's Cube solver for make.fun's rubiks-cube-solver bounty.
// Kociemba's two-phase algorithm, searched past the first solution for the shortest one it can find
// within a fixed node budget (never the clock, so every run writes the same bytes). Each cube is
// searched from three axis orientations and as its inverse, the six searches deepened together.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const TOTAL_BUDGET = Number(process.env.SOLVER_BUDGET ?? 0) || 22_000_000; // nodes for the whole set

// ---------- cubie model ----------
const FACES = 'URFDLB';
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CF = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EF = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

const ident = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
// a * b : apply a, then b
function mul(a, b) {
  const r = { cp: [], co: [], ep: [], eo: [] };
  for (let i = 0; i < 8; i++) { r.cp[i] = a.cp[b.cp[i]]; r.co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[i] = a.ep[b.ep[i]]; r.eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return r;
}
function inv(a) {
  const r = ident();
  for (let i = 0; i < 8; i++) { r.cp[a.cp[i]] = i; }
  for (let i = 0; i < 8; i++) { r.co[i] = (3 - a.co[r.cp[i]]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[a.ep[i]] = i; }
  for (let i = 0; i < 12; i++) { r.eo[i] = a.eo[r.ep[i]]; }
  return r;
}
const same = (a, b) => a.cp.every((v, i) => v === b.cp[i]) && a.co.every((v, i) => v === b.co[i]) && a.ep.every((v, i) => v === b.ep[i]) && a.eo.every((v, i) => v === b.eo[i]);

const B = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const MOVES = []; // 18 cubies, m = face*3 + power
for (let fc = 0; fc < 6; fc++) { let c = B[fc]; for (let p = 0; p < 3; p++) { MOVES.push(c); c = mul(c, B[fc]); } }
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const invMove = (m) => m - (m % 3) + (2 - (m % 3));

function fromFacelets(s) {
  const c = ident();
  for (let i = 0; i < 8; i++) {
    let o = 0;
    while (o < 3 && s[CF[i][o]] !== 'U' && s[CF[i][o]] !== 'D') o++;
    const a = s[CF[i][(o + 1) % 3]], b = s[CF[i][(o + 2) % 3]];
    const j = CC.findIndex((cc) => cc[1] === a && cc[2] === b);
    c.cp[i] = j; c.co[i] = o;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = EC.findIndex((e) => e[0] === a && e[1] === b), o = 0;
    if (j < 0) { j = EC.findIndex((e) => e[0] === b && e[1] === a); o = 1; }
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

// ---------- coordinates ----------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const Cnk = (n, k) => { if (k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return Math.round(r); };
function getTwist(c) { let r = 0; for (let i = 0; i < 7; i++) r = r * 3 + c.co[i]; return r; }
function setTwist(c, v) { let s = 0; for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; s += c.co[i]; v = (v / 3) | 0; } c.co[7] = (15 - s) % 3; }
function getFlip(c) { let r = 0; for (let i = 0; i < 11; i++) r = r * 2 + c.eo[i]; return r; }
function setFlip(c, v) { let s = 0; for (let i = 10; i >= 0; i--) { c.eo[i] = v & 1; s += c.eo[i]; v >>= 1; } c.eo[11] = s & 1; }
function getSlice(c) { // combination of positions holding edges 8..11
  let r = 0, k = 4;
  for (let i = 11; i >= 0; i--) if (c.ep[i] >= 8) { r += Cnk(i, k); k--; }
  return 494 - r;
}
function setSlice(c, v) {
  v = 494 - v;
  let k = 4; const pos = new Array(12).fill(false);
  for (let i = 11; i >= 0; i--) { if (k > 0 && v >= Cnk(i, k)) { v -= Cnk(i, k); pos[i] = true; k--; } }
  let s = 8, o = 0;
  for (let i = 0; i < 12; i++) c.ep[i] = pos[i] ? s++ : o++;
}
function rank(arr, n) { let r = 0; for (let i = 0; i < n; i++) { let cnt = 0; for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) cnt++; r += cnt * FACT[n - 1 - i]; } return r; }
function unrank(v, n) { const pool = []; for (let i = 0; i < n; i++) pool.push(i); const out = []; for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (v / f) | 0; v -= q * f; out.push(pool.splice(q, 1)[0]); } return out; }
const getCPerm = (c) => rank(c.cp, 8);
function setCPerm(c, v) { c.cp = unrank(v, 8); }
const getE8 = (c) => rank(c.ep, 8);
function setE8(c, v) { const p = unrank(v, 8); for (let i = 0; i < 8; i++) c.ep[i] = p[i]; for (let i = 8; i < 12; i++) c.ep[i] = i; }
const getSP = (c) => rank(c.ep.slice(8).map((x) => x - 8), 4);
function setSP(c, v) { const p = unrank(v, 4); for (let i = 0; i < 8; i++) c.ep[i] = i; for (let i = 0; i < 4; i++) c.ep[8 + i] = p[i] + 8; }

const P2MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
const P2CAP = Number(process.env.P2CAP ?? 12);
const isP2 = new Uint8Array(18); for (const m of P2MOVES) isP2[m] = 1;

function moveTable(n, set, get, moves) {
  const t = new Uint16Array(n * 18);
  for (let v = 0; v < n; v++) {
    const c = ident(); set(c, v);
    for (const m of moves) t[v * 18 + m] = get(mul(c, MOVES[m]));
  }
  return t;
}
function pruneTableSafe(n1, t1, n2, t2, moves) {
  const N = n1 * n2; const p = new Uint8Array(N).fill(255); p[0] = 0; let done = 1, d = 0;
  while (done < N) {
    const back = done > N / 2; let found = 0;
    for (let i = 0; i < N; i++) {
      if (back) {
        if (p[i] !== 255) continue;
        const a = (i / n2) | 0, b = i - a * n2;
        for (const m of moves) { const j = t1[a * 18 + m] * n2 + t2[b * 18 + m]; if (p[j] === d) { p[i] = d + 1; found++; break; } }
      } else {
        if (p[i] !== d) continue;
        const a = (i / n2) | 0, b = i - a * n2;
        for (const m of moves) { const j = t1[a * 18 + m] * n2 + t2[b * 18 + m]; if (p[j] === 255) { p[j] = d + 1; found++; } }
      }
    }
    if (found === 0) break;
    done += found; d++;
  }
  return p;
}

const T0=Date.now();
const ALL = [...Array(18).keys()];
const twistM = moveTable(2187, setTwist, getTwist, ALL);
const flipM = moveTable(2048, setFlip, getFlip, ALL);
const sliceM = moveTable(495, setSlice, getSlice, ALL);
const cpM = moveTable(40320, setCPerm, getCPerm, ALL);
const e8M = moveTable(40320, setE8, getE8, P2MOVES);
const spM = moveTable(24, setSP, getSP, P2MOVES);
const pST = pruneTableSafe(495, sliceM, 2187, twistM, ALL);
const pSF = pruneTableSafe(495, sliceM, 2048, flipM, ALL);
const pTF = pruneTableSafe(2187, twistM, 2048, flipM, ALL);
const pSC = pruneTableSafe(24, spM, 40320, cpM, P2MOVES);
const pSE = pruneTableSafe(24, spM, 40320, e8M, P2MOVES);

if (process.env.SOLVER_DEBUG) console.error('tables ms', Date.now()-T0);
// ---------- symmetry: rotation about the URF-DBL axis ----------
const S = {
  cp: [0, 4, 5, 1, 3, 7, 6, 2], co: [1, 2, 1, 2, 2, 1, 2, 1],
  ep: [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2], eo: [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1],
};
const Si = inv(S);
// moveMap[k][m']: the move of the original cube that move m' of variant k stands for
function conjMap(A, Ai) { // variant = A * C * Ai ; variant move m' = A * m * Ai  ->  m = Ai m' A
  const map = new Int8Array(18).fill(-1);
  for (let mp = 0; mp < 18; mp++) { const x = mul(mul(Ai, MOVES[mp]), A); for (let m = 0; m < 18; m++) if (same(x, MOVES[m])) map[mp] = m; }
  return map;
}
const S2 = mul(S, S), S2i = inv(S2);
const ROT = [[ident(), ident()], [S, Si], [S2, S2i]];
const ROTMAP = ROT.map(([A, Ai]) => conjMap(A, Ai));
for (const mp of ROTMAP) for (const v of mp) if (v < 0) throw new Error('symmetry map failed');

// ---------- search ----------
let nodes = 0, budget = 0, dcur = 0;
class Abort extends Error {}

function solveCube(cube, cubeBudget) {
  nodes = 0; budget = cubeBudget;
  const variants = [];
  for (let r = 0; r < 3; r++) for (let iv = 0; iv < 2; iv++) {
    const [A, Ai] = ROT[r];
    const base = iv ? inv(cube) : cube;
    const c = mul(mul(A, base), Ai);
    variants.push({ c, r, iv, tw: getTwist(c), fl: getFlip(c), sl: getSlice(c), cpc: getCPerm(c) });
  }
  let best = 31, bestMoves = null;
  const path = new Int8Array(40);

  function finish(v, len) {
    const map = ROTMAP[v.r];
    let ms = Array.from(path.slice(0, len), (m) => map[m]);
    if (v.iv) ms = ms.reverse().map(invMove);
    // verify on the original cube
    let c = cube; for (const m of ms) c = mul(c, MOVES[m]);
    if (!same(c, ident())) return;
    best = len; bestMoves = ms; if (process.env.SOLVER_TRACE) console.error('  found',len,'d1',dcur,'nodes',nodes);
  }

  function phase2Start(v, d) {
    // build cubie state after phase-1 moves
    let c = v.c; for (let i = 0; i < d; i++) c = mul(c, MOVES[path[i]]);
    const cp = getCPerm(c), e8 = getE8(c), sp = getSP(c);
    const limit = Math.min(best - 1 - d, P2CAP);
    const lb = Math.max(pSC[sp * 40320 + cp], pSE[sp * 40320 + e8]);
    if (lb > limit) return;
    const last = d > 0 ? path[d - 1] : -1;
    for (let L = lb; L <= limit; L++) {
      if (search2(cp, e8, sp, d, L, last)) { finish(v, d + L); return; }
    }
  }
  function search2(cp, e8, sp, pos, togo, last) {
    if (togo === 0) return cp === 0 && e8 === 0 && sp === 0;
    if (++nodes > budget) throw new Abort();
    const lf = last < 0 ? -1 : (last / 3) | 0;
    for (const m of P2MOVES) {
      const fc = (m / 3) | 0;
      if (fc === lf || fc + 3 === lf) continue;
      const ncp = cpM[cp * 18 + m], ne8 = e8M[e8 * 18 + m], nsp = spM[sp * 18 + m];
      if (pSC[nsp * 40320 + ncp] >= togo || pSE[nsp * 40320 + ne8] >= togo) continue;
      path[pos] = m;
      if (search2(ncp, ne8, nsp, pos + 1, togo - 1, m)) return true;
    }
    return false;
  }
  function search1(v, tw, fl, sl, pos, togo, last) {
    if (togo === 0) {
      if (pos > 0 && isP2[last]) return; // shorter phase-1 already covered it
      phase2Start(v, pos);
      return;
    }
    if (++nodes > budget) throw new Abort();
    const lf = last < 0 ? -1 : (last / 3) | 0;
    for (let m = 0; m < 18; m++) {
      const fc = (m / 3) | 0;
      if (fc === lf || fc + 3 === lf) continue;
      const ntw = twistM[tw * 18 + m], nfl = flipM[fl * 18 + m], nsl = sliceM[sl * 18 + m];
      const h = Math.max(pST[nsl * 2187 + ntw], pSF[nsl * 2048 + nfl], pTF[ntw * 2048 + nfl]);
      if (h >= togo) continue;
      // when h == 0 with togo-1 > 0 we still continue (phase-1 can end later)
      path[pos] = m;
      search1(v, ntw, nfl, nsl, pos + 1, togo - 1, m);
      if (best - 1 < pos + 1) return;
    }
  }

  try {
    for (let d = 0; d < best; d++) { dcur = d; if (process.env.SOLVER_TRACE) console.error(' depth',d,'nodes',nodes);
      for (const v of variants) {
        const h = Math.max(pST[v.sl * 2187 + v.tw], pSF[v.sl * 2048 + v.fl], pTF[v.tw * 2048 + v.fl]);
        if (h > d || d >= best) continue;
        search1(v, v.tw, v.fl, v.sl, 0, d, -1);
      }
    }
  } catch (e) { if (!(e instanceof Abort)) throw e; }
  return { moves: bestMoves, used: nodes };
}

// ---------- main ----------
const ids = readdirSync(INPUT).filter((d) => /^i\d+$/.test(d)).sort();
let left = TOTAL_BUDGET;
const stats = [];
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const s = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(s);
  const share = Math.floor(left / (ids.length - k));
  let res = solveCube(cube, share);
  if (!res.moves) { if (process.env.SOLVER_DEBUG) console.error(id,'no sol in budget'); res = solveCube(cube, 1e12); } // never leave a cube unanswered
  left -= res.used;
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), res.moves.map(moveName).join(' ') + '\n');
  stats.push(`${id}:${res.moves.length}`);
  if (process.env.SOLVER_DEBUG) console.error(id, res.moves.length, res.used, Date.now()-T0);
}
if (process.env.SOLVER_DEBUG) console.error(stats.join(' '));
