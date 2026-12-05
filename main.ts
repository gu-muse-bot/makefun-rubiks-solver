// Rubik's Cube solver for make.fun's rubiks-cube-solver-01: Kociemba's
// two-phase algorithm, every table built by breadth-first search at
// startup (the repository ships no data). Phase 1 orients all pieces and
// puts the four slice edges into the slice, guided by slice x twist and
// slice x flip pruning tables; phase 2 solves the rest with U and D
// quarter turns and side half turns, guided by corner x slice-perm and
// edge x slice-perm tables. Phase 1 is enumerated at growing depth and
// each of its solutions is finished optimally in phase 2, the shortest
// total kept; merging the boundary move saves a move when the two
// phases end and start on the same face. Work is bounded by fixed node
// budgets, never the clock, so two runs answer byte for byte alike.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const FACES = "URFDLB";
// Cubie model identical to the kit's cube.mjs (cubejs, MIT): corners
// URF UFL ULB UBR DFR DLF DBL DRB, edges UR UF UL UB DR DF DL DB FR FL BL BR.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const MOVES = [];
for (let f = 0; f < 6; f++) {
  let cur = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  for (let p = 0; p < 3; p++) {
    const b = BASIC[f];
    const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
    for (let i = 0; i < 8; i++) { const s = b.cp[i]; cp[i] = cur.cp[s]; co[i] = (cur.co[s] + b.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { const s = b.ep[i]; ep[i] = cur.ep[s]; eo[i] = (cur.eo[s] + b.eo[i]) & 1; }
    cur = { cp, co, ep, eo };
    MOVES.push(cur);
  }
}
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 16, 7]; // U U2 U' D D2 D' R2 F2 B2 L2 (move numbers)

// ---------- coordinates ----------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function twistIdx(co) { let x = 0; for (let i = 0; i < 7; i++) x = x * 3 + co[i]; return x; }
function flipIdx(eo) { let x = 0; for (let i = 0; i < 11; i++) x = x * 2 + eo[i]; return x; }
function permIdx(p, n) {
  let x = 0;
  for (let i = 0; i < n - 1; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; x += c * FACT[n - 1 - i]; }
  return x;
}
const COMB = [];
for (let n = 0; n <= 12; n++) { COMB.push([]); for (let k = 0; k <= 4; k++) COMB[n].push(k === 0 ? 1 : n === 0 ? 0 : COMB[n - 1][k - 1] + COMB[n - 1][k]); }
function sliceIdx(ep) { let x = 0, k = 4; for (let i = 11; i >= 0 && k > 0; i--) if (ep[i] >= 8) { x += COMB[i][k]; k--; } return x; }
const SLICE_SOLVED = 494;
function edgePermIdx(ep) { return permIdx(ep.slice(0, 8), 8); }
function slicePermIdx(ep) { return permIdx([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8], 4); }

// ---------- coordinate move tables ----------
// Orientation tables by decoding the coordinate; permutation tables by
// BFS over representative cubie states (a coordinate's next value under
// a move depends only on the coordinate, so any representative serves).
function applyCp(cp, mv) { const o = new Array(8); for (let i = 0; i < 8; i++) o[i] = cp[mv.cp[i]]; return o; }
function applyEp(ep, mv) { const o = new Array(12); for (let i = 0; i < 12; i++) o[i] = ep[mv.ep[i]]; return o; }
function coordMoveTable(size, startState, idxOf, applyState, moveNums) {
  const table = new Array(size);
  const seen = new Uint8Array(size);
  const start = startState.slice();
  table[idxOf(start)] = null;
  seen[idxOf(start)] = 1;
  const queue = [start];
  while (queue.length) {
    const st = queue.pop();
    const ix = idxOf(st);
    const row = new Int32Array(moveNums.length);
    for (let k = 0; k < moveNums.length; k++) {
      const ns = applyState(st, MOVES[moveNums[k]]);
      const nx = idxOf(ns);
      row[k] = nx;
      if (!seen[nx]) { seen[nx] = 1; queue.push(ns); }
    }
    table[ix] = row;
  }
  return table;
}
const ALL = Array.from({ length: 18 }, (_, i) => i);
const twistMove = (() => {
  const t = new Array(2187);
  for (let x = 0; x < 2187; x++) {
    const co = new Array(8).fill(0); let v = x, sum = 0;
    for (let i = 6; i >= 0; i--) { co[i] = v % 3; v = (v / 3) | 0; sum += co[i]; }
    co[7] = (3 - (sum % 3)) % 3;
    t[x] = MOVES.map((mv) => { const o = new Array(8); for (let i = 0; i < 8; i++) o[i] = (co[mv.cp[i]] + mv.co[i]) % 3; return twistIdx(o); });
  }
  return t;
})();
const flipMove = (() => {
  const t = new Array(2048);
  for (let x = 0; x < 2048; x++) {
    const eo = new Array(12).fill(0); let sum = 0;
    for (let i = 0; i < 11; i++) { eo[i] = (x >> (10 - i)) & 1; sum += eo[i]; }
    eo[11] = sum & 1;
    t[x] = MOVES.map((mv) => { const o = new Array(12); for (let i = 0; i < 12; i++) o[i] = (eo[mv.ep[i]] + mv.eo[i]) & 1; return flipIdx(o); });
  }
  return t;
})();
const sliceMove = coordMoveTable(495, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], sliceIdx, applyEp, ALL);
const cornerMove = coordMoveTable(40320, [0, 1, 2, 3, 4, 5, 6, 7], (cp) => permIdx(cp, 8), applyCp, ALL);
const edgeMoveP2 = coordMoveTable(40320, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], edgePermIdx, applyEp, P2);
const slicePermMoveP2 = coordMoveTable(24, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], slicePermIdx, applyEp, P2);
const cornerMoveP2 = (() => {
  const t = new Array(40320);
  for (let x = 0; x < 40320; x++) t[x] = P2.map((m) => cornerMove[x][m]);
  return t;
})();

