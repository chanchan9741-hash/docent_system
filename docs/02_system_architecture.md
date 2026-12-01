# [시스템 아키텍처 설계서] Spot-AI Docent (v1.1 · NUCLEO-G474RE 중앙제어 기준)

---

## 1. 전체 시스템 아키텍처 개요

**Spot-AI Docent (v1.1)**는 보유 중인 **`NUCLEO-G474RE (STM32G474RET6, MB1367C)`** 1장으로 2개 유물 스팟의 센서·로컬 기본 해설·완제품 초지향성 스피커를 중앙 제어하는 **Hardware & Edge Layer**, 위치·구간 실시간 싱크 및 심화 탐색을 제공하는 **Mobile App Layer**, USB-Serial 브리지와 상태 동기화를 총괄하는 **Backend & Realtime Sync Layer**, 직전 해설 문맥(`last_segment_idx`) 기반 검증 답변을 생성하는 **AI/RAG Pipeline Layer**의 4계층 구조로 설계한다.

핵심 설계 원칙은 다음 네 가지이다.
1. **초저지연·오프라인 자율 재생:** `ko_basic.wav` 기본 해설(`30~40초`)은 `NUCLEO-G474RE`의 로컬 저장소(`SPI2 MicroSD` 또는 `DFPlayer Mini ×2`)에서 직접 출력하므로, 노트북 USB 연결이나 서버 응답이 끊겨도 `0.5초` 이내에 한국어 기본 해설이 끊김 없이 재생된다.
2. **스피커–앱 1:N 비충돌 실시간 싱크:** 스피커는 공용 한국어 기본 해설을 재생하며 `segment_idx`를 발행하는 현장 허브 역할을 하고, 다국어 번역·큰 글씨(20pt)·확대 이미지·추천 칩은 BLE로 체크인한 각 관람객 앱으로 1:N WebSocket 푸시하여 다수 관람객 동시 진입 시 음성 경합을 원천 제거한다.
3. **`Auto-Sync Lock` 기반 UX 보호:** 관람객이 챗봇 질의 또는 상세 설명 열람 중일 때는 인접 스팟 BLE가 포착되어도 강제 화면 전환을 막고 상단 전환 배너만 노출한다.
4. **엄격한 문맥 연동 RAG 그라운딩:** 검색 시 `exhibit_id` 메타데이터 프리필터링을 강제하고, 직전 스피커 해설 구간 스크립트(`last_segment_idx`)를 함께 주입해 지시어 질문(*"방금 말한 봉황은 뭐야?"*)까지 정확히 해소한다.

