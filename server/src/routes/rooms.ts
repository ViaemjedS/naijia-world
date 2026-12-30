import { Router } from 'express';
import { requireAuth } from '../services/authService.js';
import {
  createRoom, ensureRoomExists, getRoomState, handleRoomAction, publicState, subscribeRoom,
} from '../services/roomService.js';

export const roomsRouter = Router();

roomsRouter.use(requireAuth);

roomsRouter.post('/', async (req, res) => {
  const result = await createRoom(req.body || {});
  res.status(result.status).json(result.payload);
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
