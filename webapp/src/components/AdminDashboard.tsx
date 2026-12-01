import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, FilePlus2, RefreshCw, Server } from 'lucide-react';
import { fetchAnalytics, publishCuratorDoc } from '../services/museumClient';
import type { AnalyticsData, Exhibit } from '../types';

interface Props {
  exhibits: Exhibit[];
}

export const AdminDashboard: React.FC<Props> = ({ exhibits }) => {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [cmsExhibitId, setCmsExhibitId] = useState(exhibits[0]?.id || 'baekje-incense');
  const [cmsSource, setCmsSource] = useState('2026 학예연구실 보강 자료');
  const [cmsSection, setCmsSection] = useState('보존과학 추가 분석');
  const [cmsKeywords, setCmsKeywords] = useState('X선, 내부구조, 도금두께');
  const [cmsContent, setCmsContent] = useState('');
  const [cmsStatus, setCmsStatus] = useState<string | null>(null);

  const loadAnalytics = async () => {
    const json = await fetchAnalytics();
    setData(json);
  };

  useEffect(() => {
    void loadAnalytics();
    const t = window.setInterval(() => void loadAnalytics(), 4000);
    return () => window.clearInterval(t);
  }, []);

  const handlePublishDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmsContent.trim()) return;
    const res = await publishCuratorDoc({
      exhibitId: cmsExhibitId,
      sourceTitle: cmsSource,
      section: cmsSection,
      keywords: cmsKeywords,
      content: cmsContent,
    });
    if (res.ok) {
      setCmsStatus(`학예 검증 승인 & OTA 배포 완료 (${res.otaVersion}) — 즉시 RAG 질의에 반영됩니다.`);
      setCmsContent('');
      await loadAnalytics();
    }
  };

  return (
    <div className="admin-layout">
      <div className="admin-top">
        <h2 className="section-title">
          <BarChart3 size={18} color="var(--gold)" /> 박물관 학예 · 1:N 싱크 관제 대시보드
        </h2>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void loadAnalytics()}>
          <RefreshCw size={14} /> 새로고침
        </button>
      </div>

      {data && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">유효 관람(1.5초+ 체류)</div>
              <div className="kpi-val">{data.totalVisits}회</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">단순 통행 차단</div>
              <div className="kpi-val">{data.filteredPassBys}건</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">연결 세션 / WS</div>
              <div className="kpi-val">
                {data.activeSessions} / {data.activeWebSockets}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">OTA 버전 / CMS 추가</div>
              <div className="kpi-val kpi-sm">
                {data.otaVersion} ({data.customChunksCount}건)
              </div>
            </div>
          </div>

          <div className="card">
            <div className="section-title" style={{ marginBottom: 12 }}>
              <Server size={16} color="var(--gold)" /> 유물 스팟 PoE Fleet · 1:N 앱 동기화 현황
            </div>
            <div className="table-wrap">
              <table className="fleet-table">
                <thead>
                  <tr>
                    <th>유물명</th>
                    <th>노드</th>
                    <th>스피커 상태</th>
                    <th>현재 구간</th>
                    <th>1:N 동기화 앱</th>
                    <th>소음 / AGC</th>
                    <th>방문 / 평균체류</th>
                  </tr>
                </thead>
                <tbody>
                  {data.exhibitMetrics.map((row) => (
                    <tr key={row.exhibitId}>
                      <td>
                        <strong>{row.title}</strong>
                        <div className="table-sub">{row.hall}</div>
                      </td>
                      <td>
                        <code>{row.spot.nodeId}</code>
                      </td>
                      <td>
                        <span className={`state-pill ${row.spot.state === 'PLAYING' ? 'playing' : 'idle'}`}>
                          {row.spot.state}
                        </span>
                      </td>
                      <td>
                        구간 {row.spot.segmentIdx + 1}/4 ({row.spot.elapsedSec}s)
                      </td>
                      <td>
                        <strong>{row.spot.syncedAppCount}대</strong>
                      </td>
                      <td>
                        {row.spot.ambientDb}dB (+{row.spot.agcGainDb}dB)
                      </td>
                      <td>
                        {row.visits}회 / {row.avgDwellSec}s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="admin-two-col">
            <div className="card">
              <div className="section-title" style={{ marginBottom: 10 }}>
                Knowledge Gaps ([자료 미확인] 탐지)
              </div>
              {data.knowledgeGaps.length === 0 ? (
                <p className="muted-note">
                  아직 탐지된 지식 공백이 없습니다. AI Q&amp;A에 근거 외 질문을 입력하면 자동 기록됩니다.
                </p>
              ) : (
                <ul className="gap-list">
                  {data.knowledgeGaps.map((g) => (
                    <li key={g.id}>
                      <strong>[{g.exhibitTitle}]</strong> {g.question}{' '}
                      <span className="table-sub">({g.lang})</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="section-title" style={{ margin: '18px 0 10px' }}>
                최근 AI 도슨트 질의 로그
              </div>
              <ul className="gap-list">
                {data.recentQuestions.slice(0, 6).map((q) => (
                  <li key={q.id}>
                    <strong>[{q.exhibitTitle}]</strong> {q.question}{' '}
                    <span className="table-sub">
                      · {q.status} · {q.ttftMs}ms
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="card">
              <div className="section-title" style={{ marginBottom: 10 }}>
                <FilePlus2 size={16} color="var(--gold)" /> 학예사 CMS 즉시 반영 (Strict RAG OTA)
              </div>
              <form className="cms-form" onSubmit={(e) => void handlePublishDoc(e)}>
                <label>
                  대상 유물
                  <select value={cmsExhibitId} onChange={(e) => setCmsExhibitId(e.target.value)}>
                    {exhibits.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title.ko}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  출처 문서명
                  <input value={cmsSource} onChange={(e) => setCmsSource(e.target.value)} />
                </label>
                <label>
                  섹션명
                  <input value={cmsSection} onChange={(e) => setCmsSection(e.target.value)} />
                </label>
                <label>
                  검색 키워드 (쉼표 구분)
                  <input value={cmsKeywords} onChange={(e) => setCmsKeywords(e.target.value)} />
                </label>
                <label>
                  학예사 검증 해설 내용
                  <textarea
                    rows={3}
                    placeholder="예: 비파괴 X선 투과 촬영 결과 내부 코어 지지용 철심 흔적이 확인되었습니다."
                    value={cmsContent}
                    onChange={(e) => setCmsContent(e.target.value)}
                  />
                </label>
                <button type="submit" className="btn btn-gold">
                  승인 및 RAG 인덱스 즉시 배포
                </button>
              </form>
              {cmsStatus && (
                <div className="cms-ok">
                  <CheckCircle2 size={15} /> {cmsStatus}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
