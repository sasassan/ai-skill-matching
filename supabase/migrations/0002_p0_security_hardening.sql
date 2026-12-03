-- P0: デモ/実運用分離 — RLSハードニング & Storage設定
--
-- 0001_initial.sql のRLSポリシー不備を是正する。
-- 既存ポリシーを DROP IF EXISTS の上で再作成する（冪等）。
-- 参照: docs/commercial-mvp-plan.md 29-36行、feature/skill-platform-pivot の
--       0002_commercial_security.sql（必要部分のみ採用。provider/booking等の
--       別データモデルに依存する部分は採用しない）。

-- =========================================================
-- 1. ヘルパー関数
-- =========================================================

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'admin', false)
$$;

-- 指定案件に、現在のユーザー（技能者）がアクセスできるか判定する。
-- マッチング済み・応募済み・取引ありのいずれかを条件とする。
CREATE OR REPLACE FUNCTION public.craftsman_can_access_request(target_request_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $access$
  SELECT COALESCE(
    public.current_user_role() = 'craftsman' AND (
      EXISTS (
        SELECT 1 FROM public.matches m
        JOIN public.craftsman_profiles cp ON cp.id = m.craftsman_id
        WHERE m.request_id = target_request_id AND cp.user_id = auth.uid()
      ) OR EXISTS (
        SELECT 1 FROM public.applications a
        JOIN public.craftsman_profiles cp ON cp.id = a.craftsman_id
        WHERE a.request_id = target_request_id AND cp.user_id = auth.uid()
      ) OR EXISTS (
        SELECT 1 FROM public.transactions t
        JOIN public.craftsman_profiles cp ON cp.id = t.craftsman_id
        WHERE t.request_id = target_request_id AND cp.user_id = auth.uid()
      )
    ), false
  )
$access$;

REVOKE ALL ON FUNCTION public.craftsman_can_access_request(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.craftsman_can_access_request(UUID) TO authenticated;

-- =========================================================
-- 2. profiles: role / verified の本人書き換えを禁止
-- =========================================================

CREATE OR REPLACE FUNCTION public.protect_profile_trusted_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF (NEW.role = 'admin' OR COALESCE(NEW.verified, false))
      AND NOT public.is_admin()
      AND COALESCE(auth.role(), '') <> 'service_role' THEN
      RAISE EXCEPTION 'Trusted profile fields can only be assigned by an administrator';
    END IF;
  ELSIF (NEW.role IS DISTINCT FROM OLD.role OR NEW.verified IS DISTINCT FROM OLD.verified)
    AND NOT public.is_admin()
    AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Trusted profile fields can only be changed by an administrator';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_protect_trusted_fields ON public.profiles;
CREATE TRIGGER profiles_protect_trusted_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_trusted_fields();

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- =========================================================
-- 3. requests: requester_id検証なしのINSERTを是正
-- =========================================================

DROP POLICY IF EXISTS "requests_insert_requester" ON public.requests;
CREATE POLICY "requests_insert_requester" ON public.requests
  FOR INSERT WITH CHECK (
    requester_id = auth.uid() AND public.current_user_role() = 'requester'
  );

DROP POLICY IF EXISTS "requests_update_requester" ON public.requests;
CREATE POLICY "requests_update_requester" ON public.requests
  FOR UPDATE USING (auth.uid() = requester_id)
  WITH CHECK (auth.uid() = requester_id);

-- requests_select: 技能者は「全件閲覧」ではなく、マッチ/応募/取引ありの案件のみ閲覧可能に限定
DROP POLICY IF EXISTS "requests_select" ON public.requests;
CREATE POLICY "requests_select" ON public.requests
  FOR SELECT USING (
    auth.uid() = requester_id OR public.is_admin() OR public.craftsman_can_access_request(id)
  );

-- =========================================================
-- 4. specifications: 技能者の閲覧条件をcraftsman_can_access_requestに統一
-- =========================================================

DROP POLICY IF EXISTS "specifications_select" ON public.specifications;
CREATE POLICY "specifications_select" ON public.specifications
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.requests r
      WHERE r.id = request_id AND (
        r.requester_id = auth.uid() OR
        public.is_admin() OR
        public.craftsman_can_access_request(r.id)
      )
    )
  );

-- =========================================================
-- 5. matches: 依頼者によるINSERTを許可（既存はSELECTのみ定義されていた）
-- =========================================================

DROP POLICY IF EXISTS "matches_insert_requester" ON public.matches;
CREATE POLICY "matches_insert_requester" ON public.matches
  FOR INSERT WITH CHECK (
    public.current_user_role() = 'requester' AND EXISTS (
      SELECT 1 FROM public.requests r WHERE r.id = request_id AND r.requester_id = auth.uid()
    )
  );

-- =========================================================
-- 6. messages: 案件参加者であることを検証せずにINSERTできた不備を是正
-- =========================================================