```mermaid
flowchart TB
    subgraph Edge["1. Hardware & Edge Layer (NUCLEO-G474RE 중앙제어)"]
        RADAR["24GHz mmWave 센서 x2\n(HLK-LD2410C — 거리·정지 감지)"] --> MCU["NUCLEO-G474RE 중앙제어 보드\n(STM32 4상태 FSM + 내장 DAC PA4/PA6)"]
        CACHE["SPI MicroSD (WAV 캐시)\n(SPI2 · 또는 DFPlayer Mini x2)"] --> MCU
        MCU -->|"10uF DC 차단 + 350Hz HPF DSP"| AUX["3.5mm AUX 아날로그 출력"]
        AUX --> SPK["완제품 초지향성 스피커 x2\n(안 A/B 선택 · 45°~60° 하향)"]
        BEACON["ESP32-C3 BLE 비콘 x2\n(고정 UUID + Minor=101/102)"]
    end

    subgraph Mobile["2. Mobile App Layer (Flutter 관람객 앱)"]
        SCAN["BLE 스캐너 & 존 판정\n(RSSI EMA + 히스테리시스 + Auto-Sync Lock)"] --> UI["자동 유물 카드 & 실시간 싱크 UI\n(큰 글씨·다크모드·다국어 자막·확대 이미지)"]
        SCAN --> CHAT["RAG AI 도슨트 챗봇\n(추천 칩·음성 STT·텍스트 / 직전 해설 문맥)"]
        UI --> UX["UX 보호 & 접근성 제어\n(대화 중 전환 배너 · 수동 1탭 유물 선택)"]
    end

    subgraph Backend["3. Backend & Realtime Sync Layer"]
        BRIDGE["USB-Serial -> Mosquitto MQTT\n(ST-LINK VCP -> Python 브리지)"]
        API["FastAPI Core Server\n(REST Check-in + WebSocket 1:N + SSE)"]
        DB[("PostgreSQL / SQLite\n(EXHIBIT, NARRATION_SEGMENT,\nUSER_SESSION, PRESENCE_EVENT, QA)")]
        BRIDGE <--> API <--> DB
    end

    subgraph AI["4. AI / RAG Pipeline Layer"]
        STT["음성 인식 STT 엔진 (Whisper)"]
        VDB[("Vector DB + Hybrid Search\n(ChromaDB/Qdrant + BM25, exhibit_id 프리필터)")]
        LLM["LLM + Strict Guardrail\n(검증 근거 · 직전 해설 지시어 해소 · 출처 강제)"]
        STT --> VDB --> LLM
    end

    BEACON -.->|"BLE Advertise (RSSI 측정)"| SCAN
    MCU -->|"USB-Serial -> MQTT (presence / playback)"| BRIDGE
    SCAN -->|"REST Check-in & WS 구독"| API
    API ==>|"WS 1:N Push (자막·확대 이미지 싱크)"| UI
    CHAT -->|"질문 요청 (exhibit_id + last_segment_idx)"| API
    API --> STT
    LLM ==>|"SSE 답변 스트리밍 + 검증 출처 카드"| CHAT
```

---

## 2. 핵심 동작 시퀀스

### 2.1 시퀀스 1: 무조작 기본 해설 자율 재생 (앱 미설치 관람객 포함)
관람객이 스마트폰 앱 없이 유물 앞 `0.8~1.5m` 구역에 `1.5초` 정지하면, `NUCLEO-G474RE`가 서버 응답이나 노트북 브리지 상태를 기다리지 않고 즉시 로컬 `ko_basic.wav`를 완제품 초지향성 스피커로 송출하며 현재 재생 구간(`segment_idx`)을 발행한다.

```mermaid
sequenceDiagram
    actor Visitor as 관람객 (앱 미설치 포함)
    participant Edge as NUCLEO-G474RE + 완제품 스피커
    participant Broker as USB 브리지 / MQTT Broker
    participant Server as FastAPI Backend

    Visitor->>Edge: 유물 앞 0.8~1.5m 정지 (Dwell Time 1.5초 충족)
    Edge->>Visitor: 서버 대기 없이 로컬 ko_basic.wav 초지향성 즉시 재생 (<0.5s)
    Edge->>Broker: USB-Serial -> Publish spot/{exhibit_id}/presence (DETECTED)
    Broker->>Server: 체류 이벤트 전달 및 방문 로그 기록
    loop 해설 재생 중 (구간 전환 시마다 발행)
        Edge->>Broker: Publish spot/{exhibit_id}/playback (PLAYING, segment_idx, elapsed_ms)
        Broker->>Server: 현재 스팟 활성 구간 갱신 (WS 싱크 대비)
    end
    Visitor->>Edge: 해설 완주 또는 2초 이상 스팟 이탈
    Edge->>Broker: Publish spot/{exhibit_id}/playback (state=IDLE)
    Broker->>Server: 체류 종료 시간(dwell_seconds) 기록
```

### 2.2 시퀀스 2: 스피커 ↔ 다수 앱 1:N 위치·재생 실시간 싱크 및 `Auto-Sync Lock`
동일 유물 앞에 한국인 시니어(`한국어·큰글씨`)와 외국인(`English`)이 동시에 진입하면 각 앱이 `ESP32-C3` 비콘을 스캔해 체크인하고, 스피커에서 발행한 `segment_idx`를 기준으로 각 앱 화면에 1:N 실시간 자막·확대 이미지·추천 칩이 동기화된다.

