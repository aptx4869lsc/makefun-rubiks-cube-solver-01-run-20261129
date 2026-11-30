# Rubik's Cube solver

`main.ts` solves each 3x3x3 cube in `/input/<id>/cube.txt` and writes a move
string to `/output/<id>/solution.txt`.

Run locally on the practice set:

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Self-test:

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out MAKEFUN_VERIFY=1 node main.ts
```

## Method

Two-phase (Kociemba) search:

1. Phase 1 moves the cube into the subgroup G1 (corner orientation solved, edge
   orientation solved, slice edges in the slice).
2. Phase 2 moves the cube from G1 to solved using only half turns of the four
   axial faces.

Both phases are guided by distance tables built once at startup by BFS from the
solved state, depth-limited to the maximum depth we search. The search is
iterative deepening over the total move count, so the first solution found is
short in the half-turn metric.

## Notes

- Node 22 runs the TypeScript directly (erasable syntax only).
- No third-party dependencies; only Node built-ins.
- Deterministic: no wall clock, no environment variation.
- The repository is well under the 1 MiB size limit.
