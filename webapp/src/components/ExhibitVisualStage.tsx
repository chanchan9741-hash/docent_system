import React from 'react';
import { ZoomIn } from 'lucide-react';
import type { Exhibit, Lang, NarrationSegment } from '../types';

interface Props {
  exhibit: Exhibit;
  segment: NarrationSegment;
  lang: Lang;
  isPlaying: boolean;
}

const VIEWBOX_PRESETS: Record<string, Record<string, { vb: string; fx: number; fy: number; r: number }>> = {
  'baekje-incense': {
    full: { vb: '0 0 320 340', fx: 160, fy: 170, r: 120 },
    phoenix: { vb: '55 4 210 135', fx: 160, fy: 52, r: 44 },
    musicians: { vb: '30 85 260 140', fx: 160, fy: 150, r: 64 },
    dragon: { vb: '45 190 230 148', fx: 160, fy: 266, r: 58 },
  },
  'goryeo-celadon': {
    full: { vb: '0 0 320 340', fx: 160, fy: 170, r: 118 },
    inlay: { vb: '45 90 230 155', fx: 160, fy: 166, r: 58 },
    crane: { vb: '65 95 190 140', fx: 160, fy: 162, r: 50 },
    glaze: { vb: '35 20 250 185', fx: 160, fy: 105, r: 62 },
  },
  'pensive-bodhisattva': {
    full: { vb: '0 0 320 340', fx: 160, fy: 170, r: 118 },
    face: { vb: '70 15 180 135', fx: 160, fy: 74, r: 46 },
    pose: { vb: '40 105 240 155', fx: 160, fy: 178, r: 62 },
    drapery: { vb: '45 195 230 140', fx: 160, fy: 265, r: 58 },
  },
  'silla-gold-crown': {
    full: { vb: '0 0 320 340', fx: 160, fy: 170, r: 122 },
    uprights: { vb: '35 12 250 160', fx: 160, fy: 88, r: 66 },
    jade: { vb: '45 75 230 155', fx: 160, fy: 145, r: 58 },
    pendants: { vb: '25 145 270 180', fx: 160, fy: 235, r: 68 },
  },
};

