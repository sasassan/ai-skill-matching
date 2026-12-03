-- P1: 依頼→見積承認フロー
--
-- 対象: docs/commercial-mvp-plan.md P1セクション（110〜119行）
-- 内容:
--   1. requests/specificationsへ車両向け構造化フィールドを追加
--   2. conversations（案件×職人を一意にする会話）を新設
--   3. messages/message_attachmentsを候補別会話に対応させる
--   4. chat-attachments Storageバケットを追加
--   5. estimates/estimate_itemsを新設
--   6. transactionsを案件単位で一意にし、accept_estimate RPCで冪等な承認を実装
--   7. notificationsへ遷移先紐付け用カラムを追加
--
-- 既存ポリシーはDROP IF EXISTSの上で再作成する（冪等）。

-- =========================================================
-- 1. requests: 車両向け構造化フィールド
-- =========================================================

ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS vehicle_make TEXT,
  ADD COLUMN IF NOT EXISTS vehicle_model TEXT,
  ADD COLUMN IF NOT EXISTS vehicle_year TEXT,
  ADD COLUMN IF NOT EXISTS install_position TEXT,
  ADD COLUMN IF NOT EXISTS dimension_width TEXT,
  ADD COLUMN IF NOT EXISTS dimension_depth TEXT,
  ADD COLUMN IF NOT EXISTS dimension_height TEXT,
  ADD COLUMN IF NOT EXISTS usage_purpose TEXT,
  ADD COLUMN IF NOT EXISTS removal_condition TEXT,
  ADD COLUMN IF NOT EXISTS service_area TEXT,
  ADD COLUMN IF NOT EXISTS budget_text TEXT,
  ADD COLUMN IF NOT EXISTS deadline_text TEXT,
  ADD COLUMN IF NOT EXISTS draft_payload JSONB;

COMMENT ON COLUMN public.requests.service_area IS
  'マッチング候補の簡易フィルタに使う対応エリア（都道府県等）。未入力時はNULLでフィルタをスキップする。';
COMMENT ON COLUMN public.requests.draft_payload IS
  'ステップフォームの下書き全体（ログイン後の複数デバイス間復元用）。submitRequest時にクリアしてよい。';

-- craftsman_profiles.location と照合するための対応エリア配列。
-- 既存のlocation（単一都市等）に加え、複数エリア対応の職人向けに配列を追加する。
ALTER TABLE public.craftsman_profiles
  ADD COLUMN IF NOT EXISTS service_areas TEXT[] DEFAULT '{}';

-- 案件ごとのマッチング結果を再生成時にUPSERTできるようにする
-- （表示の度にAIを呼ばず、明示的な再マッチングでのみ更新する設計のため）。
CREATE UNIQUE INDEX IF NOT EXISTS matches_request_craftsman_unique
  ON public.matches (request_id, craftsman_id);

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS reason TEXT;

-- =========================================================
-- 2. specifications: Markdown本文・編集フラグ・共有範囲
-- =========================================================

ALTER TABLE public.specifications
  ADD COLUMN IF NOT EXISTS markdown_content TEXT,
  ADD COLUMN IF NOT EXISTS edited_by_user BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'matched_craftsmen';

ALTER TABLE public.specifications
  DROP CONSTRAINT IF EXISTS specifications_visibility_check;
ALTER TABLE public.specifications
  ADD CONSTRAINT specifications_visibility_check
  CHECK (visibility IN ('private', 'matched_craftsmen', 'public'));

-- =========================================================
-- 3. conversations: 案件×職人を一意にする会話
-- =========================================================

CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  craftsman_id UUID NOT NULL REFERENCES public.craftsman_profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (request_id, craftsman_id)
);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversations_select" ON public.conversations;
CREATE POLICY "conversations_select" ON public.conversations
  FOR SELECT USING (
    public.is_admin() OR
    EXISTS (SELECT 1 FROM public.requests r WHERE r.id = request_id AND r.requester_id = auth.uid()) OR
    EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = craftsman_id AND cp.user_id = auth.uid())
  );

-- 依頼者本人のみが会話を開始できる（「相談する」操作）。
DROP POLICY IF EXISTS "conversations_insert_requester" ON public.conversations;
CREATE POLICY "conversations_insert_requester" ON public.conversations
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.requests r WHERE r.id = request_id AND r.requester_id = auth.uid())
  );

-- =========================================================
-- 4. messages: 候補別会話に対応
-- =========================================================

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

COMMENT ON COLUMN public.messages.conversation_id IS
  '候補別会話ID。新規メッセージは必ずこれを設定する。request_id列はP0互換・移行期間のため残置。';

DROP POLICY IF EXISTS "messages_select" ON public.messages;
CREATE POLICY "messages_select" ON public.messages
  FOR SELECT USING (
    public.is_admin() OR
    (
      conversation_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.conversations c
        WHERE c.id = messages.conversation_id AND (
          EXISTS (SELECT 1 FROM public.requests r WHERE r.id = c.request_id AND r.requester_id = auth.uid()) OR
          EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = c.craftsman_id AND cp.user_id = auth.uid())
        )
      )
    )
  );

