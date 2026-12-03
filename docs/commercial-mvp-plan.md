# SkillMatch 商用MVP 現状調査・実装計画

調査日: 2026-11-25

対象: 車載収納・車両内装カスタムを職人に相談するサービス

調査基準: `main` の `4e301a9`、リモートの `feature/skill-platform-pivot` の `0bd0dcb`

## 1. 結論と調査範囲

- **ベースは `main`**。車両向けの依頼、職人、見積画面が残っている。一方、実運用に必要な認証・認可、DB保存、候補別会話、見積承認は未完成である。
- **現状は商用公開可能な完成品ではない**。特にカード入力欄を含む模擬決済と、管理者画面を含む認可不足は、公開前に対処が必要。
- ピボット側にはセキュリティmigrationやStripe Connect実装が存在するが、データモデルと画面が大きく異なる。ブランチ全体をマージせず、必要な部分を検証・移植する。
- `prompts/skillmatch-mvp-full-requirements.md` は作業ツリー内に見つからなかったため、依頼文に記載された代替要件を使用した。
- 静的なコード・Git差分の調査であり、稼働中のSupabaseプロジェクトの設定・適用済みmigration・実データ、Stripeアカウント、外部サービスへの接続、画面の実動作は未検証。リポジトリ内のSQLが本番に適用されているとは断定しない。

## 2. ブランチ比較

| ブランチ | 確認結果 | 判断 |
| --- | --- | --- |
| `main` | ローカル・リモートとも `4e301a9`。調査開始時の作業ツリーはクリーン。 | 車両向け画面を維持するためベースとする。 |
| `feature/skill-platform-pivot` | リモート先頭 `0bd0dcb`。`main` に対し45コミット先行、遅れ0。ローカルのリモート追跡参照には未取得。GitHubの比較結果で差分を確認。 | 旧 `app/request/`、`app/craftsman/`、見積・取引画面の削除を含むため、全体マージはしない。認証・RLS・決済の個別実装を移植候補にする。 |
| `fix/commercial-security-20261021` | ローカル参照および `git ls-remote --heads origin` の一覧に存在しない。GitHub比較も404。 | **未確認**。ピボット側の商用セキュリティ実装を調査したが、指定ブランチと同一とは断定しない。後日参照先が判明したら差分を追加評価する。 |

リモート `origin` は `sasassan/ai-skill-matching`。README中のclone先とは異なるため、ブランチ調査は実際の `origin` に対して実施した。既存の `docs/verification-report.md` は2026-10-04時点の検証で、現行の依頼送信処理などと食い違う。現状の動作証明としては扱わない。

## 3. 現状調査

### 3.1 認証・ルート保護・RLS

- `lib/supabase.ts:3-15` はSupabase clientを作るが、環境変数未設定時はplaceholderを使用する。`lib/auth.ts:1-15` はVerdent Authのクライアントラッパー、`components/auth-button.tsx:20-25` はサインインモーダルを開く。
- `components/session-provider.tsx:15-28` はサンプルユーザーを役割で選ぶだけであり、Supabaseの認証セッションから利用者や権限を決定していない。`app/login/page.tsx:32-63` とヘッダーでは、ログインなしで依頼者・職人・管理者ビューを選択できる。
- `main` には `middleware.ts` がなく、`app/admin/` を含めたサーバー側のルート保護は確認できない。UIのロール切替は権限確認の代わりにならない。
- `supabase/migrations/0001_initial.sql:175-191` は全テーブルでRLSを有効化しているが、安全な商用ポリシーは不足する。`profiles` は `USING (auth.uid() = id OR true)` で全行を読め、本人のINSERT/UPDATEでは `role`・`verified` が保護されていない（193-201行）。`requests_insert_requester` は依頼者ロールを確認するが `requester_id = auth.uid()` を要求しない（227-240行）。`messages_insert_participant` は `sender_id` の一致のみで案件参加を検証しない（282-295行）。レビューINSERTも取引参加者を検証しない（305-308行）。
- `request_images` はRLS有効化に対して当該migrationに個別ポリシーがなく、仕様書・取引などにも必要な操作ポリシーが不足する。公開プロフィールに含めてよい項目、管理者経路、Storageを別途設計する必要がある。
- ピボット側の `middleware.ts` はSupabaseの `getUser()` によるセッション更新を行うが、未認証時のルート遮断そのものは行わない。`lib/supabase-server.ts` のサーバーclient・`getServerProfile`、`0002_commercial_security.sql` のtrusted field保護等は参考になるが、権限境界を個別に再検証する。

### 3.2 データ保存・スキーマ・migration

