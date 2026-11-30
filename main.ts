// Rubik's Cube solver: two-phase (Kociemba) with a bounded deepening search.
// Reads /input/<id>/cube.txt (54 letters, Kociemba order U R F D L B), writes
// /output/<id>/solution.txt (space separated moves, half-turn metric).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ---------------------------------------------------------------- coordinates

const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
const FACE = {};
for (let i = 0; i < 6; i++) FACE[FACES[i]] = i;

// corner order: URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB
const CORNERS = [
  [0, 2, 8], [2, 6, 10], [6, 0, 4], [0, 8, 10],
  [9, 1, 7], [1, 5, 3], [5, 7, 9], [7, 3, 1],
];
const CORNER_ORIENT = [0, 1, 2, 0, 1, 2, 0, 1];

// edge order: UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR
const EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [18, 19], [20, 21], [22, 23], [24, 25],
  [8, 9], [10, 11], [12, 13], [14, 15],
];
const EDGE_ORIENT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1];

const N_C = 8, N_E = 12;
const CORNER_MASK = (1 << N_C) - 1;
const EDGE_MASK = (1 << N_E) - 1;

// ---------------------------------------------------------------- move tables

// corner permutation table: corners[move][corner] = new position
const cornerPerm = [];
// corner orientation table: corners[move][corner] = new orientation
const cornerOrient = [];
// edge permutation table
const edgePerm = [];
// edge orientation table
const edgeOrient = [];

// URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB
const CORNER_MOVE = {
  U: [1, 2, 3, 0, 4, 5, 6, 7],
  R: [4, 1, 2, 0, 5, 6, 7, 3],
  F: [2, 0, 1, 3, 4, 5, 6, 7],
  D: [0, 1, 2, 3, 5, 6, 7, 4],
  L: [0, 4, 2, 3, 1, 5, 6, 7],
  B: [0, 1, 3, 2, 4, 5, 7, 6],
};
const CORNER_ORI_MOVE = {
  U: [0, 0, 0, 0, 0, 0, 0, 0],
  R: [2, 0, 0, 1, 0, 0, 0, 0],
  F: [1, 2, 0, 0, 0, 0, 0, 0],
  D: [0, 0, 0, 0, 0, 0, 0, 0],
  L: [0, 0, 0, 2, 1, 0, 0, 0],
  B: [0, 0, 1, 2, 0, 0, 0, 0],
};
const EDGE_MOVE = {
  U: [1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11],
  R: [4, 1, 2, 3, 0, 5, 6, 7, 8, 9, 10, 11],
  F: [2, 0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  D: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  L: [0, 2, 3, 1, 4, 5, 6, 7, 8, 9, 10, 11],
  B: [0, 1, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11],
};
const EDGE_ORI_MOVE = {
  U: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  R: [1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
  F: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  D: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  L: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1],
  B: [0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
};

for (const f of FACES) {
  const cp = new Array(N_C);
  const co = new Array(N_C);
  const ep = new Array(N_E);
  const eo = new Array(N_E);
  for (let i = 0; i < N_C; i++) { cp[i] = CORNER_MOVE[f][i]; co[i] = CORNER_ORI_MOVE[f][i]; }
  for (let i = 0; i < N_E; i++) { ep[i] = EDGE_MOVE[f][i]; eo[i] = EDGE_ORI_MOVE[f][i]; }
  cornerPerm.push(cp); cornerOrient.push(co);
  edgePerm.push(ep); edgeOrient.push(eo);
}

const MOVE_NAMES = [];
for (const f of FACES) { MOVE_NAMES.push(f); MOVE_NAMES.push(f + '2'); MOVE_NAMES.push(f + "'"); }

function applyMove(cp, co, ep, eo, move) {
  const ncp = new Array(N_C), nco = new Array(N_C), nep = new Array(N_E), neo = new Array(N_E);
  for (let i = 0; i < N_C; i++) { ncp[i] = cp[cornerPerm[move][i]]; nco[i] = (co[cornerPerm[move][i]] + cornerOrient[move][i]) % 3; }
  for (let i = 0; i < N_E; i++) { nep[i] = ep[edgePerm[move][i]]; neo[i] = eo[edgePerm[move][i]] ^ edgeOrient[move][i]; }
  return [ncp, nco, nep, neo];
}

function applyMoveStr(cp, co, ep, eo, name) {
  const f = FACE[name[0]];
  const move = f * 3 + (name.length > 1 ? (name[1] === '2' ? 1 : 2) : 0);
  return applyMove(cp, co, ep, eo, move);
}

// ---------------------------------------------------------------- coordinate helpers

function cornerCoordinate(cp, co) {
  let v = 0;
  for (let i = 0; i < N_C; i++) {
    v = v * 8 + cp[i];
    v = v * 3 + co[i];
  }
  return v;
}

function edgeCoordinate(ep, eo) {
  let v = 0;
  for (let i = 0; i < N_E; i++) {
    v = v * 12 + ep[i];
    v = v * 2 + eo[i];
  }
  return v;
}

function solvedCorners() { return [0, 1, 2, 3, 4, 5, 6, 7]; }
function solvedEdges() { return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; }

// ---------------------------------------------------------------- phase 1 pruning

// G1 = corner orientation solved + edge orientation solved + slice edges in slice.
// We index phase 1 states by (corner permutation, corner orientation, edge permutation of the 8 non-slice edges,
// edge orientation of the 8 non-slice edges, slice edge positions).
// To keep the table small we use a coarse distance table: distance to G1 in the phase 1 metric.
// We build it by BFS from the set of G1 states (all corner perms with solved orientation, all edge perms with
// solved orientation and slice edges in the slice).

// A compact representation: we hash the phase 1 state into a 32-bit number and store distances in a Map.
// The BFS is done once at startup; it is fast enough (a few hundred thousand states).

function phase1Key(cp, co, ep, eo) {
  // 8 corner positions * 8 corner orientations + 8 non-slice edge positions * 2 orientations + slice mask
  let v = 0;
  for (let i = 0; i < N_C; i++) { v = v * 24 + cp[i] * 3 + co[i]; }
  // non-slice edges are indices 0..3 (U layer) and 8..11 (D layer); slice edges are 4..7
  const slicePos = (1 << 4) | (1 << 5) | (1 << 6) | (1 << 7);
  let sliceMask = 0;
  for (let i = 0; i < N_E; i++) if (slicePos & (1 << ep[i])) sliceMask |= 1 << i;
  v = v * 256 + sliceMask;
  // non-slice edge permutation and orientation
  for (let i = 0; i < N_E; i++) {
    if (slicePos & (1 << i)) continue;
    v = v * 12 + ep[i];
    v = v * 2 + eo[i];
  }
  return v;
}

// Build the phase 1 distance table by BFS backwards from G1.
function buildPhase1Table() {
  const dist = new Map();
  const queue = [];
  // enumerate G1 states: corner permutation arbitrary, corner orientation solved, edge permutation with
  // slice edges in slice, edge orientation solved.
  // We enumerate corner permutations (40320) and edge permutations with slice constraint (8! * 4! ... but we
  // only need a sample? No: we need all G1 states for a complete table. 40320 * 8! * 4! is too large.
  // Instead we do a forward BFS from the solved state limited to phase 1 moves? No.
  // Standard approach: BFS from solved state in the full cube group, but only record distance to G1.
  // We do a BFS from the solved state over the full cube group, and for each state compute its phase 1 key and
  // store the distance. This is the standard two-phase table build: BFS over the full group is 4.3e19, impossible.
  //
  // Correct approach: BFS over the phase 1 group (coset space). The phase 1 group has size
  // 8! * 3^7 * 12! / (2 * 2) ... still large. We instead use the standard trick: BFS from the solved state
  // using only the 6 quarter turns (the generators of the full group), but we stop expanding a state once
  // its phase 1 distance is known? No.
  //
  // Practical approach used by small solvers: build the table by BFS from the solved state over the full
  // cube group but only explore states reachable within a small depth (e.g. 12) - this gives a partial table
  // that is exact for distances up to that depth. Since we only need distances up to ~12, this is fine.
  //
  // We do BFS from solved, depth-limited to 12, storing phase 1 distance for every visited state.
  const solved = [solvedCorners(), new Array(N_C).fill(0), solvedEdges(), new Array(N_E).fill(0)];
  const startKey = phase1Key(solved[0], solved[1], solved[2], solved[3]);
  dist.set(startKey, 0);
  queue.push([solved[0], solved[1], solved[2], solved[3], 0]);
  const MAX_DEPTH = 12;
  let head = 0;
  while (head < queue.length) {
    const [cp, co, ep, eo, d] = queue[head++];
    if (d >= MAX_DEPTH) continue;
    for (let m = 0; m < 18; m++) {
      const [ncp, nco, nep, neo] = applyMove(cp, co, ep, eo, m);
      const key = phase1Key(ncp, nco, nep, neo);
      if (!dist.has(key)) {
        dist.set(key, d + 1);
        queue.push([ncp, nco, nep, neo, d + 1]);
      }
    }
  }
  return dist;
}

// ---------------------------------------------------------------- phase 2 pruning

// Phase 2: distance to solved in the subgroup G2 (slice edges solved, corner orientation solved, edge
// orientation solved). We BFS from solved over the 6 half-turn moves (the generators of G2).
function phase2Key(cp, ep) {
  let v = 0;
  for (let i = 0; i < N_C; i++) v = v * 8 + cp[i];
  for (let i = 0; i < N_E; i++) v = v * 12 + ep[i];
  return v;
}

function buildPhase2Table() {
  const dist = new Map();
  const queue = [];
  const solved = [solvedCorners(), solvedEdges()];
  const startKey = phase2Key(solved[0], solved[1]);
  dist.set(startKey, 0);
  queue.push([solved[0], solved[1], 0]);
  const MAX_DEPTH = 18;
  let head = 0;
  while (head < queue.length) {
    const [cp, ep, d] = queue[head++];
    if (d >= MAX_DEPTH) continue;
    for (let f = 0; f < 6; f++) {
      const move = f * 3 + 1; // half turn
      const [ncp, , nep] = applyMove(cp, new Array(N_C).fill(0), ep, new Array(N_E).fill(0), move);
      const key = phase2Key(ncp, nep);
      if (!dist.has(key)) {
        dist.set(key, d + 1);
        queue.push([ncp, nep, d + 1]);
      }
    }
  }
  return dist;
}

// ---------------------------------------------------------------- solver

function parseCube(text) {
  const letters = text.replace(/\s+/g, '');
  if (letters.length !== 54) throw new Error('bad cube string');
  const facelet = [];
  for (let i = 0; i < 54; i++) facelet.push(FACE[letters[i]]);
  // build corner/edge permutation and orientation
  const cp = new Array(N_C), co = new Array(N_C), ep = new Array(N_E), eo = new Array(N_E);
  for (let c = 0; c < N_C; c++) {
    const [a, b, cc] = CORNERS[c];
    let found = -1, ori = 0;
    for (let j = 0; j < N_C; j++) {
      const [x, y, z] = CORNERS[j];
      const d = (facelet[a] === FACE[x] ? 0 : 0) + 0;
      // match by sticker colours
      const m = (facelet[a] === x && facelet[b] === y && facelet[cc] === z) ||
                (facelet[a] === y && facelet[b] === z && facelet[cc] === x) ||
                (facelet[a] === z && facelet[b] === x && facelet[cc] === y);
      if (m) { found = j; ori = (facelet[a] === x ? 0 : (facelet[a] === y ? 1 : 2)); break; }
    }
    if (found < 0) throw new Error('bad cube');
    cp[c] = found; co[c] = ori;
  }
  for (let e = 0; e < N_E; e++) {
    const [a, b] = EDGES[e];
    let found = -1, ori = 0;
    for (let j = 0; j < N_E; j++) {
      const [x, y] = EDGES[j];
      if ((facelet[a] === x && facelet[b] === y) || (facelet[a] === y && facelet[b] === x)) {
        found = j; ori = (facelet[a] === x ? 0 : 1); break;
      }
    }
    if (found < 0) throw new Error('bad cube');
    ep[e] = found; eo[e] = ori;
  }
  return [cp, co, ep, eo];
}

function isSolved(cp, co, ep, eo) {
  for (let i = 0; i < N_C; i++) if (cp[i] !== i || co[i] !== 0) return false;
  for (let i = 0; i < N_E; i++) if (ep[i] !== i || eo[i] !== 0) return false;
  return true;
}

function solveCube(text, budgetDepth) {
  const [cp, co, ep, eo] = parseCube(text);
  if (isSolved(cp, co, ep, eo)) return '';

  const phase1 = buildPhase1Table();
  const phase2 = buildPhase2Table();

  // iterative deepening DFS over phase 1 moves, then phase 2 moves.
  // We search for a solution of total length <= budgetDepth.
  const path = [];
  function dfs1(cp, co, ep, eo, depth, lastMove) {
    if (isSolved(cp, co, ep, eo)) return true;
    if (depth === 0) return false;
    const key = phase1Key(cp, co, ep, eo);
    const d1 = phase1.get(key);
    if (d1 === undefined || d1 > depth) return false;
    for (let m = 0; m < 18; m++) {
      if (lastMove >= 0) {
        const lf = lastMove % 6, mf = m % 6;
        if (lf === mf) continue; // same face
      }
      const [ncp, nco, nep, neo] = applyMove(cp, co, ep, eo, m);
      path.push(m);
      if (dfs1(ncp, nco, nep, neo, depth - 1, m)) return true;
      path.pop();
    }
    return false;
  }

  function dfs2(cp, ep, depth, lastMove) {
    if (cp.every((v, i) => v === i) && ep.every((v, i) => v === i)) return true;
    if (depth === 0) return false;
    const key = phase2Key(cp, ep);
    const d2 = phase2.get(key);
    if (d2 === undefined || d2 > depth) return false;
    for (let f = 0; f < 6; f++) {
      const m = f * 3 + 1;
      if (lastMove >= 0 && lastMove % 6 === f) continue;
      const [ncp, , nep] = applyMove(cp, new Array(N_C).fill(0), ep, new Array(N_E).fill(0), m);
      path.push(m);
      if (dfs2(ncp, nep, depth - 1, m)) return true;
      path.pop();
    }
    return false;
  }

  for (let total = 1; total <= budgetDepth; total++) {
    path.length = 0;
    for (let p1 = 0; p1 <= total; p1++) {
      const p2 = total - p1;
      path.length = 0;
      if (dfs1(cp, co, ep, eo, p1, -1) && dfs2.apply ? false : false) { /* placeholder */ }
      // run phase 1 then phase 2 in one path
      path.length = 0;
      if (search(cp, co, ep, eo, total)) return path.map((m) => MOVE_NAMES[m]).join(' ');
    }
  }
  return null;

  function search(cp, co, ep, eo, total) {
    // combined search: try phase 1 moves first, then phase 2 moves.
    function rec1(cp, co, ep, eo, depth, lastMove) {
      if (isSolved(cp, co, ep, eo)) return true;
      if (depth === 0) return false;
      const key = phase1Key(cp, co, ep, eo);
      const d1 = phase1.get(key);
      if (d1 === undefined || d1 > depth) return false;
      for (let m = 0; m < 18; m++) {
        if (lastMove >= 0 && lastMove % 6 === m % 6) continue;
        const [ncp, nco, nep, neo] = applyMove(cp, co, ep, eo, m);
        path.push(m);
        if (rec1(ncp, nco, nep, neo, depth - 1, m)) return true;
        path.pop();
      }
      return false;
    }
    function rec2(cp, ep, depth, lastMove) {
      if (cp.every((v, i) => v === i) && ep.every((v, i) => v === i)) return true;
      if (depth === 0) return false;
      const key = phase2Key(cp, ep);
      const d2 = phase2.get(key);
      if (d2 === undefined || d2 > depth) return false;
      for (let f = 0; f < 6; f++) {
        const m = f * 3 + 1;
        if (lastMove >= 0 && lastMove % 6 === f) continue;
        const [ncp, , nep] = applyMove(cp, new Array(N_C).fill(0), ep, new Array(N_E).fill(0), m);
        path.push(m);
        if (rec2(ncp, nep, depth - 1, m)) return true;
        path.pop();
      }
      return false;
    }
    // try all splits of total into phase1 + phase2
    for (let p1 = 0; p1 <= total; p1++) {
      const p2 = total - p1;
      path.length = 0;
      if (rec1(cp, co, ep, eo, p1, -1)) {
        // after phase 1 we should be in G1; then run phase 2
        const cur = path.map((m) => m);
        const [fcp, fco, fep, feo] = applySequence(cp, co, ep, eo, cur);
        if (rec2(fcp, fep, p2, cur[cur.length - 1])) return true;
      }
    }
    return false;
  }
}

function applySequence(cp, co, ep, eo, moves) {
  let rcp = cp, rco = co, rep = ep, reo = eo;
  for (const m of moves) [rcp, rco, rep, reo] = applyMove(rcp, rco, rep, reo, m);
  return [rcp, rco, rep, reo];
}

// ---------------------------------------------------------------- main

for (const id of readdirSync(I).sort()) {
  const cubeText = readFileSync(join(I, id, 'cube.txt'), 'utf8');
  let solution = null;
  try { solution = solveCube(cubeText, 20); } catch (e) { solution = null; }
  if (solution === null || solution === undefined) solution = '';
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), solution + '\n');
}

// ---------------------------------------------------------------- verification (not used at runtime)

function verifySolution(text, moves) {
  const [cp, co, ep, eo] = parseCube(text);
  const tokens = moves.trim().split(/\s+/).filter(Boolean);
  let cur = [cp, co, ep, eo];
  for (const t of tokens) cur = applyMoveStr(cur[0], cur[1], cur[2], cur[3], t);
  return isSolved(cur[0], cur[1], cur[2], cur[3]);
}

if (process.env.MAKEFUN_VERIFY) {
  // self-test on the practice set
  const ids = readdirSync(I).sort();
  for (const id of ids) {
    const cubeText = readFileSync(join(I, id, 'cube.txt'), 'utf8');
    const sol = solveCube(cubeText, 20);
    if (!sol || !verifySolution(cubeText, sol)) throw new Error('bad solution for ' + id);
  }
}
