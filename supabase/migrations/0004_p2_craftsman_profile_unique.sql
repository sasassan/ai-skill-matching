-- P2: 初訪問者UX — プロフィール編集のupsertに必要な一意制約
--
-- 対象: docs/commercial-mvp-plan.md P2セクション（121〜128行）
-- 内容: craftsman_profiles.user_id に一意制約を追加する。
--   1人の職人（auth.users/profiles 1行）につきcraftsman_profilesは1行のみとし、
--   app/craftsman/profile/page.tsx からの upsert(onConflict: "user_id") を
--   安全に（重複作成せず）実行できるようにする。

CREATE UNIQUE INDEX IF NOT EXISTS craftsman_profiles_user_id_unique
  ON public.craftsman_profiles (user_id);
