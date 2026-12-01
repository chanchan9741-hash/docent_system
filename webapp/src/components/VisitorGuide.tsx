import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Lock,
  LockOpen,
  Mic,
  MicOff,
  Moon,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  Type,
  VolumeX,
  X,
} from 'lucide-react';
import { askDocentStream } from '../services/museumClient';
import type { ChatMessage, Exhibit, Lang, Level } from '../types';
import { ExhibitVisualStage } from './ExhibitVisualStage';

interface NearbyPrompt {
  exhibitId: string;
  title: Record<Lang, string>;
}

interface Props {
  exhibits: Exhibit[];
  activeExhibit: Exhibit;
  onSelectExhibit: (id: string) => void;
  lang: Lang;
  level: Level;
  onChangeLang: (lang: Lang) => void;
  onChangeLevel: (level: Level) => void;
  sessionId: string;
  autoSyncLock: boolean;
  onToggleAutoSyncLock: () => void;
  nearbyExhibit: NearbyPrompt | null;
  onAcceptNearby: () => void;
  onDismissNearby: () => void;
  largeText: boolean;
  onToggleLargeText: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onJumpSegment: (exhibitId: string, segmentIdx: number) => void;
}

const LANG_LABELS: Record<Lang, string> = {
  ko: '한국어',
  en: 'English',
  ja: '日本語',
  zh: '中文',
};

const LEVEL_LABELS: Record<Level, string> = {
  child: '어린이',
  general: '일반',
  expert: '전문가',
};

