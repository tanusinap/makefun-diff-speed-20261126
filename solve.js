// Fast drop-in for makefun-diff 1.0.0 (make.fun's own line diff).
// Same answer as makefun-diff 1.0.0's diffPatch on every input, faster:
//  - lines are interned to small integer ids, so the search compares ints, not strings;
//  - Myers's greedy search keeps a trace of V arrays (Int32Arrays, one per d) instead of
//    jsdiff's path objects, so the hot loop allocates nothing;
//  - the edit script is rebuilt by backtracking the trace with make.fun's exact tie-break
//    (the deletion wins when both reach the same point into the old text).
// No network, no dependencies, nothing cached from one case to the next.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** The op of a kept, a deleted and an inserted line, as the patch writes them. */
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  return diffPatch(input.old, input.new);
}

/** A text's lines as integer ids, interned through `intern`; `strings` holds each id's line. */
function tokenizeIds(text, intern) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const ids = new Int32Array(last + (parts[last] !== '' ? 1 : 0));
  let j = 0;
  for (let i = 0; i < last; i++) ids[j++] = intern(parts[i] + '\n');
  if (parts[last] !== '') ids[j] = intern(parts[last]);
  return ids;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of oldText into newText (the header's rule). */
function diffPatch(oldText, newText) {
  const map = new Map();
  const strings = [];
  const intern = (line) => {
    let id = map.get(line);
    if (id === undefined) {
      id = strings.length;
      map.set(line, id);
      strings.push(line);
    }
    return id;
  };
  const a = tokenizeIds(oldText, intern);
  const b = tokenizeIds(newText, intern);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const mid = editRuns(a, b, prefix, n - suffix, prefix, m - suffix);
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks.length ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written(KEEP, strings[a[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, strings[a[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, strings[b[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, strings[a[at]]));
  }
  return out.join('');
}

/** The runs of the edit script of a[aLo..aHi) into b[bLo..bHi): [{ kind, count }], in order (the header's rule).
 *  Myers's greedy search, forward with a V trace, then backtracked. Vs[d] is an Int32Array of 2d+1,
 *  index k+d, holding X+1 (X the old lines consumed after d edits and the snake that follows them)
 *  or 0 when no path reached that diagonal. The forward step is the header's rule exactly:
 *  from diagonal k-1 a deletion (one old line past its furthest point) or from diagonal k+1
 *  an insertion (one new line past its furthest point), whichever lies further into the old text,
 *  the deletion when both reach the same point; a move past the end of either text is no candidate;
 *  from there the path keeps every line equal in both as far as it can. The first path to reach
 *  the ends of both texts is the edit script. The backtrack replays the same choice at each d,
 *  so it rebuilds that same path. */
function editRuns(a, b, aLo, aHi, bLo, bHi) {
  const N = aHi - aLo;
  const M = bHi - bLo;
  const Vs = [];
  let v0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[aLo + x] === b[bLo + y]) { x++; y++; }
  v0[0] = x + 1;
  Vs.push(v0);
  if (x >= N && y >= M) return [];
  const maxEdit = N + M;
  let D = -1;
  let K = 0;
  for (let d = 1; d <= maxEdit; d++) {
    const vd = new Int32Array(2 * d + 1);
    Vs.push(vd);
    const prev = Vs[d - 1];
    // pi is the index into prev of V[d-1][k+1] (s2); V[d-1][k-1] (s1) is prev[pi-2].
    // The stored value is X+1, so s1 is itself the deletion's new X and s2-1 the insertion's.
    let pi = 0;
    for (let k = -d; k <= d; k += 2) {
      const s1 = pi >= 2 ? prev[pi - 2] : 0;
      const s2 = pi <= 2 * d - 2 ? prev[pi] : 0;
      const canRemove = s1 !== 0 && s1 <= N;
      const canAdd = s2 !== 0 && s2 - k - 2 < M;
      if (!canRemove && !canAdd) { pi += 2; continue; }
      const delX = canRemove ? s1 : -2;
      const insX = canAdd ? s2 - 1 : -2;
      let X = delX >= insX ? delX : insX;
      let Y = X - k;
      while (X < N && Y < M && a[aLo + X] === b[bLo + Y]) { X++; Y++; }
      vd[k + d] = X + 1;
      if (X >= N && Y >= M) { D = d; K = k; break; }
      pi += 2;
    }
    if (D >= 0) break;
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  // Backtrack from (D, K), collecting runs in reverse.
  const rev = [];
  const pushRev = (kind, count) => {
    const last = rev.length ? rev[rev.length - 1] : undefined;
    if (last !== undefined && last.kind === kind) last.count += count;
    else rev.push({ kind, count });
  };
  let d = D;
  let k = K;
  let X = Vs[D][K + D] - 1;
  while (d > 0) {
    const prev = Vs[d - 1];
    const pi = k + d;
    const s1 = pi >= 2 ? prev[pi - 2] : 0;
    const s2 = pi <= 2 * d - 2 ? prev[pi] : 0;
    const canRemove = s1 !== 0 && s1 <= N;
    const canAdd = s2 !== 0 && s2 - k - 2 < M;
    const delX = canRemove ? s1 : -2;
    const insX = canAdd ? s2 - 1 : -2;
    const isDel = delX >= insX;
    const preX = isDel ? delX : insX;
    if (X - preX > 0) pushRev(KEEP, X - preX);
    pushRev(isDel ? DELETE : INSERT, 1);
    X = isDel ? s1 - 1 : s2 - 1;
    k = isDel ? k - 1 : k + 1;
    d--;
  }
  if (X > 0) pushRev(KEEP, X);
  rev.reverse();
  return rev;
}
