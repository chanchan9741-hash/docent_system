import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutDashboard, Radio, Smartphone, VolumeX, Wifi } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { HallSimulator } from './components/HallSimulator';
import { VisitorGuide } from './components/VisitorGuide';
import {
  fetchExhibits,
  pairSession,
  sendSpotEvent,
  subscribeStandaloneSync,
  type ConnectionMode,
} from './services/museumClient';
import type { Exhibit, Lang, Level, SpotState } from './types';

type TabMode = 'visitor' | 'simulator' | 'admin';

interface NearbyPrompt {
  exhibitId: string;
  title: Record<Lang, string>;
}

function getOrCreateSessionId(): string {
  const key = 'spot_ai_session_id';
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const created = `sess-${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem(key, created);
  return created;
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabMode>('visitor');
  const [exhibits, setExhibits] = useState<Exhibit[]>([]);
  const [mode, setMode] = useState<ConnectionMode>('standalone');
  const [activeExhibitId, setActiveExhibitId] = useState('baekje-incense');
  const [sessionId] = useState<string>(() => getOrCreateSessionId());
  const [passId] = useState('PASS-2026-0412');
  const [lang, setLang] = useState<Lang>('ko');
  const [level, setLevel] = useState<Level>('general');
  const [wsConnected, setWsConnected] = useState(false);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [largeText, setLargeText] = useState(false);
  const [autoSyncLock, setAutoSyncLock] = useState(false);
  const [nearbyExhibit, setNearbyExhibit] = useState<NearbyPrompt | null>(null);

  const autoSyncLockRef = useRef(autoSyncLock);
  const activeExhibitIdRef = useRef(activeExhibitId);
  const exhibitsRef = useRef(exhibits);

  useEffect(() => {
    autoSyncLockRef.current = autoSyncLock;
  }, [autoSyncLock]);

  useEffect(() => {
    activeExhibitIdRef.current = activeExhibitId;
  }, [activeExhibitId]);

  useEffect(() => {
    exhibitsRef.current = exhibits;
  }, [exhibits]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const loadExhibits = useCallback(async () => {
    const res = await fetchExhibits();
    setMode(res.mode);
    setExhibits(res.exhibits);
  }, []);

  useEffect(() => {
    void loadExhibits();
  }, [loadExhibits]);

  useEffect(() => {
    void pairSession({
      sessionId,
      passId,
      lang,
      level,
      activeExhibitId,
    });
  }, [sessionId, passId, lang, level, activeExhibitId]);

  const handleSyncEvent = useCallback(
    (ev: {
      type: string;
      exhibitId?: string;
      spot?: SpotState;
      segmentIdx?: number;
      elapsedSec?: number;
      title?: Record<Lang, string>;
    }) => {
      if (ev.spot) {
        setExhibits((prev) =>
          prev.map((ex) => (ex.id === ev.spot!.exhibitId ? { ...ex, spot: ev.spot! } : ex)),
        );
      }

      if (ev.type === 'EXHIBIT_SYNC' && ev.exhibitId) {
        if (autoSyncLockRef.current && ev.exhibitId !== activeExhibitIdRef.current) {
          const found = exhibitsRef.current.find((e) => e.id === ev.exhibitId);
          if (found) {
            setNearbyExhibit({ exhibitId: found.id, title: found.title });
          }
        } else {
          setActiveExhibitId(ev.exhibitId);
          setNearbyExhibit(null);
        }
      }

      if (ev.type === 'NEARBY_EXHIBIT' && ev.exhibitId && ev.exhibitId !== activeExhibitIdRef.current) {
        const found = exhibitsRef.current.find((e) => e.id === ev.exhibitId);
        const title = ev.title || found?.title;
        if (title) {
          setNearbyExhibit({ exhibitId: ev.exhibitId, title });
        }
      }
    },
    [],
  );

  // Connect WebSocket when backed by server, otherwise subscribe standalone timer bus
  useEffect(() => {
    if (mode !== 'server') {
      setWsConnected(false);
      return subscribeStandaloneSync(handleSyncEvent);
    }

    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(
        `${proto}//${window.location.host}/ws?sessionId=${encodeURIComponent(sessionId)}&passId=${encodeURIComponent(passId)}`,
      );
      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
      };
      ws.onmessage = (msg) => {
        try {
          const ev = JSON.parse(String(msg.data));
          handleSyncEvent(ev);
        } catch {
          // ignore malformed event
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          const delay = Math.min(5000, 500 * Math.pow(2, attempt));
          attempt += 1;
          retryTimer = window.setTimeout(connect, delay);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [mode, sessionId, passId, handleSyncEvent]);

  const activeExhibit = exhibits.find((e) => e.id === activeExhibitId) || exhibits[0];

  const handleJumpSegment = useCallback(
    async (exhibitId: string, segmentIdx: number) => {
      await sendSpotEvent({
        exhibitId,
        eventType: 'SET_SEGMENT',
        segmentIdx,
        sessionId,
        passId,
        lang,
        level,
      });
      await loadExhibits();
    },
    [sessionId, passId, lang, level, loadExhibits],
  );

  return (
    <div className="app-shell">
      <header className="top-nav">
        <div className="brand">
          <div className="brand-badge">SPOT</div>
          <div>
            <div className="brand-title">Spot-AI Docent</div>
            <div className="brand-sub">스피커 연동 무음 시각·자막 도슨트</div>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="화면 전환">
          <button
            type="button"
            className={`nav-tab ${tab === 'visitor' ? 'active' : ''}`}
            onClick={() => setTab('visitor')}
          >
            <Smartphone size={15} /> 관람객 가이드
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'simulator' ? 'active' : ''}`}
            onClick={() => setTab('simulator')}
          >
            <Radio size={15} /> 전시장 시뮬레이터
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'admin' ? 'active' : ''}`}
            onClick={() => setTab('admin')}
          >
            <LayoutDashboard size={15} /> 학예사 관제
          </button>
        </nav>

        <div className="nav-status">
          <span className="status-pill silent">
            <VolumeX size={13} /> 앱 무음
          </span>
          <span className={`status-pill ${wsConnected ? 'online' : 'standalone'}`}>
            <Wifi size={13} />
            {mode === 'server'
              ? wsConnected
                ? '실시간 서버 WS'
                : '서버 재연결 중'
              : '로컬 시뮬레이션 모드'}
          </span>
        </div>
      </header>

      <main className="main-content">
        {!activeExhibit ? (
          <div className="card">유물 데이터를 불러오는 중입니다...</div>
        ) : (
          <>
            {tab === 'visitor' && (
              <VisitorGuide
                exhibits={exhibits}
                activeExhibit={activeExhibit}
                onSelectExhibit={(id) => {
                  setActiveExhibitId(id);
                  setNearbyExhibit(null);
                }}
                lang={lang}
                level={level}
                onChangeLang={setLang}
                onChangeLevel={setLevel}
                sessionId={sessionId}
                autoSyncLock={autoSyncLock}
                onToggleAutoSyncLock={() => setAutoSyncLock((v) => !v)}
                nearbyExhibit={nearbyExhibit}
                onAcceptNearby={() => {
                  if (nearbyExhibit) {
                    setActiveExhibitId(nearbyExhibit.exhibitId);
                    setNearbyExhibit(null);
                  }
                }}
                onDismissNearby={() => setNearbyExhibit(null)}
                largeText={largeText}
                onToggleLargeText={() => setLargeText((v) => !v)}
                theme={theme}
                onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                onJumpSegment={(id, idx) => void handleJumpSegment(id, idx)}
              />
            )}

            {tab === 'simulator' && (
              <HallSimulator
                exhibits={exhibits}
                sessionId={sessionId}
                passId={passId}
                lang={lang}
                level={level}
                onRefresh={loadExhibits}
              />
            )}

            {tab === 'admin' && <AdminDashboard exhibits={exhibits} />}
          </>
        )}
      </main>
    </div>
  );
};
