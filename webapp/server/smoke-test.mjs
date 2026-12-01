import assert from 'node:assert/strict';
import { createMuseumServer } from './index.mjs';

const TEST_PORT = 8799;
const BASE = `http://127.0.0.1:${TEST_PORT}`;

async function readSse(response) {
  const text = await response.text();
  const events = text
    .split('\n\n')
    .filter((block) => block.startsWith('data: '))
    .map((block) => JSON.parse(block.slice(6)));

  let meta = null;
  let answer = '';
  for (const ev of events) {
    if (ev.type === 'meta') meta = ev;
    if (ev.type === 'token') answer += ev.token;
  }
  return { meta, answer };
}

async function main() {
  const { server, closeAllSockets } = createMuseumServer();
  await new Promise((resolve) => server.listen(TEST_PORT, '127.0.0.1', resolve));
  console.log(`[smoke-test] Started server on ${BASE}`);

  try {
    // 0. AWS Health check endpoint
    const healthRes = await fetch(`${BASE}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    const healthData = await healthRes.json();
    assert.equal(healthData.ok, true);
    console.log('[PASS] 0. GET /api/v1/health (AWS ALB/App Runner readiness)');

    // 1. Exhibits list with 4 timeline segments each
    const exRes = await fetch(`${BASE}/api/v1/exhibits`);
    assert.equal(exRes.status, 200);
    const exData = await exRes.json();
    assert.equal(exData.exhibits.length, 4, 'Expected 4 museum exhibits');
    assert.equal(exData.exhibits[0].segments.length, 4, 'Expected 4 narration segments');
    console.log('[PASS] 1. GET /api/v1/exhibits (4 exhibits x 4 timeline segments)');

    // 2. Pair entrance pass (English + Expert)
    const sessionId = 'smoke-sess-01';
    const pairRes = await fetch(`${BASE}/api/v1/session/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, passId: 'PASS-TEST-99', lang: 'en', level: 'expert' }),
    });
    assert.equal(pairRes.status, 200);
    const pairData = await pairRes.json();
    assert.equal(pairData.session.lang, 'en');
    assert.equal(pairData.session.level, 'expert');
    console.log('[PASS] 2. POST /api/v1/session/pair (en / expert)');

    // 3. WebSocket 1:N PLAYBACK_SYNC, SET_SEGMENT, PASS_BY filter, MOVE_NEARBY
    const wsMessages = [];
    const ws = new globalThis.WebSocket(`ws://127.0.0.1:${TEST_PORT}/ws?sessionId=${sessionId}`);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (ev) => wsMessages.push(JSON.parse(String(ev.data))));

    const passByRes = await fetch(`${BASE}/api/v1/spot/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exhibitId: 'baekje-incense', eventType: 'PASS_BY', dwellMs: 700, sessionId }),
    });
    const passByData = await passByRes.json();
    assert.equal(passByData.accepted, false);
    assert.equal(passByData.reason, 'FILTERED_PASS_BY');

    await fetch(`${BASE}/api/v1/spot/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exhibitId: 'baekje-incense', eventType: 'ENTER_DWELL', dwellMs: 1600, sessionId }),
    });

    await fetch(`${BASE}/api/v1/spot/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exhibitId: 'baekje-incense', eventType: 'SET_SEGMENT', segmentIdx: 2 }),
    });

    await fetch(`${BASE}/api/v1/spot/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exhibitId: 'goryeo-celadon', eventType: 'MOVE_NEARBY', sessionId }),
    });

    await new Promise((r) => setTimeout(r, 100));
    const syncSeg = wsMessages.find((m) => m.type === 'PLAYBACK_SYNC' && m.segmentIdx === 2);
    const nearbyMsg = wsMessages.find((m) => m.type === 'NEARBY_EXHIBIT' && m.exhibitId === 'goryeo-celadon');
    assert.ok(syncSeg, 'Expected PLAYBACK_SYNC with segmentIdx=2 over WebSocket');
    assert.ok(nearbyMsg, 'Expected NEARBY_EXHIBIT for Auto-Sync Lock banner');
    ws.close();
    console.log('[PASS] 3. WebSocket 1:N PLAYBACK_SYNC (segmentIdx=2), PASS_BY filter & MOVE_NEARBY');

    // 4. Strict RAG with lastSegmentIdx deictic context, misconception correction, out-of-scope
    const qaCtx = await readSse(
      await fetch(`${BASE}/api/v1/qa/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exhibitId: 'baekje-incense',
          question: '방금 말한 악기 부는 사람들은 누구야?',
          lang: 'ko',
          level: 'general',
          lastSegmentIdx: 2,
          sessionId,
        }),
      }),
    );
    assert.equal(qaCtx.meta.status, 'GROUNDED');
    assert.equal(qaCtx.meta.contextUsed, true);
    assert.ok(qaCtx.answer.includes('악사') || qaCtx.answer.includes('오악사'), 'Expected Five Musicians answer from segment 2 context');

    const qa2 = await readSse(
      await fetch(`${BASE}/api/v1/qa/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exhibitId: 'baekje-incense',
          question: '이 향로는 신라 경주에서 2000년에 발견된 게 맞나요?',
          lang: 'ko',
          level: 'general',
          sessionId,
        }),
      }),
    );
    assert.equal(qa2.meta.status, 'FACT_CORRECTED');
    assert.equal(qa2.meta.factCorrected, true);
    assert.ok(qa2.answer.includes('1993년'));

    const qa3 = await readSse(
      await fetch(`${BASE}/api/v1/qa/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exhibitId: 'baekje-incense',
          question: '이 유물 경매 가격이 얼마인가요?',
          lang: 'ko',
          level: 'general',
          sessionId,
        }),
      }),
    );
    assert.equal(qa3.meta.status, 'OUT_OF_SCOPE');
    console.log('[PASS] 4. Strict RAG SSE (lastSegmentIdx Deictic Context + FACT_CORRECTED + OUT_OF_SCOPE)');

    // 5. Curator CMS doc injection & analytics
    const cmsRes = await fetch(`${BASE}/api/v1/admin/curator-docs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exhibitId: 'pensive-bodhisattva',
        sourceTitle: '2026 특별보존보고서',
        section: '비파괴 X선 분석',
        keywords: 'X선,내부,철심',
        content: '비파괴 X선 투과 촬영 결과 내부 코어 지지용 철심 흔적이 확인되었습니다.',
        approver: '박지영 학예연구사',
      }),
    });
    assert.equal(cmsRes.status, 200);

    const analyticsRes = await fetch(`${BASE}/api/v1/admin/analytics`);
    const analytics = await analyticsRes.json();
    assert.ok(analytics.knowledgeGaps.length >= 1, 'Expected Knowledge Gap recorded');
    assert.equal(analytics.customChunksCount, 1);
    console.log('[PASS] 5. Curator CMS instant RAG sync & Analytics dashboard API');

    // 6. Built dist/ static serving verification
    const htmlRes = await fetch(`${BASE}/`);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes('Spot-AI Docent'), 'Expected dist/index.html to be served');

    const manifestRes = await fetch(`${BASE}/manifest.json`);
    assert.equal(manifestRes.status, 200);
    console.log('[PASS] 6. Pre-built dist/ static & PWA manifest serving');
  } finally {
    closeAllSockets();
    await new Promise((resolve) => server.close(resolve));
    console.log('[smoke-test] All tests passed cleanly!');
  }
}

main().catch((err) => {
  console.error('[smoke-test] FAILED:', err);
  process.exit(1);
});
