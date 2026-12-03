"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  ArrowLeft,
  MessageCircle,
  PlayCircle,
  Truck,
  ClipboardCheck,
  Loader2,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { formatCurrency, formatDate } from "@/lib/utils"
import { updateTransactionStatus } from "@/lib/estimates"
import type { DbTransaction, TransactionStatus, TransactionViewerRole } from "@/lib/types"

const transactionStatusLabel: Record<TransactionStatus, string> = {
  contracted: "契約済",
  in_progress: "製作中",
  delivered: "納品済",
  completed: "完了",
}

// 依頼者は delivered -> completed のみ、職人は contracted -> in_progress, in_progress -> delivered のみ可能。
const ALLOWED_TRANSITIONS: Record<
  TransactionStatus,
  { requester: TransactionStatus[]; craftsman: TransactionStatus[] }
> = {
  contracted: { requester: [], craftsman: ["in_progress"] },
  in_progress: { requester: [], craftsman: ["delivered"] },
  delivered: { requester: ["completed"], craftsman: [] },
  completed: { requester: [], craftsman: [] },
}

const nextActionConfig: Record<
  TransactionStatus,
  { label: string; icon: typeof PlayCircle }
> = {
  contracted: { label: "作業を開始する", icon: PlayCircle },
  in_progress: { label: "納品する", icon: Truck },
  delivered: { label: "検収して完了", icon: ClipboardCheck },
  completed: { label: "完了", icon: ClipboardCheck },
}

export function RealTransactionDetailClient({
  transaction,
  requestTitle,
  craftsmanName,
  viewerRole,
}: {
  transaction: DbTransaction
  requestTitle: string
  craftsmanName: string
  viewerRole: TransactionViewerRole
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const allowed = ALLOWED_TRANSITIONS[transaction.status]
  const allowedNext =
    viewerRole === "requester"
      ? allowed.requester
      : viewerRole === "craftsman"
        ? allowed.craftsman
        : []
  const nextStatus = allowedNext[0]

  function handleTransition(next: TransactionStatus) {
    if (isPending) return
    setError(null)
    startTransition(async () => {
      try {
        await updateTransactionStatus(transaction.id, next)
        toast.success("取引ステータスを更新しました。")
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : "ステータスの更新に失敗しました。")
      }
    })
  }

  const actionConfig = nextStatus ? nextActionConfig[nextStatus] : null
  const ActionIcon = actionConfig?.icon

  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <Button variant="ghost" size="sm" asChild className="mb-4">
        <Link href="/transactions">
          <ArrowLeft className="mr-1 h-4 w-4" />
          取引一覧に戻る
        </Link>
      </Button>

      <div className="mb-8">
        <p className="text-sm text-muted-foreground">取引番号: {transaction.id}</p>
        <h1 className="font-serif text-2xl font-bold">{requestTitle}</h1>
      </div>

      <Card className="mb-6 rounded-2xl">
        <CardHeader className="flex-row items-start justify-between">
          <div>
            <CardTitle className="font-serif text-base">取引概要</CardTitle>
            <CardDescription>
              技能者: {craftsmanName} / 更新: {formatDate(transaction.updatedAt)}
            </CardDescription>
          </div>
          <Badge variant="default">{transactionStatusLabel[transaction.status]}</Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-baseline gap-2">
            <span className="text-sm text-muted-foreground">合計金額</span>
            <span className="font-serif text-3xl font-bold text-primary">
              {formatCurrency(transaction.amount)}
            </span>
          </div>

          <Separator />

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="gap-1" asChild>
              <Link href={`/request/${transaction.requestId}/estimates`}>
                <MessageCircle className="h-4 w-4" />
                見積もり一覧
              </Link>
            </Button>

            {nextStatus && actionConfig && ActionIcon && (
              <Button
                size="sm"
                className="gap-1"
                onClick={() => handleTransition(nextStatus)}
                disabled={isPending}
              >
                {isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ActionIcon className="h-4 w-4" />
                )}
                {actionConfig.label}
              </Button>
            )}

            {transaction.status === "completed" && (
              <Badge variant="secondary" className="gap-1">
                <ClipboardCheck className="h-3.5 w-3.5" />
                この取引は完了しています
              </Badge>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
