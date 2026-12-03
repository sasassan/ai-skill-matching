-- P1補強: 見積トランザクション整合性の修正
--
-- 対象: lib/estimates.ts createEstimate / accept_estimate RPC（0003で新設）
-- 内容:
--   1. submit_estimate RPC新設: 見積本体・明細・通知を単一トランザクションで保存し、
--      冪等性キーにより二重送信（二重クリック・通信エラー後リトライ）での重複を防止する。
--   2. accept_estimate RPC改修: ロック順序を requests → estimates に変更し、
--      別々の見積が同時承認された際の相互デッドロックを防止する。
--      あわせて「別の見積で既に成約済み」エラーを明確化し、
--      期限切れ検出時に estimates を UPDATE してから例外を送出していた
--      （ロールバックされ無意味な書き込みになっていた）経路を削除する。
--   3. 期限切れの判定は「保存されたstatus」ではなく「valid_until」を基準に
--      一覧・詳細・承認処理で統一する（アプリ側 isEstimateExpired ヘルパー、
--      本マイグレーションのaccept_estimateとも同じ基準 valid_until < now() を使用）。
--
-- 0001〜0004適用済み環境を前提とし、IF NOT EXISTS / CREATE OR REPLACE のみで
-- 冪等に構成する。既存の見積・取引データはそのまま参照可能。

-- =========================================================
-- 1. estimates: 冪等性キー
-- =========================================================

ALTER TABLE public.estimates
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

COMMENT ON COLUMN public.estimates.idempotency_key IS
  '同一見積提出の二重送信防止用キー。フォーム側で送信操作ごとに1つ生成し、リトライ時は使い回す。
   明示的な再見積（別操作）では新しいキーを使うため別見積として扱われる。';

