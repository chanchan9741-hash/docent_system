# [상용 전시관 설계서 v2.1] Spot-AI Docent: 스피커 음성 연동 실시간 시각자료·자막 및 문맥 AI 도슨트 시스템

---

## 1. 상용 전환 배경 및 프로토타입 대비 비교

본 문서는 졸업작품 시연용(2개 스팟)에서 **실제 국·공립 박물관 및 대형 기획전시관(50~200+ 전시물, 다중 전시실, 연중 무인 운용)** 환경에서 바로 구축·운영할 수 있는 상용 시스템으로 확장한 설계서이다.

핵심 철학은 **역할의 명확한 분리(1:N 무충돌 싱크)**이다.
- **현장 초지향성 스피커 (청각 해방 허브):** 유물 앞 `0.8~1.5m` 구역에 관람객이 서면 진입 장벽 없이 **공용 한국어 기본 해설(`30~40초`)**을 즉시 재생하고, 현재 재생 중인 해설 구간(`segment_idx`)을 실시간 브로드캐스트한다.
- **Zero-Install 모바일 웹앱 (무음 시각·다국어·AI 심화 탐색):** 앱은 소리를 내지 않고(무음) 조용히 **스피커가 지금 말하고 있는 대목(`segment_idx`)에 맞춰 유물 확대 시각자료(도판 하이라이트), 큰 글씨(20pt)·다국어 실시간 자막, 구간 추천 질문 칩, 직전 해설 문맥 연동 RAG 챗봇**을 `1:N`으로 띄워준다.

### 1.1 시연용 프로토타입 vs 실제 전시관 상용 시스템 비교

| 구분 | 졸업작품 시연용 (v1.x) | 실제 전시관 상용 시스템 (v2.1) |
| :--- | :--- | :--- |
| **전시 규모** | 2개 유물 스팟 (단일 부스) | **50 ~ 200+ 전시물, 다중 전시실/층간 확장** |
| **관람객 클라이언트** | 네이티브 앱 설치 전제 (Flutter) | **Zero-Install 모바일 웹앱(PWA) — 입구 QR/NFC 1회 접속** |
| **스피커·앱 연동 철학** | 기본 해설 자율 스피커 + 앱 싱크 | **스피커(공용 기본 해설 + 구간 발행) ↔ 앱(무음 1:N 시각자료·자막·AI 챗봇)** |
| **다중 관람객 대응** | 소수 시연자 기준 | **스피커 음성 경합 0건 (다국어·연령별 다수 관람객 동시 1:N 자막·시각자료 싱크)** |
| **위치 동기화 (iOS 호환)** | 앱이 BLE 비콘 직접 스캔 | **입구 스마트 패스 BLE + 전시대 NFC 탭 + Gateway 1:N WebSocket 푸시** |
| **네트워크 및 전원** | USB-Serial 유선 브리지 | **PoE(Power over Ethernet) 단일 Cat.6 배선 + On-Premise Gateway** |
| **스피커 마운트 및 음향** | 2.2m 삼각대 스탠드 + 고정 음량 | **천장 조명 트랙(2.5~3.5m) 매립 + 주변 소음 연동 AGC(dB 보정)** |
| **콘텐츠·AI 관리** | 개발자 직접 청킹·세그먼트 작성 | **학예사 CMS 검수/승인(`segments.json` + 도판 + 청크) + 야간 OTA 배포** |
| **보안·프라이버시** | 개발용 익명 세션 | **카메라 미사용 비식별 센싱(PIPA/GDPR 준수), 익명 토큰 당일 자동 파기** |

---

## 2. Zero-Install 관람 동선 및 스피커↔앱 1:N 실시간 싱크 구조

실제 박물관 관람객의 **90% 이상은 현장에서 전용 앱을 설치하지 않으며**, iOS Safari는 Web Bluetooth를 미지원한다. 따라서 앱 설치 없이 웹으로 즉시 진입하고, **스피커의 재생 구간과 1:N으로 화면만 동기화**되도록 설계한다.