`main` の `supabase/migrations/` は次の1ファイルのみ。

| テーブル群 | `0001_initial.sql` の内容と不足 |
| --- | --- |
| ユーザー・職人 | `profiles`、`craftsman_profiles`、`skills`、`craftsman_skills`。職人の公開情報と権限の境界が未整理。 |
| 依頼・推薦 | `requests`、`request_images`、`specifications`、`matches`、`applications`。車種・型式・寸法の専用項目や、案件×職人の一意制約はない。 |
| 連絡・成約 | `messages` は案件ID・送信者ID・本文のみ。`transactions` は案件・職人・金額・状態を持つが、見積IDと案件単位の一意制約はない。見積テーブルは存在しない。 |
| その他 | `reviews`、`notifications`、`admin_notes`、`identity_verifications`、`portfolio_items`。通知には案件・職人・会話等の参照がない。決済・送金テーブルもない。 |

画面の業務データは `lib/demo-data.ts` 由来が中心で、依頼・仕様書・チャット・見積・取引のSupabase CRUDは確認できない。配列の更新やReact stateは永続化されず、ユーザー間で共有できない。`hooks/use-notifications.ts:4-30` はサンプル通知とブラウザのローカルストレージを使う。

`supabase/seed.sql` はデモ用であり、本番に流用すべきではない。`profiles.id` は `auth.users` を参照する一方、seedは仮UUIDをINSERTするため、対応する認証ユーザーがなければ外部キーで失敗する。また `identity_verifications(user_id)` に `ON CONFLICT (user_id)` を使うが、`0001` にはその一意制約がない。seedの適用成功は未検証。

ピボット側のmigrationは次のとおり。直接適用の推奨ではなく、GitHub差分上の内容である。

| migration | 主な内容・互換性 |
| --- | --- |
| `0001_initial.sql` | `main` の初期スキーマから変更あり。 |
| `0002_commercial_security.sql` | プロフィール保護、RLS見直し、見積、取引イベント、`accept_estimate`、取引一意制約など。案件単位の既存メッセージモデルは候補別会話に再設計が必要。 |
| `0003_phase_2_2_marketplace.sql` | ポートフォリオStorage、依頼編集・削除、アクセス条件など。 |
| `0004_platform_pivot.sql` | ロールを `user`/`admin` に変更、職人プロフィールをproviderへ移行し、listing・booking・order等を追加。車両向けmainとは破壊的に異なる。 |
| `0005_public_marketplace_access.sql` | 公開マーケットプレイスへのアクセスに関する変更。 |
| `0006_stripe_payments.sql` | provider・booking・orderを前提に、payments・payouts・決済制約を追加。 |

### 3.3 AI仕様書生成

`lib/ai.ts:11-16,30-66,95-138` は `OPENAI_API_KEY` があればサーバー側でOpenAI `gpt-4o-mini` を呼び、依頼の構造化とMarkdown仕様書を生成する。キーがない場合はデモ結果を返す。READMEの「stubのみ」という記載は現行コードと一致しない。

`app/request/new/page.tsx:157-173` は入力を `structureRequest` に渡すが結果を捨て、保存準備中と表示する。アップロード欄も永続保存に接続されていない。`app/request/[id]/spec/page.tsx:25-47,153-166` はデモ案件から表示時に仕様書を生成し、編集欄と保存ボタンは永続化されていない。車種・型式・年式・寸法等を独立した値として保持する仕様はない。

### 3.4 推薦

`lib/ai.ts:179-299` は職人の技能・素材等を用いてOpenAIまたはデモロジックでスコアと理由を返すが、職人は `demo-data` から取得する。`app/request/[id]/matches/page.tsx:23-51` はデモ案件・全デモ職人に対するスコアを降順表示する。保存済み案件・実職人の推薦ではなく、表示ごとにAIを呼び得る。候補の「相談する」は職人IDなしの同一案件URLに遷移する（116-120行）。

### 3.5 チャット

`app/request/[id]/messages/request-messages-client.tsx:42-89` は案件IDでデモメッセージを取得し、送信をReact stateに追加するだけである。`currentUser` 固定で、疑似既読処理もローカル状態を変更する。添付は `URL.createObjectURL` でありStorageには保存されない（91-113行、320-323行）。

DBの `messages` に候補職人ID・会話IDがなく、現行RLSの案件参加条件では複数候補間のメッセージを分離できない。職人のメッセージ一覧も案件ID単位で集約する。通知・見積・会話を同じ案件×職人に結びつける必要がある。

### 3.6 見積・承認

