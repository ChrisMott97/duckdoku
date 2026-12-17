// Duckdoku puzzle generator.
// Rules: one duck per row, column and colour region; no two ducks touch (incl. diagonally).
// Approach: place a valid solution first, grow colour regions out from each duck,
// then nudge region borders until the solver finds exactly one solution.
// Puzzles are graded by a human-style logic solver (see rate()).
(function (root) {
  // ---------- seeded randomness ----------
  function makeRng(seed) {
    let h = 1779033703 ^ String(seed).length;
    for (const ch of String(seed)) {
      h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    let a = h >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = (rng() * (i + 1)) | 0;
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const range = (n) => [...Array(n).keys()];

  function nbrs(n, i) {
    const r = (i / n) | 0, c = i % n, out = [];
    if (r > 0) out.push(i - n);
    if (r < n - 1) out.push(i + n);
    if (c > 0) out.push(i - 1);
    if (c < n - 1) out.push(i + 1);
    return out;
  }

  // ---------- construction ----------
  // cols[r] = column of the duck in row r. Adjacent rows can't be within 1 column.
  function randomPlacement(n, rng) {
    const cols = new Array(n), used = new Array(n).fill(false);
    function rec(r) {
      if (r === n) return true;
      for (const c of shuffle(range(n), rng)) {
        if (used[c] || (r > 0 && Math.abs(c - cols[r - 1]) <= 1)) continue;
        used[c] = true; cols[r] = c;
        if (rec(r + 1)) return true;
        used[c] = false;
      }
      return false;
    }
    return rec(0) ? cols : null;
  }

  // Region k is seeded at the duck in row k, then regions grow at random speeds.
  function growRegions(n, cols, rng) {
    const reg = new Array(n * n).fill(-1);
    for (let r = 0; r < n; r++) reg[r * n + cols[r]] = r;
    const weight = range(n).map(() => 0.3 + rng() * 1.6);
    const total = weight.reduce((a, b) => a + b, 0);
    let left = n * n - n;
    while (left > 0) {
      let x = rng() * total, k = 0;
      while (k < n - 1 && x > weight[k]) x -= weight[k++];
      const cand = [];
      for (let i = 0; i < n * n; i++)
        if (reg[i] === k) for (const j of nbrs(n, i)) if (reg[j] === -1) cand.push(j);
      if (!cand.length) continue;
      reg[cand[(rng() * cand.length) | 0]] = k;
      left--;
    }
    return reg;
  }

  // Brute-force: returns up to `limit` solutions (each an array of columns per row).
  function solve(n, reg, limit = 2) {
    const sols = [], cols = new Array(n);
    const colUsed = new Array(n).fill(false), regUsed = new Array(n).fill(false);
    (function rec(r) {
      if (sols.length >= limit) return;
      if (r === n) { sols.push(cols.slice()); return; }
      for (let c = 0; c < n; c++) {
        const k = reg[r * n + c];
        if (colUsed[c] || regUsed[k] || (r > 0 && Math.abs(c - cols[r - 1]) <= 1)) continue;
        colUsed[c] = regUsed[k] = true; cols[r] = c;
        rec(r + 1);
        colUsed[c] = regUsed[k] = false;
      }
    })(0);
    return sols;
  }

  function stillConnectedWithout(n, reg, k, skip) {
    const cells = [];
    for (let i = 0; i < n * n; i++) if (reg[i] === k && i !== skip) cells.push(i);
    if (!cells.length) return false;
    const seen = new Set([cells[0]]), stack = [cells[0]];
    while (stack.length) {
      const i = stack.pop();
      for (const j of nbrs(n, i))
        if (j !== skip && reg[j] === k && !seen.has(j)) { seen.add(j); stack.push(j); }
    }
    return seen.size === cells.length;
  }

  function uniquePuzzle(n, rng) {
    for (;;) {
      const cols = randomPlacement(n, rng);
      if (!cols) continue;
      const reg = growRegions(n, cols, rng);
      for (let iter = 0; iter < n * n * 4; iter++) {
        const sols = solve(n, reg, 2);
        if (sols.length === 1) return { reg, cols };
        // Break the alternative solution: move one of its (wrong) duck cells into a
        // neighbouring region. Real duck cells never move, so the real solution survives.
        const alt = sols.find((s) => s.some((c, r) => c !== cols[r]));
        let mutated = false;
        for (const r of shuffle(range(n).filter((r) => alt[r] !== cols[r]), rng)) {
          const idx = r * n + alt[r], k = reg[idx];
          const options = shuffle(nbrs(n, idx).filter((j) => reg[j] !== k), rng);
          if (options.length && stillConnectedWithout(n, reg, k, idx)) {
            reg[idx] = reg[options[0]];
            mutated = true;
            break;
          }
        }
        if (!mutated) break;
      }
    }
  }

  // ---------- human-style logic (used for grading and hints) ----------
  // Technique tiers:
  //  1 "only spot"   – a row/column/colour has exactly one place left for its duck.
  //  2 "lined up"    – all of a unit's open squares sit inside one other unit, so the rest of that unit is out.
  //    "would block" – a duck here would leave some row/column/colour with nowhere to go.
  //  3 "squeeze"     – k colours fit inside k rows (or similar), so those rows are full elsewhere.
  //  4 "what if"     – try a duck, follow the simpler logic, hit a contradiction.
  //  5 unsolvable by the above (needs deeper guessing).
  // Unit ids: 0..n-1 rows, n..2n-1 columns, 2n..3n-1 colour regions (region id = reg value).
  function makeLogic(n, reg) {
    const N = n * n, U = [];
    for (let r = 0; r < n; r++) U.push(range(n).map((c) => r * n + c));
    for (let c = 0; c < n; c++) U.push(range(n).map((r) => r * n + c));
    for (let k = 0; k < n; k++) U.push([]);
    for (let i = 0; i < N; i++) U[2 * n + reg[i]].push(i);
    const unitOfType = [(i) => (i / n) | 0, (i) => n + (i % n), (i) => 2 * n + reg[i]];
    const unitsOf = range(N).map((i) => unitOfType.map((f) => f(i)));
    const typeOfUnit = (u) => (u / n) | 0;
    const inUnit = range(3 * n).map((u) => { const m = new Uint8Array(N); for (const i of U[u]) m[i] = 1; return m; });
    // kill[x*N+j] = a duck at x rules out j
    const kill = new Uint8Array(N * N);
    for (let x = 0; x < N; x++) {
      for (const u of unitsOf[x]) for (const j of U[u]) kill[x * N + j] = 1;
      const r = (x / n) | 0, c = x % n;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < n && cc >= 0 && cc < n) kill[x * N + rr * n + cc] = 1;
      }
      kill[x * N + x] = 0;
    }
    const killedBy = (x) => range(N).filter((j) => kill[x * N + j]);
    const newState = () => ({ cand: new Uint8Array(N).fill(1), done: new Uint8Array(3 * n), placed: 0 });
    const clone = (s) => ({ cand: s.cand.slice(), done: s.done.slice(), placed: s.placed });
    function place(s, x) {
      s.placed++; s.cand[x] = 0;
      for (const u of unitsOf[x]) s.done[u] = 1;
      for (let j = 0; j < N; j++) if (kill[x * N + j]) s.cand[j] = 0;
    }
    function apply(s, st) {
      if (st.kind === "place") place(s, st.cell);
      else for (const j of st.cells) s.cand[j] = 0;
    }
    const candsOf = (s, u) => U[u].filter((i) => s.cand[i]);

    // Returns the simplest next step, a {kind:"contradiction"}, or null if stuck.
    function findStep(s, maxTier, opts = {}) {
      const open = [];
      for (let u = 0; u < 3 * n; u++) {
        if (s.done[u]) continue;
        const cs = candsOf(s, u);
        if (cs.length === 0) return { kind: "contradiction", unit: u };
        open.push([u, cs]);
      }
      for (const [u, cs] of open)
        if (cs.length === 1) return { tier: 1, technique: "single", kind: "place", cell: cs[0], unit: u, focus: U[u] };
      if (maxTier < 2) return null;

      // lined up: all of A's candidates inside one other unit B
      for (const [a, cs] of open) {
        for (let t = 0; t < 3; t++) {
          if (t === typeOfUnit(a)) continue;
          const b = unitOfType[t](cs[0]);
          if (!cs.every((i) => unitOfType[t](i) === b)) continue;
          const elims = U[b].filter((j) => s.cand[j] && !inUnit[a][j]);
          if (elims.length) return { tier: 2, technique: "pointing", kind: "eliminate", unit: a, into: b, cells: elims, focus: cs };
        }
      }
      // would block: duck at x wipes out every candidate of unit u
      for (const [u, cs] of open) {
        const blockers = [];
        for (let x = 0; x < N; x++)
          if (s.cand[x] && !inUnit[u][x] && cs.every((j) => kill[x * N + j])) blockers.push(x);
        if (blockers.length) return { tier: 2, technique: "block", kind: "eliminate", unit: u, cells: blockers, focus: cs };
      }
      if (maxTier < 3) return null;

      // squeeze: k open units of type A whose candidates lie within k units of type B
      for (let k = 2; k < n; k++) {
        for (let A = 0; A < 3; A++) for (let B = 0; B < 3; B++) {
          if (A === B) continue;
          const openA = open.filter(([u]) => typeOfUnit(u) === A);
          const m = openA.length;
          if (k >= m) continue;
          const bmask = openA.map(([, cs]) => cs.reduce((acc, i) => acc | (1 << (unitOfType[B](i) - B * n)), 0));
          for (let mask = 1; mask < 1 << m; mask++) {
            if (popcount(mask) !== k) continue;
            let bm = 0;
            for (let b = 0; b < m; b++) if (mask & (1 << b)) bm |= bmask[b];
            if (popcount(bm) !== k) continue;
            const units = [], focus = [], inA = new Uint8Array(N);
            for (let b = 0; b < m; b++) if (mask & (1 << b)) {
              units.push(openA[b][0]);
              for (const i of openA[b][1]) { inA[i] = 1; focus.push(i); }
            }
            const into = range(n).filter((j) => bm & (1 << j)).map((j) => B * n + j);
            const elims = [];
            for (const bu of into) for (const j of U[bu]) if (s.cand[j] && !inA[j]) elims.push(j);
            if (elims.length) return { tier: 3, technique: "squeeze", kind: "eliminate", units, into, cells: elims, focus };
          }
        }
      }
      if (maxTier < 4) return null;

      // what if: assume a duck, propagate with tiers <= 3, look for a contradiction
      let best = null;
      for (let x = 0; x < N; x++) {
        if (!s.cand[x]) continue;
        const t = clone(s);
        place(t, x);
        const chain = [];
        for (;;) {
          if (t.placed >= n) break;
          const st = findStep(t, 3);
          if (!st) break;
          if (st.kind === "contradiction") {
            const found = { tier: 4, technique: "whatif", kind: "eliminate", cell: x, cells: [x], chain, unit: st.unit, focus: U[st.unit] };
            if (!opts.shortest) return found;
            if (!best || chain.length < best.chain.length) best = found;
            break;
          }
          apply(t, st);
          if (st.kind === "place") chain.push(st.cell);
        }
      }
      return best;
    }

    return { n, U, unitsOf, typeOfUnit, killedBy, newState, clone, place, apply, findStep };
  }

  function rate(n, reg) {
    const L = makeLogic(n, reg), s = L.newState();
    const counts = [0, 0, 0, 0, 0];
    while (s.placed < n) {
      const st = L.findStep(s, 4);
      if (!st || st.kind === "contradiction") return { tier: 5, counts };
      counts[st.tier]++;
      L.apply(s, st);
    }
    let tier = 1;
    for (let t = 1; t <= 4; t++) if (counts[t]) tier = t;
    return { tier, counts };
  }
  function popcount(x) { let c = 0; while (x) { x &= x - 1; c++; } return c; }

  // ---------- public ----------
  // Difficulty = which technique tiers the puzzle may require at most / must require.
  const DIFFICULTY = {
    1: { name: "Easy", minTier: 1, maxTier: 2 },
    2: { name: "Medium", minTier: 3, maxTier: 3 },
    3: { name: "Hard", minTier: 4, maxTier: 4 },
  };
  function generate(n, opts = {}) {
    const rng = opts.seed != null ? makeRng(opts.seed) : Math.random;
    const d = DIFFICULTY[opts.difficulty];
    const dist = (t) => (!d ? 0 : t < d.minTier ? d.minTier - t : t > d.maxTier ? t - d.maxTier : 0);
    let best = null;
    for (let attempt = 0; attempt < 400; attempt++) {
      const { reg, cols } = uniquePuzzle(n, rng);
      const rating = rate(n, reg);
      const p = { n, reg, cols, rating };
      if (!best || dist(rating.tier) < dist(best.rating.tier)) best = p;
      if (dist(rating.tier) === 0) break;
    }
    const colourOf = shuffle(range(n), rng);
    return {
      n,
      regions: best.reg.map((k) => colourOf[k]),
      solution: best.cols,
      rating: best.rating,
    };
  }

  const api = { generate, solve, rate, makeLogic, makeRng, DIFFICULTY };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DuckGen = api;
})(this);
