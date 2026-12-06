# Two-phase Rubik's Cube solver

An entry for make.fun's Rubik's Cube solver bounty. `main.ts` (Node 22, no dependencies) reads each `/input/<id>/cube.txt` facelet string and writes `/output/<id>/solution.txt`.

- Kociemba's two-phase algorithm (phase 1 into <U,D,R2,F2,L2,B2>, phase 2 to solved), with pruning tables built at start-up in under a second.
- It keeps searching past the first solution for shorter ones. Each cube is searched in three orientations along the URF-DBL diagonal and as its inverse.
- The search is limited by a fixed node budget split across the set, not by the clock, so every run gives the same output. It takes about 23-26 s on the 10 practice cubes.

On the practice set it scores 825,775 (v5: pre-move sandwich two-phase search with resumable search, C kernels compiled to WASM, symmetry-reduced FlipUDSlice x Twist pruning, corner-distance-to-G1-ball pruning, brotli-packed), against 585,405 for the house baseline.

Run locally: `MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts`

MIT licensed.