`app/craftsman/estimates/new/new-estimate-form.tsx:60-94` は明細、小計、税、期限を入力してデモ配列に追加する。`app/request/[id]/estimates/` と `components/estimate-preview.tsx` は比較・詳細画面を持つ。

`app/request/[id]/estimates/[estimateId]/estimate-detail-client.tsx:18-35` の承認は配列内の見積を承認し他を却下するだけで、期限確認、永続化、取引作成、競合制御はない。ピボットの `0002` に見積テーブル、ロック付き `accept_estimate` と取引一意インデックスがあるため検討対象だが、期限判定・候補別会話・現行要件の整合を追加検証する。

### 3.7 決済

`lib/stripe.ts:1-6` は `stripeConnectEnabled = false` のplaceholderであり、`main` に `lib/payment-service.ts` はない。`app/request/[id]/payment/payment-client.tsx:60-97,139-170,238-256` はカード番号・期限・CVC欄を表示する一方、タイマー後にデモ配列へ追加し「支払い完了」「エスクロー保留」と表示する。実決済、送金、資金保全は確認できない。実カード情報を入力させないことが最優先。

ピボットの `lib/stripe.ts` はConnect口座、PaymentIntent、送金、返金等のAPIと冪等キーを持つ。`lib/payment-service.ts` は状態・金額・宛先検証や返金・紛争処理を含み、`app/api/stripe/webhook/route.ts` はWebhook署名を検証する。ただしprovider/booking/orderモデル依存であり、安全性や実Stripe環境での動作は未検証。資金の保留を法的な「エスクロー」と同義に扱わない。

### 3.8 デモモード・役割切替

`lib/demo-data.ts` にサンプルユーザー、職人、案件、見積、メッセージ等を定義し、ヘッダーやログイン画面で `SessionProvider` の役割を切り替える。認証セッションではない。AIキー未設定時もデモ結果にフォールバックし、画面の一部にデモ表示があるが、アプリ全体として実運用との明確な境界はない。

## 4. 実装計画と工数

1人日＝8時間、1人の実装・基本検証込みの概算。外部サービス設定・法務や契約の待ち時間は含まない。既存DBの実状態、ピボット側の移植可否、セキュリティブランチ未確認により変動する。P0→P1→P2の順に実施する。

### P0: 公開デモと実運用の分離 — 8〜12人日

| 項目 | 方針・変更対象 | 工数 |
| --- | --- | --- |
| デモの安全化 | `app/request/[id]/payment/payment-client.tsx` のカード番号・期限・CVC欄を削除し、「模擬決済・請求なし」と明示。`app/layout.tsx`、`components/site-header.tsx`、`app/login/page.tsx` でデモ状態を明示し、デモ用ロール切替を実運用では無効にする。サンプルデータ・AIフォールバックを明示的なモードに閉じ込め、設定不備の本番は安全側で停止。 | 2〜3人日 |
| 認証・管理者保護 | `lib/auth.ts`、`lib/supabase.ts`、`components/session-provider.tsx`、`app/admin/`、必要なサーバーclient・`middleware.ts` を変更。Supabaseの検証済みセッションを使用し、画面、サーバー操作、データ取得それぞれで本人・役割を確認。未認証/権限不足の直接URLを拒否し、管理者権限はクライアント任意入力にしない。 | 3〜4人日 |
| RLS・Storage | `supabase/migrations/` に追加migration。role/verifiedと職人実績を保護し、依頼者本人、対象職人、管理者のみが必要なデータへアクセスできるようRLSを設計。画像・添付・本人確認資料は用途別に公開範囲を制御。ピボットの `0002` は依存関係を確認し、必要な部分のみ採用。 | 3〜5人日 |

**完了条件**: 匿名、依頼者、他の依頼者、対象職人、別職人、管理者で直接URL・サーバー操作・DBアクセスの許可/拒否を確認。ロール変更・他人の案件へのメッセージ送信などの権限昇格を拒否。実カード入力欄と実決済を誤認させる表現がない。

### P1: 依頼から見積承認まで — 18〜27人日

