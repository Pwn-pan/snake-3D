'use strict';

/**
 * 服务端校验的单元测试。
 *
 * 跑法：node cloudfunctions/snake/test/validate.test.js
 *
 * 重点验证「改分数」这类作弊手法全部会被拦下。
 */

const assert = require('assert');
const path = require('path');

const LIB = path.join(__dirname, '..', 'lib');
const { validateSubmission, parseBoard } = require(path.join(LIB, 'validate'));
const { replay, targetScoreFor } = require(path.join(LIB, 'sim'));
const trailCodec = require(path.join(LIB, 'trail'));
const { DeterministicRng } = require(path.join(LIB, 'rng'));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n    ${err.message}`);
  }
}

/**
 * 造一局合法对局：贪心朝食物走，返回可提交的 payload。
 */
function makeLegitimateRun(gridSize, difficulty, seed) {
  const sim = require(path.join(LIB, 'sim')).SnakeSim;
  const s = new sim(gridSize, difficulty, seed);
  const steps = [];
  const target = targetScoreFor(gridSize, difficulty);

  for (let i = 0; i < 3000; i++) {
    // 真实游戏达成目标分就结束
    if (s.score >= target) break;

    const head = s.cells[0];
    let best = -1;
    let bestDist = Infinity;
    for (let code = 0; code < 6; code++) {
      const vec = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]][code];
      const next = [head[0]+vec[0], head[1]+vec[1], head[2]+vec[2]];
      if (!s.inBounds(next)) continue;
      if (s.selfHit(next)) continue;
      let dist = Infinity;
      for (const f of s.foods) {
        const d = Math.abs(next[0]-f[0]) + Math.abs(next[1]-f[1]) + Math.abs(next[2]-f[2]);
        if (d < dist) dist = d;
      }
      if (dist < bestDist) { bestDist = dist; best = code; }
    }
    if (best < 0) break;
    if (s.step(best)) steps.push(best);
  }

  return {
    steps,
    score: s.score,
    payload: {
      board: `snake_d${difficulty}_m${gridSize}`,
      name: '测试',
      score: s.score,
      seconds: Math.max(1, steps.length * 0.5),
      seed,
      moves: steps.length,
      trail: trailCodec.pack(steps),
      runId: `run-${seed}-${steps.length}`,
    },
  };
}

console.log('\n【基础】');

test('合法提交应当通过', () => {
  const run = makeLegitimateRun(5, 2, 12345);
  const r = validateSubmission(run.payload, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, true, `期望通过，实际 ${r.reason}`);
  assert.strictEqual(r.score, run.score);
});

test('board 解析正确', () => {
  assert.deepStrictEqual(parseBoard('snake_d2_m7'), { difficulty: 2, gridSize: 7 });
  assert.deepStrictEqual(parseBoard('snake_d0_m3'), { difficulty: 0, gridSize: 3 });
  assert.strictEqual(parseBoard('snake_d3_m5'), null);
  assert.strictEqual(parseBoard('snake_d2_m4'), null);
  assert.strictEqual(parseBoard(''), null);
  assert.strictEqual(parseBoard('../../etc/passwd'), null);
});

console.log('\n【改分数】');

test('把分数改大应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 22222);
  const forged = { ...run.payload, score: run.score + 10 };
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false, '改大的分数竟然通过了');
  assert.strictEqual(r.reason, 'score mismatch');
});

test('把分数改小应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 22223);
  const forged = { ...run.payload, score: Math.max(0, run.score - 1) };
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false, '改小的分数竟然通过了');
});

test('直接报满分应当被拒', () => {
  const forged = {
    board: 'snake_d2_m7', name: '作弊', score: 172, seconds: 60,
    seed: 1, moves: 1, trail: trailCodec.pack([0]), runId: 'x1',
  };
  const r = validateSubmission(forged, { gridSize: 7, difficulty: 2 });
  assert.strictEqual(r.ok, false);
});

test('超过地图格子总数的分数应当被拒', () => {
  // 3×3×3 只有 27 格，吃一口占一格，分数不可能超过 27
  const forged = {
    board: 'snake_d0_m3', name: '作弊', score: 28, seconds: 60,
    seed: 1, moves: 1, trail: trailCodec.pack([0]), runId: 'x9',
  };
  const r = validateSubmission(forged, { gridSize: 3, difficulty: 0 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'bad score');
});

test('简单难度下超过目标分（但合法）应当通过', () => {
  // 简单难度蛇身不变长，可以反复吃同一格，分数会超过目标分——
  // 这是正常玩法，不能误伤。上界用地图格子总数而不是目标分。
  const run = makeLegitimateRun(3, 0, 424242);
  if (run.score <= targetScoreFor(3, 0)) {
    // 这局没超过目标分，跳过断言
    return;
  }
  const r = validateSubmission(run.payload, { gridSize: 3, difficulty: 0 });
  assert.strictEqual(r.ok, true, `正常玩法被误判：${r.reason}`);
});

console.log('\n【伪造轨迹】');

test('缺少轨迹应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 44444);
  const forged = { ...run.payload };
  delete forged.trail;
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'missing trail');
});

test('轨迹非法（撞墙）应当被拒', () => {
  // 3×3×3 里一直朝 +X 走，第二步就出界
  const forged = {
    board: 'snake_d0_m3', name: '作弊', score: 3, seconds: 30,
    seed: 5, moves: 3, trail: trailCodec.pack([0, 0, 0]), runId: 'x2',
  };
  const r = validateSubmission(forged, { gridSize: 3, difficulty: 0 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'illegal trail');
});

test('轨迹非法（自撞）应当被拒', () => {
  // 5×5×5 困难难度下绕圈，蛇身够长，第五圈会咬到自己
  const steps = [0, 4, 1, 5, 0, 4, 1, 5];
  const forged = {
    board: 'snake_d2_m5', name: '作弊', score: 2, seconds: 30,
    seed: 6, moves: steps.length, trail: trailCodec.pack(steps), runId: 'x3',
  };
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'illegal trail');
});

test('步数与轨迹长度不符应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 55555);
  const forged = { ...run.payload, moves: run.payload.moves + 10 };
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'moves mismatch');
});

test('轨迹编码损坏应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 66666);
  const forged = { ...run.payload, trail: '!!!not-base64!!!' };
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'bad trail');
});

console.log('\n【时间与用时】');

test('用时为负应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 77777);
  const forged = { ...run.payload, seconds: -5 };
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'bad seconds');
});

test('用时超长应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 88888);
  const forged = { ...run.payload, seconds: 999999 };
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'bad seconds');
});

test('步数与用时明显不匹配应当被拒', () => {
  // 这局要走 400 多步，至少要几秒；报 1 秒是不可能的
  const run = makeLegitimateRun(7, 2, 99999);
  const forged = { ...run.payload, seconds: 1.0 };
  const r = validateSubmission(forged, { gridSize: 7, difficulty: 2 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'impossible time');
});

console.log('\n【种子与边界】');

test('非法种子应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 101010);
  for (const bad of [-1, 1.5, NaN, 1e12]) {
    const forged = { ...run.payload, seed: bad };
    const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
    assert.strictEqual(r.ok, false, `种子 ${bad} 竟然通过了`);
  }
});

test('空轨迹报 0 分应当通过', () => {
  const payload = {
    board: 'snake_d2_m3', name: '测试', score: 0, seconds: 5,
    seed: 1, moves: 0, trail: '', runId: 'r0',
  };
  const r = validateSubmission(payload, { gridSize: 3, difficulty: 2 });
  assert.strictEqual(r.ok, true, `期望通过，实际 ${r.reason}`);
  assert.strictEqual(r.score, 0);
});

test('空轨迹报非 0 分应当被拒', () => {
  const payload = {
    board: 'snake_d2_m3', name: '测试', score: 3, seconds: 5,
    seed: 1, moves: 0, trail: '', runId: 'r1',
  };
  const r = validateSubmission(payload, { gridSize: 3, difficulty: 2 });
  assert.strictEqual(r.ok, false);
});

console.log('\n【跨难度/地图】');

test('用 5×5×5 的轨迹提交到 7×7×7 榜单应当被拒', () => {
  const run = makeLegitimateRun(5, 2, 202020);
  const forged = { ...run.payload, board: 'snake_d2_m7' };
  const r = validateSubmission(forged, { gridSize: 7, difficulty: 2 });
  assert.strictEqual(r.ok, false, '跨地图提交竟然通过了');
});

test('用简单难度的轨迹提交到困难榜单应当被拒', () => {
  const run = makeLegitimateRun(5, 0, 303030);
  const forged = { ...run.payload, board: 'snake_d2_m5' };
  const r = validateSubmission(forged, { gridSize: 5, difficulty: 2 });
  assert.strictEqual(r.ok, false, '跨难度提交竟然通过了');
});

console.log('\n【重放一致性】');

test('相同种子与轨迹总是得到相同分数', () => {
  const run = makeLegitimateRun(7, 2, 404040);
  const a = replay(7, 2, run.payload.seed, run.steps);
  const b = replay(7, 2, run.payload.seed, run.steps);
  assert.strictEqual(a.score, b.score);
  assert.strictEqual(a.score, run.score);
});

test('不同种子可能得到不同分数（说明随机流确实生效）', () => {
  const a = makeLegitimateRun(5, 2, 111111);
  const b = makeLegitimateRun(5, 2, 222222);
  assert.notStrictEqual(a.payload.trail, b.payload.trail);
});

console.log(`\n通过 ${passed} 项，失败 ${failed} 项。`);
if (failed > 0) process.exit(1);