```mermaid
sequenceDiagram
    participant Beacon as ESP32-C3 BLE 비콘 (Minor=101)
    participant Edge as NUCLEO-G474RE (스피커)
    participant AppA as 앱 A (한국어·큰글씨)
    participant AppB as 앱 B (English)
    participant Server as MQTT / FastAPI Backend

    Beacon-->>AppA: 고정 BLE 비콘 송출 (Minor=101, 200ms)
    Beacon-->>AppB: 고정 BLE 비콘 송출 (Minor=101, 200ms)
    AppA->>AppA: RSSI EMA + 히스테리시스 존 판정
    AppA->>Server: POST /api/v1/presence/checkin & WS 구독
    AppB->>AppB: RSSI EMA + 히스테리시스 존 판정
    AppB->>Server: POST /api/v1/presence/checkin & WS 구독
    Server-->>AppA: WS Push (EXHIBIT_SYNC: 한국어 유물 카드)
    Server-->>AppB: WS Push (EXHIBIT_SYNC: English Card)

    Edge->>Server: USB-Serial -> spot/{exhibit_id}/playback (PLAYING, segment_idx=1: 봉황)
    par 1:N 비충돌 동시 싱크 (음성 충돌 0건)
        Server-->>AppA: WS Push PLAYBACK_SYNC (큰글씨 한국어 자막 + 봉황 확대 이미지 + 추천 칩)
    and
        Server-->>AppB: WS Push PLAYBACK_SYNC (영어 번역 자막 + 봉황 확대 이미지 + 추천 칩)
    end
    Note over AppA,AppB: 챗봇 대화 또는 상세 스크롤 중 타 스팟 이동 시 Auto-Sync Lock 유지 및 상단 전환 배너만 표시
```

### 2.3 시퀀스 3: 위치·직전 해설 문맥 연동 RAG AI 도슨트 질의응답
관람객이 추천 질문 칩이나 음성/텍스트로 질문하면 `exhibit_id` 프리필터링과 함께 직전 스피커 해설 구간(`last_segment_idx`) 스크립트를 주입해 지시어 질문까지 정확히 답변한다.

```mermaid
sequenceDiagram
    actor Visitor as 관람객
    participant App as Mobile App (위치·재생 연동)
    participant API as FastAPI Server
    participant STT as Whisper STT
    participant VDB as Vector DB (학예 검증 DB)
    participant RAG as Hybrid Retriever + LLM

    Visitor->>App: 추천 칩 탭 또는 음성/텍스트 질문 ("방금 말한 봉황은 무슨 뜻이야?")
    App->>API: POST /api/v1/qa/ask (exhibit_id, last_segment_idx, lang, level, audio/text)
    opt 음성 입력인 경우
        API->>STT: 오디오 전사 요청
        STT-->>API: 질문 텍스트 반환
    end
    API->>VDB: Metadata Filter(exhibit_id) + Hybrid Search (BM25 + Dense Top-K=5)
    VDB-->>RAG: 검증된 청크 + 출처 메타데이터 반환
    RAG->>RAG: 직전 해설 구간 스크립트(last_segment_idx) + Strict Grounding 프롬프트 주입
    RAG-->>App: SSE 스트리밍 (답변 텍스트 + citations 출처 카드)
    API->>API: qa_interaction 로그 저장 (last_segment_idx 포함)
```

---

## 3. 레이어별 상세 설계 및 기술 스택

### 3.1 Edge & Hardware Layer (`NUCLEO-G474RE` 중앙제어 + 완제품 스피커)