### 2.1 관람 동선 4단계
1. **무조작 1차 청각 감상 (앱 불필요):** 관람객이 유물 앞 편한 거리(`0.8~1.5m`)에 `1.5초` 정지하면 어두운 전시실 작은 캡션을 읽지 않아도 천장 초지향성 스피커가 핵심 한국어 해설(`30~40초`)을 자동 들려준다.
2. **입구 1회 웹앱 접속 (Zero-Install):** 더 자세한 시각자료나 다국어 자막, AI 질문이 필요한 관람객은 입구 QR/NFC로 모바일 웹앱(`PWA`)을 1회 열어 선호 언어(`한국어/English/日本語/中文`)와 눈높이(`어린이/일반/전문가`), 큰 글씨(`20pt`) 모드를 선택하고 입장권 패스(또는 전시대 NFC 1탭)로 연결한다.
3. **스피커 음성 ↔ 웹앱 1:N 실시간 시각자료·자막 싱크 (앱 무음):**
   - 앱은 **일절 소리를 재생하지 않고** 전시장 정숙성을 유지한다.
   - 대신 현장 스피커가 `구간 0(도입) → 구간 1(상징) → 구간 2(세부 도상) → 구간 3(기법/보존)`을 말하는 타임라인에 맞춰, 같은 유물 앞에 선 한국인 시니어 폰에는 **큰 글씨 한국어 자막 + 해당 부위 확대 도판**을, 외국인 폰에는 **영어 번역 자막 + 확대 도판**을 1:N WebSocket으로 동시에 띄운다.
4. **`Auto-Sync Lock` & 직전 해설 문맥 RAG 챗봇:**
   - 관람객이 챗봇 입력이나 확대 도판 열람 중일 때 인접 스팟으로 살짝 움직여도 화면이 강제로 바뀌지 않고 상단에 전환 배너만 표시한다.
   - 스피커가 **"오악사"**를 말한 직후 관람객이 *"방금 말한 악기 부는 사람들은 누구야?"*라고 물으면, 앱이 현재 `exhibit_id`와 `last_segment_idx`를 서버에 전달해 지시어까지 정확히 해소한다.

---

## 3. 대규모 전시장(50~200+ 스팟) 시스템 아키텍처

```mermaid
flowchart TB
    subgraph Fleet["1. Exhibition Floor (50~200+ PoE Edge Nodes)"]
        direction LR
        SENS["24GHz mmWave + 주변소음 MIC"] --> EDGE["산업용 PoE Edge Controller (자율 FSM)"]
        EDGE -->|"로컬 WAV + segment_idx"| SPK["천장 트랙 파라메트릭 스피커 (공용 기본 해설)"]
        PASS["입장권 BLE 패스 / 전시대 NFC"] --> EDGE
    end

    subgraph EdgeGW["2. Museum On-Premise Gateway (전시실별 L2/L3망)"]
        direction LR
        MQTT["Mosquitto MQTT Cluster"] <--> SYNC["1:N Playback & Segment Router"]
        CACHE["로컬 Redis (세션 TTL) + SQLite/PG 버퍼"] <--> SYNC
    end

    subgraph Cloud["3. Central CMS & RAG AI Platform"]
        direction LR
        CMS["학예사 CMS (segments.json / 확대 도판 / 검증 청크 승인)"] --> OTA["야간 OTA 동기화"]
        CMS --> VDB[("Vector DB (exhibit_id 프리필터 + BM25)")]
        API["WebSocket 1:N + SSE Gateway"] <--> VDB
        API <--> LLM["LLM + Strict Guardrail (last_segment_idx 문맥)"]
    end

    subgraph Visitor["4. Zero-Install Mobile PWA (앱 무음 · 다크 UI)"]
        direction LR
        PWA["iOS/Android 브라우저 (실시간 확대 도판 + 다국어·큰글씨 자막 + AI 챗봇)"]
    end

    EDGE <-->|"유선 PoE Ethernet (MQTT playback/segment_idx)"| MQTT
    OTA -->|"승인 WAV 및 세그먼트 배포"| EDGE
    SYNC <-->|"실시간 구간 동기화"| API
    API ==>|"WSS 1:N PLAYBACK_SYNC / SSE 답변 스트림"| PWA
```

### 3.1 1:N 스피커 구간 싱크 & 문맥 연동 RAG 시퀀스

