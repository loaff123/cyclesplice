#!/bin/sh
set -eu
scratch=$(mktemp -d)
node cli.mjs
node cli.mjs --json > "$scratch/blade.json"
cmp results/blade.json "$scratch/blade.json"
node cli.mjs --verify "$scratch/blade.json"
node cli.mjs --files 3 results/start.txt results/end.txt > "$scratch/files.json"
cmp results/files.json "$scratch/files.json"
if node cli.mjs --verify results/broken.json 2>"$scratch/error";then exit 1;fi
grep 'Report differs from replay' "$scratch/error"
for name in oracle stream;do
 node "tests/$name.mjs" "$scratch" > "$scratch/$name.json"
 cmp "results/$name.json" "$scratch/$name.json"
 cat "$scratch/$name.json"
done
if [ -n "${OPENFAST:-}" ];then
 node tests/extract.mjs "$OPENFAST" > "$scratch/sampling.json"
 cmp results/sampling.json "$scratch/sampling.json"
 echo 'Verified original binary and all resampling results'
fi
if [ "${BENCH:-0}" = 1 ];then node tests/bench.mjs;fi
if [ "${BROWSER:-0}" = 1 ];then
 sh build.sh "$scratch/cyclesplice"
 export CAPTURE=${CAPTURE:-$scratch/screens}
 STATIC_ROOT="$scratch/cyclesplice" node tests/browser.mjs
 for f in "$CAPTURE"/*.json;do node cli.mjs --verify "$f";done
fi
echo 'Checks passed'