#### 제어기 구성 비교 및 최종 선정
| 구성안 | 하드웨어 구조 | 장점 | 단점 및 채택 여부 |
| :--- | :--- | :--- | :--- |
| **안 1: 보유 `NUCLEO-G474RE` 중앙제어** | 보유 `NUCLEO-G474RE` 1장(`0원`) + `HLK-LD2410C ×2` + `SPI2 MicroSD`(또는 `DFPlayer Mini ×2`) + 내장 DAC(`PA4`/`PA6`) + `ESP32-C3 ×2` + `USB ST-LINK VCP` | **제어부 총 `24,860원`**(기존 대비 85% 절감), 공유기/외부 DAC/추가 어댑터 불필요, USB 유선 직결로 전시장 무선 혼선 원천 차단 | STM32CubeIDE C 펌웨어 작성 및 스팟 간 1.8m UART/AUX 연장 배선 필요 — **초저예산·고신뢰 최종 채택** |
| **안 2: `RPi Zero 2 WH` + `PCM5102A ×2`** | 스테이션당 `Zero 2 WH` + I2S DAC + MicroSD + 공유기 각각 독립 배치 | Python 단일 코드로 개발이 빠르고 보드 간 유선 배선 불필요 | 제어부 비용만 약 15~20만 원대 소요 — **보유 보드 활용 원칙에 따라 대안 보류** |

#### 단일 센서(`HLK-LD2410C`) 거리·재실 통합 감지 및 ToF 제거 근거
- **선정 사양:** `Hi-Link HLK-LD2410C` (24GHz mmWave 레이더, **2.54mm 표준 핀헤더형**) × 2개 → `NUCLEO-G474RE`의 **`USART1`(유물 A)**과 **`USART3`(유물 B)**에 각각 직결.
- **중복 ToF(`VL53L1X`) 제거:** `HLK-LD2410C`가 단일 10Hz UART 프레임에서 정지 인체 호흡 에너지(`Static Energy`)뿐 아니라 cm 단위 정밀 타깃 거리(`0.8~1.5m`)까지 함께 출력하므로, 별도 ToF 모듈(`22,000원`)을 제거하고도 `(0.8m <= distance <= 1.5m) AND (static_presence == True)`의 `1.5초(Dwell Time)` 조건을 안정적으로 판정한다.

#### Edge Node 4상태 자율 상태 머신 (`STM32 C / FSM`)
```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> APPROACHING: "HLK-LD2410C 0.8~1.5m 진입 및 정지 감지"
    APPROACHING --> IDLE: "1.5초 미만 이탈 (단순 통행)"
    APPROACHING --> PLAYING_BASIC: "Dwell 1.5초 충족 (로컬 즉시 재생 + MQTT 구간 발행)"
    PLAYING_BASIC --> COOLDOWN: "해설 완주 또는 2초 이상 스팟 이탈 (MQTT IDLE 발행)"
    COOLDOWN --> IDLE: "쿨다운 5초 종료 및 완전 퇴장"
```

#### 내장 12-bit DAC 직결 (`PA4`/`PA6`) · 핀 충돌 회피 · 완제품 스피커 연동
- **핀 충돌 회피 (`PA5 / LD2`):** `NUCLEO-G474RE`(MB1367C)에서 `PA5(DAC1_OUT2, D13)`는 보드 녹색 사용자 LED(`LD2`) 회로와 연결되어 아날로그 신호에 부하·간섭이 발생한다. 따라서 깨끗한 2채널 출력을 위해 유물 A는 **`PA4 (DAC1_OUT1, A2)`**, 유물 B는 **`PA6 (DAC2_OUT1, D12)`**를 사용하며, 각 핀에 `10µF` 커플링 커패시터를 직렬 연결해 DC 오프셋(`1.65V`)을 제거한 뒤 완제품 스피커 `3.5mm AUX`에 직결한다.
- **로컬 오디오 저장 (`SPI2` vs `DFPlayer Mini`):** `PA6`가 DAC2 출력 전용이므로 `SPI1`과 겹치지 않는 **`SPI2(PB13/14/15)`**에 `SPI MicroSD` 모듈 1개(`2,000원`)를 연결해 유물 A·B의 `22.05kHz` 모노 WAV를 저장하고 `DMA → DAC`로 출력한다. STM32 FatFs·DMA WAV 구현 부담을 줄이려면 **`DFPlayer Mini` 호환 모듈 2개**(`~6,000원`, 순증 `+4,000원`)로 교체해 UART 명령 1줄로 스피커 AUX를 바로 구동할 수도 있다.
- **BLE 비콘 (`ESP32-C3 SuperMini` × 2):** `NUCLEO-G474RE`에는 BLE가 없으므로 각 유물 옆에 초저가 `ESP32-C3 SuperMini` 2개를 배치해 고정 iBeacon(`Minor=101/102`, `TX Power -12 ~ -20 dBm`, `200ms` 주기)을 송출한다.
- **완제품 음향 배치 및 DSP 전처리:** 스탠드 상단 `2.1~2.3m` 높이에서 `45°~60°` 하향 각도로 설치해 뒷벽 반사를 막고, `ko_basic.wav` 생성 시 FFmpeg로 **`350Hz High-Pass Filter` + `1~4kHz +3dB EQ` + `Compressor`**를 사전 적용한다.