```mermaid
sequenceDiagram
    actor V1 as 관람객 A (한국어 · 큰글씨)
    actor V2 as 관람객 B (English)
    participant Edge as PoE Edge 스피커 (#101)
    participant GW as Gateway / WS Hub
    participant RAG as Strict RAG 서버

    Edge->>V1: 1.5초 체류 감지 → 공용 한국어 기본 해설 재생 (<0.5s)
    Edge->>V2: 동일 유물 스팟 동시 청취 (음성 경합 0건)
    loop 해설 구간 진행 (segment_idx = 0 -> 1 -> 2 -> 3)
        Edge->>GW: MQTT spot/101/playback (segment_idx=2: 오악사 구간)
        par 1:N 무음 시각·자막 동시 싱크
            GW-->>V1: WSS PLAYBACK_SYNC (한국어 큰글씨 자막 + 오악사 확대 도판)
        and
            GW-->>V2: WSS PLAYBACK_SYNC (English 자막 + 오악사 확대 도판)
        end
    end
    V1->>RAG: POST /api/v1/qa/ask ("방금 말한 악기 부는 사람들은 누구야?", last_segment_idx=2)
    RAG->>RAG: exhibit_id=101 필터 + segment_idx=2 키워드 결합 검색
    RAG-->>V1: SSE 답변 ("오악사는 완함·소·피리·북·거문고를 연주하는 다섯 악사...") + 출처 배지
```

---

## 4. 전시장 음향·하드웨어 상용 설계

### 4.1 천장 조명 트랙 마운트 및 AGC(자동 음량 제어)
- **천장 트랙 `2.5~3.5m` 하향 지향:** 기존 박물관 조명 레일(트랙)에 브래킷으로 결합하고 `45°~65°` 하향 조사로 정면 `1.2m` 관람 구역에만 음향 스팟을 형성한다. 바닥 러그·흡음재와 `350Hz HPF` 사전 DSP 처리를 결합해 인접 유물 간 `>= 15 dB` 음압 격리를 유지한다.
- **실시간 주변 소음 연동 AGC:** Edge 노드의 소형 MEMS 마이크가 음성 녹음 없이 dB SPL 에너지 레벨만 로컬 연산하여, 평일 정숙 시(`45 dB`)에는 낮은 출력으로, 주말 혼잡 시(`62 dB+`)에는 자동으로 게인을 `+3 ~ +6 dB` 보정한다.
- **PoE 단일 Cat.6 배선 & Watchdog:** `IEEE 802.3at (PoE+)`로 전원과 유선 통신을 통합해 전시장 무선 혼선을 제거하며, 하드웨어 Watchdog으로 24/7 무인 자동 복구를 보장한다.

---

## 5. 학예사 CMS & 검증 RAG 거버넌스

1. **4단계 승인 워크플로우:** `초안 작성(학예사) → 검수·승인(책임 학예연구사) → 구간 타임코드(segments.json)·확대 도판·한국어 기본 WAV 생성 → Edge OTA 배포`.
2. **엄격한 그라운딩 & 지시어 문맥 결합:** 모든 검색은 `exhibit_id`와 `status="APPROVED"` 메타데이터로 사전 필터링하며, `last_segment_idx`의 주제 키워드를 자동 결합해 대명사/지시어 질문에 정확히 답한다. 오정보 질문은 `[사실 정정]`으로 교정하고 근거 없는 질문은 `[자료 미확인]`으로 거절한다.
3. **Knowledge Gap 자동 탐지:** `[자료 미확인]`으로 처리된 다빈도 질문을 주간 리포트로 집계해 학예사 대시보드에 해설 보강 대상으로 자동 등록한다.

---

## 6. 개인정보보호(PIPA/GDPR), 운영 SLA 및 배포 모드

- **비식별 센싱 및 당일 파기:** 카메라(영상) 및 음성 녹음을 저장하지 않고 물리 반사파(`mmWave`)와 dB 수치만 처리하며, 웹앱 익명 세션 ID는 폐관 시(22:00) 자동 파기한다.
- **운영 SLA 목표:** 개관 중 시스템 가용성 `>= 99.5%`, 스피커·앱 구간 싱크 지연 `< 0.5초`, SPL 격리도 `>= 15 dB`, RAG 환각 방어율 `>= 98%`.
- **AWS 클라우드 및 온프레미스 하이브리드 배포 (`webapp/Dockerfile`):**
  - 외부 npm 런타임 의존성 없이 사전 빌드된 정적 번들(`dist/`) + REST API + SSE + RFC 6455 WebSocket + `GET /api/v1/health`를 단일 Node.js 컨테이너(포트 `8787`)로 제공한다.
  - 실제 전시장에서는 On-Premise Gateway 또는 **AWS(App Runner / ECS Fargate / EC2 + ALB·CloudFront HTTPS/WSS 종단)** 환경에 동일 Docker 이미지를 배포할 수 있으며, `GEMINI_API_KEY` 환경변수 설정 시 학예 근거 기반 자연어 응답 합성까지 즉시 활성화된다.
