#!/usr/bin/env node
// 奶歌 · 网易云音乐开放平台账号管理（扫码登录 / 状态 / 退出 / 刷新令牌）
// 用法：npm run netease -- <login|status|logout|refresh>
import { createRequire } from 'node:module';
import {
  NeteaseOpenError,
  getNeteaseAccountBrief,
  hasNeteaseCredentials,
  logoutNeteaseAccount,
  pollNeteaseQrLogin,
  refreshNeteaseProfile,
  refreshNeteaseUserToken,
  startNeteaseQrLogin,
} from '../services/neteaseOpenService.js';

const require = createRequire(import.meta.url);
const qrcode = require('qrcode-terminal') as {
  generate(text: string, opts: { small?: boolean }, cb?: (qr: string) => void): void;
};

const argv = process.argv.slice(2);
const command = argv[0] || 'status';

const HELP = `奶歌 · 网易云音乐开放平台账号（必须扫码登录后才能搜歌 / 取播放地址 / 取歌词）

  npm run netease -- login
      终端打印二维码，用网易云音乐 App 扫码确认登录（绑定到本机 server/storage/netease-auth.json）。
      个人「云音乐-CLI版」应用的搜索、播放地址、歌词接口都要求登录用户令牌；登录黑胶会员账号后可解锁会员曲目。
      登录有效期约 1 天，到期前会自动用 refreshToken（约 20 天有效）续期；超过 20 天没用则需要重新扫码。

  npm run netease -- status
      查看凭证是否配置、当前登录昵称与 VIP 状态。

  npm run netease -- refresh
      用 refreshToken 刷新登录状态并同步昵称/VIP。

  npm run netease -- logout
      退出网易云账号（删除本地令牌文件）。

凭证（AppID / AppSecret / PrivateKey）从 server/.env 读取：
  NETEASE_APP_ID=...
  NETEASE_APP_SECRET=...
  NETEASE_PRIVATE_KEY=控制台 PrivateKey 的单行 Base64（PKCS8）
`;

function describeBrief(brief = getNeteaseAccountBrief()): string {
  const lines: string[] = [];
  lines.push(`凭证配置：${brief.hasCredentials ? '已配置' : '未配置（请在 server/.env 填写 NETEASE_APP_ID / NETEASE_APP_SECRET / NETEASE_PRIVATE_KEY）'}`);
  lines.push(`登录状态：${brief.loggedIn ? `已登录 ${brief.nickname || '（未知昵称）'}` : '未登录（请运行 npm run netease -- login 用网易云 App 扫码登录，否则无法搜歌与播放）'}`);
  if (brief.loggedIn) {
    lines.push(`会员状态：${brief.vipActive ? `VIP 生效（等级 ${brief.vipLevel}）` : '非会员 / 未检测到会员权益'}`);
    if (brief.expiresAt) lines.push(`登录到期：${new Date(brief.expiresAt).toLocaleString()}`);
  }
  return lines.join('\n');
}

function printQr(url: string): void {
  qrcode.generate(url, { small: true }, (qr: string) => {
    // 二维码是终端字符画，直接输出
    process.stdout.write(`${qr}\n`);
  });
  process.stdout.write(`二维码链接：${url}\n（也可复制到手机浏览器/网易云 App 内打开）\n`);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function login(): Promise<void> {
  if (!hasNeteaseCredentials()) {
    console.error('尚未配置网易云开放平台凭证：请在 server/.env 填写 NETEASE_APP_ID / NETEASE_APP_SECRET / NETEASE_PRIVATE_KEY 后重试。');
    process.exitCode = 1;
    return;
  }
  const { url, key } = await startNeteaseQrLogin();
  console.log('请用网易云音乐 App 扫描下方二维码并确认登录（二维码约 5 分钟内有效）：\n');
  printQr(url);
  const deadline = Date.now() + 5 * 60 * 1000;
  let lastStatus = 0;
  while (Date.now() < deadline) {
    await sleep(2000);
    let result;
    try {
      result = await pollNeteaseQrLogin(key);
    } catch (error) {
      if (error instanceof NeteaseOpenError) {
        console.error(`轮询登录状态失败：${error.message}`);
        process.exitCode = 1;
        return;
      }
      throw error;
    }
    if (result.status !== lastStatus) {
      lastStatus = result.status;
      if (result.status === 801) console.log('等待扫码…');
      else if (result.status === 802) console.log('已扫码，请在手机上确认登录…');
    }
    if (result.done) {
      const brief = result.auth;
      console.log('\n登录成功！');
      if (brief) {
        console.log(`账号：${brief.nickname || '（未知昵称）'}`);
        console.log(`会员：${brief.vipLevel > 0 ? `VIP 生效（等级 ${brief.vipLevel}）` : '未检测到会员权益（仍可播放免费曲目）'}`);
      }
      return;
    }
    if (result.status === 800) {
      console.error('二维码已过期，请重新运行 npm run netease -- login。');
      process.exitCode = 1;
      return;
    }
  }
  console.error('等待扫码超时，请重新运行 npm run netease -- login。');
  process.exitCode = 1;
}

async function main(): Promise<void> {
  if (command === 'help' || command === '--help' || command === '-h') {
    console.log(HELP);
    return;
  }
  if (command === 'login') {
    await login();
    return;
  }
  if (command === 'status') {
    if (!hasNeteaseCredentials()) {
      console.log(describeBrief());
      return;
    }
    const brief = await refreshNeteaseProfile().catch(() => getNeteaseAccountBrief());
    console.log(describeBrief(brief));
    return;
  }
  if (command === 'refresh') {
    const brief = await refreshNeteaseUserToken();
    console.log(describeBrief(brief));
    return;
  }
  if (command === 'logout') {
    logoutNeteaseAccount();
    console.log('已退出网易云账号，已删除本地令牌文件。');
    return;
  }
  console.error(`未知命令：${command}\n\n${HELP}`);
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  if (error instanceof NeteaseOpenError) {
    console.error(error.message);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exitCode = 1;
});