---

### 3.2 Mobile App Layer

#### 프레임워크 선정 비교
| 프레임워크 | BLE 스캔 안정성 | 음성 녹음 & WebSocket | 결정 및 사유 |
| :--- | :---: | :---: | :--- |
| **Flutter (`flutter_blue_plus`)** | iOS/Android 모두 안정적 제어 | `record` + `web_socket_channel` 검증됨 | **최종 권장:** 단일 코드로 iOS/Android 실기기 시연 및 다크·큰 글씨(20pt) UI 구현 |
| React Native | 라이브러리(`ble-plx`) OS 권한 대응 가능 | 안정적 | Flutter 대비 네이티브 브리지 설정 번거로움 |
| 모바일 웹 (PWA) | **iOS Safari에서 Web Bluetooth 미지원** | 제한적 | iOS 심사위원 단말기 BLE 위치 연동 불가로 배제 |

#### BLE RSSI 노이즈 제거 및 `Auto-Sync Lock` 제어
1. **지수 이동 평균 (EMA):** `rssi_filtered = 0.3 * rssi_new + 0.7 * rssi_prev`
2. **히스테리시스(Hysteresis) 존 전환:** 진입 `>= -65 dBm` (2회 연속) 또는 인접 스팟 대비 `+6 dB` 우위 시 전환, 이탈 `<= -75 dBm` (3초 지속) 시 해제.
3. **`Auto-Sync Lock`:** 사용자가 챗봇 입력 중이거나 상세 내용을 스크롤 중일 때는 강제 화면 전환을 잠그고 상단에 전환 배너(`현재 유물 B 근처에 있어요 → 전환하기`)만 표시한다.

---

### 3.3 Backend, Realtime Sync & Data Model

#### 기술 스택 & USB-Serial 브리지
- **USB-Serial → MQTT 브리지 (`0원`):** `NUCLEO-G474RE` 내장 ST-LINK/V3E USB 가상 시리얼 포트(`LPUART1`, 115200bps)로 JSON 이벤트를 송출하면 시연 노트북의 경량 Python `pyserial → Mosquitto` 브리지가 즉시 토픽을 발행한다(추가 Wi-Fi 모듈·부스 공유기 불필요).
- **백엔드·DB:** `FastAPI` (REST + 1:N WebSocket + SSE) + `Eclipse Mosquitto` + `PostgreSQL / SQLite` + `ChromaDB / Qdrant`.

