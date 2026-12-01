import React, { useState } from 'react';
import {
  Activity,
  Footprints,
  Navigation,
  Radio,
  Square,
  Users,
  Volume2,
} from 'lucide-react';
import { sendSpotEvent } from '../services/museumClient';
import type { Exhibit, Lang, Level } from '../types';

interface Props {
  exhibits: Exhibit[];
  sessionId: string;
  passId: string;
  lang: Lang;
  level: Level;
  onRefresh: () => Promise<void>;
}

export const HallSimulator: React.FC<Props> = ({
  exhibits,
  sessionId,
  passId,
  lang,
  level,
  onRefresh,
}) => {
  const [logs, setLogs] = useState<string[]>([
    '[SIM] PoE Edge 스피커·BLE 비콘 시뮬레이터 준비 완료. 각 유물 스팟에서 이벤트를 눌러 1:N 시각자료·자막 동기화를 확인하세요.',
  ]);

  const pushLog = (msg: string) => {
    const t = new Date().toLocaleTimeString('ko-KR', { hour12: false });
    setLogs((prev) => [`[${t}] ${msg}`, ...prev].slice(0, 30));
  };

  const handleEvent = async (
    exhibit: Exhibit,
    eventType: 'ENTER_DWELL' | 'SET_SEGMENT' | 'MOVE_NEARBY' | 'PASS_BY' | 'LEAVE' | 'CROWD_TOGGLE',
    segmentIdx?: number,
    dwellMs = 1600,
  ) => {
    const data = await sendSpotEvent({
      exhibitId: exhibit.id,
      eventType,
      sessionId,
      passId,
      segmentIdx,
      dwellMs,
      lang,
      level,
    });

    if (eventType === 'PASS_BY') {
      pushLog(`${exhibit.nodeId} (${exhibit.title.ko}) | ${data.message}`);
    } else if (eventType === 'CROWD_TOGGLE') {
      pushLog(
        `${exhibit.nodeId} | 혼잡(AGC) ${data.spot?.crowdMode ? 'ON (68dB, +6dB)' : `OFF (${exhibit.ambientDb}dB)`}`,
      );
    } else if (eventType === 'LEAVE') {
      pushLog(`${exhibit.nodeId} | 관람객 이탈 → 스피커 정지 (IDLE)`);
    } else if (eventType === 'MOVE_NEARBY') {
      pushLog(
        `${exhibit.nodeId} | 인접 접근 감지 → Auto-Sync Lock 보호 배너(NEARBY_EXHIBIT) 푸시`,
      );
    } else if (eventType === 'SET_SEGMENT') {
      pushLog(
        `${exhibit.nodeId} | 스피커 구간 ${(segmentIdx ?? 0) + 1}/4 점프 → 1:N 시각·자막 즉시 동기화`,
      );
    } else {
      pushLog(
        `${exhibit.nodeId} (${exhibit.title.ko}) | 1.5초 체류 감지 → 공용 한국어 스피커 재생 & 1:N 앱 동기화 시작`,
      );
    }
    await onRefresh();
  };

  return (
    <div className="sim-layout">
      <div className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">
              <Radio size={18} color="var(--gold)" /> 전시장 PoE Edge 스피커 · mmWave 센서 시뮬레이터
            </h2>
            <p className="section-desc">
              스피커는 현장에서 공용 한국어 해설을 자율 재생하고, 현재 구간(<code>segmentIdx</code> 0~3)만
              WebSocket으로 1:N 브로드캐스트하여 모든 관람객 앱의 확대 시각자료와 자막을 동기화합니다.
            </p>
          </div>
        </div>

        <div className="sim-grid">
          {exhibits.map((ex) => {
            const s = ex.spot;
            const playing = s?.state === 'PLAYING';
            return (
              <div key={ex.id} className={`spot-card ${playing ? 'playing' : ''}`}>
                <div className="spot-card-top">
                  <div>
                    <div className="spot-node">{ex.nodeId} · BLE Minor {ex.beaconMinor}</div>
                    <h3 className="spot-title">{ex.title.ko}</h3>
                    <div className="spot-hall">{ex.hall}</div>
                  </div>
                  <span className={`state-pill ${playing ? 'playing' : 'idle'}`}>
                    {s?.state || 'IDLE'}
                  </span>
                </div>

                <div className="spot-telemetry">
                  <span>
                    구간: <strong>{(s?.segmentIdx ?? 0) + 1} / {ex.segments.length}</strong> (
                    {s?.elapsedSec ?? 0}s / {ex.totalDurationSec}s)
                  </span>
                  <span>
                    동기화 앱: <strong>{s?.syncedAppCount ?? 0}대</strong>
                  </span>
                  <span>
                    소음/AGC: <strong>{s?.ambientDb ?? ex.ambientDb}dB</strong> (+{s?.agcGainDb ?? 0}dB)
                  </span>
                </div>

                <div className="spot-actions">
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    onClick={() => void handleEvent(ex, 'ENTER_DWELL', 0, 1650)}
                  >
                    <Volume2 size={14} /> 1.5초 정지 (스피커 자동 재생)
                  </button>

                  <div className="seg-jump-row">
                    <span className="seg-jump-label">구간 점프:</span>
                    {ex.segments.map((seg) => (
                      <button
                        key={seg.idx}
                        type="button"
                        className={`seg-jump-btn ${(s?.segmentIdx ?? 0) === seg.idx && playing ? 'active' : ''}`}
                        onClick={() => void handleEvent(ex, 'SET_SEGMENT', seg.idx)}
                        title={seg.label.ko}
                      >
                        {seg.idx + 1}
                      </button>
                    ))}
                  </div>

                  <div className="spot-secondary-btns">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => void handleEvent(ex, 'MOVE_NEARBY')}
                    >
                      <Navigation size={13} /> 인접 이동 (Lock 테스트)
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => void handleEvent(ex, 'PASS_BY', 0, 700)}
                    >
                      <Footprints size={13} /> 0.7초 통행 (필터)
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => void handleEvent(ex, 'CROWD_TOGGLE')}
                    >
                      <Users size={13} /> 혼잡(AGC)
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => void handleEvent(ex, 'LEAVE')}
                    >
                      <Square size={13} /> 이탈
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <div className="section-title" style={{ marginBottom: 10 }}>
          <Activity size={16} color="var(--gold)" /> 실시간 Edge 센서 · 1:N 브로드캐스트 로그
        </div>
        <div className="sim-logs">
          {logs.map((line, i) => (
            <div key={i} className="sim-log-line">
              {line}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
