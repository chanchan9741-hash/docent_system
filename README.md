<p align="right">
  <b>🇰🇷 한국어</b> | <a href="./README.en.md">🇺🇸 English</a> | <a href="./README.ja.md">🇯🇵 日本語</a>
</p>

# Spot-AI Docent (스팟 AI 도슨트)

> **현장 초지향성 스피커의 음성 해설 구간(`segment_idx`)에 맞춰, 스마트폰 앱은 완전 무음 상태로 확대 시각자료 · 다국어 큰 글씨 자막 · 문맥 연동 Strict RAG AI Q&A를 실시간 1:N 동기화하는 스마트 박물관 도슨트 시스템**

![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=111)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24_(Zero--Dep_WS%2FSSE)-339933?logo=nodedotjs&logoColor=white)
![Strict RAG](https://img.shields.io/badge/AI-Strict_RAG_%2B_Context-C5A059)
![Docker](https://img.shields.io/badge/Deploy-Docker_Ready-2496ED?logo=docker&logoColor=white)

---

## 1. 문제 정의 및 핵심 해결 방식

| 기존 전시 안내의 한계 | Spot-AI Docent 해결 방식 |
| :--- | :--- |
| **이어폰 · 전용 오디오 기기 의존** 및 대여·위생 관리 부담 | 유물 앞 `0.8~1.5m` 구역에 `1.5초` 정지 시 **상단 초지향성(파라메트릭) 스피커**가 공용 한국어 기본 해설을 자율 재생 (`0.5초` 미만) |
| **QR 코드 스캔 반복** 및 일방향 해설로 인한 관람 몰입 저하 | 별도 앱 설치 없이 모바일 웹앱에서 **현장 스피커 구간(`segment_idx` 0~3)에 자동 1:N 동기화**되어 꼬리 질문 가능 |
| **어두운 전시실의 작은 벽면 캡션 피로**와 외국인·약자 접근성 한계 | 앱은 **완전 무음**으로 동작하며 **부위별 자동 확대 도판(SVG)**, **4개 언어(`KO/EN/JA/ZH`) × 3단계 눈높이 자막**, **20pt 큰 글씨 · 고대비 다크 UI** 제공 |
| **다중 관람객 동시 접근 시 스피커 언어 충돌** 및 이동 중 화면 이탈 | 스피커는 공용 한국어만 송출(음성 충돌 0건)하고, **`Auto-Sync Lock`** 으로 질문 중 화면 강제 전환을 방지하며 상단 배너만 노출 |

---

## 2. 시스템 아키텍처

```mermaid
flowchart LR
    Edge["PoE Edge 노드 / 시뮬레이터 (mmWave 체류감지 · 초지향성 스피커)"] -->|"PLAYBACK_SYNC / segment_idx 0..3"| Hub["Node.js 허브 서버 (HTTP · RFC6455 WS · SSE)"]
    Hub -->|"WSS 1:N 무음 브로드캐스트"| App["관람객 모바일 웹앱 (확대 시각자료 · 다국어/큰글씨 자막 · Auto-Sync Lock)"]
    App -->|"질문 + lastSegmentIdx"| Rag["Strict RAG 엔진 (exhibit_id 필터 · 사실정정 · 근거인용)"]
    Rag -->|"SSE 토큰 스트리밍"| App
    Cms["학예사 관제 대시보드 (1:N 싱크 모니터링 · Knowledge Gap · CMS)"] <-->|"REST API"| Hub
```

---

## 3. 주요 구현 기능 (`webapp/`)

1. **스피커 구간 연동 1:N 무음 실시간 시각자료 & 자막 싱크**
   - 4종 대표 유물(`백제 금동대향로`, `고려 청자 상감운학문 매병`, `금동미륵보살반가사유상`, `신라 금관`)별 **4개 해설 타임라인 구간(`segmentIdx` 0~3)** 구성
   - [ExhibitVisualStage.tsx](webapp/src/components/ExhibitVisualStage.tsx): 현재 스피커가 설명 중인 부위(예: 향로 봉황 → 오악사 → 용 받침)에 맞춰 SVG `viewBox` 자동 줌, 스포트라이트 포커스 링, 도판 콜아웃 칩 전환
   - [VisitorGuide.tsx](webapp/src/components/VisitorGuide.tsx): `KO / EN / JA / ZH` × `어린이 / 일반 / 전문가` 맞춤형 자막, **20pt 큰 글씨** 토글, 암실 전시장용 고대비 다크/라이트 테마 지원
2. **`Auto-Sync Lock` 기반 UX 보호**
   - 질문 입력이나 상세 설명 열람 중 인접 스팟으로 이동해도 화면을 강제로 바꾸지 않고 상단 전환 배너(`현재 [유물명] 근처에 있어요 → 전환하기`)만 표시
3. **직전 해설 문맥(`lastSegmentIdx`) 연동 Strict RAG AI 도슨트**
   - [ragEngine.mjs](webapp/shared/ragEngine.mjs): `"방금 말한 악기 부는 사람들은 누구야?"` 같은 지시어·생략 질문을 현재 재생 구간 키워드와 결합해 정확히 답변
   - `exhibit_id` 사전 필터링, 프롬프트 인젝션 차단, 오개념 교정(`[사실 정정]`), 근거 외 질문 거절(`[자료 미확인]` + Knowledge Gap 자동 적재) 및 출처(Citation) 표기
4. **전시장 시뮬레이터 & 학예사 CMS 관제 대시보드**
   - [HallSimulator.tsx](webapp/src/components/HallSimulator.tsx): `1.5초 정지(스피커 자동 재생)`, `구간 1~4 점프`, `인접 이동(Lock 테스트)`, `0.7초 단순 통행(오작동 차단)`, `혼잡 모드(AGC +dB)`, `이탈` 이벤트 테스트
   - [AdminDashboard.tsx](webapp/src/components/AdminDashboard.tsx): 유물 스팟별 현재 구간·1:N 동기화 앱 대수·Knowledge Gaps·학예사 검증 문서 즉시 반영(OTA 버전 갱신)

---

## 4. 핵심 문제 해결 경험 (STAR)

### 사례 1. 다중 관람객 음성 충돌 제거 및 1:N 무음 실시간 시각·자막 싱크
- **S (Situation · 상황):** 전시장에서는 여러 국적·연령대 관람객이 같은 유물 앞에 동시에 서는 경우가 잦아 스피커를 개인 언어로 바꾸면 음성 충돌이 발생하고, 반대로 앱에서 TTS를 재생하면 이어폰 없이 관람 공간 소음을 유발하며, 이동 중 화면이 강제로 바뀌면 질문 입력 흐름이 끊기는 문제가 있었습니다.
- **T (Task · 과제):** 현장 초지향성 스피커와 스마트폰 웹앱의 역할을 분리해 **음성 충돌 0건**을 유지하면서, 스피커의 현재 해설 구간(`segment_idx`)에 맞춰 **앱은 무음으로 부위별 확대 시각자료와 다국어·큰 글씨 자막을 실시간 1:N 동기화**해야 했습니다.
- **A (Action · 행동):**
  - 스피커는 `1.5초` 체류 감지(`0.7초` 단순 통행 필터링) 시 공용 한국어 해설을 구간 0~3으로 자율 재생하도록 설계했습니다.
  - [server/index.mjs](webapp/server/index.mjs)를 외부 npm 패키지 없이 Node.js 표준 모듈만으로 HTTP + RFC 6455 WebSocket + SSE 허브로 구현해 `PLAYBACK_SYNC(segmentIdx)`를 1:N 브로드캐스트했습니다.
  - 프론트엔드 [ExhibitVisualStage.tsx](webapp/src/components/ExhibitVisualStage.tsx)와 [VisitorGuide.tsx](webapp/src/components/VisitorGuide.tsx)에서 앱 내 오디오 출력은 완전히 제거하고 SVG `viewBox` 자동 줌·포커스 링, `4개 언어 × 3단계 × 20pt 큰 글씨`, 질문 중 강제 전환을 막고 상단 배너만 띄우는 **`Auto-Sync Lock`** 을 구현했습니다.
- **R (Result · 결과):** `node server/smoke-test.mjs` 통합 테스트 7개 항목(WS `segmentIdx=2` 동기화, `PASS_BY` 필터링, `MOVE_NEARBY` Lock 배너, `/api/v1/health`, `dist/` 서빙 등)을 전량 통과했고, `npm install` 없는 단일 명령 실행 및 PC–모바일 핫스팟 실시간 연동을 확인했습니다.

### 사례 2. 지시어 꼬리 질문 문맥 반영 및 환각 방어 Strict RAG
- **S (Situation · 상황):** 관람객은 해설을 듣던 중 *"방금 말한 악기 부는 사람들은 누구야?"* 처럼 대상 유물·부위를 생략한 지시어 질문을 던지는 경우가 많아 일반 RAG만으로는 직전 문맥을 찾기 어렵고, 근거 없는 질문이나 잘못된 전제에 AI가 환각 답변을 생성할 위험이 있었습니다.
- **T (Task · 과제):** 현재 스피커 재생 구간의 문맥을 자동 결합해 지시어 질문을 정확히 해석하고, 검증된 학예 자료 외 질문 거절·오개념 교정·학예사 즉시 보강까지 가능한 **Strict RAG 파이프라인**을 구축해야 했습니다.
- **A (Action · 행동):**
  - [ragEngine.mjs](webapp/shared/ragEngine.mjs)에 `exhibit_id` 사전 필터링을 강제하고, 지시어 패턴 감지 시 현재 재생 중인 `lastSegmentIdx`의 `topicKeywords` 및 발화 텍스트를 검색 쿼리에 자동 결합했습니다.
  - 프롬프트 인젝션 가드, 오개념 탐지 시 `[사실 정정]` 교정, 근거 미달 시 `[자료 미확인]` 거절 및 **Knowledge Gap 자동 적재**, [AdminDashboard.tsx](webapp/src/components/AdminDashboard.tsx)의 학예사 CMS 즉시 인덱스 반영 기능을 구현했습니다.
- **R (Result · 결과):** 스모크 테스트에서 `lastSegmentIdx=2` 기반 지시어 질문(`오악사`)의 문맥 반영 응답, `[사실 정정]` 교정, `[자료 미확인]` Knowledge Gap 자동 기록 및 CMS 문서 추가 즉시 반영까지 E2E 검증을 완료했습니다.

---

## 5. 기술 스택

| 영역 | 사용 기술 |
| :--- | :--- |
| **Frontend** | React 18, TypeScript 5.6, Vite 6, Custom SVG Visual Zoom Stage, Lucide Icons, Web Speech API (STT) |
| **Backend** | Node.js 24 표준 내장 모듈 기반 HTTP + RFC 6455 WebSocket + SSE 서버 (**외부 런타임 npm 의존성 0개**) |
| **AI / RAG** | `exhibit_id` 프리필터링 + `lastSegmentIdx` 문맥 주입 Strict Hybrid RAG (선택 env: `GEMINI_API_KEY`) |
| **HW Target** | `NUCLEO-G474RE` 중앙제어, `HLK-LD2410C` mmWave 센서, `ESP32-C3` BLE 비콘, 파라메트릭 스피커 |
| **Deploy Prep** | `webapp/Dockerfile` (Node 22 Alpine, `PORT=8787`, `/api/v1/health` 헬스체크) |

---

## 6. 빠른 실행 및 테스트 (Zero-Install)

백엔드 서버가 Node.js 내장 모듈만으로 동작하며 빌드된 정적 파일([webapp/dist/](webapp/dist))을 포함하고 있어 **`npm install` 없이 바로 실행**할 수 있습니다.

### 로컬 PC & 모바일 핫스팟 연동 실행
```bash
cd webapp
node server/index.mjs
```
- **PC 브라우저:** `http://localhost:8787` (전시장 시뮬레이터 / 학예사 관제 확인)
- **스마트폰 연동 (같은 Wi-Fi 또는 휴대폰 핫스팟):** `http://<PC_IPv4_주소>:8787`
  1. 휴대폰 핫스팟에 PC를 연결하고 `ipconfig`로 PC IPv4 주소 확인
  2. PC에서 **전시장 시뮬레이터** 탭의 `1.5초 정지` 또는 `구간 1~4` 버튼 클릭
  3. 휴대폰 **관람객 가이드** 화면의 확대 시각자료와 자막이 실시간으로 전환되는지 확인

### 통합 스모크 테스트
```bash
cd webapp
node server/smoke-test.mjs
```
- `/api/v1/health`, 유물 타임라인 API, WebSocket `PLAYBACK_SYNC(segmentIdx=2)` 및 `PASS_BY` 필터링, `lastSegmentIdx` 문맥 RAG · `[사실 정정]` · `[자료 미확인]`, 학예사 CMS, `dist/` 정적 서빙까지 **7개 항목을 자동 검증**합니다.

### 추후 컨테이너 / AWS 배포 참고
```bash
cd webapp
docker build -t spot-ai-docent .
docker run -d -p 8787:8787 -e PORT=8787 spot-ai-docent
```

---

## 7. 저장소 구조

```text
docent_system/
├── README.md                              # 프로젝트 포트폴리오 개요 및 실행 가이드
├── docs/
│   ├── 01_project_proposal.md             # 졸업작품 기획서
│   ├── 02_system_architecture.md          # HW/SW 시스템 아키텍처 설계서
│   └── 03_production_museum_design.md     # 실제 전시관 상용 운영 설계서 (v2.1)
└── webapp/
    ├── Dockerfile                         # 추후 AWS(App Runner/ECS/EC2) 배포용 컨테이너 정의
    ├── package.json
    ├── server/
    │   ├── index.mjs                      # Zero-Dep HTTP + WebSocket + SSE + 정적 서버
    │   └── smoke-test.mjs                 # E2E 통합 스모크 테스트 (7개 검증)
    ├── shared/
    │   ├── exhibits.mjs                   # 4종 유물 메타·타임라인 구간·학예 근거·오개념 데이터
    │   └── ragEngine.mjs                  # 문맥 연동 Strict RAG 엔진
    ├── dist/                              # 사전 빌드된 프론트엔드 프로덕션 번들
    └── src/
        ├── App.tsx                        # WebSocket 1:N 싱크 클라이언트 & Auto-Sync Lock 상태 관리
        ├── components/
        │   ├── VisitorGuide.tsx           # 무음 관람객 UI (타임라인·자막·큰글씨·AI Q&A)
        │   ├── ExhibitVisualStage.tsx     # 스피커 구간 연동 SVG 유물 확대 도판 스테이지
        │   ├── HallSimulator.tsx          # PoE Edge 스피커·센서 이벤트 시뮬레이터
        │   └── AdminDashboard.tsx         # 1:N 관제·Knowledge Gap·학예사 CMS
        └── services/museumClient.ts       # 서버 / 오프라인 하이브리드 클라이언트
```

---

## 8. 상세 설계 문서

- [졸업작품 기획서 (`docs/01_project_proposal.md`)](docs/01_project_proposal.md)
- [시스템 아키텍처 설계서 (`docs/02_system_architecture.md`)](docs/02_system_architecture.md)
- [실제 전시관 상용 운영 설계서 v2.1 (`docs/03_production_museum_design.md`)](docs/03_production_museum_design.md)
