// デモモード / 実運用モードの判定ロジック。
//
// 優先順位:
// 1. NEXT_PUBLIC_DEMO_MODE が明示的に設定されていればそれに従う
//    ("true" でデモモード、"false" で実運用モード)
// 2. 未設定の場合は、Supabase接続設定が未設定/placeholderかどうかで自動判定する
//    （実運用に必須のSupabase環境変数が欠けている状態を安全側＝デモ扱いにする）

const PLACEHOLDER_SUPABASE_URL = "https://placeholder.supabase.co"
const PLACEHOLDER_SUPABASE_KEY = "placeholder-publishable-key"

function hasValidSupabaseConfig(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

  if (!url || !key) return false
  if (url === PLACEHOLDER_SUPABASE_URL) return false
  if (key === PLACEHOLDER_SUPABASE_KEY) return false

  return true
}

/**
 * デモモードかどうかを判定する。
 * クライアント/サーバーどちらからも呼び出し可能（NEXT_PUBLIC_*のみ参照）。
 */
export function isDemoMode(): boolean {
  const flag = process.env.NEXT_PUBLIC_DEMO_MODE
  if (flag === "true") return true
  if (flag === "false") return false

  // 明示フラグが未設定の場合は、Supabase設定の有無で自動判定する。
  return !hasValidSupabaseConfig()
}
