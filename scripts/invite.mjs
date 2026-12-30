#!/usr/bin/env node
// 一次性邀请口令管理工具（只在服务器/自己电脑上运行，不通过任何网页接口暴露）
// 用法：node scripts/invite.mjs <new|list|revoke|prune> [选项]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInviteStore, DEFAULT_TTL_DAYS } from '../src/invites.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const argv = process.argv.slice(2);
const command = argv[0] || 'help';
const flags = { count: 1, note: '', days: DEFAULT_TTL_DAYS, dataDir: '' };
const positional = [];

for (let i = 1; i < argv.length; i += 1) {
  const arg = argv[i];
  const next = argv[i + 1];
  if (arg === '--count' || arg === '-c') { flags.count = Number(next); i += 1; }
  else if (arg === '--note' || arg === '-m') { flags.note = String(next ?? ''); i += 1; }
  else if (arg === '--days' || arg === '-d') { flags.days = Number(next); i += 1; }
  else if (arg === '--data-dir') { flags.dataDir = String(next ?? ''); i += 1; }
  else if (arg === '--help' || arg === '-h') { flags.help = true; }
  else positionedPush(arg);
}

function positionedPush(value) { positional.push(value); }

const HELP = `奶家世界 · 一次性邀请口令管理

  node scripts/invite.mjs new    [--count N] [--note 备注] [--days N]
      生成一次性口令。每枚口令只能注册一个账号；--days 为有效天数（默认 ${DEFAULT_TTL_DAYS}，0 = 永不过期）。
      明文只在生成时打印一次，服务器只保存哈希，请立刻复制发给对方。

  node scripts/invite.mjs list
      查看所有口令的状态（可用 / 已用 / 已收回 / 已过期），不显示明文。

  node scripts/invite.mjs revoke <口令或编号前缀>
      收回一枚尚未使用的口令。

  node scripts/invite.mjs prune
      清理已用、已收回、已过期的记录。

选项：
  --data-dir <目录>   数据目录，默认取环境变量 DATA_DIR，否则为项目下的 data/
`;

if (flags.help || command === 'help' || command === '--help' || command === '-h') {
  console.log(HELP);
  process.exit(0);
}

const dataDir = flags.dataDir || process.env.DATA_DIR || path.join(REPO_ROOT, 'data');
const store = createInviteStore({ dataDir });

const pad = (text, width) => {
  const str = String(text ?? '');
  const len = [...str].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0xff ? 2 : 1), 0);
  return str + ' '.repeat(Math.max(0, width - len));
};
const fmtTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const statusText = { unused: '可用', used: '已使用', revoked: '已收回', expired: '已过期' };

if (command === 'new' || command === 'gen' || command === 'create') {
  const created = store.create({ count: flags.count, note: flags.note, ttlDays: flags.days });
  console.log(`已生成 ${created.length} 枚一次性邀请口令（每枚只能用一次）：\n`);
  for (const item of created) {
    console.log(`  口令：${item.code}`);
    console.log(`  编号：${item.id}    备注：${item.note || '无'}    有效期至：${item.expiresAt ? fmtTime(item.expiresAt) : '永不过期'}\n`);
  }
  console.log('口令明文只会显示这一次，服务器只存哈希值。请立刻复制发给对方，让对方在注册页「邀请口令」处粘贴。');
} else if (command === 'list' || command === 'ls') {
  const rows = store.list();
  if (!rows.length) {
    console.log('口令库为空。用 node scripts/invite.mjs new 生成一枚。');
    process.exit(0);
  }
  console.log(`${pad('编号', 10)}${pad('状态', 10)}${pad('备注', 20)}${pad('生成时间', 18)}${pad('失效/使用时间', 18)}使用了谁`);
  for (const row of rows) {
    const mark = row.usedAt || row.revokedAt || row.expiresAt;
    console.log(`${pad(row.id, 10)}${pad(statusText[row.status] || row.status, 10)}${pad(row.note || '—', 20)}${pad(fmtTime(row.createdAt), 18)}${pad(fmtTime(mark), 18)}${row.usedBy || '—'}`);
  }
  const unused = rows.filter((r) => r.status === 'unused').length;
  console.log(`\n共 ${rows.length} 条，其中可用 ${unused} 枚。`);
} else if (command === 'revoke' || command === 'rm') {
  const target = positional[0];
  if (!target) { console.error('请给出口令或编号前缀：node scripts/invite.mjs revoke <口令或编号>'); process.exit(1); }
  const result = store.revoke(target);
  if (!result) { console.error('没有找到匹配的口令（可能已清理或编号前缀不唯一）。'); process.exit(1); }
  const entry = result.entry;
  if (result.reason === 'used') console.log(`编号 ${entry.id} 已被 ${entry.usedBy} 使用过，无法收回。`);
  else if (result.reason === 'already') console.log(`编号 ${entry.id} 之前已经收回过了。`);
  else console.log(`已收回 编号 ${entry.id}${entry.note ? `（${entry.note}）` : ''}，这枚口令现在无法再注册。`);
} else if (command === 'prune') {
  const removed = store.prune();
  console.log(removed > 0 ? `已清理 ${removed} 条失效记录。` : '没有需要清理的记录。');
} else {
  console.error(`未知命令：${command}\n`);
  console.log(HELP);
  process.exit(1);
}
