<p align="right">
  <a href="./README.md">🇰🇷 한국어</a> | <a href="./README.en.md">🇺🇸 English</a> | <b>🇯🇵 日本語</b>
</p>

# Spot-AI Docent（スポットAIドーセント）

> **展示室内の超指向性スピーカーが流す解説区間（`segment_idx`）に合わせ、スマートフォンのWebアプリは無音のまま拡大図版・多言語/大文字字幕・文脈連動Strict RAGのQ&Aを1:Nでリアルタイム同期するスマートミュージアムシステム**

![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=111)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24_(Zero--Dep_WS%2FSSE)-339933?logo=nodedotjs&logoColor=white)
![Strict RAG](https://img.shields.io/badge/AI-Strict_RAG_%2B_Context-C5A059)
![Docker](https://img.shields.io/badge/Deploy-Docker_Ready-2496ED?logo=docker&logoColor=white)

---

## 1. 課題と解決アプローチ

| 従来の展示案内の課題 | Spot-AI Docent の解決策 |
| :--- | :--- |
| **イヤホン・専用音声ガイド端末への依存**による貸出・衛生管理コスト | 展示物前方 `0.8〜1.5m` に `1.5秒` 滞在すると天井の**超指向性（パラメトリック）スピーカー**が共用韓国語解説を自律再生（`< 0.5秒`） |
| **QRスキャンの煩わしさ**と一方向解説による鑑賞体験の中断 | インストール不要のWebアプリが**スピーカーの再生区間（`segment_idx` 0〜3）へ自動1:N同期**し、即座に深掘り質問が可能 |
| **暗い展示室での小さなキャプション疲労**と多言語・高齢者対応の難しさ | アプリは**完全無音**で動作し、**部位別自動ズームSVG図版**・**4言語（`KO/EN/JA/ZH`）×3段階字幕**・**20pt大文字・高コントラストUI**を提供 |
| **複数観覧者の同時利用による音声競合**と移動時の強制画面遷移 | スピーカーは共用1トラックのみ再生（音声競合0件）。**`Auto-Sync Lock`** により質問入力中の強制遷移を防ぎ上部バナーのみ表示 |

---

## 2. システムアーキテクチャ

```mermaid
flowchart LR
    Edge["PoE Edgeノード / シミュレータ (mmWave滞在検知 + 超指向性スピーカー)"] -->|"PLAYBACK_SYNC / segment_idx 0..3"| Hub["Node.jsハブサーバー (HTTP · RFC6455 WS · SSE)"]
    Hub -->|"WSS 1:N 無音ブロードキャスト"| App["観覧者モバイルWebアプリ (拡大図版 · 多言語/大文字字幕 · Auto-Sync Lock)"]
    App -->|"質問 + lastSegmentIdx"| Rag["Strict RAGエンジン (exhibit_idフィルタ · 事実訂正 · 引用表示)"]
    Rag -->|"SSEトークンストリーミング"| App
    Cms["学芸員管制ダッシュボード (1:N同期監視 · Knowledge Gap · CMS)"] <-->|"REST API"| Hub
```

---

## 3. 主な実装機能（`webapp/`）

1. **スピーカー区間連動 1:N 無音ビジュアル・字幕シンク**
   - 4種類の展示遺物（百済金銅大香炉、高麗青磁象嵌雲鶴文梅瓶、金銅弥勒菩薩半跏思惟像、新羅金冠）ごとに **4区間のタイムライン（`segmentIdx` 0〜3）** を搭載
   - [ExhibitVisualStage.tsx](webapp/src/components/ExhibitVisualStage.tsx)：解説中の部位に合わせてSVG `viewBox` を自動ズームし、スポットライトリングとコールアウトチップを切替
   - [VisitorGuide.tsx](webapp/src/components/VisitorGuide.tsx)：`KO / EN / JA / ZH` × `こども / 一般 / 専門家` の字幕、**20pt大文字**トグル、ダーク/ライトテーマ切替に対応
2. **`Auto-Sync Lock` によるUX保護**
   - 質問入力中や詳細閲覧中に隣接展示物へ近づいても画面を強制切替せず、「近くに別の展示物があります → 切替」バナーのみを表示
3. **直前解説文脈（`lastSegmentIdx`）連動 Strict RAG AIドーセント**
   - [ragEngine.mjs](webapp/shared/ragEngine.mjs)：「さっき言っていた楽器を吹く人たちは誰？」のような指示語質問に対し、現在の再生区間キーワードを自動結合して回答
   - `exhibit_id` 事前フィルタリング、プロンプトインジェクション防御、誤認識訂正（`FACT_CORRECTED`）、根拠外質問の拒否（`OUT_OF_SCOPE` + Knowledge Gap自動記録）、出典表示を実装
4. **展示室シミュレータ＆学芸員CMS管制ダッシュボード**
   - [HallSimulator.tsx](webapp/src/components/HallSimulator.tsx)：`1.5秒滞在`、`区間1〜4ジャンプ`、`隣接移動（Lockテスト）`、`0.7秒通過（誤作動遮断）`、`混雑AGC`、`離脱` イベントをリアルタイム検証
   - [AdminDashboard.tsx](webapp/src/components/AdminDashboard.tsx)：展示別同期台数、Knowledge Gap、学芸員検証資料の即時RAG反映（OTAバージョン更新）を提供

---

## 4. 問題解決事例（STAR）

### 事例 1. 多言語観覧者の音声競合解消と 1:N 無音リアルタイム図版・字幕同期
- **S (Situation · 状況):** 複数言語圏・年齢層の観覧者が同じ展示物の前に同時に立つ場面では、スピーカー言語を個人別に切り替えると音声が衝突し、逆にスマートフォンからTTS音を鳴らすと静かな展示環境を損なう課題がありました。
- **T (Task · 課題):** スピーカーとモバイルアプリの役割を明確に分離して**音声競合ゼロ**を実現しつつ、スピーカーの解説進行に合わせて拡大図版と個別字幕を **1:N でリアルタイム同期**する必要がありました。
- **A (Action · 行動):** スピーカーは `1.5秒` 滞在検知（`0.7秒` 通過は遮断）で共用韓国語解説を区間 0〜3 で自律再生させ、[server/index.mjs](webapp/server/index.mjs) を外部npmパッケージなしの Node.js 標準機能のみで HTTP + RFC 6455 WebSocket + SSE ハブとして構築し `PLAYBACK_SYNC(segmentIdx)` を配信しました。フロントエンドではアプリ音声を完全削除し、SVG自動ズーム・4言語×3段階×20pt大文字字幕・`Auto-Sync Lock` を実装しました。
- **R (Result · 結果):** `node server/smoke-test.mjs` の全7項目テスト（WS `segmentIdx=2` 同期、`PASS_BY` フィルタ、`MOVE_NEARBY`、`/api/v1/health`、`dist/` 配信）に合格し、`npm install` 不要の単一コマンド起動とPC–モバイルホットスポットでの1:N同期を確認しました。

### 事例 2. 指示語を含む追質問への文脈追従とハルシネーション抑止 Strict RAG
- **S (Situation · 状況):** 観覧者は解説を聞きながら「さっき触れていた〜は何？」と主語を省略した指示語質問を行うことが多く、無状態RAGでは文脈を取りこぼすほか、根拠のない誤答（ハルシネーション）リスクがありました。
- **T (Task · 課題):** 現在のスピーカー再生区間の文脈を自動注入しつつ、学芸員承認済み資料のみを根拠に回答・誤前提訂正・知識ギャップ記録を行う **Strict RAG** を構築する必要がありました。
- **A (Action · 行動):** [ragEngine.mjs](webapp/shared/ragEngine.mjs) に `exhibit_id` 事前フィルタリング、指示語パターン検出時の `lastSegmentIdx` キーワード結合、インジェクション防御、`FACT_CORRECTED` 訂正、`OUT_OF_SCOPE` 拒否と Knowledge Gap 自動記録、CMS即時反映を実装しました。
- **R (Result · 結果):** スモークテストにて `lastSegmentIdx=2` 連動の指示語質問応答（五楽士）、誤前提訂正、範囲外質問の Knowledge Gap 記録および CMS 資料追加の即時反映まで E2E 検証を完了しました。

---

## 5. 技術スタック

| 領域 | 採用技術 |
| :--- | :--- |
| **Frontend** | React 18, TypeScript 5.6, Vite 6, Custom SVG Visual Zoom Stage, Lucide Icons, Web Speech API (STT) |
| **Backend** | Node.js 24 標準モジュールベース HTTP + RFC 6455 WebSocket + SSE サーバー（**外部ランタイムnpm依存ゼロ**） |
| **AI / RAG** | `exhibit_id` 事前フィルタ + `lastSegmentIdx` 文脈注入 Strict Hybrid RAG（任意 env: `GEMINI_API_KEY`） |
| **HW Target** | `NUCLEO-G474RE` 制御部, `HLK-LD2410C` mmWaveセンサー, `ESP32-C3` BLEビーコン, 超指向性スピーカー |
| **Deploy Prep** | `webapp/Dockerfile`（Node 22 Alpine, `PORT=8787`, `/api/v1/health` ヘルスチェック） |

---

## 6. クイックスタート＆検証（Zero-Install）

バックエンドは Node.js 標準モジュールのみで動作し、ビルド済み [webapp/dist/](webapp/dist) を同梱しているため **`npm install` なしで起動**できます。

```bash
cd webapp
node server/index.mjs
```
- **PCブラウザ:** `http://localhost:8787`
- **スマートフォン連携（同一Wi-Fi / テザリング）:** `http://<PC_IPv4>:8787`
- **統合スモークテスト（7項目）:** `node server/smoke-test.mjs`

---

## 7. リポジトリ構成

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

## 8. 設計ドキュメント（韓国語原文）

- [卒業制作企画書 (`docs/01_project_proposal.md`)](docs/01_project_proposal.md)
- [システムアーキテクチャ設計書 (`docs/02_system_architecture.md`)](docs/02_system_architecture.md)
- [商用展示館運用設計書 v2.1 (`docs/03_production_museum_design.md`)](docs/03_production_museum_design.md)