| 項目 | 方針・変更対象 | 工数 |
| --- | --- | --- |
| 入力引継ぎ・下書き | `app/page.tsx`、`app/request/new/page.tsx`、DB操作層を変更。トップ入力を依頼フォームへ安全に引き継ぎ、リロード・ログイン前後でも下書きを復元。保存成功後は作成した案件IDへ遷移し、失敗時に入力を失わない。 | 3〜4人日 |
| 車両向け仕様書 | `app/request/new/page.tsx`、`app/request/[id]/spec/page.tsx`、`lib/ai.ts`、migrationを変更。車種、型式、年式、取付位置、幅・奥行・高さ、用途、予算、納期、取外し条件を構造化。不明値は不明として扱い、AIの推測を確定情報にしない。生成結果と人の編集を保存し、共有範囲を制御。APIエラー、入力長、秘密鍵欠落、個人情報の外部送信を考慮。 | 4〜6人日 |
| 推薦・候補別チャット | `app/request/[id]/matches/page.tsx`、`app/request/[id]/messages/`、`app/craftsman/messages/page.tsx`、`lib/ai.ts`、migrationを変更。実データから候補と理由を作り、案件×職人を一意とする会話を作成。会話参加者に限定してメッセージ・添付・既読を保存し、候補職人IDをリンクに引き継ぐ。 | 5〜7人日 |
| 見積・承認・整合性 | `app/craftsman/estimates/new/`、`app/request/[id]/estimates/`、`components/estimate-preview.tsx`、`app/transactions/`、通知層、migrationを変更。案件・職人・会話・見積・取引を外部キー等で整合させる。承認はDBトランザクション/RPCで本人、対象、期限、状態を確認し、行ロックと一意制約により同時承認・再送でも取引を1件にする。金額・税はサーバー側でも検証する。 | 6〜10人日 |

**完了条件**: 新規依頼→仕様書編集→2人以上の候補との分離チャット→見積比較→1件承認→対応する取引表示が、再読み込み・別セッション後も成立。別案件・別職人・期限切れの見積、二重クリックと同時承認を拒否または安全に冪等処理する。通知の遷移先も対象案件・職人と一致する。

### P2: 初訪問者UX — 5〜8人日

| 項目 | 方針・変更対象 | 工数 |
| --- | --- | --- |
| トップ・職人募集 | `app/page.tsx`、`components/site-header.tsx` と職人向け導線を、車載収納・内装カスタムの相談サービスとして整理。実装されていない決済、認証、実績を断定しない。職人募集の対象・応募方法を明示。 | 2〜3人日 |
| プロフィール・スマホ | `app/craftsman/[id]/page.tsx`、`app/craftsman/profile/page.tsx`、`app/craftsmen/page.tsx` を中心に、対応車種、施工例、対応地域、設備などの表示・登録を拡充。小画面の入力・会話・比較画面とキーボード操作を確認。 | 3〜5人日 |

**完了条件**: 初訪問者がサービス内容、依頼開始、職人募集を理解でき、スマートフォンで主要フローを操作できる。公開プロフィールには本人が公開を許可した情報のみを表示する。

### 本番決済は別途設計

P0〜P2合計は **31〜47人日**。これは模擬決済の安全化を含むが、本番Stripe決済の導入工数は含まない。見積承認後に実カード決済・Connect送金までを商用MVPに含めるか、事業側の決定が必要。

導入する場合は、ピボット側のConnectオンボーディング、PaymentIntent、Webhook署名検証、送金・返金・紛争・冪等処理を個別に評価し、車両向け取引モデルへ移植する。Stripeが提供する安全な決済UIを使用し、自前でカード情報を受け取らない。Webhook再送・順不同、重複送金、部分返金、失敗時の復旧、手数料と照合、監査ログを設計し、Stripe・法務・資金移動/規約上の確認後に公開する。

## 5. 実施順序・検証・残課題

1. P0のデモ安全化を先行し、認証・RLS・Storageを固める。デモと実DBのデータ混入を防ぐ。
2. P1はデータモデル・認可の確定後、依頼と仕様書、推薦と会話、見積と取引の順に接続する。各処理はサーバー側で再認可する。
3. P2は実際に提供可能な機能に合わせて表示・導線を改善する。
4. migrationは空DBと既存DBの双方を想定し、バックアップ・適用順・移行/ロールバック方針を確認する。RLSは匿名、本人、別ユーザー、職人、別職人、管理者の正常系と拒否系を検証する。
5. チャットの候補分離、添付のアクセス制御、期限切れ、同時承認、リロード、ログイン切替、通知の紐付けを確認し、既存のlint・typecheck・buildを実行する。リポジトリには現時点でテストスクリプトやテストファイルが見当たらないため、検証環境・自動化の方法は実装時に決める。
6. Next.jsのコード変更前に、対象機能の `node_modules/next/dist/docs/` 内ガイドと非推奨事項を確認する。

**未確認・事業判断**: 消失した `fix/commercial-security-20261021` の参照先、本番DBの実スキーマ・RLS・認証設定、利用規約/プライバシーと実決済導入範囲、ユーザー情報をAIに送る際の同意・保持方針。これらは推測せず、実装・公開前に確認する。