function renderArtifactSvg(exhibitId: string) {
  if (exhibitId === 'baekje-incense') {
    return (
      <g>
        {/* Phoenix on summit */}
        <path d="M160 22 C152 24 148 34 154 44 C140 34 128 38 124 50 C138 48 148 54 154 62 L166 62 C172 54 182 48 196 50 C192 38 180 34 166 44 C172 34 168 24 160 22 Z" fill="#E5C16C" stroke="#8E6B28" strokeWidth="1.5" />
        <circle cx="160" cy="40" r="3.5" fill="#FFF3C4" />
        {/* Layered mountain peaks */}
        <path d="M90 175 L112 118 L128 144 L146 92 L160 66 L176 92 L194 142 L210 116 L230 175 Z" fill="#C99E48" stroke="#7A5A1D" strokeWidth="1.5" />
        <path d="M104 175 L126 132 L145 156 L160 115 L176 155 L196 132 L216 175 Z" fill="#DFB864" stroke="#8C6A25" strokeWidth="1.2" />
        {/* Five musicians silhouette markers */}
        {[114, 137, 160, 183, 206].map((mx, i) => (
          <g key={mx} transform={`translate(${mx}, ${i % 2 === 0 ? 152 : 142})`}>
            <circle cx="0" cy="-6" r="4" fill="#FFF4D2" stroke="#7A5A1D" strokeWidth="1" />
            <rect x="-4" y="-1" width="8" height="11" rx="3" fill="#FFF4D2" stroke="#7A5A1D" strokeWidth="1" />
          </g>
        ))}
        {/* Lotus-petal bowl */}
        <path d="M84 176 Q160 186 236 176 L220 228 Q160 245 100 228 Z" fill="#D4AA52" stroke="#7A5A1D" strokeWidth="1.6" />
        {[106, 128, 150, 172, 194, 214].map((lx) => (
          <path key={lx} d={`M${lx - 10} 182 Q${lx} 220 ${lx + 10} 182`} fill="none" stroke="#8A6620" strokeWidth="1.4" />
        ))}
        {/* Coiling dragon pedestal */}
        <path d="M160 236 C135 248 135 275 164 282 C188 288 182 308 152 312 L102 316 L218 316 C192 308 196 286 172 276 C152 268 158 248 176 238 Z" fill="#B88E3B" stroke="#6E4F14" strokeWidth="1.6" />
        <ellipse cx="160" cy="316" rx="68" ry="10" fill="#8C6822" opacity="0.7" />
      </g>
    );
  }

  if (exhibitId === 'goryeo-celadon') {
    return (
      <g>
        {/* Neck & mouth */}
        <path d="M142 38 L178 38 L173 58 L147 58 Z" fill="#6AA89E" stroke="#2D5650" strokeWidth="1.6" />
        {/* Maebyeong S-curve body */}
        <path d="M147 58 C90 74 78 136 96 196 C110 242 118 280 112 312 L208 312 C202 280 210 242 224 196 C242 136 230 74 173 58 Z" fill="#77B8AD" stroke="#2B524C" strokeWidth="1.8" />
        {/* Glaze highlight */}
        <path d="M118 82 C104 114 104 155 116 205" fill="none" stroke="#B7E2DA" strokeWidth="5" strokeLinecap="round" opacity="0.55" />
        {/* Double medallions & cranes */}
        {[
          { cx: 160, cy: 148, r: 34 },
          { cx: 112, cy: 185, r: 22 },
          { cx: 208, cy: 185, r: 22 },
        ].map((m, idx) => (
          <g key={idx}>
            <circle cx={m.cx} cy={m.cy} r={m.r} fill="none" stroke="#F4F6F0" strokeWidth="1.6" />
            <circle cx={m.cx} cy={m.cy} r={m.r - 4} fill="none" stroke="#1E2926" strokeWidth="0.9" />
            {/* Stylized inlaid crane */}
            <path
              d={`M${m.cx - 12} ${m.cy + 8} Q${m.cx} ${m.cy - 14} ${m.cx + 12} ${m.cy - 6} M${m.cx - 10} ${m.cy} Q${m.cx} ${m.cy + 6} ${m.cx + 10} ${m.cy - 2}`}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>
        ))}
        {/* Cloud swirls */}
        <path d="M140 94 Q160 84 176 96 M136 246 Q160 236 184 248" fill="none" stroke="#F4F6F0" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    );
  }

  if (exhibitId === 'pensive-bodhisattva') {
    return (
      <g>
        {/* Three-peaked crown (Samsangwan) */}
        <path d="M136 52 L144 26 L154 44 L160 22 L166 44 L176 26 L184 52 Z" fill="#E3BE6B" stroke="#7A5A1D" strokeWidth="1.5" />
        {/* Head & serene face */}
        <ellipse cx="160" cy="76" rx="22" ry="27" fill="#D8B05B" stroke="#7A5A1D" strokeWidth="1.6" />
        <path d="M150 76 Q154 74 158 76 M164 76 Q168 74 172 76" fill="none" stroke="#5E4312" strokeWidth="1.3" />
        <path d="M154 89 Q160 93 166 89" fill="none" stroke="#5E4312" strokeWidth="1.4" strokeLinecap="round" />
        {/* Right hand resting on cheek */}
        <path d="M192 140 C198 114 190 92 178 82" fill="none" stroke="#E3BE6B" strokeWidth="8" strokeLinecap="round" />
        {/* Torso & necklace */}
        <path d="M134 114 Q160 106 186 114 L182 182 L138 182 Z" fill="#CFA44E" stroke="#7A5A1D" strokeWidth="1.6" />
        <path d="M140 116 Q160 132 180 116" fill="none" stroke="#FFF2C6" strokeWidth="2" />
        {/* Crossed leg posture */}
        <path d="M130 182 Q165 170 202 192 Q178 214 134 206 Z" fill="#DFB660" stroke="#7A5A1D" strokeWidth="1.6" />
        {/* Cascading drapery & lotus pedestal */}
        <path d="M116 206 L204 206 L218 295 Q160 312 102 295 Z" fill="#C49741" stroke="#6E4F14" strokeWidth="1.6" />
        {[124, 142, 160, 178, 196].map((dx) => (
          <path key={dx} d={`M${dx} 210 Q${dx + (dx < 160 ? -6 : 6)} 255 ${dx} 296`} fill="none" stroke="#7A5A1D" strokeWidth="1.3" />
        ))}
        <ellipse cx="160" cy="304" rx="68" ry="14" fill="#9E7628" stroke="#5E4312" strokeWidth="1.5" />
      </g>
    );
  }

  // silla-gold-crown
  return (
    <g>
      {/* 3 stepped tree-branch uprights */}
      {[110, 160, 210].map((ux, idx) => (
        <g key={ux}>
          <rect x={ux - 4} y={idx === 1 ? 32 : 46} width="8" height={idx === 1 ? 105 : 91} fill="#F2CB57" stroke="#8C6715" strokeWidth="1.4" />
          {[56, 82, 108].map((by) => (
            <path key={by} d={`M${ux - 18} ${by} L${ux + 18} ${by}`} stroke="#F2CB57" strokeWidth="6" strokeLinecap="round" />
          ))}
        </g>
      ))}
      {/* 2 antler uprights */}
      <path d="M84 136 Q66 95 76 62 M72 95 L56 82" fill="none" stroke="#E8BD46" strokeWidth="6" strokeLinecap="round" />
      <path d="M236 136 Q254 95 244 62 M248 95 L264 82" fill="none" stroke="#E8BD46" strokeWidth="6" strokeLinecap="round" />
      {/* Gold headband */}
      <rect x="76" y="135" width="168" height="28" rx="4" fill="#F2CB57" stroke="#8C6715" strokeWidth="1.8" />
      {/* Jade gogok commas */}
      {[96, 128, 160, 192, 224].map((jx) => (
        <circle key={jx} cx={jx} cy="149" r="5" fill="#2E9E76" stroke="#165C43" strokeWidth="1.2" />
      ))}
      {[110, 160, 210].map((jx) => (
        <circle key={`top-${jx}`} cx={jx} cy="70" r="4.5" fill="#2E9E76" stroke="#165C43" strokeWidth="1.2" />
      ))}
      {/* Side hanging pendants (30.3 cm) */}
      <path d="M88 163 L82 288 M232 163 L238 288" stroke="#E8BD46" strokeWidth="3.5" strokeDasharray="6 4" />
      <ellipse cx="82" cy="296" rx="9" ry="12" fill="#F2CB57" stroke="#8C6715" strokeWidth="1.4" />
      <ellipse cx="238" cy="296" rx="9" ry="12" fill="#F2CB57" stroke="#8C6715" strokeWidth="1.4" />
    </g>
  );
}

