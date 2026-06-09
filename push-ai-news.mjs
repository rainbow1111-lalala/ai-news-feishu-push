#!/usr/bin/env node
// ============================================================================
// AI 新闻日报 — 飞书推送脚本
// ============================================================================
// 抓取两个公开数据源，整理成一条中文简报，通过 lark-cli 机器人私聊推送给指定
// 飞书用户。
//
//   1) aihot (aihot.virxact.com)        —— 中文 AI 资讯精选（公开 REST API）
//   2) follow-builders (zarazhangrui)   —— X / 播客上的 AI builders 动态（可选）
//
// 用法：
//   node --env-file=.env push-ai-news.mjs            # 抓取 + 推送
//   node --env-file=.env push-ai-news.mjs --dry-run  # 只打印 markdown，不推送
//   SLOT="上午" node --env-file=.env push-ai-news.mjs # 自定义时段标题（上午/晚间）
//
// 直接格式化，不调用任何大模型；任一数据源失败不影响另一源照常推送。
//
// 需要的环境变量见 .env.example。
// ============================================================================

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---- 配置（全部来自环境变量，无任何个人信息硬编码）-------------------------

// 飞书机器人发消息用的 CLI（@larksuite/cli），默认从 PATH 找 `lark-cli`
const LARK_CLI = process.env.LARK_CLI || 'lark-cli';

// 收件人飞书 open_id（必填，除非 --dry-run）。形如 ou_xxxxxxxxxxxx
const USER_OPEN_ID = process.env.FEISHU_USER_OPEN_ID || '';

// follow-builders skill 的 scripts 目录（可选）。不设则跳过该数据源，
// 只推 aihot。安装见 README「数据源 2」。
const FB_SCRIPTS = process.env.FOLLOW_BUILDERS_SCRIPTS || '';

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 ai-news-feishu-push/1.0';

const AIHOT_MAX = 12; // 精选条目上限
const POD_MAX = 4;    // 播客上限
const TWEET_MAX = 10; // builder 动态上限
const SINCE_HOURS = 24;

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOG = join(__dirname, 'push.log');
const DRY = process.argv.includes('--dry-run');

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.error(line);
  try { appendFileSync(LOG, line + '\n'); } catch {}
}

// ---- 工具 ------------------------------------------------------------------

function clip(s, n) {
  if (!s) return '';
  s = String(s).replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function timeSlot() {
  if (process.env.SLOT) return process.env.SLOT;
  const h = new Date().getHours();
  return h < 14 ? '上午' : '晚间';
}

function todayCN() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---- 数据源 1：aihot 精选 --------------------------------------------------

async function fetchAihot() {
  const since = new Date(Date.now() - SINCE_HOURS * 3600 * 1000).toISOString();
  const url = `https://aihot.virxact.com/api/public/items?mode=selected&since=${encodeURIComponent(since)}&take=40`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`aihot HTTP ${res.status}`);
  const data = await res.json();
  const items = (data.items || []).slice(0, AIHOT_MAX);
  log(`aihot: 取得 ${data.items?.length || 0} 条精选（近 ${SINCE_HOURS}h），用 ${items.length} 条`);
  return items;
}

// ---- 数据源 2：follow-builders（可选）-------------------------------------

function fetchFollowBuilders() {
  if (!FB_SCRIPTS) {
    log('follow-builders: 未配置 FOLLOW_BUILDERS_SCRIPTS，跳过');
    return { podcasts: [], tweets: [] };
  }
  const raw = execFileSync('node', ['prepare-digest.js'], {
    cwd: FB_SCRIPTS,
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'utf-8',
  });
  const data = JSON.parse(raw);

  const podcasts = (data.podcasts || []).slice(0, POD_MAX);

  // x[] 按 builder 分组，摊平所有推文，按互动量（点赞+转发）排序取前 N
  const tweets = [];
  for (const b of data.x || []) {
    for (const t of b.tweets || []) {
      if (!t.text || !t.url) continue;
      // 去掉纯链接/图片推文（剔除 t.co 短链后正文为空的）
      const clean = t.text.replace(/https?:\/\/t\.co\/\S+/g, '').trim();
      if (clean.length < 5) continue;
      tweets.push({
        handle: b.handle,
        name: b.name,
        text: clean,
        url: t.url,
        score: (t.likes || 0) + (t.retweets || 0),
      });
    }
  }
  tweets.sort((a, b) => b.score - a.score);
  const topTweets = tweets.slice(0, TWEET_MAX);

  log(`follow-builders: 播客 ${data.podcasts?.length || 0}，推文 ${tweets.length}（用前 ${topTweets.length}）`);
  return { podcasts, tweets: topTweets };
}

