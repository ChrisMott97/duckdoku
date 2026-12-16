// Duckdoku puzzle generator.
// Rules: one duck per row, column and colour region; no two ducks touch (incl. diagonally).
// Approach: place a valid solution first, grow colour regions out from each duck,
// then nudge region borders until the solver finds exactly one solution.
(function (root) {
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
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

  // cols[r] = column of the duck in row r. Adjacent rows can't be within 1 column.
  function randomPlacement(n) {
    const cols = new Array(n), used = new Array(n).fill(false);
    function rec(r) {
      if (r === n) return true;
      for (const c of shuffle(range(n))) {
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
  function growRegions(n, cols) {
    const reg = new Array(n * n).fill(-1);
    for (let r = 0; r < n; r++) reg[r * n + cols[r]] = r;
    const weight = range(n).map(() => 0.3 + Math.random() * 1.6);
    const total = weight.reduce((a, b) => a + b, 0);
    let left = n * n - n;
    while (left > 0) {
      let x = Math.random() * total, k = 0;
      while (x > weight[k]) x -= weight[k++];
      const cand = [];
      for (let i = 0; i < n * n; i++)
        if (reg[i] === k) for (const j of nbrs(n, i)) if (reg[j] === -1) cand.push(j);
      if (!cand.length) continue;
      reg[cand[(Math.random() * cand.length) | 0]] = k;
      left--;
    }
    return reg;
  }

  // Returns up to `limit` solutions (each an array of columns per row).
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

  function generate(n) {
    for (let attempt = 0; attempt < 500; attempt++) {
      const cols = randomPlacement(n);
      if (!cols) continue;
      const reg = growRegions(n, cols);
      for (let iter = 0; iter < n * n * 4; iter++) {
        const sols = solve(n, reg, 2);
        if (sols.length === 1) {
          // Shuffle which palette colour each region gets.
          const colourOf = shuffle(range(n));
          return { n, regions: reg.map((k) => colourOf[k]), solution: cols };
        }
        // Break the alternative solution: move one of its (wrong) duck cells into a
        // neighbouring region. Real duck cells are never moved, so the real solution survives.
        const alt = sols.find((s) => s.some((c, r) => c !== cols[r]));
        let mutated = false;
        for (const r of shuffle(range(n).filter((r) => alt[r] !== cols[r]))) {
          const idx = r * n + alt[r], k = reg[idx];
          const options = shuffle(nbrs(n, idx).filter((j) => reg[j] !== k));
          if (options.length && stillConnectedWithout(n, reg, k, idx)) {
            reg[idx] = reg[options[0]];
            mutated = true;
            break;
          }
        }
        if (!mutated) break;
      }
    }
    throw new Error("Could not generate a puzzle");
  }

  const api = { generate, solve };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DuckGen = api;
})(this);
