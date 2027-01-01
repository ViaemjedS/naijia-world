import { Router } from 'express';
import { requireAuth } from '../services/authService.js';
import {
  createRoom, dismissRoomInvite, ensureRoomExists, getRoomState, handleRoomAction, inviteFriendsToRoom,
  listRoomInvites, publicState, subscribeRoom,
} from '../services/roomService.js';

export const roomsRouter = Router();

roomsRouter.use(requireAuth);

roomsRouter.post('/', async (req, res) => {
  const result = await createRoom(req.body || {});
  res.status(result.status).json(result.payload);
});

// 好友邀请（先于 /:id/:action 注册，避免被当成分发动作）
roomsRouter.get('/invites', async (req, res) => {
  res.json({ invites: await listRoomInvites(req.user!.id) });
});

roomsRouter.post('/invites/:id/dismiss', async (req, res) => {
  res.json(await dismissRoomInvite(req.user!.id, req.params.id));
});

roomsRouter.post('/:id/invite', async (req, res) => {
  res.json(await inviteFriendsToRoom(req.user!, req.params.id, req.body?.clientId, req.body?.friendIds));
});

roomsRouter.get('/:id/state', async (req, res) => {
  const clientId = String(req.query.clientId || '');
  res.json(await getRoomState(req.params.id, clientId));
});

roomsRouter.get('/:id/events', async (req, res) => {
  const room = await ensureRoomExists(req.params.id);
  const clientId = String(req.query.clientId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  subscribeRoom(room.id, clientId, res);
  res.write(`event: state\ndata: ${JSON.stringify(publicState(room, clientId))}\n\n`);
});

roomsRouter.post('/:id/:action', async (req, res) => {
  res.json(await handleRoomAction(req.params.id, req.params.action, undefined, req.body || {}));
});

roomsRouter.post('/:id/:action/:subId', async (req, res) => {
  res.json(await handleRoomAction(req.params.id, req.params.action, req.params.subId, req.body || {}));
});