#### 통신 인터페이스 명세
| 채널 | 경로 / 토픽 | 방향 | 페이로드 요약 |
| :--- | :--- | :---: | :--- |
| **MQTT** | `spot/{exhibit_id}/presence` | Edge → Server | `{"state": "DETECTED" \| "LEFT", "distance_cm": 115, "ts": ...}` |
| **MQTT** | `spot/{exhibit_id}/playback` | Edge → Server | `{"state": "PLAYING" \| "IDLE", "segment_idx": 1, "elapsed_ms": 10500}` |
| **REST** | `POST /api/v1/presence/checkin` | App → Server | `session_id`, `exhibit_id`, `preferred_lang`, `preferred_level`, `large_text_mode`, `rssi` (TTL 15초) |
| **REST** | `GET /api/v1/exhibits/{exhibit_id}` | App → Server | 유물 기본 상세, 큰 글씨 요약, 고해상도 이미지, 추천 질문 목록 |
| **REST** | `POST /api/v1/qa/ask` | App → Server | `exhibit_id`, `last_segment_idx`, `lang`, `level`, 음성/텍스트 질문 (SSE 스트리밍 응답) |
| **REST** | `GET /api/v1/admin/analytics` | Admin → Server | 유물별 체류 수, 평균 체류시간, `synced_app_count`, 언어 분포, Top FAQ |
| **WS** | `WS /ws/visitor/{session_id}` | Server ↔ App | 유물 카드 전환(`EXHIBIT_SYNC`) 및 구간 자막·확대 이미지·추천 칩(`PLAYBACK_SYNC`) 1:N 푸시 |

#### 데이터 모델 (ER Diagram v1.1)
```mermaid
erDiagram
    EXHIBIT ||--o{ NARRATION_SEGMENT : "has_segments"
    EXHIBIT ||--o{ CURATOR_DOC : "documented_by"
    EXHIBIT ||--o{ PRESENCE_EVENT : "logs"
    EXHIBIT ||--o{ QA_INTERACTION : "receives"
    USER_SESSION ||--o{ QA_INTERACTION : "asks"

    EXHIBIT {
        string exhibit_id PK
        string title_ko
        string title_en
        string era
        string beacon_minor
        string audio_file_path
        string summary_ko
        string summary_en
    }
    NARRATION_SEGMENT {
        int segment_id PK
        string exhibit_id FK
        int segment_idx
        int start_ms
        int end_ms
        text script_ko
        text script_en
        string detail_image_url
        string suggested_keywords
    }
    USER_SESSION {
        string session_id PK
        string preferred_lang
        string preferred_level
        boolean large_text_mode
        string current_exhibit_id
        datetime last_checkin_at
    }
    PRESENCE_EVENT {
        int event_id PK
        string exhibit_id FK
        datetime entered_at
        int dwell_seconds
        int synced_app_count
    }
    QA_INTERACTION {
        int qa_id PK
        string exhibit_id FK
        string session_id FK
        int last_segment_idx
        string lang
        string level
        text question_text
        text answer_text
        string cited_sources
        datetime created_at
    }
    CURATOR_DOC {
        string doc_id PK
        string exhibit_id FK
        string source_title
        string section
        text chunk_content
    }
```

---

### 3.4 AI / RAG Docent Pipeline
1. **원천 데이터 & 청킹:** 국립중앙박물관 e뮤지엄 해설, 발굴조사 보고서 요약, 국가유산청 공식 설명서를 `400~600 토큰`(Overlap 80)으로 분할하고 `exhibit_id`, `source_title`, `section` 메타데이터를 부여한다.
2. **직전 해설 문맥 결합 (`last_segment_idx`) + 4단계 환각 방어:**
   - **Metadata Pre-Filtering:** 검색 시 `where={"exhibit_id": current_exhibit_id}`를 강제해 타 유물 혼입 차단.
   - **Heard-Context Query Expansion:** `last_segment_idx` 구간 스크립트를 검색 쿼리 및 프롬프트 문맥에 주입해 *"방금 말한 악기 부는 사람"* 같은 지시어 질문 해소.
   - **Dense + BM25 Hybrid Search:** 고유명사(`능산리 사지`, `오악사`, `상감기법`) 정밀 일치율 향상.
   - **Strict Grounding Prompt:** 근거 부족 시 답변 거절, 잘못된 시대/출토지 전제 정정, `citations` 출처 배지 강제 반환.

---

## 4. 주요 기술 리스크 및 예외 상황 대응 설계