// ---------- pruning tables (BFS over coordinate pairs) ----------
function pruneTable(size, start, nexts) {
  const dist = new Int16Array(size).fill(-1);
  dist[start] = 0;
  let frontier = [start];
  while (frontier.length) {
    const next = [];
    for (const s of frontier) {
      const d = dist[s] + 1;
      for (const ns of nexts(s)) if (dist[ns] < 0) { dist[ns] = d; next.push(ns); }
    }
    frontier = next;
  }
  return dist;
}
const pruneSliceTwist = pruneTable(495 * 2187, SLICE_SOLVED * 2187 + 0, (s) => {
  const sl = (s / 2187) | 0, tw = s % 2187, out = [];
  for (let m = 0; m < 18; m++) out.push(sliceMove[sl][m] * 2187 + twistMove[tw][m]);
  return out;
});
const pruneSliceFlip = pruneTable(495 * 2048, SLICE_SOLVED * 2048 + 0, (s) => {
  const sl = (s / 2048) | 0, fl = s % 2048, out = [];
  for (let m = 0; m < 18; m++) out.push(sliceMove[sl][m] * 2048 + flipMove[fl][m]);
  return out;
});
const pruneCornerSlice = pruneTable(40320 * 24, 0, (s) => {
  const cp = (s / 24) | 0, sp = s % 24, out = [];
  for (let k = 0; k < P2.length; k++) out.push(cornerMoveP2[cp][k] * 24 + slicePermMoveP2[sp][k]);
  return out;
});
const pruneEdgeSlice = pruneTable(40320 * 24, 0, (s) => {
  const ep = (s / 24) | 0, sp = s % 24, out = [];
  for (let k = 0; k < P2.length; k++) out.push(edgeMoveP2[ep][k] * 24 + slicePermMoveP2[sp][k]);
  return out;
});

// ---------- facelets -> cubie (the kit's tables) ----------
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ["URF", "UFL", "ULB", "UBR", "DFR", "DLF", "DBL", "DRB"];
const EDGE_COLOR = ["UR", "UF", "UL", "UB", "DR", "DF", "DL", "DB", "FR", "FL", "BL", "BR"];
function fromFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== "U" && s[CORNER_FACELET[i][ori]] !== "D") ori++;
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]], c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    cp[i] = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}
function applyMoveTo(cube, m) {
  const mv = MOVES[m];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const s = mv.cp[i]; cp[i] = cube.cp[s]; co[i] = (cube.co[s] + mv.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const s = mv.ep[i]; ep[i] = cube.ep[s]; eo[i] = (cube.eo[s] + mv.eo[i]) & 1; }
  return { cp, co, ep, eo };
}

