'use strict';

/**
 * C# ↔ JS 一致性交叉验证（JS 侧）。
 *
 * 用法：
 *   dotnet run --project tools/simcheck            # C# 侧输出用例
 *   node tools/simcheck/check.js < 用例文件         # JS 侧比对
 *
 * 具体流程见 tools/simcheck/README.md。
 */

const fs = require('fs');
const path = require('path');

const SIM_ROOT = path.join(__dirname, '..', '..', 'cloudfunctions', 'snake', 'lib');
const { replay, targetScoreFor, roundToIntEven, initialLengthFor, foodCountFor } = require(path.join(SIM_ROOT, 'sim.js'));
const trailCodec = require(path.join(SIM_ROOT, 'trail.js'));
const { DeterministicRng } = require(path.join(SIM_ROOT, 'rng.js'));

function main() {
  const inputFile = process.argv[2];
  if (!inputFile) {
    console.error('用法: node tools/simcheck/check.js < 用例文件>');
    process.exit(2);
  }

  const lines = fs.readFileSync(inputFile, 'utf8').split('\n').filter((l) => l.trim().length > 0);
  let checked = 0;
  let failed = 0;

  for (const line of lines) {
    const c = JSON.parse(line);

    // 1) 轨迹编解码必须自洽
    const decoded = trailCodec.unpack(c.packed);
    const original = c.trail.length ? c.trail.split(',').map(Number) : [];
    if (!decoded.ok) {
      console.error(`✗ case ${c.case}: 轨迹解码失败`);
      failed++;
      continue;
    }
    if (decoded.steps.length !== original.length || decoded.steps.some((v, i) => v !== original[i])) {
      console.error(`✗ case ${c.case}: 轨迹往返不一致 (${decoded.steps.length} vs ${original.length})`);
      failed++;
      continue;
    }

    // 2) JS 重放出的分数必须和 C# 一致
    const result = replay(c.grid, c.difficulty, c.seed, original);
    if (!result.ok) {
      console.error(`✗ case ${c.case}: JS 重放判定为非法移动`);
      failed++;
      continue;
    }
    if (result.score !== c.score || result.steps !== c.steps) {
      console.error(`✗ case ${c.case}: 分数不一致 JS=${result.score}/${result.steps} C#=${c.score}/${c.steps}`);
      failed++;
      continue;
    }

    // 3) 目标分算法两端口径必须一致
    const expectedTarget = targetScoreFor(c.grid, c.difficulty);
    if (expectedTarget !== c.target) {
      console.error(`✗ case ${c.case}: 目标分不一致 JS=${expectedTarget} C#=${c.target}`);
      failed++;
      continue;
    }

    // 4) 往返编解码：JS pack 之后 C# 的 packed 字段应完全一致
    const repacked = trailCodec.pack(original);
    if (repacked !== c.packed) {
      console.error(`✗ case ${c.case}: 重新打包结果不一致`);
      failed++;
      continue;
    }

    checked++;
  }

  console.log(`\n比对 ${checked} 组用例，失败 ${failed} 组。`);
  if (failed > 0) {
    console.error('❌ C# 与 JS 实现不一致，必须修正后才能上线。');
    process.exit(1);
  }
  console.log('✅ C# 与 JS 实现完全一致。');
}

// 附带的自检：目标分与初始长度的口径
function selfCheck() {
  const cases = [
    [3, 0, 5], [3, 1, 8], [3, 2, 14],
    [5, 0, 25], [5, 1, 38], [5, 2, 62],
    [7, 0, 69], [7, 1, 103], [7, 2, 172],
  ];
  for (const [size, diff, expected] of cases) {
    const got = targetScoreFor(size, diff);
    if (got !== expected) {
      console.error(`✗ 目标分 ${size}^3 难度${diff}: 期望 ${expected}，实得 ${got}`);
      process.exit(1);
    }
  }
  console.log('✅ 目标分口径正确（含 Unity 的 .5 取偶数规则）。');

  // 空轨迹必须两端编码一致（开局就撞墙、0 分结束的那一局）
  const empty = trailCodec.pack([]);
  if (empty !== 'AAA=') {
    console.error(`✗ 空轨迹编码应为 "AAA="，实得 "${empty}"`);
    process.exit(1);
  }
  const back = trailCodec.unpack(empty);
  if (!back.ok || back.steps.length !== 0) {
    console.error('✗ 空轨迹解码失败');
    process.exit(1);
  }
  console.log('✅ 空轨迹编解码一致。');
}

if (require.main === module) {
  selfCheck();
  main();
}

module.exports = { selfCheck };
