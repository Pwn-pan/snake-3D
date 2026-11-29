/**
 * 3D 贪吃蛇 —— 排行榜云函数（腾讯云开发 CloudBase / 云存储版）
 *
 * 不依赖数据库：每个榜单存成云存储里的一个 JSON 文件
 *   leaderboard/snake_d2_m3.json
 *   leaderboard/snake_d2_m5.json
 *   leaderboard/snake_d2_m7.json
 *
 * 路由：
 *   GET  /top?board=snake_d2_m5&limit=10
 *   POST /submit   {"board","name","score","seconds","seed","moves","trail","runId"}
 *
 * 与旧版的差异：submit 会用「种子 + 轨迹」重放整局，
 * 由服务端自己算出真实分数，客户端报的分数只用来对照。
 */

const cloudbase = require('@cloudbase/node-sdk');
const { validateSubmission, parseBoard } = require('./lib/validate');

const app = cloudbase.init({
  env: cloudbase.SYMBOL_CURRENT_ENV,
  // 官方注入的变量名是 CLOUDBASE_APIKEY；也兼容手动配置的 CB_APIKEY
  accessKey: process.env.CLOUDBASE_APIKEY || process.env.CB_APIKEY || undefined
});

const ALLOWED_BOARDS = ['snake_d2_m3', 'snake_d2_m5', 'snake_d2_m7'];
const MAX_ENTRIES = 200;
const BUCKET_NAME = 'leaderboard';

/** 同一 runId 只收一次（防重放）。 */
const USED_RUNS = new Set();

const ENV_ID =
  process.env.TCB_ENV ||
  process.env.SCF_NAMESPACE ||
  process.env.TCB_ENV_ID ||
  '';

function json(statusCode, obj) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
    },
    body: JSON.stringify(obj)
  };
}

function cleanName(name) {
  if (typeof name !== 'string') return '';
  return name.replace(/[\r\n\t]/g, ' ').trim().slice(0, 16);
}

const bucket = app.storage.from(BUCKET_NAME);

/** 把各种可能的下载返回类型统一转成字符串 */
async function toText(data) {
  if (data == null) return null;
  if (typeof data === 'string') return data;
  if (typeof data.text === 'function') return await data.text();
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data)).toString('utf8');
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8');
  if (data.body != null) return await toText(data.body);
  if (data.data != null) return await toText(data.data);
  return null;
}

async function readBoard(board) {
  try {
    const res = await bucket.download(`${board}.json`);
    const data = res && res.data !== undefined ? res.data : res;
    const text = await toText(data);
    if (!text) return { list: [], error: 'empty download' };

    let parsed = JSON.parse(text);

    // 兼容旧格式：Buffer 被序列化成 {type:'Buffer',data:[...]}
    if (parsed && parsed.type === 'Buffer' && Array.isArray(parsed.data)) {
      const inner = Buffer.from(parsed.data).toString('utf8');
      parsed = JSON.parse(inner);
    }

    if (Array.isArray(parsed)) return { list: parsed, error: null };
    if (parsed && Array.isArray(parsed.entries)) return { list: parsed.entries, error: null };
    return { list: [], error: null };
  } catch (e) {
    return { list: [], error: String(e && (e.message || e)) };
  }
}

async function writeBoard(board, list) {
  const text = JSON.stringify(list);
  // 直接传字符串：SDK 对非字符串会做 String() 转换
  const res = await bucket.upload(`${board}.json`, text, {
    contentType: 'application/json',
    upsert: true
  });
  if (res && res.error) throw new Error(res.error.message || JSON.stringify(res.error));
  return (res && (res.path || res.key || (res.data && res.data.path))) || `${board}.json`;
}

function sortBoard(list) {
  return list.sort((a, b) => (b.score - a.score) || (a.seconds - b.seconds));
}

exports.main = async (event) => {
  const method = (event.httpMethod || 'GET').toUpperCase();
  const path = (event.path || '/').replace(/\/+$/, '') || '/';

  if (method === 'OPTIONS') return json(200, { ok: true });

  try {
    // ---------- 读取榜单 ----------
    if (method === 'GET' && path.endsWith('/top')) {
      const q = event.queryStringParameters || {};
      const board = String(q.board || '');
      const limit = Math.min(20, Math.max(1, parseInt(q.limit || '10', 10) || 10));

      if (!ALLOWED_BOARDS.includes(board)) return json(400, { ok: false, error: 'unknown board' });

      const read = await readBoard(board);
      const list = sortBoard(read.list || []);
      const entries = list.slice(0, limit).map((r, i) => ({
        rank: i + 1,
        name: r.name,
        score: r.score,
        seconds: r.seconds
      }));

      return json(200, { ok: true, entries, readError: read.error || null, bucket: BUCKET_NAME });
    }

    // ---------- 提交成绩（服务端重放校验）----------
    if (method === 'POST' && path.endsWith('/submit')) {
      let body = event.body;
      if (typeof body === 'string') body = JSON.parse(body || '{}');
      body = body || {};

      const board = String(body.board || '');
      if (!ALLOWED_BOARDS.includes(board)) return json(400, { ok: false, error: 'unknown board' });

      const meta = parseBoard(board);
      if (!meta) return json(400, { ok: false, error: 'unknown board' });

      // 用种子 + 轨迹重算真实分数
      const check = validateSubmission(body, meta);
      if (!check.ok) {
        return json(400, { ok: false, error: check.reason || 'invalid submission' });
      }

      const name = cleanName(body.name) || '匿名玩家';
      const score = check.score;                       // 以服务端结果为准
      const seconds = Math.max(0, Number(body.seconds) || 0);

      const runId = String(body.runId || '');
      if (runId) {
        if (USED_RUNS.has(runId)) return json(409, { ok: false, error: 'duplicate run' });
        USED_RUNS.add(runId);
        if (USED_RUNS.size > 5000) {
          USED_RUNS.delete(USED_RUNS.values().next().value);
        }
      }

      const read = await readBoard(board);
      const list = Array.isArray(read.list) ? read.list : [];
      const idx = list.findIndex((r) => r && r.name === name);

      if (idx >= 0) {
        const old = list[idx];
        const better =
          score > old.score || (score === old.score && seconds < (old.seconds || Infinity));
        if (better) {
          list[idx] = { name, score, seconds, updatedAt: Date.now() };
        }
      } else {
        list.push({ name, score, seconds, updatedAt: Date.now() });
      }

      sortBoard(list);
      const fileID = await writeBoard(board, list.slice(0, MAX_ENTRIES));

      return json(200, { ok: true, updated: true, score, fileID, envId: ENV_ID });
    }

    // ---------- 调试：直接看某榜前几条 ----------
    if (method === 'GET' && path.endsWith('/debug')) {
      const q = event.queryStringParameters || {};
      const board = ALLOWED_BOARDS.includes(String(q.board)) ? String(q.board) : 'snake_d2_m5';
      const read = await readBoard(board);
      return json(200, {
        ok: true,
        board,
        count: read.list.length,
        error: read.error,
        entries: (read.list || []).slice(0, 5)
      });
    }

    return json(404, { ok: false, error: 'not found', path, method });
  } catch (e) {
    console.error('[snake-leaderboard]', e);
    return json(500, { ok: false, error: String(e && e.message ? e.message : e) });
  }
};
