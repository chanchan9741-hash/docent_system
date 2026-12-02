<p align="right">
  <a href="./README.md">🇰🇷 한국어</a> | <b>🇺🇸 English</b> | <a href="./README.ja.md">🇯🇵 日本語</a>
</p>

# Spot-AI Docent

> **A smart museum exhibition system where on-site directional speakers play public narration by segment (`segment_idx`) while visitors' silent mobile web apps synchronize zoomed visual plates, multilingual large-text subtitles, and contextual Strict RAG Q&A in 1:N real time.**

![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=111)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24_(Zero--Dep_WS%2FSSE)-339933?logo=nodedotjs&logoColor=white)
![Strict RAG](https://img.shields.io/badge/AI-Strict_RAG_%2B_Context-C5A059)
![Docker](https://img.shields.io/badge/Deploy-Docker_Ready-2496ED?logo=docker&logoColor=white)

---

## 1. Problem & Solution

| Limitations of Conventional Museum Guides | Spot-AI Docent Solution |
| :--- | :--- |
| **Reliance on earphones or rental audio devices** creating hygiene and maintenance overhead | When a visitor dwells within `0.8–1.5m` for `1.5s`, the overhead **directional (parametric) speaker** autonomously plays public Korean narration (`< 0.5s` latency) |
| **QR code scanning fatigue** and one-way narration breaking exhibition immersion | Zero-install mobile web app **1:N syncs to the live speaker segment (`segment_idx` 0–3)** for instant follow-up Q&A |
| **Eye strain from tiny gallery captions** in dim lighting and barriers for seniors or international visitors | App stays **100% silent** and displays **auto-zoomed SVG artifact diagrams**, **4-language (`KO/EN/JA/ZH`) × 3-level subtitles**, **20pt large text**, and a high-contrast dark UI |
| **Multi-visitor audio conflicts** and abrupt screen hijacking while moving | Speaker broadcasts a single public Korean track (`0` audio conflicts), while **`Auto-Sync Lock`** prevents mid-chat screen jumps and shows a non-intrusive top banner |

---

## 2. System Architecture

```mermaid
flowchart LR
    Edge["PoE Edge Node / Simulator (mmWave Dwell + Directional Speaker)"] -->|"PLAYBACK_SYNC / segment_idx 0..3"| Hub["Node.js Hub Server (HTTP · RFC6455 WS · SSE)"]
    Hub -->|"WSS 1:N Silent Broadcast"| App["Silent Mobile Web App (Zoomed Visuals · Multilingual Subtitles · Auto-Sync Lock)"]
    App -->|"Question + lastSegmentIdx"| Rag["Strict RAG Engine (exhibit_id Filter · Fact Check · Citations)"]
    Rag -->|"SSE Token Stream"| App
    Cms["Curator Control Dashboard (1:N Sync · Knowledge Gap · CMS)"] <-->|"REST API"| Hub
```

---

## 3. Key Implemented Features (`webapp/`)

1. **Speaker-Synced 1:N Silent Visual & Subtitle Guide**
   - 4 curated National Museum exhibits (*Gilt-bronze Incense Burner of Baekje*, *Celadon Maebyeong*, *Pensive Bodhisattva*, *Silla Gold Crown*), each segmented into **4 timed narration segments (`segmentIdx` 0–3)**
   - [ExhibitVisualStage.tsx](webapp/src/components/ExhibitVisualStage.tsx): Smoothly animates SVG `viewBox` zoom, spotlight focus ring, and callout badges matching the exact artifact detail currently being narrated
   - [VisitorGuide.tsx](webapp/src/components/VisitorGuide.tsx): Real-time subtitles in `KO / EN / JA / ZH` across `Child / General / Expert` levels, **20pt large text** toggle, and dark/light gallery themes
2. **`Auto-Sync Lock` UX Protection**
   - Prevents forced screen switches while typing questions or reading details when stepping near an adjacent exhibit, surfacing a dismissible top banner instead
3. **Contextual Strict RAG AI Docent (`lastSegmentIdx`)**
   - [ragEngine.mjs](webapp/shared/ragEngine.mjs): Injects `topicKeywords` and transcript context from the active `lastSegmentIdx` to resolve deictic follow-ups (e.g., *"Who are the musicians you just mentioned?"*)
   - Enforces `exhibit_id` pre-filtering, prompt-injection defense, misconception correction (`FACT_CORRECTED`), out-of-scope refusal (`OUT_OF_SCOPE` + Knowledge Gap logging), and explicit citations
4. **Exhibition Hall Simulator & Curator Dashboard**
   - [HallSimulator.tsx](webapp/src/components/HallSimulator.tsx): Simulate `1.5s dwell`, segment jumps (`1–4`), `MOVE_NEARBY` (Lock banner test), `0.7s pass-by` filtering, crowd noise AGC, and leave events
   - [AdminDashboard.tsx](webapp/src/components/AdminDashboard.tsx): Real-time spot telemetry, 1:N synced device counts, Knowledge Gaps, and instant Curator CMS document publishing (OTA version bump)

---

## 4. Problem Solving Highlights (STAR)

### Case 1. Eliminating Multi-Visitor Audio Conflicts with 1:N Silent Visual & Subtitle Sync
- **S (Situation):** When international or multi-age visitors gathered in front of the same exhibit, switching speaker languages caused audio overlap, while playing TTS audio from visitors' phones created unwanted noise and forced screen jumps interrupted Q&A input.
- **T (Task):** Decouple hardware speaker playback from the mobile app to achieve **zero audio conflicts**, while synchronizing zoomed visual plates and personalized subtitles in **1:N real time** to the speaker's exact narration segment.
- **A (Action):** Configured the speaker to autonomously play public Korean audio upon `1.5s` dwell (`0.7s` pass-by filtered), built a zero-dependency Node.js HTTP + RFC 6455 WebSocket + SSE hub in [server/index.mjs](webapp/server/index.mjs) broadcasting `PLAYBACK_SYNC(segmentIdx)`, and implemented silent `ExhibitVisualStage` SVG zoom + `4-lang × 3-level × 20pt` subtitles + `Auto-Sync Lock` in the React frontend.
- **R (Result):** Passed all 7 checks in `node server/smoke-test.mjs` (WS `segmentIdx=2` sync, `PASS_BY` filtering, `MOVE_NEARBY`, `/api/v1/health`, `dist/` serving) and verified zero-install local & mobile hotspot 1:N live synchronization.

### Case 2. Resolving Deictic Follow-Ups & Preventing Hallucinations via Contextual Strict RAG
- **S (Situation):** Visitors naturally ask elliptical, deictic questions mid-narration (e.g., *"Who are those musicians you just mentioned?"*), which standard stateless RAG misses, while ungrounded museum answers risk spreading historical misinformation.
- **T (Task):** Inject live narration segment context into retrieval while strictly grounding every answer in curator-approved sources, correcting false premises, and logging unanswered gaps.
- **A (Action):** Implemented `exhibit_id` pre-filtering, deictic trigger detection paired with `lastSegmentIdx` `topicKeywords`, prompt-injection guards, `FACT_CORRECTED` handling, `OUT_OF_SCOPE` refusal with Knowledge Gap logging in [ragEngine.mjs](webapp/shared/ragEngine.mjs), and live Curator CMS updates in [AdminDashboard.tsx](webapp/src/components/AdminDashboard.tsx).
- **R (Result):** End-to-end verified in the smoke test suite across deictic context resolution (`lastSegmentIdx=2` → Five Musicians), false-premise correction, out-of-scope Knowledge Gap recording, and immediate CMS index updates.

---

## 5. Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, TypeScript 5.6, Vite 6, Custom SVG Visual Zoom Stage, Lucide Icons, Web Speech API (STT) |
| **Backend** | Node.js 24 built-in HTTP + RFC 6455 WebSocket + SSE Server (**Zero external runtime npm dependencies**) |
| **AI / RAG** | `exhibit_id` pre-filtering + `lastSegmentIdx` contextual Strict Hybrid RAG (optional `GEMINI_API_KEY`) |
| **HW Target** | `NUCLEO-G474RE` controller, `HLK-LD2410C` mmWave radar, `ESP32-C3` BLE beacon, Parametric speaker |
| **Deploy Prep** | `webapp/Dockerfile` (Node 22 Alpine, `PORT=8787`, `/api/v1/health` healthcheck) |

---

## 6. Quick Start & Verification (Zero-Install)

The backend uses only Node.js built-in modules and serves the pre-built [webapp/dist/](webapp/dist) bundle — **no `npm install` required**.

```bash
cd webapp
node server/index.mjs
```
- **PC Browser:** `http://localhost:8787`
- **Smartphone (Same Wi-Fi or Mobile Hotspot):** `http://<PC_IPv4>:8787`
- **Integrated Smoke Test (7 assertions):** `node server/smoke-test.mjs`
- **Optional Container Run:**
  ```bash
  cd webapp
  docker build -t spot-ai-docent .
  docker run -d -p 8787:8787 -e PORT=8787 spot-ai-docent
  ```

---

## 7. Repository Structure

```text
docent_system/
├── README.md / README.en.md / README.ja.md
├── docs/
│   ├── 01_project_proposal.md
│   ├── 02_system_architecture.md
│   └── 03_production_museum_design.md
└── webapp/
    ├── Dockerfile
    ├── package.json
    ├── server/ (index.mjs, smoke-test.mjs)
    ├── shared/ (exhibits.mjs, ragEngine.mjs)
    ├── dist/
    └── src/ (App.tsx, components/, services/museumClient.ts)
```

---

## 8. Design Documents (Korean)

- [Project Proposal (`docs/01_project_proposal.md`)](docs/01_project_proposal.md)
- [System Architecture (`docs/02_system_architecture.md`)](docs/02_system_architecture.md)
- [Production Museum Design v2.1 (`docs/03_production_museum_design.md`)](docs/03_production_museum_design.md)
