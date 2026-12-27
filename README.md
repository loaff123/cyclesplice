# CycleSplice

[Try CycleSplice · 在线体验](https://loaff123.github.io/cyclesplice/)

On a simulated wind turbine load history, resetting rainflow counting at four equally spaced file boundaries reduces the fourth-power range sum by **7.69%**. Moving just the boundaries changes that reduction to anywhere from **1.96% to 14.35%** across the allowed layouts.

CycleSplice shows which pairs of peaks and valleys changed. It searches the full set of permitted file lengths, checks a split you specify and gives you a streaming counter for processing contiguous records without resets. The example uses derived [OpenFAST simulation data](REPORT.md#data), with no field observations. This is a signal processing audit. The score cannot predict life or certify safety.

## Run offline

Node 22.12+ suffices. No install, network or external data are needed for the CLI.

```sh
node cli.mjs
```

```text
OpenFAST 5 MW simulation · RootMyb1 in kN·m · 0–60 s at 0.075 s intervals, rounded. No field measurements.
302586376 possible file layouts
continuous | 27130725101221513 | 100.000% | cuts 0,800
even | 25044145207686855 | 92.309% | cuts 0,160,320,480,640,800
minimum | 23237085485666729 | 85.649% | cuts 0,163,260,350,590,800
maximum | 26599225378531993 | 98.041% | cuts 0,233,324,430,651,800
```

The CLI gives the percentage **retained**. The page shows the **change** from a single pass. The score counts one range power per half cycle and two per full cycle. At exponent 1 it equals total variation. The score has no material calibration or correction for mean stress.

### Inspect the graph

```sh
sh build.sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [the project path](http://127.0.0.1:8000/cyclesplice/). The build copies seven files into a fresh directory. Supply a new destination to `sh build.sh` for each rebuild.

1. Select **Even spacing**. The lost half cycle from sample 8 to 377 spans two file boundaries. Select **Zoom to cycle** and use the slider or arrow keys to inspect its endpoints.
2. Switch between **Lost** and **Added**. Select a file to zoom to its samples. Check the exact score and the number of tied optima in the expandable section.
3. Under **Edit case**, enter `163 260 350 590` in **Your boundaries**. Your split reproduces the minimum. Set the exponent to 1 and see why a total-variation check alone cannot validate the cycle pairing.
4. Export the report. Importing it recomputes from its profile. To check whether the saved counts and endpoints match, use the CLI verifier.

### Audit your own data

A profile contains 2–1,025 consecutive integer samples of absolute value at most 1,000,000. Choose 1–10 blocks, an integer exponent 1–10 and inclusive length bounds 1–1,024 **in intervals**. Adjacent blocks share their boundary sample. Optional `boundaries` lists exactly one fewer interior indices than blocks, in increasing order, starting from a zero-based sample axis. Omit the two outside endpoints. For example, save this as `profile.json`.

```json
{"samples":[-2,1,-3,5,-1,3,-4,4,-2],"blocks":3,"min":1,"max":5,"exponent":3,"boundaries":[1,4]}
```

```sh
node cli.mjs --json profile.json > report.json
node cli.mjs --verify report.json
node cli.mjs --verify results/blade.json
node cli.mjs --files 3 results/start.txt results/end.txt
```

The last command audits two **non-overlapping** files of new samples in chronological order. Use one base-10 integer per line, LF or CRLF, no leading zeros, headers, commas or blank rows. Keep the same scale across files. This path reads bounded batches and skips the partition search. It accepts long files. `continuous` carries state across files, `isolated` finalises each file alone, and `shared` gives each later file a copy of the preceding endpoint before resetting. For the tiny inputs these scores are 2188, 1738 and 2188. The absolute jumps skipped by the isolated files sum to 6. Never concatenate independent runs or bridge missing intervals. The program cannot detect an omitted timestamp.

Reports store exact scores and layout counts as decimal strings. Each cycle gives two zero-based sample indices and a half-cycle multiplicity of 1 or 2. The verifier performs deterministic recomputation. It does not authenticate measurements. Browser imports are capped at 1 MB and stay in memory.

### Tests and rights

```sh
npm test
BENCH=1 npm test
npm ci --ignore-scripts --no-audit --no-fund
BROWSER=1 CHROMIUM=/usr/bin/chromium CAPTURE="$PWD/dist/screens" npm test
```

Only the last test needs the locked development packages and a Chromium executable. Use an empty screenshot directory. A rejection of the damaged report is expected. See [test gates](ACCEPTANCE.md), [algorithm, limitations and measurements](REPORT.md), [raw timings](results/bench.json) and [licences](LICENSE). The implementation is MIT licensed. Modified OpenFAST data retain Apache 2.0.

## 中文说明

同一段风机叶根弯矩仿真记录，均分成五个文件并在每段独立做雨流计数，四次方范围幂和比连续计数低 **7.69%**。改变文件边界后，允许方案的降幅在 **1.96% 至 14.35%** 之间。这个数字只描述本例的计算差异，不能换算为寿命或安全裕度。

使用 Node 22.12 或更高版本运行 `node cli.mjs`，无需安装依赖即可复现。命令行显示保留比例，网页显示相对变化。按上方命令启动静态服务后打开项目子路径，点击“中文”。选择“均分”，放大样本 8 到 377 的半循环，再查看各文件中新增加的配对。编辑时填入分界点 `163 260 350 590` 可复现最低分。指数设为 1 时，总分等于总变差，此时即使配对变化，总分仍可能相同。

网页使用 2 至 1,025 个连续整数样本，绝对值不超过一百万。分 1 至 10 个文件，指数为 1 至 10 的整数，每个文件长度按采样间隔数计算。相邻文件共用一个边界点。分界点从 0 编号，只填内部编号。网页导入只根据配置重算，导出后可用 `node cli.mjs --verify report.json` 核对计数和端点。

实际文件若逐段保存新样本且没有重叠，可按时间顺序运行 `node cli.mjs --files 3 results/start.txt results/end.txt`。每行一个十进制整数，不允许空行。命令会比较连续处理、各文件独立处理和补回前一文件末点后独立处理的结果。请勿跨缺失数据拼接。长文件可用流式处理，极端波形仍可能需要大量内存。网页示例由 OpenFAST 公开仿真数据抽取并取整，非现场实测。复现、基准和许可见上方链接。