| 예외 상황 / 리스크 | 발생 시나리오 | 시스템 대응 설계 |
| :--- | :--- | :--- |
| **1. 다중 관람객 동시 진입** | 한국인 시니어와 외국인 관람객이 유물 A 앞에 동시에 서 있는 경우 | 스피커는 공용 한국어 기본 해설만 송출하고, 각 관람객 앱으로 언어·눈높이별 자막·확대 이미지를 **1:N 동시 푸시**해 음성 충돌 원천 차단 |
| **2. 단순 통행자 오작동** | 관람객이 유물 앞을 보지 않고 빠르게 지나가는 경우 | `HLK-LD2410C` 유효 거리(`0.8~1.5m`) + `1.5초` Dwell Time + `5초` 쿨다운 적용으로 오작동률 `< 5%` 달성 |
| **3. 노트북/서버 연결 해제** | 시연 중 노트북 USB 브리지 케이블이 빠지거나 서버가 응답하지 않는 경우 | `NUCLEO-G474RE`가 로컬 `SPI2 MicroSD`(또는 `DFPlayer Mini`)에서 서버 대기 없이 `0.5초` 내 자율 재생, 브리지 재연결 시 MQTT 자동 복구 |
| **4. 챗봇 입력 중 화면 이탈** | 유물 A 질문 작성 중 한 걸음 옆(유물 B 방향)으로 비켜선 경우 | `Auto-Sync Lock` 활성화로 강제 화면 전환 0회 보장, 상단 전환 배너만 노출 |
| **5. RAG 범위 외·함정 질문** | *"신라 경주 2000년 발견 맞나요?"* 또는 경매가 질문 | `last_segment_idx` 문맥 + 검증 자료로 *"1993년 부여 능산리 사지(백제)"* 정정 또는 *"보유 자료 미확인"* 안전 거절 |

---

## 5. 하드웨어 BOM(완제품 스피커 2안) 및 검증·테스트 계획

### 5.1 공통 제어부 BOM (보유 `NUCLEO-G474RE` 기준, 완제품 스피커 제외)

| 구분 | 품목 및 모델명 | 핵심 사양 / 선정 이유 | 수량 (1/2스팟) | 예상 단가 | 1스팟 소계 | 2스팟 소계 |
| :--- | :--- | :--- | :---: | ---: | ---: | ---: |
| **메인 MCU** | **NUCLEO-G474RE** (`STM32G474RET6`, 보유) | 센서 파싱 + 내장 DAC 2ch(`PA4`/`PA6`) WAV 출력 + ST-LINK USB VCP 직결 | 1 / 1 | **0원** *(보유)* | 0원 | 0원 |
| **접근·재실 센서** | **Hi-Link HLK-LD2410C** | 24GHz mmWave 거리(`0.8~1.5m`) + 정지 호흡 동시 감지 (`USART1`/`USART3`, ToF 대체) | 1 / 2 | 6,930원 | 6,930원 | 13,860원 |
| **오디오 저장** | **SPI MicroSD 카드 모듈 (`SPI2`)** | 유물 A·B `ko_basic.wav` 통합 저장 (`PB13/14/15`, 기존 SD카드 재활용 기준) | 1 / 1 | 2,000원 | 2,000원 | 2,000원 |
| **BLE 위치 비콘** | **ESP32-C3 SuperMini** | 전시물 A·B 고정 iBeacon 송출 (`Minor=101/102`, 알리 직구 기준) | 1 / 2 | 3,000원 | 3,000원 | 6,000원 |
| **오디오 연결** | 3.5mm AUX 케이블 + 10µF 커패시터 + 점퍼선 | `PA4`/`PA6` DAC DC 오프셋 차단 및 완제품 스피커 AUX 직결 | 1식 | 일괄 | 2,000원 | 3,000원 |
| **제어부 소계** | — | **초지향성 스피커 본체 제외 필수 제어·센서·비콘 전체** | — | — | **13,930원** | **24,860원** |

