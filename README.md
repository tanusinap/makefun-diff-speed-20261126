# Diff two texts faster

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/tanusinap/makefun-diff-speed-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/tanusinap/makefun-diff-speed-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

Bounty: [Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: `solve.js` answers
exactly as makefun-diff does on every input, in less CPU time. `main.ts`
(the harness driver) reads every case from `/input/cases.json`, answers
each with `run`, and writes `/output/answers.json`.

## What it does

`solve.js` (a dependency-free ES module, no network, nothing cached from
one case to the next) implements makefun-diff 1.0.0's rule exactly:

- Lines are cut after every `\n` only; a last line with no `\n` is a line
  too; two lines are equal only when they are the same code units.
- Common prefix, then common suffix of what is left.
- Myers's greedy search between them, keeping on each diagonal the path
  reaching furthest into the old text, the deletion winning when both
  reach the same point (jsdiff takes the insertion's), no move past either
  text's end, no edge-diagonal pruning, every run of equal lines followed
  as far as it goes; the first path to reach both ends is the script.
- Patch: `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`, then
  per hunk `@ os ol ns nl` with `=`/`-`/`+` lines, up to 3 kept lines
  before and after each change run, runs at most 6 kept lines apart
  sharing a hunk; a line with no trailing newline is written with one
  and followed by a `%` line. Identical texts are the first line alone.

## Why it is faster

- Lines are interned to small integer ids, so the search compares ints,
  not strings.
- The search keeps a trace of V arrays (one Int32Array per d) instead of
  jsdiff's path objects, so the hot loop allocates nothing.
- The edit script is rebuilt by backtracking the trace with the same
  tie-break, so it is the same script the reference finds.

Measured on the kit's practice set (4 cases, 21k–32k lines each, D about
3,500–4,000): diff-only about 2.6x faster than the house baseline, full
program about 1.8x faster. Answers byte-identical to the baseline's.
See BUILD.md for the numbers.

## How to run

```sh
node main.ts
```

Reads `/input/cases.json` (or `$MAKEFUN_INPUT_DIR/cases.json`) and writes
`/output/answers.json` (or `$MAKEFUN_OUTPUT_DIR/answers.json`). Node 22,
standard library only.

## License

MIT. See LICENSE.
