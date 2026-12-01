export type Lang = 'ko' | 'en' | 'ja' | 'zh';
export type Level = 'child' | 'general' | 'expert';

export interface NarrationSegment {
  idx: number;
  startSec: number;
  endSec: number;
  label: Record<Lang, string>;
  speakerKo: string;
  visualKey: string;
  visualCaption: Record<Lang, string>;
  visualCallouts: string[];
  topicKeywords: string[];
  subtitles: Record<Lang, Record<Level, string>>;
  chips: Record<Lang, string[]>;
}

export interface SpotState {
  exhibitId: string;
  nodeId: string;
  online: boolean;
  state: 'IDLE' | 'PLAYING' | 'COOLDOWN';
  speakerLang: 'ko';
  segmentIdx: number;
  elapsedSec: number;
  totalDurationSec: number;
  ambientDb: number;
  agcGainDb: number;
  crowdMode: boolean;
  syncedAppCount: number;
  otaVersion: string;
  updatedAt: number;
}

export interface Exhibit {
  id: string;
  beaconMinor: number;
  hall: string;
  hallEn: string;
  title: Record<Lang, string>;
  era: Record<Lang, string>;
  excavation: string;
  dimensions: string;
  material: string;
  accentColor: string;
  nodeId: string;
  ambientDb: number;
  totalDurationSec: number;
  segments: NarrationSegment[];
  spot: SpotState;
}

export interface Citation {
  sourceTitle: string;
  section: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  status?: 'GROUNDED' | 'FACT_CORRECTED' | 'OUT_OF_SCOPE' | 'GUARDED_INJECTION' | 'NOT_FOUND';
  factCorrected?: boolean;
  contextUsed?: boolean;
  citations?: Citation[];
  ttftMs?: number;
  streaming?: boolean;
}

export interface AnalyticsData {
  totalVisits: number;
  filteredPassBys: number;
  activeWebSockets: number;
  activeSessions: number;
  otaVersion: string;
  exhibitMetrics: Array<{
    exhibitId: string;
    title: string;
    hall: string;
    visits: number;
    avgDwellSec: number;
    spot: SpotState;
  }>;
  langCounts: Record<string, number>;
  levelCounts: Record<string, number>;
  recentQuestions: Array<{
    id: string;
    exhibitId: string;
    exhibitTitle: string;
    question: string;
    lang: string;
    level: string;
    status: string;
    ttftMs: number;
    ts: number;
  }>;
  knowledgeGaps: Array<{
    id: string;
    exhibitId: string;
    exhibitTitle: string;
    question: string;
    lang: string;
    ts: number;
  }>;
  customChunksCount: number;
}