export const ExhibitVisualStage: React.FC<Props> = ({ exhibit, segment, lang, isPlaying }) => {
  const presetMap = VIEWBOX_PRESETS[exhibit.id] || VIEWBOX_PRESETS['baekje-incense'];
  const activePreset = presetMap[segment.visualKey] || presetMap.full;
  const isZoomed = segment.visualKey !== 'full';

  return (
    <div className="visual-stage">
      <div className="visual-stage-header">
        <span className="badge badge-gold">
          <ZoomIn size={11} />
          {isZoomed ? '스피커 연동 부위 확대' : '전체 조형 뷰'} · 구간 {segment.idx + 1}/4
        </span>
        <span style={{ fontSize: 11.5, color: isPlaying ? '#4ADE80' : '#A1A1AA', fontWeight: 600 }}>
          {segment.label[lang] || segment.label.ko}
        </span>
      </div>

      <div className="visual-canvas-wrap">
        <svg viewBox={activePreset.vb} className="visual-svg" role="img" aria-label={segment.visualCaption[lang] || segment.visualCaption.ko}>
          <defs>
            <radialGradient id={`spot-${exhibit.id}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={exhibit.accentColor} stopOpacity="0.32" />
              <stop offset="100%" stopColor={exhibit.accentColor} stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx={activePreset.fx} cy={activePreset.fy} r={activePreset.r * 1.4} fill={`url(#spot-${exhibit.id})`} />
          {renderArtifactSvg(exhibit.id)}
          {isZoomed && (
            <circle
              cx={activePreset.fx}
              cy={activePreset.fy}
              r={activePreset.r}
              fill="none"
              stroke="#FDE68A"
              strokeWidth="2"
              strokeDasharray="6 5"
              opacity="0.85"
            />
          )}
        </svg>
      </div>

      <div className="visual-caption">
        <div style={{ fontWeight: 600, marginBottom: 6 }}>
          {segment.visualCaption[lang] || segment.visualCaption.ko}
        </div>
        <div className="pill-row">
          {segment.visualCallouts.map((c) => (
            <span key={c} className="callout-chip">
              • {c}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
