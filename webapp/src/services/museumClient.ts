import { EXHIBITS, getExhibitById } from '../../shared/exhibits.mjs';
import { runStrictRag } from '../../shared/ragEngine.mjs';
import type { AnalyticsData, Exhibit, Lang, Level, SpotState } from '../types';

export type ConnectionMode = 'server' | 'standalone';

interface StandaloneState {
  spotStates: Map<string, SpotState>;
  timers: Map<string, number>;
  customChunks: Array<{
    id: string;
    exhibitId: string;
    sourceTitle: string;
    section: string;
    keywords: string[];
    content: string;
  }>;
  totalVisits: number;
  filteredPassBys: number;
  visitsByExhibit: Record<string, number>;
  dwellTotals: Record<string, number>;
  langCounts: Record<string, number>;
  levelCounts: Record<string, number>;
  recentQuestions: AnalyticsData['recentQuestions'];
  knowledgeGaps: AnalyticsData['knowledgeGaps'];
  otaVersion: string;
}

type SyncListener = (event: {
  type: string;
  exhibitId?: string;
  spot?: SpotState;
  segmentIdx?: number;
  elapsedSec?: number;
  title?: Record<Lang, string>;
}) => void;

const standalone: StandaloneState = {
  spotStates: new Map(),
  timers: new Map(),
  customChunks: [],
  totalVisits: 18,
  filteredPassBys: 12,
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
      ttftMs: 95,
      ts: Date.now() - 180000,
    },
  ],
  knowledgeGaps: [],
  otaVersion: 'v2.1.0-local',
};

for (const ex of EXHIBITS) {
  standalone.spotStates.set(ex.id, {
    exhibitId: ex.id,
    nodeId: ex.nodeId,
    online: true,
    state: 'IDLE',
    speakerLang: 'ko',
    segmentIdx: 0,
    elapsedSec: 0,
    totalDurationSec: ex.totalDurationSec,
    ambientDb: ex.ambientDb,
    agcGainDb: ex.ambientDb >= 54 ? 3 : 0,
    crowdMode: false,
    syncedAppCount: 1,
    otaVersion: standalone.otaVersion,
    updatedAt: Date.now(),
  });
}

let detectedMode: ConnectionMode | null = null;
const standaloneListeners = new Set<SyncListener>();

function emitStandalone(ev: Parameters<SyncListener>[0]) {
  for (const fn of standaloneListeners) fn(ev);
}

function stopStandaloneTimer(exhibitId: string) {
  const t = standalone.timers.get(exhibitId);
  if (t !== undefined) {
    window.clearInterval(t);
    standalone.timers.delete(exhibitId);
  }
}

function startStandalonePlayback(exhibitId: string, initialSegIdx = 0) {
  const ex = getExhibitById(exhibitId);
  if (!ex) return;
  stopStandaloneTimer(exhibitId);

  const spot = standalone.spotStates.get(exhibitId)!;
  const seg = ex.segments[initialSegIdx] || ex.segments[0];
  spot.state = 'PLAYING';
  spot.segmentIdx = seg.idx;
  spot.elapsedSec = seg.startSec;
  spot.updatedAt = Date.now();

  emitStandalone({
    type: 'PLAYBACK_SYNC',
    exhibitId,
    spot: { ...spot },
    segmentIdx: spot.segmentIdx,
    elapsedSec: spot.elapsedSec,
  });

  const timer = window.setInterval(() => {
    const s = standalone.spotStates.get(exhibitId);
    if (!s || s.state !== 'PLAYING') {
      stopStandaloneTimer(exhibitId);
      return;
    }
    const nextElapsed = s.elapsedSec + 1;
    if (nextElapsed >= ex.totalDurationSec) {
      s.state = 'COOLDOWN';
      s.elapsedSec = 0;
      s.segmentIdx = 0;
      s.updatedAt = Date.now();
      stopStandaloneTimer(exhibitId);
      emitStandalone({ type: 'PLAYBACK_SYNC', exhibitId, spot: { ...s }, segmentIdx: 0, elapsedSec: 0 });
      return;
    }
    const activeSeg =
      ex.segments.find((item) => nextElapsed >= item.startSec && nextElapsed < item.endSec) ||
      ex.segments[ex.segments.length - 1];
    s.elapsedSec = nextElapsed;
    s.segmentIdx = activeSeg.idx;
    s.updatedAt = Date.now();
    emitStandalone({
      type: 'PLAYBACK_SYNC',
      exhibitId,
      spot: { ...s },
      segmentIdx: s.segmentIdx,
      elapsedSec: s.elapsedSec,
    });
  }, 1000);

  standalone.timers.set(exhibitId, timer);
}

export async function detectBackendMode(): Promise<ConnectionMode> {
  if (detectedMode) return detectedMode;
  try {
    const res = await fetch('/api/v1/exhibits', { method: 'GET' });
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        detectedMode = 'server';
        return 'server';
      }
    }
  } catch {
    // offline standalone simulation fallback
  }
  detectedMode = 'standalone';
  return 'standalone';
}