DROP POLICY IF EXISTS "messages_insert_participant" ON public.messages;
CREATE POLICY "messages_insert_participant" ON public.messages
  FOR INSERT WITH CHECK (
    auth.uid() = sender_id AND EXISTS (
      SELECT 1 FROM public.requests r
      WHERE r.id = request_id AND (
        r.requester_id = auth.uid() OR public.craftsman_can_access_request(r.id)
      )
    )
  );

-- messages_select: 技能者の閲覧条件をcraftsman_can_access_requestに統一
DROP POLICY IF EXISTS "messages_select" ON public.messages;
CREATE POLICY "messages_select" ON public.messages
  FOR SELECT USING (
    public.is_admin() OR EXISTS (
      SELECT 1 FROM public.requests r
      WHERE r.id = request_id AND (
        r.requester_id = auth.uid() OR public.craftsman_can_access_request(r.id)
      )
    )
  );

-- =========================================================
-- 7. reviews: 取引参加者であることを検証せずにINSERTできた不備を是正
-- =========================================================

DROP POLICY IF EXISTS "reviews_insert_participant" ON public.reviews;
CREATE POLICY "reviews_insert_participant" ON public.reviews
  FOR INSERT WITH CHECK (
    auth.uid() = reviewer_id AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = transaction_id AND (
        EXISTS (SELECT 1 FROM public.requests r WHERE r.id = t.request_id AND r.requester_id = auth.uid()) OR
        EXISTS (SELECT 1 FROM public.craftsman_profiles cp WHERE cp.id = t.craftsman_id AND cp.user_id = auth.uid())
      )
    )
  );

-- =========================================================
-- 8. request_images: ポリシーが欠落していたため新規追加
-- =========================================================

DROP POLICY IF EXISTS "request_images_select" ON public.request_images;
CREATE POLICY "request_images_select" ON public.request_images
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.requests r
      WHERE r.id = request_id AND (
        r.requester_id = auth.uid() OR
        public.is_admin() OR
        public.craftsman_can_access_request(r.id)
      )
    )
  );

DROP POLICY IF EXISTS "request_images_insert_requester" ON public.request_images;
CREATE POLICY "request_images_insert_requester" ON public.request_images
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.requests r WHERE r.id = request_id AND r.requester_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "request_images_delete_requester" ON public.request_images;
CREATE POLICY "request_images_delete_requester" ON public.request_images
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM public.requests r WHERE r.id = request_id AND r.requester_id = auth.uid()
    )
  );

-- =========================================================
-- 9. admin_notes: GRANTの明示（念のため、ポリシーはFOR ALLで既存定義済み）
-- =========================================================
-- 既存の "admin_notes_admin" ポリシー（0001で定義済み）を維持。変更なし。

-- =========================================================
-- 10. Storage: request-images / identity-documents バケット作成とポリシー
-- =========================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('request-images', 'request-images', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('identity-documents', 'identity-documents', false)
ON CONFLICT (id) DO NOTHING;

-- request-images: 案件関係者（依頼者本人・マッチ済み技能者・管理者）のみ読み取り可能。
-- アップロードパスは `request-images/<request_id>/<filename>` を前提とする。
DROP POLICY IF EXISTS "request_images_storage_select" ON storage.objects;
CREATE POLICY "request_images_storage_select" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'request-images' AND (
      public.is_admin() OR
      EXISTS (
        SELECT 1 FROM public.requests r
        WHERE r.id::text = (storage.foldername(name))[1] AND (
          r.requester_id = auth.uid() OR public.craftsman_can_access_request(r.id)
        )
      )
    )
  );

-- request-images: 依頼者本人のみアップロード可能。
DROP POLICY IF EXISTS "request_images_storage_insert" ON storage.objects;
CREATE POLICY "request_images_storage_insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'request-images' AND EXISTS (
      SELECT 1 FROM public.requests r
      WHERE r.id::text = (storage.foldername(name))[1] AND r.requester_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "request_images_storage_delete" ON storage.objects;
CREATE POLICY "request_images_storage_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'request-images' AND (
      public.is_admin() OR EXISTS (
        SELECT 1 FROM public.requests r
        WHERE r.id::text = (storage.foldername(name))[1] AND r.requester_id = auth.uid()
      )
    )
  );

-- identity-documents: 本人確認書類。非公開。本人・管理者のみアクセス可能。
-- アップロードパスは `identity-documents/<user_id>/<filename>` を前提とする。
DROP POLICY IF EXISTS "identity_documents_storage_select" ON storage.objects;
CREATE POLICY "identity_documents_storage_select" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'identity-documents' AND (
      public.is_admin() OR (storage.foldername(name))[1] = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "identity_documents_storage_insert" ON storage.objects;
CREATE POLICY "identity_documents_storage_insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'identity-documents' AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "identity_documents_storage_delete" ON storage.objects;
CREATE POLICY "identity_documents_storage_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'identity-documents' AND (
      public.is_admin() OR (storage.foldername(name))[1] = auth.uid()::text
    )
  );