// ---- 组装 markdown ---------------------------------------------------------

function buildMarkdown(aihot, fb) {
  const slot = timeSlot();
  const lines = [`**🤖 AI 新闻日报 · ${todayCN()} ${slot}**`, ''];

  // —— AI HOT 精选 ——
  lines.push('**━━━ 🔥 AI HOT 精选 ━━━**', '');
  if (aihot.length === 0) {
    lines.push('_近期暂无新精选条目_', '');
  } else {
    aihot.forEach((it, i) => {
      const title = clip(it.title || it.title_en, 60);
      const sum = clip(it.summary, 70);
      lines.push(`**${i + 1}. ${title}**`);
      if (sum) lines.push(sum);
      lines.push(`🔗 ${it.url}`, '');
    });
  }

  // —— Follow Builders ——
  lines.push('**━━━ 🛠 Follow Builders ━━━**', '');

  if (fb.podcasts.length) {
    lines.push('**🎙 播客**', '');
    fb.podcasts.forEach((p) => {
      lines.push(`• **${clip(p.title, 70)}** — ${p.name}`);
      lines.push(`🔗 ${p.url}`, '');
    });
  }

  if (fb.tweets.length) {
    lines.push('**🐦 Builder 动态（按热度）**', '');
    fb.tweets.forEach((t) => {
      const txt = clip(t.text.replace(/https?:\/\/t\.co\/\S+/g, '').trim(), 90);
      lines.push(`• **@${t.handle}**（${t.name}）：${txt}`);
      lines.push(`🔗 ${t.url}`, '');
    });
  }

  if (!fb.podcasts.length && !fb.tweets.length) {
    lines.push('_近期暂无 builder 动态_', '');
  }

  lines.push('—');
  lines.push('_数据源：aihot.virxact.com · follow-builders (zarazhangrui)_');
  return lines.join('\n');
}

// ---- 推送 ------------------------------------------------------------------

function pushToFeishu(markdown) {
  if (DRY) {
    console.log('\n===== DRY RUN（不推送）=====\n');
    console.log(markdown);
    return;
  }
  if (!USER_OPEN_ID) {
    throw new Error('未设置 FEISHU_USER_OPEN_ID，无法推送（或用 --dry-run 预览）');
  }
  const args = [
    'im', '+messages-send',
    '--as', 'bot',
    '--user-id', USER_OPEN_ID,
    '--markdown', markdown,
  ];
  const out = execFileSync(LARK_CLI, args, { encoding: 'utf-8', maxBuffer: 8 * 1024 * 1024 });
  log('飞书推送成功');
  return out;
}

// ---- main ------------------------------------------------------------------

async function main() {
  let aihot = [];
  let fb = { podcasts: [], tweets: [] };

  try { aihot = await fetchAihot(); }
  catch (e) { log(`aihot 失败：${e.message}`); }

  try { fb = fetchFollowBuilders(); }
  catch (e) { log(`follow-builders 失败：${e.message}`); }

  if (aihot.length === 0 && fb.podcasts.length === 0 && fb.tweets.length === 0) {
    log('两个数据源均无内容，跳过推送');
    process.exit(0);
  }

  const md = buildMarkdown(aihot, fb);
  pushToFeishu(md);
  log('完成');
}

main().catch((e) => { log(`致命错误：${e.message}`); process.exit(1); });