const SPEECH_LOCALE: Record<Lang, string> = {
  ko: 'ko-KR',
  en: 'en-US',
  ja: 'ja-JP',
  zh: 'zh-CN',
};

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export const VisitorGuide: React.FC<Props> = ({
  exhibits,
  activeExhibit,
  onSelectExhibit,
  lang,
  level,
  onChangeLang,
  onChangeLevel,
  sessionId,
  autoSyncLock,
  onToggleAutoSyncLock,
  nearbyExhibit,
  onAcceptNearby,
  onDismissNearby,
  largeText,
  onToggleLargeText,
  theme,
  onToggleTheme,
  onJumpSegment,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const spot = activeExhibit.spot;
  const isPlaying = spot?.state === 'PLAYING';
  const activeSegIdx = Math.max(
    0,
    Math.min(activeExhibit.segments.length - 1, spot?.segmentIdx ?? 0),
  );
  const activeSegment = activeExhibit.segments[activeSegIdx] || activeExhibit.segments[0];
  const prevSegment = activeSegIdx > 0 ? activeExhibit.segments[activeSegIdx - 1] : null;
  const nextSegment =
    activeSegIdx < activeExhibit.segments.length - 1
      ? activeExhibit.segments[activeSegIdx + 1]
      : null;

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    setMessages([
      {
        id: `welcome-${activeExhibit.id}`,
        role: 'assistant',
        status: 'GROUNDED',
        text:
          lang === 'ko'
            ? `[${activeExhibit.title.ko}] 현장 초지향성 스피커와 무음 실시간 동기화 중입니다. 스피커가 해설하는 구간에 맞춰 확대 시각자료와 자막이 자동 전환되며, "방금 말한 ~"처럼 바로 꼬리 질문을 할 수 있습니다.`
            : `[${activeExhibit.title[lang]}] Synced silently with the on-site directional speaker. Visual zoom & subtitles follow the live audio timeline. Ask any follow-up question!`,
      },
    ]);
  }, [activeExhibit.id, lang, activeExhibit.title]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const sendQuestion = async (rawText: string) => {
    const q = rawText.trim();
    if (!q || isSending) return;
    setInput('');
    setIsSending(true);

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: q };
    const botId = `a-${Date.now()}`;
    const placeholder: ChatMessage = { id: botId, role: 'assistant', text: '', streaming: true };
    setMessages((prev) => [...prev, userMsg, placeholder]);

    try {
      await askDocentStream(
        {
          exhibitId: activeExhibit.id,
          question: q,
          lang,
          level,
          lastSegmentIdx: activeSegment.idx,
          sessionId,
        },
        {
          onMeta: (meta) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botId
                  ? {
                      ...m,
                      status: meta.status,
                      factCorrected: meta.factCorrected,
                      contextUsed: meta.contextUsed,
                      citations: meta.citations,
                      ttftMs: meta.ttftMs,
                    }
                  : m,
              ),
            );
          },
          onToken: (token) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === botId ? { ...m, text: m.text + token } : m)),
            );
          },
          onDone: () => {
            setMessages((prev) =>
              prev.map((m) => (m.id === botId ? { ...m, streaming: false } : m)),
            );
          },
        },
      );
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botId
            ? {
                ...m,
                streaming: false,
                status: 'OUT_OF_SCOPE',
                text: '응답 수신 중 일시적인 오류가 발생했습니다. 다시 시도해 주세요.',
              }
            : m,
        ),
      );
    } finally {
      setIsSending(false);
    }
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = SPEECH_LOCALE[lang];
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(transcript);
        void sendQuestion(transcript);
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  const progressPct =
    activeExhibit.totalDurationSec > 0
      ? Math.min(100, Math.round(((spot?.elapsedSec || 0) / activeExhibit.totalDurationSec) * 100))
      : 0;

  return (
    <div className="visitor-layout">
      {nearbyExhibit && (
        <div className="nearby-banner" role="status">
          <div className="nearby-banner-text">
            <Radio size={16} />
            <span>
              현재 <strong>{nearbyExhibit.title[lang] || nearbyExhibit.title.ko}</strong> 근처에 있어요
              {autoSyncLock ? ' (화면 잠금 보호 중)' : ''}
            </span>
          </div>
          <div className="nearby-banner-actions">
            <button type="button" className="btn btn-gold btn-sm" onClick={onAcceptNearby}>
              전환하기 <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={onDismissNearby}
              aria-label="배너 닫기"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Top Exhibition & Accessibility Bar */}
      <div className="card control-card">
        <div className="exhibit-pill-row" role="tablist" aria-label="유물 선택">
          {exhibits.map((ex) => {
            const active = ex.id === activeExhibit.id;
            const spotLive = ex.spot?.state === 'PLAYING';
            return (
              <button
                key={ex.id}
                type="button"
                className={`exhibit-pill ${active ? 'active' : ''}`}
                onClick={() => onSelectExhibit(ex.id)}
              >
                <span className={`dot ${spotLive ? 'live' : ''}`} />
                <span>{ex.title[lang] || ex.title.ko}</span>
              </button>
            );
          })}
        </div>

        <div className="prefs-row">
          <div className="pref-group">
            {(Object.keys(LANG_LABELS) as Lang[]).map((l) => (
              <button
                key={l}
                type="button"
                className={`chip-btn ${lang === l ? 'active' : ''}`}
                onClick={() => onChangeLang(l)}
              >
                {LANG_LABELS[l]}
              </button>
            ))}
          </div>

          <div className="pref-group">
            {(Object.keys(LEVEL_LABELS) as Level[]).map((lv) => (
              <button
                key={lv}
                type="button"
                className={`chip-btn ${level === lv ? 'active' : ''}`}
                onClick={() => onChangeLevel(lv)}
              >
                {LEVEL_LABELS[lv]}
              </button>
            ))}
          </div>

          <div className="pref-group">
            <button
              type="button"
              className={`chip-btn ${largeText ? 'active' : ''}`}
              onClick={onToggleLargeText}
              title="20pt 큰 글씨 자막 전환"
            >
              <Type size={13} /> 큰 글씨 {largeText ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              className={`chip-btn ${autoSyncLock ? 'active' : ''}`}
              onClick={onToggleAutoSyncLock}
              title="대화/열람 중 타 유물 강제 전환 방지"
            >
              {autoSyncLock ? <Lock size={13} /> : <LockOpen size={13} />} 화면 잠금{' '}
              {autoSyncLock ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              className="chip-btn"
              onClick={onToggleTheme}
              title="다크/라이트 테마 전환"
            >
              {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
              {theme === 'dark' ? '라이트' : '다크'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Live Visual+Subtitle Stage & Contextual RAG Docent */}
      <div className="visitor-grid">
        <div className="visitor-main-col">
          {/* Speaker Real-Time Sync Timeline */}
          <div className="card sync-card">
            <div className="sync-header">
              <div className="sync-status-line">
                <span className={`live-badge ${isPlaying ? 'playing' : 'idle'}`}>
                  <Radio size={13} />
                  {isPlaying
                    ? `현장 스피커 송출 중 · 구간 ${activeSegment.idx + 1}/${activeExhibit.segments.length} · ${formatTime(spot?.elapsedSec || 0)} / ${formatTime(activeExhibit.totalDurationSec)}`
                    : `스피커 대기 중 (시뮬레이터 1.5초 정지 또는 아래 구간 클릭)`}
                </span>
              </div>
              <span className="silent-badge" title="음성은 현장 스피커로만 출력되며 앱은 무음입니다">
                <VolumeX size={13} /> 앱 무음 · 시각/자막 자동 싱크
              </span>
            </div>

            <div className="sync-progress-track">
              <div className="sync-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>

            <div className="sync-timeline">
              {activeExhibit.segments.map((seg) => {
                const active = seg.idx === activeSegment.idx;
                return (
                  <button
                    key={seg.idx}
                    type="button"
                    className={`segment-pill ${active ? 'active' : ''}`}
                    onClick={() => onJumpSegment(activeExhibit.id, seg.idx)}
                  >
                    <span className="seg-num">구간 {seg.idx + 1}</span>
                    <span className="seg-title">{seg.label[lang] || seg.label.ko}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Real-Time Zoomed Visual Plate */}
          <ExhibitVisualStage
            exhibit={activeExhibit}
            segment={activeSegment}
            lang={lang}
            isPlaying={isPlaying}
          />

          {/* Real-Time Multilingual Large-Text Subtitles */}
          <div className="card subtitle-card">
            <div className="subtitle-meta">
              <span className="eyebrow">
                {activeExhibit.hall} · {activeExhibit.era[lang] || activeExhibit.era.ko}
              </span>
              <span className="subtitle-tag">
                {LANG_LABELS[lang]} · {LEVEL_LABELS[level]} 해설
              </span>
            </div>

            <h2 className="exhibit-heading">{activeExhibit.title[lang] || activeExhibit.title.ko}</h2>

            {lang !== 'ko' && (
              <div className="speaker-ko-ref">
                <span>🔊 현장 스피커 원문(KO):</span> {activeSegment.speakerKo}
              </div>
            )}

            <p className={`subtitle-body ${largeText ? 'large-text' : ''}`}>
              {activeSegment.subtitles[lang]?.[level] || activeSegment.subtitles.ko.general}
            </p>

            <div className="subtitle-neighbors">
              <span>
                이전 구간: {prevSegment ? prevSegment.label[lang] || prevSegment.label.ko : '—'}
              </span>
              <span>
                다음 구간: {nextSegment ? nextSegment.label[lang] || nextSegment.label.ko : '해설 종료'}
              </span>
            </div>

            <div className="spec-strip">
              <span>출토: {activeExhibit.excavation}</span>
              <span>제원: {activeExhibit.dimensions}</span>
              <span>재질: {activeExhibit.material}</span>
            </div>
          </div>
        </div>

        {/* Context-Aware Strict RAG AI Docent Chat */}
        <div className="card chat-panel">
          <div className="chat-header">
            <div>
              <div className="chat-title">
                <Sparkles size={16} color="var(--gold)" /> AI 학예 도슨트 Q&amp;A
              </div>
              <div className="chat-sub">
                현재 구간(#{activeSegment.idx + 1} {activeSegment.label[lang] || activeSegment.label.ko}) 문맥 연동
              </div>
            </div>
            <span className="rag-guard-pill">
              <ShieldCheck size={13} /> Strict RAG
            </span>
          </div>

          <div className="chat-chips">
            {(activeSegment.chips[lang] || activeSegment.chips.ko).map((chip) => (
              <button
                key={chip}
                type="button"
                className="prompt-chip"
                onClick={() => void sendQuestion(chip)}
                disabled={isSending}
              >
                {chip}
              </button>
            ))}
          </div>

          <div className="chat-messages">
            {messages.map((m) => (
              <div key={m.id} className={`chat-bubble ${m.role}`}>
                {m.role === 'assistant' && m.status && (
                  <div className="bubble-badges">
                    {m.contextUsed && (
                      <span className="badge badge-context">직전 해설 문맥 반영</span>
                    )}
                    {m.status === 'GROUNDED' && (
                      <span className="badge badge-grounded">
                        <CheckCircle2 size={11} /> 학예 근거 검증
                      </span>
                    )}
                    {m.status === 'FACT_CORRECTED' && (
                      <span className="badge badge-corrected">
                        <AlertTriangle size={11} /> 사실 정정
                      </span>
                    )}
                    {(m.status === 'OUT_OF_SCOPE' || m.status === 'NOT_FOUND') && (
                      <span className="badge badge-oos">자료 미확인</span>
                    )}
                    {m.status === 'GUARDED_INJECTION' && (
                      <span className="badge badge-oos">보안 필터</span>
                    )}
                    {typeof m.ttftMs === 'number' && (
                      <span className="badge badge-ttft">{m.ttftMs}ms</span>
                    )}
                  </div>
                )}

                <div className={`bubble-text ${largeText ? 'large-chat' : ''}`}>
                  {m.text || (m.streaming ? '학예 자료 확인 중...' : '')}
                </div>

                {m.citations && m.citations.length > 0 && (
                  <div className="citations">
                    <BookOpen size={12} />
                    <span>
                      출처:{' '}
                      {m.citations.map((c) => `${c.sourceTitle} (${c.section})`).join(' · ')}
                    </span>
                  </div>
                )}
              </div>
            ))}
            <div ref={chatBottomRef} />
          </div>

          <form
            className="chat-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
          >
            <input
              type="text"
              className="chat-input"
              placeholder={
                lang === 'ko'
                  ? '예: 방금 말한 악기 부는 사람들은 누구야?'
                  : 'Ask a follow-up about this segment...'
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            {speechSupported && (
              <button
                type="button"
                className={`btn btn-outline btn-icon ${isListening ? 'mic-active' : ''}`}
                onClick={toggleVoiceInput}
                title="음성으로 질문 입력 (마이크 STT)"
              >
                {isListening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
            )}
            <button
              type="submit"
              className="btn btn-gold btn-icon"
              disabled={isSending || !input.trim()}
              title="질문 전송"
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