export function subscribeStandaloneSync(fn: SyncListener): () => void {
  standaloneListeners.add(fn);
  return () => standaloneListeners.delete(fn);
}

export async function fetchExhibits(): Promise<{ mode: ConnectionMode; exhibits: Exhibit[] }> {
  const mode = await detectBackendMode();
  if (mode === 'server') {
    const res = await fetch('/api/v1/exhibits');
    const data = await res.json();
    return { mode, exhibits: data.exhibits || [] };
  }
  return {
    mode,
    exhibits: EXHIBITS.map((ex) => ({
      ...ex,
      spot: { ...(standalone.spotStates.get(ex.id)!) },
    })) as Exhibit[],
  };
}

export async function pairSession(payload: {
  sessionId: string;
  passId: string;
  lang: Lang;
  level: Level;
  activeExhibitId?: string;
}): Promise<void> {
  const mode = await detectBackendMode();
  if (mode === 'server') {
    await fetch('/api/v1/session/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }
}

export async function sendSpotEvent(payload: {
  exhibitId: string;
  eventType: 'ENTER_DWELL' | 'SET_SEGMENT' | 'MOVE_NEARBY' | 'PASS_BY' | 'LEAVE' | 'CROWD_TOGGLE';
  sessionId: string;
  passId: string;
  segmentIdx?: number;
  dwellMs?: number;
  lang?: Lang;
  level?: Level;
}) {
  const mode = await detectBackendMode();
  if (mode === 'server') {
    const res = await fetch('/api/v1/spot/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json();
  }

  const ex = getExhibitById(payload.exhibitId);
  if (!ex) return { accepted: false };
  const spot = standalone.spotStates.get(payload.exhibitId)!;

  if (payload.eventType === 'PASS_BY') {
    standalone.filteredPassBys += 1;
    return {
      accepted: false,
      reason: 'FILTERED_PASS_BY',
      message: `단순 통행 감지(${payload.dwellMs ?? 700}ms < 1,500ms Dwell Time) — 스피커 오작동 차단됨`,
      spot,
    };
  }
  if (payload.eventType === 'CROWD_TOGGLE') {
    spot.crowdMode = !spot.crowdMode;
    spot.ambientDb = spot.crowdMode ? 68 : ex.ambientDb;
    spot.agcGainDb = spot.crowdMode ? 6 : ex.ambientDb >= 54 ? 3 : 0;
    emitStandalone({ type: 'FLEET_UPDATE', spot: { ...spot } });
    return { accepted: true, spot: { ...spot } };
  }
  if (payload.eventType === 'LEAVE') {
    stopStandaloneTimer(payload.exhibitId);
    spot.state = 'IDLE';
    spot.segmentIdx = 0;
    spot.elapsedSec = 0;
    emitStandalone({ type: 'PLAYBACK_SYNC', exhibitId: payload.exhibitId, spot: { ...spot }, segmentIdx: 0, elapsedSec: 0 });
    return { accepted: true, spot: { ...spot } };
  }
  if (payload.eventType === 'MOVE_NEARBY') {
    emitStandalone({ type: 'NEARBY_EXHIBIT', exhibitId: payload.exhibitId, title: ex.title });
    return { accepted: true };
  }
  if (payload.eventType === 'SET_SEGMENT') {
    const idx = Math.max(0, Math.min(ex.segments.length - 1, payload.segmentIdx ?? 0));
    startStandalonePlayback(payload.exhibitId, idx);
    return { accepted: true, segmentIdx: idx, spot: { ...standalone.spotStates.get(payload.exhibitId)! } };
  }

  // ENTER_DWELL
  standalone.totalVisits += 1;
  standalone.visitsByExhibit[payload.exhibitId] = (standalone.visitsByExhibit[payload.exhibitId] || 0) + 1;
  standalone.dwellTotals[payload.exhibitId] = (standalone.dwellTotals[payload.exhibitId] || 0) + 30;
  const l = payload.lang || 'ko';
  const lv = payload.level || 'general';
  standalone.langCounts[l] = (standalone.langCounts[l] || 0) + 1;
  standalone.levelCounts[lv] = (standalone.levelCounts[lv] || 0) + 1;

  emitStandalone({ type: 'EXHIBIT_SYNC', exhibitId: payload.exhibitId, spot: { ...spot } });
  startStandalonePlayback(payload.exhibitId, payload.segmentIdx ?? 0);
  return { accepted: true, spot: { ...standalone.spotStates.get(payload.exhibitId)! } };
}

export async function askDocentStream(
  payload: {
    exhibitId: string;
    question: string;
    lang: Lang;
    level: Level;
    lastSegmentIdx: number | null;
    sessionId: string;
  },
  callbacks: {
    onMeta: (meta: {
      status: 'GROUNDED' | 'FACT_CORRECTED' | 'OUT_OF_SCOPE' | 'GUARDED_INJECTION' | 'NOT_FOUND';
      factCorrected?: boolean;
      contextUsed?: boolean;
      citations?: Array<{ sourceTitle: string; section: string }>;
      ttftMs?: number;
    }) => void;
    onToken: (token: string) => void;
    onDone: () => void;
  },
) {
  const mode = await detectBackendMode();
  if (mode === 'server') {
    const res = await fetch('/api/v1/qa/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const reader = res.body?.getReader();
    if (!reader) throw new Error('No stream');
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const part of parts) {
        if (!part.startsWith('data: ')) continue;
        const ev = JSON.parse(part.slice(6));
        if (ev.type === 'meta') callbacks.onMeta(ev);
        if (ev.type === 'token') callbacks.onToken(ev.token);
        if (ev.type === 'done') callbacks.onDone();
      }
    }
    return;
  }

  // Standalone browser RAG execution (offline fallback)
  const start = performance.now();
  const result = await runStrictRag({
    exhibitId: payload.exhibitId,
    question: payload.question,
    lang: payload.lang,
    level: payload.level,
    lastSegmentIdx: payload.lastSegmentIdx,
    customChunks: standalone.customChunks,
  });
  const ttftMs = Math.max(35, Math.round(performance.now() - start + 25));
  const ex = getExhibitById(payload.exhibitId);

  standalone.recentQuestions.unshift({
    id: `qa-${Date.now().toString(36)}`,
    exhibitId: payload.exhibitId,
    exhibitTitle: ex?.title.ko || payload.exhibitId,
    question: payload.question,
    lang: payload.lang,
    level: payload.level,
    status: result.status,
    ttftMs,
    ts: Date.now(),
  });
  standalone.recentQuestions = standalone.recentQuestions.slice(0, 25);
  if (result.isKnowledgeGap) {
    standalone.knowledgeGaps.unshift({
      id: `gap-${Date.now().toString(36)}`,
      exhibitId: payload.exhibitId,
      exhibitTitle: ex?.title.ko || payload.exhibitId,
      question: payload.question,
      lang: payload.lang,
      ts: Date.now(),
    });
  }

  callbacks.onMeta({
    status: result.status as 'GROUNDED' | 'FACT_CORRECTED' | 'OUT_OF_SCOPE' | 'GUARDED_INJECTION' | 'NOT_FOUND',
    factCorrected: result.factCorrected,
    contextUsed: Boolean(result.contextUsed),
    citations: result.citations,
    ttftMs,
  });

  const words = result.answer.split(/(\s+)/);
  for (let i = 0; i < words.length; i += 4) {
    callbacks.onToken(words.slice(i, i + 4).join(''));
    await new Promise((r) => setTimeout(r, 12));
  }
  callbacks.onDone();
}

export async function publishCuratorDoc(payload: {
  exhibitId: string;
  sourceTitle: string;
  section: string;
  keywords: string;
  content: string;
}) {
  const mode = await detectBackendMode();
  if (mode === 'server') {
    const res = await fetch('/api/v1/admin/curator-docs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json();
  }

  const parsedKw = payload.keywords
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  standalone.customChunks.push({
    id: `cms-${Date.now().toString(36)}`,
    exhibitId: payload.exhibitId,
    sourceTitle: `${payload.sourceTitle} (승인: 책임 학예연구사)`,
    section: payload.section,
    keywords: parsedKw.length ? parsedKw : payload.content.split(/\s+/).slice(0, 5),
    content: payload.content,
  });
  standalone.otaVersion = `v2.1.${standalone.customChunks.length}-local`;
  return { ok: true, otaVersion: standalone.otaVersion };
}

export async function fetchAnalytics(): Promise<AnalyticsData> {
  const mode = await detectBackendMode();
  if (mode === 'server') {
    const res = await fetch('/api/v1/admin/analytics');
    return await res.json();
  }

  return {
    totalVisits: standalone.totalVisits,
    filteredPassBys: standalone.filteredPassBys,
    activeWebSockets: 1,
    activeSessions: 1,
    otaVersion: standalone.otaVersion,
    exhibitMetrics: EXHIBITS.map((ex) => {
      const visits = standalone.visitsByExhibit[ex.id] || 0;
      const tot = standalone.dwellTotals[ex.id] || 0;
      return {
        exhibitId: ex.id,
        title: ex.title.ko,
        hall: ex.hall,
        visits,
        avgDwellSec: visits > 0 ? Math.round(tot / visits) : 0,
        spot: { ...(standalone.spotStates.get(ex.id)!) },
      };
    }),
    langCounts: standalone.langCounts,
    levelCounts: standalone.levelCounts,
    recentQuestions: standalone.recentQuestions,
    knowledgeGaps: standalone.knowledgeGaps,
    customChunksCount: standalone.customChunks.length,
  };
}
