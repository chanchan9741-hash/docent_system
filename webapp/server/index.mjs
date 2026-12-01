import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EXHIBITS, getExhibitById } from '../shared/exhibits.mjs';
import { runStrictRag } from '../shared/ragEngine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function encodeWsFrame(opcode, payloadBuffer) {
  const len = payloadBuffer.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuffer]);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

export function createMuseumServer() {
  const sessions = new Map();
  const spotStates = new Map();
  const spotTimers = new Map(); // exhibitId -> Interval ID
  const customChunks = [];
  const analytics = {
    totalVisits: 18,
    visitsByExhibit: {
      'baekje-incense': 7,
      'goryeo-celadon': 5,
      'pensive-bodhisattva': 4,
      'silla-gold-crown': 2,
    },
    dwellTotals: {
      'baekje-incense': 238,
      'goryeo-celadon': 155,
      'pensive-bodhisattva': 144,
      'silla-gold-crown': 58,
    },
    langCounts: { ko: 10, en: 5, ja: 2, zh: 1 },
    levelCounts: { child: 4, general: 10, expert: 4 },
    recentQuestions: [
      {
        id: 'seed-1',
        exhibitId: 'baekje-incense',
        exhibitTitle: '백제 금동대향로',
        question: '방금 말한 악기 부는 사람들은 누구야?',
        lang: 'ko',
        level: 'general',
        status: 'GROUNDED',
        ttftMs: 128,
        ts: Date.now() - 180000,
      },
      {
        id: 'seed-2',
        exhibitId: 'goryeo-celadon',
        exhibitTitle: '청자 상감운학문 매병',
        question: 'How is sanggam inlay different from painting?',
        lang: 'en',
        level: 'expert',
        status: 'GROUNDED',
        ttftMs: 145,
        ts: Date.now() - 95000,
      },
    ],
    knowledgeGaps: [],
    filteredPassBys: 12,
    otaVersion: 'v2.1.0-approved',
  };

  for (const ex of EXHIBITS) {
    spotStates.set(ex.id, {
      exhibitId: ex.id,
      nodeId: ex.nodeId,
      online: true,
      state: 'IDLE', // IDLE | PLAYING | COOLDOWN
      speakerLang: 'ko',
      segmentIdx: 0,
      elapsedSec: 0,
      totalDurationSec: ex.totalDurationSec,
      ambientDb: ex.ambientDb,
      agcGainDb: ex.ambientDb >= 54 ? 3 : 0,
      crowdMode: false,
      syncedAppCount: 0,
      otaVersion: analytics.otaVersion,
      updatedAt: Date.now(),
    });
  }

  const wsClients = new Map(); // socket -> { sessionId, activeExhibitId }

  function recalcSyncedCounts() {
    for (const [exId, spot] of spotStates.entries()) {
      let count = 0;
      for (const meta of wsClients.values()) {
        if (meta.activeExhibitId === exId) count += 1;
      }
      spot.syncedAppCount = count;
    }
  }

  function sendWs(socket, payload) {
    if (!socket.destroyed && socket.writable) {
      socket.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(payload), 'utf-8')));
    }
  }

  function broadcastAll(payload) {
    const frame = encodeWsFrame(0x1, Buffer.from(JSON.stringify(payload), 'utf-8'));
    for (const [socket] of wsClients.entries()) {
      if (!socket.destroyed && socket.writable) {
        socket.write(frame);
      }
    }
  }

  function broadcastToSession(sessionId, payload) {
    const frame = encodeWsFrame(0x1, Buffer.from(JSON.stringify(payload), 'utf-8'));
    for (const [socket, meta] of wsClients.entries()) {
      if (!socket.destroyed && socket.writable && meta.sessionId === sessionId) {
        socket.write(frame);
      }
    }
  }

  function stopSpotTimer(exhibitId) {
    const existing = spotTimers.get(exhibitId);
    if (existing) {
      clearInterval(existing);
      spotTimers.delete(exhibitId);
    }
  }

  function startSpotPlayback(exhibitId, initialSegIdx = 0) {
    const exhibit = getExhibitById(exhibitId);
    if (!exhibit) return;
    stopSpotTimer(exhibitId);

    const spot = spotStates.get(exhibitId);
    const seg = exhibit.segments[initialSegIdx] || exhibit.segments[0];
    spot.state = 'PLAYING';
    spot.segmentIdx = seg.idx;
    spot.elapsedSec = seg.startSec;
    spot.updatedAt = Date.now();

    broadcastAll({
      type: 'PLAYBACK_SYNC',
      exhibitId,
      spot,
      segmentIdx: spot.segmentIdx,
      elapsedSec: spot.elapsedSec,
    });

    const timer = setInterval(() => {
      const currentSpot = spotStates.get(exhibitId);
      if (!currentSpot || currentSpot.state !== 'PLAYING') {
        stopSpotTimer(exhibitId);
        return;
      }
      const nextElapsed = currentSpot.elapsedSec + 1;
      if (nextElapsed >= exhibit.totalDurationSec) {
        currentSpot.state = 'COOLDOWN';
        currentSpot.elapsedSec = 0;
        currentSpot.segmentIdx = 0;
        currentSpot.updatedAt = Date.now();
        stopSpotTimer(exhibitId);
        broadcastAll({
          type: 'PLAYBACK_SYNC',
          exhibitId,
          spot: currentSpot,
          segmentIdx: 0,
          elapsedSec: 0,
        });
        return;
      }

      const activeSeg =
        exhibit.segments.find((s) => nextElapsed >= s.startSec && nextElapsed < s.endSec) ||
        exhibit.segments[exhibit.segments.length - 1];

      currentSpot.elapsedSec = nextElapsed;
      currentSpot.segmentIdx = activeSeg.idx;
      currentSpot.updatedAt = Date.now();

      broadcastAll({
        type: 'PLAYBACK_SYNC',
        exhibitId,
        spot: currentSpot,
        segmentIdx: currentSpot.segmentIdx,
        elapsedSec: currentSpot.elapsedSec,
      });
    }, 1000);

    spotTimers.set(exhibitId, timer);
  }

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = urlObj.pathname;

    try {
      // 0. GET /api/v1/health (AWS ALB / App Runner / ECS health check)
      if (req.method === 'GET' && pathname === '/api/v1/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'spot-ai-docent',
          otaVersion: analytics.otaVersion,
          uptimeSec: Math.floor(process.uptime()),
        });
      }

      // 1. GET /api/v1/exhibits
      if (req.method === 'GET' && pathname === '/api/v1/exhibits') {
        recalcSyncedCounts();
        const enriched = EXHIBITS.map((ex) => ({
          ...ex,
          spot: spotStates.get(ex.id),
        }));
        return sendJson(res, 200, { exhibits: enriched, otaVersion: analytics.otaVersion });
      }

      // 2. POST /api/v1/session/pair
      if (req.method === 'POST' && pathname === '/api/v1/session/pair') {
        const body = await readJsonBody(req);
        const {
          sessionId = `sess-${Date.now().toString(36)}`,
          passId = 'PASS-2026-0412',
          lang = 'ko',
          level = 'general',
          activeExhibitId,
        } = body;

        const existing = sessions.get(sessionId);
        const session = {
          sessionId,
          passId: String(passId).trim() || 'PASS-2026-0412',
          lang,
          level,
          currentExhibitId: activeExhibitId || existing?.currentExhibitId || 'baekje-incense',
          history: existing?.history || [],
          lastCheckinAt: Date.now(),
        };
        sessions.set(sessionId, session);
        for (const meta of wsClients.values()) {
          if (meta.sessionId === sessionId) {
            meta.activeExhibitId = session.currentExhibitId;
          }
        }
        recalcSyncedCounts();
        return sendJson(res, 200, { ok: true, session });
      }

      // 3. POST /api/v1/spot/event
      if (req.method === 'POST' && pathname === '/api/v1/spot/event') {
        const body = await readJsonBody(req);
        const {
          exhibitId,
          eventType = 'ENTER_DWELL', // ENTER_DWELL | SET_SEGMENT | MOVE_NEARBY | PASS_BY | LEAVE | CROWD_TOGGLE
          sessionId,
          passId,
          segmentIdx = 0,
          dwellMs = 1550,
        } = body;

        const exhibit = getExhibitById(exhibitId);
        if (!exhibit) {
          return sendJson(res, 404, { error: 'Exhibit not found' });
        }

        const spot = spotStates.get(exhibitId);
        const now = Date.now();

        if (eventType === 'PASS_BY') {
          analytics.filteredPassBys += 1;
          return sendJson(res, 200, {
            accepted: false,
            reason: 'FILTERED_PASS_BY',
            message: `단순 통행 감지(${dwellMs}ms < 1,500ms Dwell Time) — 스피커 오작동 차단됨`,
            spot,
          });
        }

        if (eventType === 'CROWD_TOGGLE') {
          spot.crowdMode = !spot.crowdMode;
          spot.ambientDb = spot.crowdMode ? 68 : exhibit.ambientDb;
          spot.agcGainDb = spot.crowdMode ? 6 : exhibit.ambientDb >= 54 ? 3 : 0;
          spot.updatedAt = now;
          broadcastAll({ type: 'FLEET_UPDATE', spot });
          return sendJson(res, 200, { accepted: true, spot });
        }

        if (eventType === 'LEAVE') {
          stopSpotTimer(exhibitId);
          spot.state = 'IDLE';
          spot.segmentIdx = 0;
          spot.elapsedSec = 0;
          spot.updatedAt = now;
          broadcastAll({ type: 'PLAYBACK_SYNC', exhibitId, spot, segmentIdx: 0, elapsedSec: 0 });
          return sendJson(res, 200, { accepted: true, spot });
        }

        if (eventType === 'MOVE_NEARBY') {
          // Used to test Auto-Sync Lock banner without hijacking screen while reading/chatting
          if (sessionId) {
            broadcastToSession(sessionId, {
              type: 'NEARBY_EXHIBIT',
              exhibitId,
              title: exhibit.title,
            });
          } else {
            broadcastAll({
              type: 'NEARBY_EXHIBIT',
              exhibitId,
              title: exhibit.title,
            });
          }
          return sendJson(res, 200, { accepted: true, nearbyExhibitId: exhibitId });
        }

        if (eventType === 'SET_SEGMENT') {
          const safeIdx = Math.max(0, Math.min(exhibit.segments.length - 1, Number(segmentIdx) || 0));
          startSpotPlayback(exhibitId, safeIdx);
          return sendJson(res, 200, {
            accepted: true,
            exhibitId,
            segmentIdx: safeIdx,
            spot: spotStates.get(exhibitId),
          });
        }

        // ENTER_DWELL -> speaker plays public Korean narration autonomously & broadcasts segments 1:N
        let matchedSession = null;
        if (sessionId && sessions.has(sessionId)) {
          matchedSession = sessions.get(sessionId);
        } else if (passId) {
          for (const s of sessions.values()) {
            if (s.passId === passId) {
              matchedSession = s;
              break;
            }
          }
        }

        analytics.totalVisits += 1;
        analytics.visitsByExhibit[exhibitId] = (analytics.visitsByExhibit[exhibitId] || 0) + 1;
        analytics.dwellTotals[exhibitId] =
          (analytics.dwellTotals[exhibitId] || 0) + Math.round(dwellMs / 1000) + 28;
        const sLang = matchedSession?.lang || 'ko';
        const sLevel = matchedSession?.level || 'general';
        analytics.langCounts[sLang] = (analytics.langCounts[sLang] || 0) + 1;
        analytics.levelCounts[sLevel] = (analytics.levelCounts[sLevel] || 0) + 1;

        if (matchedSession) {
          matchedSession.currentExhibitId = exhibitId;
          matchedSession.lastCheckinAt = now;
          for (const meta of wsClients.values()) {
            if (meta.sessionId === matchedSession.sessionId) {
              meta.activeExhibitId = exhibitId;
            }
          }
          recalcSyncedCounts();
          broadcastToSession(matchedSession.sessionId, {
            type: 'EXHIBIT_SYNC',
            exhibitId,
            spot,
          });
        }

        startSpotPlayback(exhibitId, Number(segmentIdx) || 0);

        return sendJson(res, 200, {
          accepted: true,
          exhibitId,
          spot: spotStates.get(exhibitId),
        });
      }

      // 4. POST /api/v1/qa/ask (SSE streaming + lastSegmentIdx context)
      if (req.method === 'POST' && pathname === '/api/v1/qa/ask') {
        const startMs = Date.now();
        const body = await readJsonBody(req);
        const {
          exhibitId = 'baekje-incense',
          question = '',
          lang = 'ko',
          level = 'general',
          lastSegmentIdx = null,
          sessionId = 'guest-anon',
        } = body;

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });

        const result = await runStrictRag({
          exhibitId,
          question,
          lang,
          level,
          lastSegmentIdx,
          customChunks,
        });

        const ttftMs = Math.max(45, Date.now() - startMs + 38);
        const exhibit = getExhibitById(exhibitId);

        analytics.recentQuestions.unshift({
          id: `qa-${Date.now().toString(36)}`,
          exhibitId,
          exhibitTitle: exhibit?.title.ko || exhibitId,
          question,
          lang,
          level,
          status: result.status,
          ttftMs,
          ts: Date.now(),
        });
        analytics.recentQuestions = analytics.recentQuestions.slice(0, 25);

        if (result.isKnowledgeGap) {
          analytics.knowledgeGaps.unshift({
            id: `gap-${Date.now().toString(36)}`,
            exhibitId,
            exhibitTitle: exhibit?.title.ko || exhibitId,
            question,
            lang,
            ts: Date.now(),
          });
          analytics.knowledgeGaps = analytics.knowledgeGaps.slice(0, 15);
        }

        res.write(
          `data: ${JSON.stringify({
            type: 'meta',
            status: result.status,
            factCorrected: result.factCorrected,
            contextUsed: Boolean(result.contextUsed),
            citations: result.citations,
            ttftMs,
            sessionId,
          })}\n\n`,
        );

        const words = result.answer.split(/(\s+)/);
        const chunkSize = 4;
        for (let i = 0; i < words.length; i += chunkSize) {
          const token = words.slice(i, i + chunkSize).join('');
          res.write(`data: ${JSON.stringify({ type: 'token', token })}\n\n`);
          await new Promise((r) => setTimeout(r, 12));
        }

        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
        return;
      }

      // 5. POST /api/v1/admin/curator-docs
      if (req.method === 'POST' && pathname === '/api/v1/admin/curator-docs') {
        const body = await readJsonBody(req);
        const {
          exhibitId,
          sourceTitle = '학예연구실 추가 검수 자료',
          section = '보강 해설',
          keywords = '',
          content = '',
          approver = '책임 학예연구사',
        } = body;

        if (!getExhibitById(exhibitId) || !String(content).trim()) {
          return sendJson(res, 400, { error: 'Valid exhibitId and content are required.' });
        }

        const parsedKeywords = String(keywords)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

        const newChunk = {
          id: `cms-${Date.now().toString(36)}`,
          exhibitId,
          sourceTitle: `${String(sourceTitle).trim()} (승인: ${String(approver).trim()})`,
          section: String(section).trim(),
          keywords: parsedKeywords.length ? parsedKeywords : String(content).split(/\s+/).slice(0, 6),
          content: String(content).trim(),
          approvedAt: Date.now(),
        };

        customChunks.push(newChunk);
        analytics.otaVersion = `v2.1.${customChunks.length}-approved`;
        for (const s of spotStates.values()) {
          s.otaVersion = analytics.otaVersion;
        }
        broadcastAll({ type: 'FLEET_UPDATE', otaVersion: analytics.otaVersion });

        return sendJson(res, 200, { ok: true, chunk: newChunk, otaVersion: analytics.otaVersion });
      }

      // 6. GET /api/v1/admin/analytics
      if (req.method === 'GET' && pathname === '/api/v1/admin/analytics') {
        recalcSyncedCounts();
        const exhibitMetrics = EXHIBITS.map((ex) => {
          const visits = analytics.visitsByExhibit[ex.id] || 0;
          const totalDwell = analytics.dwellTotals[ex.id] || 0;
          return {
            exhibitId: ex.id,
            title: ex.title.ko,
            hall: ex.hall,
            visits,
            avgDwellSec: visits > 0 ? Math.round(totalDwell / visits) : 0,
            spot: spotStates.get(ex.id),
          };
        });

        return sendJson(res, 200, {
          totalVisits: analytics.totalVisits,
          filteredPassBys: analytics.filteredPassBys,
          activeWebSockets: wsClients.size,
          activeSessions: sessions.size,
          otaVersion: analytics.otaVersion,
          exhibitMetrics,
          langCounts: analytics.langCounts,
          levelCounts: analytics.levelCounts,
          recentQuestions: analytics.recentQuestions,
          knowledgeGaps: analytics.knowledgeGaps,
          customChunksCount: customChunks.length,
        });
      }

      // 7. Static file serving for pre-built dist/
      if (req.method === 'GET' && fs.existsSync(DIST_DIR)) {
        const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        let target = path.resolve(DIST_DIR, relPath);
        if (!target.startsWith(DIST_DIR)) {
          return sendJson(res, 403, { error: 'Forbidden' });
        }
        if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
          target = path.join(DIST_DIR, 'index.html');
        }
        if (fs.existsSync(target)) {
          const ext = path.extname(target).toLowerCase();
          const mime = MIME_TYPES[ext] || 'application/octet-stream';
          const content = fs.readFileSync(target);
          res.writeHead(200, { 'Content-Type': mime, 'Content-Length': content.length });
          res.end(content);
          return;
        }
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { error: err?.message || 'Internal error' });
    }
  });

  // RFC 6455 WebSocket upgrade handler
  server.on('upgrade', (req, socket) => {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const upgradeHdr = String(req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];

    if (upgradeHdr !== 'websocket' || !key || urlObj.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_MAGIC)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        '',
      ].join('\r\n'),
    );

    const sessionId = urlObj.searchParams.get('sessionId') || 'guest-anon';
    const currentEx = sessions.get(sessionId)?.currentExhibitId || 'baekje-incense';
    wsClients.set(socket, { sessionId, activeExhibitId: currentEx });
    recalcSyncedCounts();

    sendWs(socket, {
      type: 'CONNECTED',
      sessionId,
      spotStates: Array.from(spotStates.values()),
    });

    let rxBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      while (rxBuf.length >= 2) {
        const b0 = rxBuf[0];
        const b1 = rxBuf[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;

        if (len === 126) {
          if (rxBuf.length < 4) return;
          len = rxBuf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (rxBuf.length < 10) return;
          len = Number(rxBuf.readBigUInt64BE(2));
          offset = 10;
        }

        const totalLen = offset + (masked ? 4 : 0) + len;
        if (rxBuf.length < totalLen) return;

        let payload = rxBuf.subarray(offset + (masked ? 4 : 0), totalLen);
        if (masked) {
          const mask = rxBuf.subarray(offset, offset + 4);
          const unmasked = Buffer.alloc(len);
          for (let i = 0; i < len; i++) {
            unmasked[i] = payload[i] ^ mask[i % 4];
          }
          payload = unmasked;
        }

        rxBuf = rxBuf.subarray(totalLen);

        if (opcode === 0x8) {
          if (socket.writable) socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          if (socket.writable) socket.write(encodeWsFrame(0xa, payload));
        }
      }
    });

    socket.on('close', () => {
      wsClients.delete(socket);
      recalcSyncedCounts();
    });
    socket.on('error', () => {
      wsClients.delete(socket);
      recalcSyncedCounts();
    });
  });

  const closeAllSockets = () => {
    for (const timer of spotTimers.values()) {
      clearInterval(timer);
    }
    spotTimers.clear();
    for (const [socket] of wsClients.entries()) {
      socket.destroy();
    }
    wsClients.clear();
  };

  return { server, closeAllSockets };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT || 8787);
  const { server } = createMuseumServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`[Spot-AI Docent] Museum server listening on http://localhost:${port}`);
  });
}
