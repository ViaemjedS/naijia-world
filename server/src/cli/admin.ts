#!/usr/bin/env node
// 管理员账号维护工具（只在服务器 / 本机终端运行）
// 用法：npm run admin -- list
//       npm run admin -- reset-password            （交互式输入，隐藏回显，推荐）
//       npm run admin -- reset-password <新密码>
//       echo <新密码> | npm run admin -- reset-password --stdin
import readline from 'node:readline';
import { prisma, disconnectPrisma } from '../prisma.js';
import { hashPassword, validatePassword } from '../services/authService.js';
import { ensureDefaultAdmin } from '../services/adminService.js';

const argv = process.argv.slice(2);
const command = argv[0] || 'help';

/** 交互式读取一行（不回显输入内容），用于让本人在终端里输入密码。 */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(question);
    // 覆盖内部输出，使输入字符不显示在屏幕上
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => {};
    rl.question('', (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

/** 从标准输入一次性读取全部内容（去掉末尾的换行，不裁剪其他空白）。 */
function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data.replace(/\r?\n+$/, '')));
    process.stdin.on('error', reject);
  });
}

async function findAdmin(): Promise<{ username: string } | null> {
  const prefer = /^[A-Za-z0-9_-]{2,32}$/.test((process.env.ADMIN_USERNAME || '').trim()) ? process.env.ADMIN_USERNAME!.trim() : '';
  if (prefer) {
    return prisma.admin.findUnique({ where: { username: prefer }, select: { username: true } });
  }
  const rows = await prisma.admin.findMany({ take: 2, select: { username: true } });
  return rows.length === 1 ? rows[0] : null;
}

async function main(): Promise<void> {
  if (command === 'help' || command === '--help' || command === '-h') {
    console.log(`奶家世界 · 管理员账号维护

  npm run admin -- list
      查看管理员账号（不显示密码）。

  npm run admin -- reset-password
      交互式重置唯一管理员账号的密码（8–72 位），输入内容不回显，需输入两次确认。
      推荐用这种方式：密码只在本机终端里输入，不经过聊天、命令行参数或日志。

  npm run admin -- reset-password <新密码>
      直接指定新密码重置（注意：密码会留在终端历史里）。

  npm run admin -- reset-password --stdin
      从标准输入读取一行作为新密码：echo <新密码> | npm run admin -- reset-password --stdin

  重置后所有已登录的管理会话立即失效。账号名默认 mrsk；
  如初始化时用 ADMIN_USERNAME 改过名字，请同时设置相同的环境变量。
`);
    return;
  }

  if (command === 'list' || command === 'ls') {
    await ensureDefaultAdmin();
    const rows = await prisma.admin.findMany({ select: { username: true, createdAt: true, updatedAt: true }, orderBy: { createdAt: 'asc' } });
    for (const row of rows) {
      console.log(`${row.username}    创建于 ${row.createdAt.toISOString()}    最近改密 ${row.updatedAt.toISOString()}`);
    }
    return;
  }

  if (command === 'reset-password' || command === 'passwd') {
    let next: string | undefined = argv[1];

    if (next === '--stdin') {
      next = await readStdin();
    } else if (!next) {
      if (!process.stdin.isTTY) {
        console.error('当前不是交互式终端。请这样使用：npm run admin -- reset-password --stdin < 密码文件，或直接带上新密码参数。');
        process.exitCode = 1;
        return;
      }
      console.log('即将重置管理员密码（输入内容不会显示在屏幕上）。');
      const first = await promptHidden('请输入新密码（8–72 位）：');
      const second = await promptHidden('请再输入一次确认：');
      if (first !== second) {
        console.error('两次输入不一致，未做任何修改。');
        process.exitCode = 1;
        return;
      }
      next = first;
    }

    if (!next) {
      console.error('密码不能为空。');
      process.exitCode = 1;
      return;
    }
    const passError = validatePassword(next);
    if (passError) {
      console.error('新密码需为 8–72 位字符。');
      process.exitCode = 1;
      return;
    }
    if (/^\s|\s$/.test(next)) {
      console.warn('提示：你输入的密码首尾含有空白字符，登录时必须一字不差地把空格也输进去。');
    }

    await ensureDefaultAdmin();
    const admin = await findAdmin();
    if (!admin) {
      console.error('没有找到唯一的管理员账号，请确认 ADMIN_USERNAME 或数据库中的 Admin 表。');
      process.exitCode = 1;
      return;
    }
    const { salt, hash } = hashPassword(next);
    await prisma.admin.update({ where: { username: admin.username }, data: { salt, hash } });
    console.log(`已重置管理员 ${admin.username} 的密码（共 ${[...next].length} 位），旧的管理登录会话已全部失效。`);
    console.log('现在可以用新密码登录 /admin 了。');
    return;
  }

  console.error(`未知命令：${command}`);
  process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error('[admin] 执行失败：', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