> **[펌웨어 간소화 선택 옵션: `DFPlayer Mini × 2`]** STM32 FatFs + DMA DAC 오디오 디코딩 부담을 줄이려면 `SPI MicroSD` 모듈(`2,000원`) 대신 **`DFPlayer Mini` 호환 모듈 2개(개당 ~3,000원, 순증 +4,000원)**를 연결해 UART 명령 1줄로 MP3를 재생하고 완제품 스피커 3.5mm AUX에 직결한다. *(제어부 2스팟 `28,860원`)*

### 5.2 완제품 초지향성 스피커 2안 비교 및 전체 예산 총합

| 선택안 | 완제품 스피커 규격 | 대당 단가 | 1스팟 총액 | 2스팟 총액 | 비고 및 선정 기준 |
| :--- | :--- | ---: | ---: | ---: | :--- |
| **안 A · 보급형 조립완료형** | 알리/타오바오 소형 조립완료 모듈형 (`3.5mm AUX` + 전용 전원 포함) | ~80,000원 | **93,930원** | **184,860원** | 납땜·변조 디버깅 없이 최소 예산(`18.5만 원대`)으로 즉시 AUX 연결 |
| **안 B · 상용 케이스 마감형** | 타오바오/1688 `G-19` 계열 완제품 (케이스 마감·`3.5mm AUX`·어댑터 포함) | ~140,000원 | **153,930원** | **304,860원** | 전시회 외관 마감·지향성·음압 가장 안정적 **(졸업작품 권장)** |
| **선택 추가 (필요 시)** | MicroSD 32GB 신규(`+6,000`) / ESP32-C3 국내구매(`+3,000`) / DFPlayer(`+4,000`) | — | — | `+4,000~13,000원` | 부속품 미보유 및 국내 빠른 배송 선택 시 반영 |

- **핀 충돌 회피 주의:** `NUCLEO-G474RE`의 `PA5(DAC1_OUT2)`는 보드 LED(`LD2`)와 연결되어 있으므로 오디오 DAC는 반드시 **`PA4`·`PA6`**에, MicroSD는 **`SPI2(PB13/14/15)`**에 연결한다.
- **선행 검증 전략:** 해외직구 스피커(1~2주) 도착 전에는 일반 3.5mm 유선 스피커로 `NUCLEO → 시리얼 → 앱 자막·RAG 싱크` 전체 흐름을 먼저 완성한 뒤 스피커만 교체한다.

### 5.3 정량 검증 및 테스트 계획

| 테스트 항목 | 테스트 방법 및 절차 | 합격 기준 (Pass Criteria) |
| :--- | :--- | :--- |
| **1. 초지향성 음압 분포 (SPL) 측정** | 1kHz 음성 트랙 재생 중 소음계로 5개 지점(정면 1.2m, 좌·우 1.0m, 좌·우 1.5m) 각 5회 평균 측정 | 정면 `1.2m` 기준 좌·우 `1.0m` 지점 음압이 **최소 `12~15 dB` 이상 감소** |
| **2. 단일 센서(`LD2410C`) & 자율 재생 지연** | (A) 정위치 1.5초 정지 20회 / (B) 1.0 m/s 통과 30회 / (C) 15초 부동자세 10회 / (D) USB 브리지 해제 | (A) 감지 `>= 95%`, 지연 `< 0.5s` / (B) 오작동 `< 5%` / (C) 중단 `0회` / (D) 오프라인 자율 재생 |
| **3. BLE 존 전환 & 1:N 자막 싱크** | 한국어(큰글씨) 앱 + English 앱 동시 배치 후 A ↔ B 왕복 20회 및 챗봇 중 이동 테스트 | 존 전환 일치율 `>= 95%`, 1:N 싱크 `< 0.5s`, 대화 중 강제 이탈 `0회` |
| **4. 문맥 RAG 정확도 및 환각 방어** | 유물 2종 대상 정상 15 + 지시어 문맥(`last_segment_idx`) 5 + 함정/범위 외 10 (총 30문항) 채점 | TTFT `< 1.5s`, **사실 정확도 & 환각 방어율 `>= 95%`** |