// ---------- phase searches ----------
let budget = 0; // shared deterministic node budget
function h1(tw, fl, sl) { return Math.max(pruneSliceTwist[sl * 2187 + tw], pruneSliceFlip[sl * 2048 + fl]); }
function dfs1(tw, fl, sl, depth, bound, lastFace, path, onSolution) {
  const h = h1(tw, fl, sl);
  if (depth + h > bound) return false;
  if (h === 0) { onSolution(path.slice(0, depth)); return budget <= 0; }
  if (--budget < 0) return true;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face === (lastFace + 3) % 6 && face < lastFace) continue;
    path[depth] = m;
    const stop = dfs1(twistMove[tw][m], flipMove[fl][m], sliceMove[sl][m], depth + 1, bound, face, path, onSolution);
    if (stop) return true;
  }
  return false;
}
function h2(cp, ep, sp) { return Math.max(pruneCornerSlice[cp * 24 + sp], pruneEdgeSlice[ep * 24 + sp]); }
function dfs2(cp, ep, sp, depth, bound, lastFace, path) {
  const h = h2(cp, ep, sp);
  const f = depth + h;
  if (h === 0) return depth;
  if (f > bound) return -f; // signal: smallest exceeded bound
  if (--budget < 0) return -1;
  let minNext = Infinity;
  for (let k = 0; k < P2.length; k++) {
    const m = P2[k], face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && ((lastFace === 0 && face === 3) || (lastFace === 3 && face === 0)) && face < lastFace) continue;
    path[depth] = m;
    const t = dfs2(cornerMoveP2[cp][k], edgeMoveP2[ep][k], slicePermMoveP2[sp][k], depth + 1, bound, face, path);
    if (t >= 0) return t;
    if (t === -1) return -1;
    if (-t < minNext) minNext = -t;
  }
  return -minNext;
}
function solvePhase2(cube) {
  const cp = permIdx(cube.cp, 8), ep = edgePermIdx(cube.ep), sp = slicePermIdx(cube.ep);
  const path = new Int32Array(24);
  let bound = h2(cp, ep, sp);
  while (true) {
    const t = dfs2(cp, ep, sp, 0, bound, -1, path);
    if (t >= 0) return Array.from(path.slice(0, t));
    if (t === -1 || bound >= 20) return null;
    bound = -t;
  }
}
function mergeSeq(a, b) {
  const out = Array.from(a);
  for (const m of b) {
    if (out.length && ((out[out.length - 1] / 3) | 0) === ((m / 3) | 0)) {
      const last = out[out.length - 1];
      const sum = ((last % 3) + 1) + ((m % 3) + 1); // powers as quarter turns: 1,2,3
      out.pop();
      const p = sum % 4;
      if (p !== 0) out.push(((last / 3) | 0) * 3 + (p - 1));
    } else out.push(m);
  }
  return out;
}
function solve(cube) {
  const tw = twistIdx(cube.co), fl = flipIdx(cube.eo), sl = sliceIdx(cube.ep);
  let best = null;
  budget = 7000000;
  const startBound = h1(tw, fl, sl);
  for (let d1 = startBound; d1 <= 16 && budget > 0; d1++) {
    if (best && d1 >= best.length) break;
    const path = new Int32Array(18);
    dfs1(tw, fl, sl, 0, d1, -1, path, (p1) => {
      let midCube = cube;
      for (const m of p1) midCube = applyMoveTo(midCube, m);
      if (best) {
        const lb = p1.length + h2(permIdx(midCube.cp, 8), edgePermIdx(midCube.ep), slicePermIdx(midCube.ep));
        if (lb >= best.length) return; // cannot improve, skip phase 2
      }
      const p2 = solvePhase2(midCube);
      if (p2) {
        const total = mergeSeq(p1, p2);
        if (!best || total.length < best.length) best = total;
      }
    });
  }
  return best;
}
const moveName = (m) => FACES[(m / 3) | 0] + ["", "2", "'"][m % 3];

function main() {
  const inDir = process.argv[2] || "/input";
  const outDir = process.argv[3] || "/output";
  for (let n = 1; n <= 10; n++) {
    const id = "i" + String(n).padStart(3, "0");
    const file = join(inDir, id, "cube.txt");
    if (!existsSync(file)) continue;
    const cube = fromFacelets(readFileSync(file, "utf8").trim());
    const sol = solve(cube) || [];
    mkdirSync(join(outDir, id), { recursive: true });
    writeFileSync(join(outDir, id, "solution.txt"), sol.map(moveName).join(" ") + "\n");
  }
}
main();