-- conversation単位でキーを一意化する（同一職人が同一会話で同じキーを使い回した場合のみ重複防止の対象とする）。
CREATE UNIQUE INDEX IF NOT EXISTS estimates_conversation_idempotency_key_unique
  ON public.estimates (conversation_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- =========================================================
-- 2. submit_estimate RPC: 見積本体・明細・通知の一括保存
-- =========================================================

CREATE OR REPLACE FUNCTION public.submit_estimate(
  target_conversation_id UUID,
  items JSONB,
  description TEXT,
  notes TEXT,
  valid_until TIMESTAMPTZ,
  idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conversation RECORD;
  v_craftsman_id UUID;
  v_existing_estimate_id UUID;
  v_estimate_id UUID;
  v_item JSONB;
  v_item_name TEXT;
  v_item_quantity INTEGER;
  v_item_unit_price INTEGER;
  v_item_amount INTEGER;
  v_item_note TEXT;
  v_subtotal INTEGER := 0;
  v_tax INTEGER;
  v_total INTEGER;
  v_item_count INTEGER := 0;
BEGIN
  -- ログイン職人のプロフィールIDを取得する。
  SELECT cp.id INTO v_craftsman_id
  FROM public.craftsman_profiles cp
  WHERE cp.user_id = auth.uid();

  IF v_craftsman_id IS NULL THEN
    RAISE EXCEPTION 'not authorized: craftsman profile not found';
  END IF;

  -- 対象会話を取得し、ログイン職人と対象案件・会話の対応関係を検証する。
  SELECT c.id, c.request_id, c.craftsman_id INTO v_conversation
  FROM public.conversations c
  WHERE c.id = target_conversation_id;

  IF NOT FOUND OR v_conversation.craftsman_id <> v_craftsman_id THEN
    RAISE EXCEPTION 'not authorized: conversation does not belong to this craftsman';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.requests r WHERE r.id = v_conversation.request_id) THEN
    RAISE EXCEPTION 'request not found';
  END IF;

  -- 冪等性キーが指定されており、同一会話で既に同じキーの見積が存在すれば、
  -- 再INSERTせずその見積IDをそのまま返す（二重クリック・リトライの安全な吸収）。
  IF idempotency_key IS NOT NULL THEN
    SELECT e.id INTO v_existing_estimate_id
    FROM public.estimates e
    WHERE e.conversation_id = target_conversation_id
      AND e.idempotency_key = submit_estimate.idempotency_key;

    IF FOUND THEN
      RETURN v_existing_estimate_id;
    END IF;
  END IF;

  IF jsonb_typeof(items) <> 'array' OR jsonb_array_length(items) = 0 THEN
    RAISE EXCEPTION 'at least one estimate item is required';
  END IF;

  -- 金額はクライアント入力を信用せず、サーバー側で明細から再計算する。
  FOR v_item IN SELECT * FROM jsonb_array_elements(items)
  LOOP
    v_item_name := v_item->>'name';
    v_item_quantity := (v_item->>'quantity')::INTEGER;
    v_item_unit_price := (v_item->>'unitPrice')::INTEGER;
    v_item_note := v_item->>'note';

    IF v_item_name IS NULL OR length(trim(v_item_name)) = 0 THEN
      RAISE EXCEPTION 'item name is required';
    END IF;
    IF v_item_quantity IS NULL OR v_item_quantity <= 0 THEN
      RAISE EXCEPTION 'item quantity must be positive';
    END IF;
    IF v_item_unit_price IS NULL OR v_item_unit_price < 0 THEN
      RAISE EXCEPTION 'item unit price must be non-negative';
    END IF;

    v_item_amount := v_item_quantity * v_item_unit_price;
    v_subtotal := v_subtotal + v_item_amount;
    v_item_count := v_item_count + 1;
  END LOOP;

  v_tax := round(v_subtotal * 0.1);
  v_total := v_subtotal + v_tax;

  INSERT INTO public.estimates (
    conversation_id, request_id, craftsman_id,
    subtotal, tax, total, description, notes, valid_until, idempotency_key
  )
  VALUES (
    target_conversation_id, v_conversation.request_id, v_craftsman_id,
    v_subtotal, v_tax, v_total,
    submit_estimate.description, submit_estimate.notes, submit_estimate.valid_until,
    submit_estimate.idempotency_key
  )
  RETURNING id INTO v_estimate_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(items)
  LOOP
    v_item_quantity := (v_item->>'quantity')::INTEGER;
    v_item_unit_price := (v_item->>'unitPrice')::INTEGER;
    INSERT INTO public.estimate_items (estimate_id, name, quantity, unit_price, amount, note)
    VALUES (
      v_estimate_id,
      v_item->>'name',
      v_item_quantity,
      v_item_unit_price,
      v_item_quantity * v_item_unit_price,
      v_item->>'note'
    );
  END LOOP;

  INSERT INTO public.notifications (user_id, title, body, type, request_id, conversation_id, estimate_id)
  SELECT r.requester_id, '見積もりが届きました', r.title, 'estimate', r.id, target_conversation_id, v_estimate_id
  FROM public.requests r WHERE r.id = v_conversation.request_id;

  RETURN v_estimate_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_estimate(UUID, JSONB, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_estimate(UUID, JSONB, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

-- =========================================================
-- 3. accept_estimate RPC改修: ロック順序変更・成約済み判定の明確化・
--    期限切れ時の無駄な書き込み（ロールバックされる）を削除
-- =========================================================

CREATE OR REPLACE FUNCTION public.accept_estimate(target_estimate_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request_id UUID;
  v_request RECORD;
  v_estimate RECORD;
  v_existing_transaction RECORD;
  v_transaction_id UUID;
BEGIN
  -- 1. まず見積から対象案件IDのみを特定する（ロックはまだ取得しない）。
  SELECT e.request_id INTO v_request_id
  FROM public.estimates e
  WHERE e.id = target_estimate_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'estimate not found';
  END IF;

  -- 2. 案件を先にロックする（見積→案件の順でロックしていた旧実装の逆順）。
  --    同一案件に対する複数見積の同時承認は、ここで直列化される。
  SELECT * INTO v_request FROM public.requests WHERE id = v_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request not found';
  END IF;

  IF v_request.requester_id <> auth.uid() THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  -- 3. 案件ロック取得後に対象見積を再読み直す（FOR UPDATEで最新状態を取得）。
  SELECT * INTO v_estimate FROM public.estimates WHERE id = target_estimate_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'estimate not found';
  END IF;

  IF v_estimate.request_id <> v_request.id THEN
    RAISE EXCEPTION 'estimate does not belong to this request';
  END IF;

  -- 4. 既存取引の有無を確認する。
  SELECT * INTO v_existing_transaction FROM public.transactions WHERE request_id = v_request.id;

  IF FOUND THEN
    IF v_existing_transaction.estimate_id = target_estimate_id THEN
      -- 同じ見積の再承認（二重クリック・再送）。冪等に既存取引へ案内する。
      RETURN v_existing_transaction.id;
    END IF;
    -- 別の見積で既に成約済み。
    RAISE EXCEPTION 'this request is already contracted with another estimate';
  END IF;

  IF v_estimate.status <> 'pending' THEN
    IF v_estimate.status = 'accepted' THEN
      -- 取引がまだ見つからない状態でaccepted（通常発生しないが念のため冪等に処理）。
      SELECT id INTO v_transaction_id FROM public.transactions WHERE estimate_id = target_estimate_id;
      IF v_transaction_id IS NOT NULL THEN
        RETURN v_transaction_id;
      END IF;
    END IF;
    RAISE EXCEPTION 'estimate is not pending (status=%)', v_estimate.status;
  END IF;

  -- 5. 期限切れの判定。保存ステータスへの書き込みは行わない
  --    （一覧・詳細側もvalid_until基準で算出表示するため、ここでの書き込みは不要かつ
  --    例外発生によりロールバックされ無意味だった）。
  IF v_estimate.valid_until < now() THEN
    RAISE EXCEPTION 'estimate has expired';
  END IF;

  UPDATE public.estimates SET status = 'accepted', updated_at = now() WHERE id = target_estimate_id;
  UPDATE public.estimates SET status = 'rejected', updated_at = now()
    WHERE request_id = v_request.id AND id <> target_estimate_id AND status = 'pending';

  INSERT INTO public.transactions (request_id, craftsman_id, estimate_id, amount, status)
  VALUES (v_request.id, v_estimate.craftsman_id, target_estimate_id, v_estimate.total, 'contracted')
  RETURNING id INTO v_transaction_id;

  UPDATE public.requests SET status = 'contracted', updated_at = now() WHERE id = v_request.id;

  INSERT INTO public.notifications (user_id, title, body, type, request_id, estimate_id)
  SELECT cp.user_id, '見積もりが承認されました', v_request.title, 'estimate', v_request.id, target_estimate_id
  FROM public.craftsman_profiles cp WHERE cp.id = v_estimate.craftsman_id;

  INSERT INTO public.notifications (user_id, title, body, type, request_id, estimate_id)
  VALUES (v_request.requester_id, '見積もりを承認しました', v_request.title, 'estimate', v_request.id, target_estimate_id);

  RETURN v_transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_estimate(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_estimate(UUID) TO authenticated;