DROP POLICY IF EXISTS "messages_insert_participant" ON public.messages;
CREATE POLICY "messages_insert_participant" ON public.messages
  FOR INSERT WITH CHECK (
    auth.uid() = sender_id AND conversation_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id AND (
        EXISTS (SELECT 1 FROM public.requests r WHERE r.id = c.request_id AND r.requester_id = auth.uid()) OR
        EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = c.craftsman_id AND cp.user_id = auth.uid())
      )
    )
  );

-- 相手から届いたメッセージの既読化（read_atのみ更新、本文等は変更不可とアプリ側で運用）。
DROP POLICY IF EXISTS "messages_update_read_at" ON public.messages;
CREATE POLICY "messages_update_read_at" ON public.messages
  FOR UPDATE USING (
    sender_id <> auth.uid() AND conversation_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id AND (
        EXISTS (SELECT 1 FROM public.requests r WHERE r.id = c.request_id AND r.requester_id = auth.uid()) OR
        EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = c.craftsman_id AND cp.user_id = auth.uid())
      )
    )
  )
  WITH CHECK (sender_id <> auth.uid());

-- =========================================================
-- 5. message_attachments
-- =========================================================

CREATE TABLE IF NOT EXISTS public.message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_attachments_select" ON public.message_attachments;
CREATE POLICY "message_attachments_select" ON public.message_attachments
  FOR SELECT USING (
    public.is_admin() OR EXISTS (
      SELECT 1 FROM public.messages m
      JOIN public.conversations c ON c.id = m.conversation_id
      WHERE m.id = message_attachments.message_id AND (
        EXISTS (SELECT 1 FROM public.requests r WHERE r.id = c.request_id AND r.requester_id = auth.uid()) OR
        EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = c.craftsman_id AND cp.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "message_attachments_insert" ON public.message_attachments;
CREATE POLICY "message_attachments_insert" ON public.message_attachments
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.messages m
      JOIN public.conversations c ON c.id = m.conversation_id
      WHERE m.id = message_attachments.message_id AND m.sender_id = auth.uid() AND (
        EXISTS (SELECT 1 FROM public.requests r WHERE r.id = c.request_id AND r.requester_id = auth.uid()) OR
        EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = c.craftsman_id AND cp.user_id = auth.uid())
      )
    )
  );

-- =========================================================
-- 6. Storage: chat-attachments バケット
--    パス規約: chat-attachments/<conversation_id>/<filename>
-- =========================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-attachments', 'chat-attachments', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "chat_attachments_storage_select" ON storage.objects;
CREATE POLICY "chat_attachments_storage_select" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'chat-attachments' AND (
      public.is_admin() OR
      EXISTS (
        SELECT 1 FROM public.conversations c
        WHERE c.id::text = (storage.foldername(name))[1] AND (
          EXISTS (SELECT 1 FROM public.requests r WHERE r.id = c.request_id AND r.requester_id = auth.uid()) OR
          EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = c.craftsman_id AND cp.user_id = auth.uid())
        )
      )
    )
  );

DROP POLICY IF EXISTS "chat_attachments_storage_insert" ON storage.objects;
CREATE POLICY "chat_attachments_storage_insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'chat-attachments' AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id::text = (storage.foldername(name))[1] AND (
        EXISTS (SELECT 1 FROM public.requests r WHERE r.id = c.request_id AND r.requester_id = auth.uid()) OR
        EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = c.craftsman_id AND cp.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "chat_attachments_storage_delete" ON storage.objects;
CREATE POLICY "chat_attachments_storage_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'chat-attachments' AND (
      public.is_admin() OR
      EXISTS (
        SELECT 1 FROM public.conversations c
        WHERE c.id::text = (storage.foldername(name))[1] AND
          EXISTS (SELECT 1 FROM public.requests r WHERE r.id = c.request_id AND r.requester_id = auth.uid())
      )
    )
  );

-- =========================================================
-- 7. estimates / estimate_items
-- =========================================================

CREATE TABLE IF NOT EXISTS public.estimates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  request_id UUID NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  craftsman_id UUID NOT NULL REFERENCES public.craftsman_profiles(id) ON DELETE CASCADE,
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  tax INTEGER NOT NULL CHECK (tax >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  description TEXT NOT NULL,
  notes TEXT,
  valid_until TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','expired')),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.estimate_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  estimate_id UUID NOT NULL REFERENCES public.estimates(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  note TEXT
);

ALTER TABLE public.estimates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.estimate_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "estimates_select" ON public.estimates;
CREATE POLICY "estimates_select" ON public.estimates
  FOR SELECT USING (
    public.is_admin() OR
    EXISTS (SELECT 1 FROM public.requests r WHERE r.id = request_id AND r.requester_id = auth.uid()) OR
    EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = craftsman_id AND cp.user_id = auth.uid())
  );

