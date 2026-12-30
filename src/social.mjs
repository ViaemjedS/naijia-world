import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AVATAR_URL_RE = /^\/api\/social\/avatars\/[a-z0-9-]{4,80}\.(jpg|png|webp)$/;
export const PRESET_AVATARS = [
  'dragon', 'bull', 'rat', 'pear', 'castle', 'crown',
  'dove', 'scroll-quill', 'shield', 'crossed-swords', 'treasure-map', 'temple-gate',
];

const MAX_MESSAGES = 300;
const MAX_FRIENDS = 60;
const MAX_GROUP_MEMBERS = 30;
const MESSAGE_MAX = 500;

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function atomicWrite(file, text, mode = 0o600) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanMultiline(value, max) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function randomChars(alphabet, count) {
  const out = [];
  while (out.length < count) {
    for (const byte of crypto.randomBytes(count * 2)) {
      const limit = 256 - (256 % alphabet.length);
      if (byte < limit) {
        out.push(alphabet[byte % alphabet.length]);
        if (out.length === count) break;
      }
    }
  }
  return out.join('');
}

function newUserCode() {
  const raw = randomChars(CODE_ALPHABET, 8);
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function normalizeUserCode(input) {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeGroupCode(input) {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function emptyDb() {
  return {
    version: 1,
    profiles: {},
    friendships: [],
    friendRequests: [],
    groups: [],
    groupInvites: [],
    conversations: {},
    reads: {},
  };
}

function loadDb(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const db = emptyDb();
    if (parsed && typeof parsed === 'object') {
      if (parsed.profiles && typeof parsed.profiles === 'object') db.profiles = parsed.profiles;
      if (Array.isArray(parsed.friendships)) db.friendships = parsed.friendships.filter((p) => Array.isArray(p) && p.length === 2 && p[0] && p[1]);
      if (Array.isArray(parsed.friendRequests)) db.friendRequests = parsed.friendRequests.filter((r) => r && r.id && r.from && r.to);
      if (Array.isArray(parsed.groups)) db.groups = parsed.groups.filter((g) => g && g.id && g.ownerId && Array.isArray(g.members));
      if (Array.isArray(parsed.groupInvites)) db.groupInvites = parsed.groupInvites.filter((i) => i && i.id && i.groupId && i.from && i.to);
      if (parsed.conversations && typeof parsed.conversations === 'object') db.conversations = parsed.conversations;
      if (parsed.reads && typeof parsed.reads === 'object') db.reads = parsed.reads;
    }
    return db;
  } catch {
    return emptyDb();
  }
}

export function createSocial({ dataDir, resolveUser, onChange = () => {} }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'social.json');
  const db = loadDb(file);
  const recentSends = new Map();

  const save = () => atomicWrite(file, `${JSON.stringify(db, null, 2)}\n`);
  const commit = () => {
    save();
    try { onChange(); } catch { /* notify failures must not break writes */ }
  };

  // ---------- 基础查询 ----------
  const userName = (userId) => resolveUser(userId)?.username || '已离开的领主';

  const ensureProfile = (userId) => {
    let profile = db.profiles[userId];
    if (profile && profile.code) {
      if (!profile.signature) profile.signature = '';
      if (!profile.avatar) profile.avatar = '';
      return profile;
    }
    let code = '';
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const candidate = newUserCode();
      if (!Object.values(db.profiles).some((p) => p && p.code === candidate)) { code = candidate; break; }
    }
    if (!code) code = `${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    profile = { code, signature: profile?.signature || '', avatar: profile?.avatar || '', updatedAt: Date.now() };
    db.profiles[userId] = profile;
    save();
    return profile;
  };

  const profileOf = (userId) => {
    const profile = ensureProfile(userId);
    return {
      id: userId,
      username: userName(userId),
      avatar: profile.avatar || '',
      signature: profile.signature || '',
    };
  };

  const findProfileByCode = (rawCode) => {
    const code = normalizeUserCode(rawCode);
    if (code.length !== 8) return null;
    const formatted = `${code.slice(0, 4)}-${code.slice(4)}`;
    for (const [userId, profile] of Object.entries(db.profiles)) {
      if (profile?.code === formatted && resolveUser(userId)) return userId;
    }
    return null;
  };

  // ---------- 好友 ----------
  const pair = (a, b) => (a < b ? [a, b] : [b, a]);
  const areFriends = (a, b) => {
    if (!a || !b || a === b) return false;
    const [x, y] = pair(a, b);
    return db.friendships.some(([p, q]) => p === x && q === y);
  };
  const addFriendship = (a, b) => {
    if (!areFriends(a, b)) db.friendships.push(pair(a, b));
  };
  const removeFriendship = (a, b) => {
    const [x, y] = pair(a, b);
    db.friendships = db.friendships.filter(([p, q]) => !(p === x && q === y));
  };
  const directKey = (a, b) => `d:${pair(a, b).join(':')}`;
  const groupKey = (groupId) => `g:${groupId}`;

  // ---------- 群聊 ----------
  const findGroup = (groupId) => db.groups.find((g) => g.id === groupId) || null;
  const requireGroup = (groupId) => {
    const group = findGroup(groupId);
    if (!group) throw httpError(404, '这个群聊不存在或已被解散。');
    return group;
  };
  const memberOf = (group, userId) => group.members.find((m) => m.id === userId) || null;
  const roleOf = (group, userId) => {
    if (group.ownerId === userId) return 'owner';
    if (Array.isArray(group.admins) && group.admins.includes(userId)) return 'admin';
    return memberOf(group, userId) ? 'member' : '';
  };
  const requireMember = (group, userId) => {
    const member = memberOf(group, userId);
    if (!member) throw httpError(403, '你不在这个群聊里。');
    return member;
  };
  const requireManager = (group, userId) => {
    const role = roleOf(group, userId);
    if (!role) throw httpError(403, '你不在这个群聊里。');
    if (role !== 'owner' && role !== 'admin') throw httpError(403, '只有群主和管理员可以这样做。');
    return role;
  };

  const normalizeGroupAvatar = (value, fallback = 'preset:castle') => {
    const raw = String(value ?? '').trim();
    if (!raw) return fallback;
    if (raw.startsWith('preset:') && PRESET_AVATARS.includes(raw.slice(7))) return raw;
    if (AVATAR_URL_RE.test(raw)) return raw;
    throw httpError(400, '群聊头像格式不正确。');
  };

  // ---------- 消息 ----------
  const unreadFor = (userId, key) => {
    const convo = db.conversations[key];
    if (!convo?.messages?.length) return 0;
    const since = db.reads[userId]?.[key] || 0;
    let count = 0;
    for (const message of convo.messages) {
      if (message.from !== userId && message.ts > since) count += 1;
    }
    return count;
  };

  const pushMessage = (key, message) => {
    const convo = db.conversations[key] || { messages: [], updatedAt: 0 };
    if (!Array.isArray(convo.messages)) convo.messages = [];
    convo.messages.push(message);
    if (convo.messages.length > MAX_MESSAGES) convo.messages = convo.messages.slice(-MAX_MESSAGES);
    convo.updatedAt = message.ts;
    db.conversations[key] = convo;
  };

  const enrich = (message) => {
    const profile = db.profiles[message.from];
    return {
      id: message.id,
      from: message.from,
      text: message.text,
      ts: message.ts,
      name: userName(message.from),
      avatar: profile?.avatar || '',
    };
  };

  const lastMessageOf = (key) => {
    const convo = db.conversations[key];
    if (!convo?.messages?.length) return null;
    const last = convo.messages[convo.messages.length - 1];
    return { text: last.text, ts: last.ts, from: last.from };
  };

  const throttleSend = (userId) => {
    const now = Date.now();
    const recent = (recentSends.get(userId) || []).filter((ts) => now - ts < 5000);
    if (recent.length >= 10) throw httpError(429, '发言太快了，稍等片刻再发。');
    recent.push(now);
    recentSends.set(userId, recent);
  };

  // ---------- 对外接口 ----------
  const api = {
    file,

    ensureUsers(users = []) {
      let changed = false;
      for (const user of users) {
        if (user?.id && !db.profiles[user.id]) {
          const code = newUserCode();
          if (Object.values(db.profiles).some((p) => p?.code === code)) continue;
          db.profiles[user.id] = { code, signature: '', avatar: '', updatedAt: Date.now() };
          changed = true;
        }
      }
      if (changed) save();
    },

    snapshot(userId) {
      const meProfile = ensureProfile(userId);
      const me = { ...profileOf(userId), code: meProfile.code };

      const friendIds = db.friendships
        .filter(([a, b]) => a === userId || b === userId)
        .map(([a, b]) => (a === userId ? b : a))
        .filter((id) => resolveUser(id));

      const friends = friendIds.map((id) => {
        const key = directKey(userId, id);
        const last = lastMessageOf(key);
        return {
          ...profileOf(id),
          lastMessage: last,
          unread: unreadFor(userId, key),
        };
      });
      friends.sort((a, b) => {
        const delta = (b.lastMessage?.ts || 0) - (a.lastMessage?.ts || 0);
        return delta !== 0 ? delta : a.username.localeCompare(b.username, 'zh');
      });

      const friendRequests = {
        incoming: db.friendRequests
          .filter((r) => r.to === userId && resolveUser(r.from))
          .map((r) => ({ id: r.id, note: r.note || '', ts: r.ts, from: profileOf(r.from) }))
          .sort((a, b) => b.ts - a.ts),
        outgoing: db.friendRequests
          .filter((r) => r.from === userId && resolveUser(r.to))
          .map((r) => ({ id: r.id, note: r.note || '', ts: r.ts, to: profileOf(r.to) }))
          .sort((a, b) => b.ts - a.ts),
      };

      const groups = db.groups
        .filter((g) => memberOf(g, userId))
        .map((g) => {
          const key = groupKey(g.id);
          const last = lastMessageOf(key);
          return {
            id: g.id,
            code: g.code,
            name: g.name,
            intro: g.intro || '',
            avatar: g.avatar || 'preset:castle',
            ownerId: g.ownerId,
            role: roleOf(g, userId),
            joinOpen: g.joinOpen !== false,
            createdAt: g.createdAt,
            members: g.members
              .filter((m) => resolveUser(m.id))
              .map((m) => ({
                ...profileOf(m.id),
                role: roleOf(g, m.id),
                muted: Boolean(m.muted),
                joinedAt: m.joinedAt,
              })),
            lastMessage: last ? { ...last, name: userName(last.from) } : null,
            unread: unreadFor(userId, key),
          };
        });
      groups.sort((a, b) => (b.lastMessage?.ts || b.createdAt) - (a.lastMessage?.ts || a.createdAt));

      const groupInvites = db.groupInvites
        .filter((i) => i.to === userId)
        .map((invite) => {
          const group = findGroup(invite.groupId);
          if (!group || !resolveUser(invite.from)) return null;
          return {
            id: invite.id,
            ts: invite.ts,
            from: profileOf(invite.from),
            group: {
              id: group.id,
              name: group.name,
              avatar: group.avatar || 'preset:castle',
              intro: group.intro || '',
              memberCount: group.members.length,
              ownerName: userName(group.ownerId),
            },
          };
        })
        .filter(Boolean)
        .sort((a, b) => b.ts - a.ts);

      return {
        me,
        friends,
        friendRequests,
        groups,
        groupInvites,
        presets: PRESET_AVATARS,
      };
    },

    getProfile(userId) {
      return profileOf(userId);
    },

    setProfile(userId, patch = {}) {
      const profile = ensureProfile(userId);
      let changed = false;
      if (patch.signature !== undefined) {
        profile.signature = cleanMultiline(patch.signature, 80);
        changed = true;
      }
      if (patch.avatar !== undefined) {
        const avatar = String(patch.avatar ?? '').trim();
        if (avatar && !AVATAR_URL_RE.test(avatar)) throw httpError(400, '头像地址不合法。');
        profile.avatar = avatar;
        changed = true;
      }
      if (changed) {
        profile.updatedAt = Date.now();
        commit();
      }
      return profileOf(userId);
    },

    requestFriend(fromId, rawCode, rawNote) {
      const targetId = findProfileByCode(rawCode);
      if (!targetId) throw httpError(404, '没有找到这个 ID 码对应的领主，请核对后再试。');
      if (targetId === fromId) throw httpError(400, '不能添加自己为好友。');
      if (areFriends(fromId, targetId)) throw httpError(409, '你们已经是好友了。');
      const reverse = db.friendRequests.some((r) => r.from === targetId && r.to === fromId);
      if (reverse) {
        db.friendRequests = db.friendRequests.filter((r) => !(r.from === targetId && r.to === fromId));
        addFriendship(fromId, targetId);
        commit();
        return { ok: true, autoAccepted: true, user: profileOf(targetId) };
      }
      if (db.friendRequests.some((r) => r.from === fromId && r.to === targetId)) {
        throw httpError(409, '已经发过好友请求了，等对方回应吧。');
      }
      const friendCount = db.friendships.filter(([a, b]) => a === fromId || b === fromId).length;
      if (friendCount >= MAX_FRIENDS) throw httpError(409, '好友数量已达上限。');
      const outgoingCount = db.friendRequests.filter((r) => r.from === fromId).length;
      if (outgoingCount >= 20) throw httpError(429, '未处理的好友请求太多了，先等对方回应。');
      db.friendRequests.push({
        id: crypto.randomBytes(6).toString('hex'),
        from: fromId,
        to: targetId,
        note: cleanText(rawNote, 40),
        ts: Date.now(),
      });
      commit();
      return { ok: true, autoAccepted: false, user: profileOf(targetId) };
    },

    respondFriendRequest(userId, requestId, accept) {
      const request = db.friendRequests.find((r) => r.id === requestId && r.to === userId);
      if (!request) throw httpError(404, '这条好友请求已经失效了。');
      db.friendRequests = db.friendRequests.filter((r) => r.id !== requestId);
      if (accept) {
        const count = db.friendships.filter(([a, b]) => a === userId || b === userId).length;
        if (count >= MAX_FRIENDS) throw httpError(409, '好友数量已达上限。');
        addFriendship(request.from, userId);
      }
      commit();
      return { ok: true, accepted: Boolean(accept), user: profileOf(request.from) };
    },

    removeFriend(userId, otherId) {
      if (!areFriends(userId, otherId)) throw httpError(404, '你们还不是好友。');
      removeFriendship(userId, otherId);
      commit();
      return { ok: true };
    },

    createGroup(userId, { name: rawName, intro: rawIntro, avatar: rawAvatar } = {}) {
      const name = cleanText(rawName, 20);
      if (name.length < 1) throw httpError(400, '请填写群聊名称（1–20 字）。');
      const intro = cleanMultiline(rawIntro, 120);
      const avatar = normalizeGroupAvatar(rawAvatar, 'preset:castle');
      let code = '';
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const candidate = randomChars(CODE_ALPHABET, 6);
        if (!db.groups.some((g) => g.code === candidate)) { code = candidate; break; }
      }
      if (!code) code = crypto.randomBytes(3).toString('hex').toUpperCase();
      const group = {
        id: crypto.randomBytes(6).toString('hex'),
        code,
        name,
        intro,
        avatar,
        ownerId: userId,
        admins: [],
        members: [{ id: userId, joinedAt: Date.now(), muted: false }],
        joinOpen: true,
        createdAt: Date.now(),
      };
      db.groups.push(group);
      commit();
      return { ok: true, id: group.id, code: group.code };
    },

    updateGroup(userId, groupId, patch = {}) {
      const group = requireGroup(groupId);
      const role = requireManager(group, userId);
      let changed = false;
      if (patch.name !== undefined) {
        const name = cleanText(patch.name, 20);
        if (!name) throw httpError(400, '群聊名称不能为空（1–20 字）。');
        group.name = name;
        changed = true;
      }
      if (patch.intro !== undefined) {
        group.intro = cleanMultiline(patch.intro, 120);
        changed = true;
      }
      if (patch.avatar !== undefined) {
        group.avatar = normalizeGroupAvatar(patch.avatar, 'preset:castle');
        changed = true;
      }
      if (patch.joinOpen !== undefined) {
        if (role !== 'owner') throw httpError(403, '只有群主可以修改加入方式。');
        group.joinOpen = Boolean(patch.joinOpen);
        changed = true;
      }
      if (changed) commit();
      return { ok: true };
    },

    inviteToGroup(actorId, groupId, targetId) {
      const group = requireGroup(groupId);
      requireMember(group, actorId);
      if (!resolveUser(targetId)) throw httpError(404, '没有找到这位领主。');
      if (memberOf(group, targetId)) throw httpError(409, '对方已经在这个群聊里了。');
      if (!areFriends(actorId, targetId)) throw httpError(403, '只能邀请自己的好友加入群聊。');
      if (group.members.length >= MAX_GROUP_MEMBERS) throw httpError(409, '群聊人数已达上限。');
      if (db.groupInvites.some((i) => i.groupId === groupId && i.to === targetId)) {
        throw httpError(409, '已经邀请过对方了，等对方回应吧。');
      }
      db.groupInvites.push({
        id: crypto.randomBytes(6).toString('hex'),
        groupId,
        from: actorId,
        to: targetId,
        ts: Date.now(),
      });
      commit();
      return { ok: true };
    },

    respondGroupInvite(userId, inviteId, accept) {
      const invite = db.groupInvites.find((i) => i.id === inviteId && i.to === userId);
      if (!invite) throw httpError(404, '这条群聊邀请已经失效了。');
      db.groupInvites = db.groupInvites.filter((i) => i.id !== inviteId);
      const group = findGroup(invite.groupId);
      if (!group) throw httpError(404, '这个群聊已经被解散了。');
      if (accept) {
        if (memberOf(group, userId)) {
          commit();
          return { ok: true, accepted: true, already: true, id: group.id };
        }
        if (group.members.length >= MAX_GROUP_MEMBERS) throw httpError(409, '群聊人数已达上限。');
        group.members.push({ id: userId, joinedAt: Date.now(), muted: false });
      }
      commit();
      return { ok: true, accepted: Boolean(accept), id: group.id };
    },

    joinGroupByCode(userId, rawCode) {
      const code = normalizeGroupCode(rawCode);
      if (code.length !== 6) throw httpError(400, '请输入 6 位群号。');
      const group = db.groups.find((g) => g.code === code);
      if (!group) throw httpError(404, '没有找到这个群聊，请核对群号。');
      if (memberOf(group, userId)) throw httpError(409, '你已经在这个群聊里了。');
      if (group.joinOpen === false) throw httpError(403, '这个群聊已关闭凭群号加入，请联系群成员邀请你。');
      if (group.members.length >= MAX_GROUP_MEMBERS) throw httpError(409, '群聊人数已达上限。');
      group.members.push({ id: userId, joinedAt: Date.now(), muted: false });
      db.groupInvites = db.groupInvites.filter((i) => !(i.groupId === group.id && i.to === userId));
      commit();
      return { ok: true, id: group.id };
    },

    leaveGroup(userId, groupId) {
      const group = requireGroup(groupId);
      const member = requireMember(group, userId);
      if (group.ownerId === userId) throw httpError(400, '群主不能退出群聊，可以选择解散群聊。');
      group.members = group.members.filter((m) => m.id !== userId);
      if (Array.isArray(group.admins)) group.admins = group.admins.filter((id) => id !== userId);
      void member;
      commit();
      return { ok: true };
    },

    kickMember(actorId, groupId, targetId) {
      const group = requireGroup(groupId);
      const actorRole = requireManager(group, actorId);
      if (!targetId || targetId === actorId) throw httpError(400, '不能移出自己。');
      const target = memberOf(group, targetId);
      if (!target) throw httpError(404, '对方不在这个群聊里。');
      const targetRole = roleOf(group, targetId);
      if (targetRole === 'owner') throw httpError(403, '群主不能被移出群聊。');
      if (actorRole === 'admin' && targetRole === 'admin') throw httpError(403, '管理员不能移出其他管理员。');
      group.members = group.members.filter((m) => m.id !== targetId);
      if (Array.isArray(group.admins)) group.admins = group.admins.filter((id) => id !== targetId);
      commit();
      return { ok: true };
    },

    muteMember(actorId, groupId, targetId, muted) {
      const group = requireGroup(groupId);
      const actorRole = requireManager(group, actorId);
      if (targetId === actorId) throw httpError(400, '不能禁言自己。');
      const target = memberOf(group, targetId);
      if (!target) throw httpError(404, '对方不在这个群聊里。');
      const targetRole = roleOf(group, targetId);
      if (targetRole === 'owner') throw httpError(403, '群主不能被禁言。');
      if (actorRole === 'admin' && targetRole === 'admin') throw httpError(403, '管理员不能禁言其他管理员。');
      target.muted = Boolean(muted);
      commit();
      return { ok: true, muted: target.muted };
    },

    setAdmin(actorId, groupId, targetId, makeAdmin) {
      const group = requireGroup(groupId);
      if (group.ownerId !== actorId) throw httpError(403, '只有群主可以任命或撤销管理员。');
      if (targetId === actorId) throw httpError(400, '群主无需设为管理员。');
      const target = memberOf(group, targetId);
      if (!target) throw httpError(404, '对方不在这个群聊里。');
      if (!Array.isArray(group.admins)) group.admins = [];
      if (makeAdmin) {
        if (!group.admins.includes(targetId)) group.admins.push(targetId);
      } else {
        group.admins = group.admins.filter((id) => id !== targetId);
      }
      commit();
      return { ok: true, admin: Boolean(makeAdmin) };
    },

    dissolveGroup(actorId, groupId) {
      const group = requireGroup(groupId);
      if (group.ownerId !== actorId) throw httpError(403, '只有群主可以解散群聊。');
      const key = groupKey(groupId);
      db.groups = db.groups.filter((g) => g.id !== groupId);
      db.groupInvites = db.groupInvites.filter((i) => i.groupId !== groupId);
      delete db.conversations[key];
      for (const reads of Object.values(db.reads)) {
        if (reads && typeof reads === 'object') delete reads[key];
      }
      commit();
      return { ok: true };
    },

    sendDirect(userId, toId, rawText) {
      if (!resolveUser(toId)) throw httpError(404, '没有找到这位领主。');
      if (userId === toId) throw httpError(400, '不能给自己发私聊。');
      if (!areFriends(userId, toId)) throw httpError(403, '只能给好友发送私聊。');
      const text = cleanMultiline(rawText, MESSAGE_MAX);
      if (!text) throw httpError(400, '消息内容不能为空。');
      throttleSend(userId);
      const message = { id: crypto.randomBytes(8).toString('hex'), from: userId, text, ts: Date.now() };
      const key = directKey(userId, toId);
      pushMessage(key, message);
      commit();
      return { ok: true, message: enrich(message) };
    },

    sendGroup(userId, groupId, rawText) {
      const group = requireGroup(groupId);
      const member = requireMember(group, userId);
      if (member.muted) throw httpError(403, '你已被禁言，暂时无法在群里发言。');
      const text = cleanMultiline(rawText, MESSAGE_MAX);
      if (!text) throw httpError(400, '消息内容不能为空。');
      throttleSend(userId);
      const message = { id: crypto.randomBytes(8).toString('hex'), from: userId, text, ts: Date.now() };
      const key = groupKey(groupId);
      pushMessage(key, message);
      commit();
      return { ok: true, message: enrich(message) };
    },

    messages(userId, { withId = '', groupId = '' } = {}) {
      let key = '';
      let partner = null;
      let group = null;
      if (groupId) {
        group = requireGroup(String(groupId));
        requireMember(group, userId);
        key = groupKey(group.id);
      } else if (withId) {
        if (withId === userId) throw httpError(400, '无效的会话。');
        if (!resolveUser(withId)) throw httpError(404, '没有找到这位领主。');
        if (!areFriends(userId, withId)) throw httpError(403, '你们还不是好友，无法查看私聊。');
        key = directKey(userId, withId);
        partner = profileOf(withId);
      } else {
        throw httpError(400, '缺少会话对象。');
      }
      const convo = db.conversations[key];
      const list = (convo?.messages || []).map(enrich);
      const lastTs = convo?.messages?.length ? convo.messages[convo.messages.length - 1].ts : 0;
      const prevRead = db.reads[userId]?.[key] || 0;
      if (lastTs > prevRead) {
        if (!db.reads[userId]) db.reads[userId] = {};
        db.reads[userId][key] = Math.max(Date.now(), lastTs);
        save();
        try { onChange(); } catch { /* ignore */ }
      }
      return { ok: true, key, messages: list, partner, group: group ? { id: group.id, name: group.name, avatar: group.avatar || 'preset:castle' } : null };
    },
  };

  return api;
}
