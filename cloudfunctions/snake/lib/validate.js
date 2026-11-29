'use strict';

/**
 * 排行榜服务端校验。
 *
 * 核心思路：服务端不信任客户端报上来的分数，而是用「种子 + 移动轨迹」
 * 重放整局，自己算出真实分数。客户端报的分数只用来对照——
 * 对不上就说明有人在改分数，直接拒绝。
 *
 * 这样即使有人反编译客户端、改内存里的 score，也没法伪造一个
 * 服务端重放不出来的成绩。
 *
 * 这里只放纯逻辑（不碰云存储），方便本地测试。
 */

const { replay } = require('./sim');
const trailCodec = require('./trail');

/** 排行榜允许的最小间隔（秒）。低于此值说明在用不可能达到的速度。 */
const MIN_SECONDS = 1.0;

/** 单局最长允许时长（秒），防止构造超长对局刷时长榜。 */
const MAX_SECONDS = 60 * 60;

/**
 * 分数的绝对上界：地图格子总数。
 *
 * 不能用「目标分」当上界——简单难度下蛇身不会变长（初始长度 1），
 * 可以反复吃到同一格食物，正常玩家的分数会超过目标分。
 * 而地图只有 gridSize³ 格，蛇每吃一口就占住一格，所以格子总数是硬上界。
 */
function maxPossibleScore(gridSize) {
  return gridSize * gridSize * gridSize;
}

/**
 * 校验一次提交。
 *
 * @param {object} payload 客户端提交的原始内容
 * @param {object} opts
 * @param {number} opts.gridSize     地图边长
 * @param {number} opts.difficulty   难度 0/1/2
 * @returns {{ok:boolean, score?:number, reason?:string}}
 */
function validateSubmission(payload, opts) {
  const { gridSize, difficulty } = opts;

  if (!payload || typeof payload !== 'object') {
    return { ok: false, reason: 'bad payload' };
  }

  const claimedScore = Number(payload.score);
  const claimedSeconds = Number(payload.seconds);
  const seed = Number(payload.seed);
  const claimedMoves = Number(payload.moves);

  if (!Number.isFinite(claimedScore) || !Number.isFinite(claimedSeconds)) {
    return { ok: false, reason: 'bad score' };
  }
  if (!Number.isInteger(claimedScore) || claimedScore < 0) {
    return { ok: false, reason: 'bad score' };
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    return { ok: false, reason: 'bad seed' };
  }
  if (!Number.isFinite(claimedSeconds) || claimedSeconds < MIN_SECONDS || claimedSeconds > MAX_SECONDS) {
    return { ok: false, reason: 'bad seconds' };
  }

  // 必须带轨迹，否则无从校验。
  // 空轨迹是合法的——开局就撞墙、0 分结束的那一局就是空的。
  const hasTrail = typeof payload.trail === 'string';
  if (!hasTrail) {
    return { ok: false, reason: 'missing trail' };
  }

  const unpacked = trailCodec.unpack(payload.trail);
  if (!unpacked.ok) {
    return { ok: false, reason: 'bad trail' };
  }
  const steps = unpacked.steps;

  if (steps.length === 0) {
    // 一步都没走却报了分数，不可能
    if (claimedScore > 0) return { ok: false, reason: 'bad score' };
    return { ok: true, score: 0 };
  }

  if (Number.isFinite(claimedMoves) && claimedMoves !== steps.length) {
    return { ok: false, reason: 'moves mismatch' };
  }

  // 时间必须够走完这些步。
  //
  // 客户端最快的一步要花 MoveInterval × boostFactor 秒，
  // 其中 MoveInterval 下限 0.15s（GameSettings.MinInterval）、
  // boostFactor 下限 0.3（SnakeGame.boostFactor 的取值范围），
  // 所以一步至少 0.045 秒。这里再放宽一半，留出计时误差的余量。
  const minSecondsForMoves = steps.length * 0.0225;
  if (claimedSeconds < minSecondsForMoves) {
    return { ok: false, reason: 'impossible time' };
  }

  // 分数不可能超过地图格子总数——每吃一口就占住一格
  if (claimedScore > maxPossibleScore(gridSize)) {
    return { ok: false, reason: 'bad score' };
  }

  // 重放整局，服务端自己算分
  const result = replay(gridSize, difficulty, seed, steps);
  if (!result.ok) {
    return { ok: false, reason: 'illegal trail' };
  }

  // 客户端报的分数必须和服务端算出来的一致
  if (result.score !== claimedScore) {
    return { ok: false, reason: 'score mismatch' };
  }

  return { ok: true, score: result.score };
}

/**
 * 从 board id 里解析出地图大小与难度。
 * board 形如 snake_d2_m7。
 */
function parseBoard(board) {
  const m = /^snake_d([0-2])_m(3|5|7)$/.exec(String(board || ''));
  if (!m) return null;
  return {
    difficulty: Number(m[1]),
    gridSize: Number(m[2]),
  };
}

module.exports = {
  validateSubmission,
  parseBoard,
  maxPossibleScore,
  MIN_SECONDS,
  MAX_SECONDS,
};
