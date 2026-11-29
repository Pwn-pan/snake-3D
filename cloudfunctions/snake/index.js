'use strict';

/**
 * 3D 贪吃蛇 · 排行榜云函数
 *
 * 路由（腾讯云开发 HTTP 访问服务把 /snake/* 映射到这里）：
 *   GET  /snake/top?board=snake_d2_m5&limit=10   读取排行榜
 *   POST /snake/submit                            提交成绩（服务端校验）
 *
 * 数据存储在云存储的 leaderboard bucket 里，每个榜单一个 JSON 文件，
 * 与旧版保持一致，历史成绩不受影响。
 *
 * 相比旧版的关键变化：submit 会用「种子 + 移动轨迹」重放整局，
 * 由服务端自己算出真实分数，客户端报的分数只用来对照。
 */

const cloud = require('wx-server-sdk');
const { validateSubmission, parseBoard } = require('./lib/validate');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const BUCKET = 'leaderboard';

/** 每个榜单最多保留多少条成绩。 */
const MAX_ENTRIES = 50;

/** 同一 runId 只允许提交一次（防重放）。 */
const USED_RUNS = new Set();

/** 简单的内存限流：同一 IP 10 秒内最多 5 次提交。 */
const rateBuckets = new Map();
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 5;

/** 取当前环境 ID，用于拼云存储的完整 fileID。 */
function currentEnvId() {
  try {
    const ctx = cloud.getWXContext();
    if (ctx && ctx.ENV) return ctx.ENV;
  } catch {
    // 某些环境取不到上下文，退回环境变量
  }
  return process.env.TCB_ENV || process.env.SCF_NAMESPACE || process.env.SCF_ENV || '';
}

function boardFile(board) {
  return `${board}.json`;
}

/** 云存储里的完整 fileID。 */
function fullFileId(fileName) {
  const env = currentEnvId();
  return env ? `cloud://${env}.${BUCKET}/${fileName}` : `cloud://${BUCKET}/${fileName}`;
}

/**
 * 读取某个榜单的全部成绩。
 * 兼容两种历史格式：直接是数组，或 { entries: [...] }。
 */
async function readBoard(board) {
  try {
    const res = await cloud.downloadFile({ fileID: fullFileId(boardFile(board)) });
    const text = res.fileContent.toString('utf8');
    const data = JSON.parse(text);
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.entries)) return data.entries;
    return [];
  } catch (err) {
    // 文件不存在是正常情况（还没人玩过这个榜单）
    return [];
  }
}

/** 写回某个榜单。 */
async function writeBoard(board, entries) {
  const content = JSON.stringify({ entries }, null, 2);
  await cloud.uploadFile({
    cloudPath: `${BUCKET}/${boardFile(board)}`,
    fileContent: Buffer.from(content, 'utf8'),
  });
}

/** 同名只保留最好成绩；同分则用时短者胜。 */
function isBetter(candidate, existing) {
  if (!existing) return true;
  if (candidate.score !== existing.score) return candidate.score > existing.score;
  return candidate.seconds < existing.seconds;
}

function rateLimited(ip) {
  const now = Date.now();
  const hits = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  hits.push(now);
  rateBuckets.set(ip, hits);
  if (rateBuckets.size > 5000) rateBuckets.clear(); // 简单兜底，防止无限增长
  return hits.length > RATE_MAX;
}

/** 解析请求体（HTTP 访问服务转发的 body 可能是字符串或已解析对象）。 */
function parseBody(event) {
  if (!event || !event.body) return {};
  if (typeof event.body === 'object') return event.body;
  try {
    return JSON.parse(event.body);
  } catch {
    return {};
  }
}

function getQuery(event) {
  if (!event) return {};
  if (event.queryStringParameters) return event.queryStringParameters;
  if (event.query) return event.query;
  return {};
}

function reply(data, statusCode = 200) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
}

/** GET /top */
async function handleTop(event) {
  const q = getQuery(event);
  const board = String(q.board || '');
  if (!parseBoard(board)) {
    return reply({ ok: false, error: 'unknown board' });
  }

  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 10, 1), MAX_ENTRIES);
  const entries = await readBoard(board);

  const ranked = entries
    .slice()
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.seconds - b.seconds))
    .slice(0, limit)
    .map((e, i) => ({
      rank: i + 1,
      name: e.name,
      score: e.score,
      seconds: e.seconds,
    }));

  return reply({ ok: true, entries: ranked, bucket: BUCKET });
}

/** POST /submit */
async function handleSubmit(event) {
  const headers = (event && event.headers) || {};
  const ip = headers['x-forwarded-for'] || headers['X-Forwarded-For'] || 'unknown';

  if (rateLimited(ip)) {
    return reply({ ok: false, error: 'too many requests' }, 429);
  }

  const body = parseBody(event);
  const board = String(body.board || '');
  const parsed = parseBoard(board);
  if (!parsed) {
    return reply({ ok: false, error: 'unknown board' });
  }

  const name = sanitizeName(body.name);
  if (!name) {
    return reply({ ok: false, error: 'bad name' });
  }

  // runId 防重放：同一局成绩不能反复提交
  const runId = typeof body.runId === 'string' ? body.runId : '';
  if (!runId) {
    return reply({ ok: false, error: 'missing runId' });
  }
  if (USED_RUNS.has(runId)) {
    return reply({ ok: false, error: 'duplicate submission' });
  }

  const check = validateSubmission(body, {
    gridSize: parsed.gridSize,
    difficulty: parsed.difficulty,
  });
  if (!check.ok) {
    return reply({ ok: false, error: check.reason });
  }

  USED_RUNS.add(runId);
  if (USED_RUNS.size > 10000) USED_RUNS.clear();

  const score = check.score;
  const seconds = Number(body.seconds);

  const entries = await readBoard(board);
  const existing = entries.find((e) => e.name === name);
  const candidate = { name, score, seconds };

  if (!isBetter(candidate, existing)) {
    return reply({ ok: true, updated: false, fileID: '' });
  }

  if (existing) {
    existing.score = score;
    existing.seconds = seconds;
  } else {
    entries.push(candidate);
  }

  entries.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.seconds - b.seconds));
  const kept = entries.slice(0, MAX_ENTRIES);

  await writeBoard(board, kept);
  return reply({ ok: true, updated: true, fileID: boardFile(board) });
}

/** 昵称清洗：去掉控制字符，限制长度。 */
function sanitizeName(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, '').trim();
  if (!cleaned) return '';
  return cleaned.slice(0, 16);
}

exports.main = async (event) => {
  const path = (event && (event.path || (event.requestContext && event.requestContext.path))) || '';
  const method =
    (event && (event.httpMethod || (event.requestContext && event.requestContext.httpMethod))) || 'GET';

  try {
    if (path.endsWith('/top') || path.endsWith('/top/')) {
      return await handleTop(event);
    }
    if (path.endsWith('/submit') || path.endsWith('/submit/')) {
      if (method === 'POST') return await handleSubmit(event);
      return reply({ ok: false, error: 'method not allowed' }, 405);
    }
    return reply({ ok: false, error: 'not found', path, method }, 404);
  } catch (err) {
    console.error('[snake] 处理失败', err);
    return reply({ ok: false, error: 'internal error' }, 500);
  }
};
