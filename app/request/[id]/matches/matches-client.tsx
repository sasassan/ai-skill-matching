"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2, RefreshCw, MessageCircle } from "lucide-react"

import { Button } from "@/components/ui/button"
import { generateMatches } from "@/lib/matching"
import { startConversation } from "@/lib/conversations"

/** マッチング候補が0件のときに表示する、初回生成ボタン。 */
export function GenerateMatchesButton({ requestId }: { requestId: string }) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  function handleClick() {
    setError(null)
    startTransition(async () => {
      try {
        await generateMatches(requestId)
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : "マッチング候補の生成に失敗しました。")
      }
    })
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <Button onClick={handleClick} disabled={isPending} className="gap-2">
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            生成中...
          </>
        ) : (
          "マッチング候補を生成"
        )}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

/** 既存のマッチング結果を破棄して再生成する、再マッチングボタン。 */
export function RegenerateMatchesButton({ requestId }: { requestId: string }) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  function handleClick() {
    setError(null)
    startTransition(async () => {
      try {
        await generateMatches(requestId)
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : "再マッチングに失敗しました。")
      }
    })
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        onClick={handleClick}
        disabled={isPending}
        className="gap-1.5"
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <RefreshCw className="h-4 w-4" />
        )}
        再マッチング
      </Button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

/** 候補カードの「相談する」ボタン。会話を開始し、チャット画面へ遷移する。 */
export function StartConversationButton({
  requestId,
  craftsmanId,
}: {
  requestId: string
  craftsmanId: string
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  function handleClick() {
    setError(null)
    startTransition(async () => {
      try {
        const { conversationId } = await startConversation(requestId, craftsmanId)
        router.push(`/request/${requestId}/messages/${conversationId}`)
      } catch (e) {
        setError(e instanceof Error ? e.message : "会話の開始に失敗しました。")
      }
    })
  }

  return (
    <div className="flex flex-col gap-1 sm:flex-1">
      <Button
        size="sm"
        onClick={handleClick}
        disabled={isPending}
        className="w-full gap-1"
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <MessageCircle className="h-4 w-4" />
        )}
        相談する
      </Button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
