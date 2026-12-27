# Boundary sensitivity of finite rainflow counts

## Use case

An acquisition system rotates files. Should the cycle counter rotate with them? If the series is continuous, keep the unresolved reversals and the current trend across batches. Each reset can finalise ranges that would have paired differently later. With disjoint files, resetting also omits the jump between files. CycleSplice isolates these two effects. It never infers a physical signal between observations.

[pyLife's rainflow documentation](https://pylife.readthedocs.io/en/stable/stress/rainflow.html) describes chunking and the effect of handling missing samples. A [wind loading study, p. 7](https://www.osti.gov/servlets/purl/1111678) investigates short records. Here the same inputs and all sample intervals are held fixed when searching file layouts. The practical value of reporting the whole range of possible reset effects remains a user hypothesis. There was no field trial.

## Data

The primary case uses [OpenFAST regression data](https://github.com/OpenFAST/r-test/tree/dd5feaaaa500ba7283140107806300d551cff0a7/glue-codes/openfast/5MW_Land_DLL_WTurb), an existing numerical simulation. The original binary has 9,601 time steps and 41 channels. We take the blade root moment RootMyb1 in kN·m every 12th sample from 0 to 60 seconds inclusive, rounding to the nearest integer. The lab starts at sample 0. No smoothing or anti-alias filtering is applied. This fixed subset makes the experiment small enough for interactive layout search. It may miss peaks. The initial transient is included.

The [sampling check](results/sampling.json) repeats the one-pass and equally spaced calculation at ten strides. The continuous fourth-power score is 27,700,574,364,206,599 at the original cadence after rounding and 27,130,725,101,221,513 at the displayed cadence. Equal resets lower those scores by 7.775% and 7.691% respectively. Every stated layout extremum refers only to the displayed 801 samples.

Optional source check, with network access for the initial download only. The decoder checks the SHA-256 digest before parsing, compares all 801 values to the built-in example and reproduces the sensitivity table.

```sh
curl -fLsS https://raw.githubusercontent.com/OpenFAST/r-test/dd5feaaaa500ba7283140107806300d551cff0a7/glue-codes/openfast/5MW_Land_DLL_WTurb/5MW_Land_DLL_WTurb.outb -o land.outb
OPENFAST=land.outb npm test
```

The [nine-point reversal case](results/nine.json) uses numerical coordinates from the [MathWorks rainflow example](https://www.mathworks.com/help/signal/ref/rainflow.html). It produces half ranges 3, 4, 8, 9, 8, 6 and a full range 4. The cubic score is 2188. Synthetic ramp and plateau cases provide controls.

## Algorithm

For a range R use R raised to the positive integer m as one half-cycle unit. Each full cycle contributes twice that. The result is an unnormalised comparison statistic in the input unit raised to m. No binning, mean stress correction, S–N curve, time normalisation, filtering or repeated periodic closure is applied. We make no claim of standards certification.

**Finite histories.** The first point of a plateau represents its level. Append a new reversal or extend the endpoint of a monotone run. In the last three points A, B, C, close AB when BC is at least as large. If A begins the residual list, emit AB once and remove A. Otherwise let D precede A, emit AB twice and remove A and B. Repeat until ranges decrease. All remaining edges count once at the end. For a fixed trend extending C can only increase the range that triggered each previous closure, including the joined edge after each removal. This allows exact scoring even within a run.

**Prefix score.** Keep the weight of permanent events plus one unit per open edge. Finalising the first half does not change that total. An interior closure replaces DA, AB, BC with DC and two units of AB. With w the range power, add w(DC) + w(AB) − w(DA) − w(BC). Each sample is pushed once and removed at most once. All weights and counts use BigInt. Caching the incoming edge weight gives constant-time reads of the current total. Time is linear in samples under bounded-integer arithmetic. Stack space can reach the number of reversals.

**Partitions.** Positions 0 through N correspond to N intervals. An edge from i to j covers both endpoints and costs the finite score on that slice. In a layer with b files used, each feasible prefix ending at i can append any edge meeting the length bounds and leaving enough intervals for the remaining files. Cost adds independently after a reset. Induction on b therefore gives exact minimum and maximum by retaining the best sum for each endpoint in each direction. On equality add the predecessor tie counts and keep the first witness. Separately accumulate the number of paths. The balanced baseline cuts at floor(bN/B) for B files. Endpoints are shared in all layouts. The extrema are diagnostic bounds, never a correction for missing data.

For maximum length L clipped to N, advancing one counter per reachable start builds each row of edge costs in O(L) time. Total time is O(BNL) and memory O(NL + BN) including backpointers. Replaying the chosen paths emits event indices and checks the weighted sum. Equal-height ties and plateau cuts can change indices while preserving the range histogram. The interface groups changes by sample pair. A displayed pair change alone does not imply a change in the score.

### Streaming use

```js
import { stream } from './engine.mjs'
const events = []
const s = stream(2, (i, j, units) => events.push({ i, j, units }))
s.push([0, 3])
s.push([1, 4])
console.log(s.finish().score) // 24
```

Use arrays or numeric typed arrays in order, with each new sample supplied once. The optional synchronous callback sees permanent events and then the final residuals on finish. A push snapshots and checks its batch before changing the counter. A bad sample leaves the existing state intact. A throwing callback during counting terminates that stream. Callbacks must not re-enter the stream. A partial score includes provisional half cycles. Finish only once. File mode reads batches of up to 4,096 values. Memory includes the open stacks, batch copies and one output row per file.

## Verification

| Check | Recorded outcome |
|---|---|
| [Independent reverse four-point elimination](tests/oracle.mjs) | 3,276 ternary strings of length 2–7, 500 seeded cases and two anchors. 3,778 comparisons and 41,253 feasible layouts, including 1,408 cases with multiple layouts. |
| [Whole blade case](tests/suffix.mjs) | Recounted each candidate segment offline and optimised suffixes in reverse order. Both optimum scores, their unique witnesses by score and tie count, and 302,586,376 feasible partitions agreed. |
| [Stream tests](results/stream.json) | 650 histories and 5,096 prefix scores, seven batching choices for the blade record, 60 file sets, 34 malformed profiles and ten malformed text files. |
| [Negative controls](results/oracle.json) | Five corruptions caught, including a first-power impostor with correct total variation and endpoint incidence but wrong range/mean histogram. The separate CLI fixture alters a cut. |
| Large exact count | A flat 257-point signal split into ten files has 10,891,649,009,473,375 tied layouts. A closed-form count checks all ties beyond safe floating-point integer precision. |

The reverse reference tests enclosure by both neighbours, scanning the whole reversal list backward and removing enclosed pairs. It compares the histogram of range and twice mean in half units and verifies incidence at each reversal. This permits different but equivalent pairings on ties. Direct enumeration on the small instances does no cost caching. The suffix program uses a different cycle counter and traversal but shares the assumption of additive file costs. No result implies universal agreement among commercial counting options.

### Performance and adverse cases

[Measurements](results/bench.json) used Node 24.22.3 on Linux x64, AMD EPYC 9V74, one JS thread. Each timed call had a 10 s budget and the benchmark process a 512 MiB RSS budget, checked after measurement. Peak RSS was 223,916 KiB. Rows use the same data for both methods. Means exclude disk and CLI startup. The production path also constructs witnesses. Host load, warm-up and allocation affect short timings.

| Case | Incremental search | Reference | Runs per method |
|---|---:|---:|---:|
| First 4 samples, 2 files | 0.016 ms | 0.0033 ms exhaustive | 800 |
| First 21 samples, 5 files | 0.188 ms | 19.429 ms exhaustive | 3 |
| All 801 displayed samples, 5 files | 57.324 ms | 420.468 ms offline suffix | 3 |

The simpler enumeration wins on four samples. With 1,025 generated samples, eight files, unrestricted lengths and exponent ten, search took 774 ms. One million samples repeating a 4,096-value seeded block took 352 ms in memory. A decreasing-span stress trace kept all 100,000 samples on the stack. Streaming does not guarantee constant memory. The browser runs synchronously and can pause on the largest inputs.

Chromium 156.0.8078.79 passed the /cyclesplice/ suite at widths 1,280, 390 and 320. Tests covered the chart, every default change row on desktop, per-file totals, cut editing, imports, flat input, keyboard, touch emulation, reload, both languages, six axe scans and twelve verified downloads. No browser errors or failed requests were observed. These are automated checks, with no physical phone or screen-reader trial.

Review fixed callback failure and re-entry handling, retained the known data source after importing or changing parameters and clarified plateau effects. Only browser tests use Playwright and playwright-core (Apache 2.0) and axe-core (MPL 2.0). Optional macOS fsevents is MIT licensed. The static output contains none of these dependencies.