-- 見積の新規作成は対象職人本人のみ。conversationのcraftsman_idと一致することも検証する。
DROP POLICY IF EXISTS "estimates_insert_craftsman" ON public.estimates;
CREATE POLICY "estimates_insert_craftsman" ON public.estimates
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.craftsman_profiles cp
      JOIN public.conversations c ON c.craftsman_id = cp.id
      WHERE cp.id = estimates.craftsman_id
        AND cp.user_id = auth.uid()
        AND c.id = estimates.conversation_id
        AND c.request_id = estimates.request_id
    )
  );

-- 承認・却下の状態遷移はaccept_estimate RPC（SECURITY DEFINER）経由に限定する。
-- 直接UPDATEは依頼者本人によるpending→rejectedの却下のみ許可する
-- （承認は行ロック・一意制約を伴うRPCでのみ行う）。
DROP POLICY IF EXISTS "estimates_update_requester_reject" ON public.estimates;
CREATE POLICY "estimates_update_requester_reject" ON public.estimates
  FOR UPDATE USING (
    status = 'pending' AND
    EXISTS (SELECT 1 FROM public.requests r WHERE r.id = request_id AND r.requester_id = auth.uid())
  )
  WITH CHECK (status = 'rejected');

DROP POLICY IF EXISTS "estimate_items_select" ON public.estimate_items;
CREATE POLICY "estimate_items_select" ON public.estimate_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.estimates e
      WHERE e.id = estimate_items.estimate_id AND (
        public.is_admin() OR
        EXISTS (SELECT 1 FROM public.requests r WHERE r.id = e.request_id AND r.requester_id = auth.uid()) OR
        EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = e.craftsman_id AND cp.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "estimate_items_insert" ON public.estimate_items;
CREATE POLICY "estimate_items_insert" ON public.estimate_items
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.estimates e
      JOIN public.craftsman_profiles cp ON cp.id = e.craftsman_id
      WHERE e.id = estimate_items.estimate_id AND cp.user_id = auth.uid()
    )
  );

CREATE OR REPLACE TRIGGER estimates_updated_at BEFORE UPDATE ON public.estimates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================================================
-- 8. transactions: 案件単位で一意化し、見積IDを紐付け
-- =========================================================

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS estimate_id UUID REFERENCES public.estimates(id);

-- 1案件につき取引は1件のみ（「1件承認」要件の保証）。
CREATE UNIQUE INDEX IF NOT EXISTS transactions_request_unique
  ON public.transactions (request_id);

-- =========================================================
-- 9. notifications: 遷移先紐付け
-- =========================================================

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS request_id UUID REFERENCES public.requests(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS estimate_id UUID REFERENCES public.estimates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'system';

-- notifications INSERTはRPC（SECURITY DEFINER）やサーバー側Service Role経由のみを想定し、
-- クライアントからの直接INSERTポリシーは追加しない（0001/0002に既存のSELECT/UPDATE自分宛てポリシーのみ維持）。

-- =========================================================
-- 10. accept_estimate RPC: 行ロック・権限・期限検証を伴う冪等な承認
-- =========================================================

CREATE OR REPLACE FUNCTION public.accept_estimate(target_estimate_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_estimate RECORD;
  v_request RECORD;
  v_transaction_id UUID;
BEGIN
  -- 対象見積を行ロックして取得し、同時承認・二重クリックを直列化する。
  SELECT * INTO v_estimate FROM public.estimates WHERE id = target_estimate_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'estimate not found';
  END IF;

  SELECT * INTO v_request FROM public.requests WHERE id = v_estimate.request_id FOR UPDATE;
  IF NOT FOUND OR v_request.requester_id <> auth.uid() THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF v_estimate.status <> 'pending' THEN
    IF v_estimate.status = 'accepted' THEN
      -- 既に承認済み。二重クリック・再送を安全に吸収し、既存の取引IDを返す（冪等）。
      SELECT id INTO v_transaction_id FROM public.transactions WHERE estimate_id = target_estimate_id;
      RETURN v_transaction_id;
    END IF;
    RAISE EXCEPTION 'estimate is not pending (status=%)', v_estimate.status;
  END IF;

  IF v_estimate.valid_until < now() THEN
    UPDATE public.estimates SET status = 'expired', updated_at = now() WHERE id = target_estimate_id;
    RAISE EXCEPTION 'estimate has expired';
  END IF;

  IF EXISTS (SELECT 1 FROM public.transactions WHERE request_id = v_request.id) THEN
    RAISE EXCEPTION 'a transaction already exists for this request';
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

-- =========================================================
-- 11. start_conversation RPC: 会話の取得または作成（重複防止）
-- =========================================================

CREATE OR REPLACE FUNCTION public.start_conversation(target_request_id UUID, target_craftsman_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conversation_id UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.requests r WHERE r.id = target_request_id AND r.requester_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  INSERT INTO public.conversations (request_id, craftsman_id)
  VALUES (target_request_id, target_craftsman_id)
  ON CONFLICT (request_id, craftsman_id) DO NOTHING;

  SELECT id INTO v_conversation_id FROM public.conversations
  WHERE request_id = target_request_id AND craftsman_id = target_craftsman_id;

  RETURN v_conversation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.start_conversation(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_conversation(UUID, UUID) TO authenticated;
