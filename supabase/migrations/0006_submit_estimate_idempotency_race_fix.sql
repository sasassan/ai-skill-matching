-- P1補強: submit_estimate の冪等性チェックに残っていた競合状態(race condition)を修正
--
-- 背景:
--   0005で導入したsubmit_estimateは「同一キーの既存見積をSELECTし、
--   見つからなければINSERT」という非アトミックな処理だった。
--   2件のリクエストがほぼ同時にSELECTを通過すると、両方ともINSERTへ進み、
--   後着側が一意制約 estimates_conversation_idempotency_key_unique に違反して
--   例外終了する。実際には見積は（先着側によって）保存済みであるにも関わらず、
--   後着側のクライアントには「見積の作成に失敗しました」と表示されてしまう。
--
-- 修正:
--   事前SELECTチェックを廃止し、INSERT自体に
--   ON CONFLICT (conversation_id, idempotency_key) WHERE idempotency_key IS NOT NULL
--   DO NOTHING を付与する。RETURNING id が空になった場合（＝他方が先にINSERT
--   済みだった場合）は、既存行をSELECTしてその見積IDを返す。
--   明細・通知のINSERTは「自分がINSERTに成功した場合」のみ実行するため、
--   競合で敗れた側が明細・通知を二重に作成することもない。
--
--   なお、関数パラメータ名が estimates.idempotency_key 列と同名だと、
--   ON CONFLICT (...) WHERE ... 句の中でPL/pgSQLがパラメータ参照と列参照を
--   曖昧と判定し 42702 エラーになる（ローカル変数に退避しても、同名パラメータ
--   自体がスコープに残る限り解消しない）。そのためパラメータ名を
--   idempotency_key から p_idempotency_key に変更する。PostgRESTは位置引数
--   でも呼び出せるため呼び出し側の動作に影響はないが、名前付き引数
--   （Supabase JSクライアントの rpc() はデフォルトで名前付き呼び出しを行う）
--   を使っている lib/estimates.ts 側のキー名もあわせて更新する。
--   また、PostgreSQLは CREATE OR REPLACE FUNCTION で入力パラメータ名の変更を
--   許可しないため（シグネチャ上の型列は同一でも "cannot change name of
--   input parameter" エラーになる）、先に DROP FUNCTION してから
--   CREATE FUNCTION で定義し直す。
--
-- idempotency_key が NULL のケースは部分インデックスの対象外であり、
-- 従来通り常に新規見積として扱われる（挙動変更なし）。

DROP FUNCTION IF EXISTS public.submit_estimate(UUID, JSONB, TEXT, TEXT, TIMESTAMPTZ, TEXT);

CREATE FUNCTION public.submit_estimate(
  target_conversation_id UUID,
  items JSONB,
  description TEXT,
  notes TEXT,
  valid_until TIMESTAMPTZ,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conversation RECORD;
  v_craftsman_id UUID;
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

  -- 冪等キーが衝突した場合はDO NOTHINGとし、RETURNINGが空であれば
  -- 「他方が先にINSERT済み」と判定して以降の明細・通知INSERTをスキップする。
  INSERT INTO public.estimates (
    conversation_id, request_id, craftsman_id,
    subtotal, tax, total, description, notes, valid_until, idempotency_key
  )
  VALUES (
    target_conversation_id, v_conversation.request_id, v_craftsman_id,
    v_subtotal, v_tax, v_total,
    submit_estimate.description, submit_estimate.notes, submit_estimate.valid_until,
    p_idempotency_key
  )
  ON CONFLICT (conversation_id, idempotency_key) WHERE idempotency_key IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_estimate_id;

  IF v_estimate_id IS NULL THEN
    -- 同一会話・同一冪等キーの見積が既に（別トランザクションで）保存済み。
    -- 明細・通知を重複作成せず、既存の見積IDをそのまま返す。
    SELECT e.id INTO v_estimate_id
    FROM public.estimates e
    WHERE e.conversation_id = target_conversation_id
      AND e.idempotency_key = p_idempotency_key;

    RETURN v_estimate_id;
  END IF;

  -- ここに到達するのは見積INSERTに成功した側のみ。明細・通知を保存する。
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
