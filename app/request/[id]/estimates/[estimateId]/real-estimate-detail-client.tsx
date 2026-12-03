"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  FileText,
  User,
  Calendar,
  CheckCircle,
  XCircle,
  Printer,
  Loader2,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatCurrency, formatDate } from "@/lib/utils"
import { acceptEstimateAction, rejectEstimateAction } from "@/lib/estimates"
import type { DbEstimate } from "@/lib/types"
import { isEstimateExpired } from "@/lib/types"

const statusLabel: Record<DbEstimate["status"], string> = {
  pending: "未回答",
  accepted: "承認済み",
  rejected: "却下",
  expired: "期限切れ",
}

function statusBadgeVariant(
  status: DbEstimate["status"]
): "default" | "destructive" | "secondary" {
  if (status === "accepted") return "default"
  if (status === "rejected" || status === "expired") return "destructive"
  return "secondary"
}

interface RealEstimateDetailClientProps {
  requestId: string
  requestTitle: string
  estimate: DbEstimate
  craftsmanName: string
  craftsmanLocation: string
  /** 依頼者本人の場合のみ承認・却下ボタンを表示する。 */
  canApprove: boolean
}

export function RealEstimateDetailClient({
  requestId,
  requestTitle,
  estimate,
  craftsmanName,
  craftsmanLocation,
  canApprove,
}: RealEstimateDetailClientProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // 承認・却下の連打を防ぐため、クリック済みかどうかをローカルでも保持する。
  const [actionTaken, setActionTaken] = useState(false)
  // 期限切れは保存されたstatusではなくvalid_untilから算出し、一覧・承認処理と基準を揃える。
  const expired = isEstimateExpired(estimate)

  function handleApprove() {
    if (isPending || actionTaken) return
    setError(null)
    setActionTaken(true)
    startTransition(async () => {
      try {
        const { transactionId } = await acceptEstimateAction(estimate.id)
        toast.success("見積もりを承認しました。取引画面へ進みます。")
        router.push(`/transactions/${transactionId}`)
      } catch (e) {
        setActionTaken(false)
        setError(e instanceof Error ? e.message : "見積の承認に失敗しました。")
      }
    })
  }

  function handleReject() {
    if (isPending || actionTaken) return
    setError(null)
    setActionTaken(true)
    startTransition(async () => {
      try {
        await rejectEstimateAction(estimate.id)
        toast.info("見積もりを却下しました。")
        router.refresh()
      } catch (e) {
        setActionTaken(false)
        setError(e instanceof Error ? e.message : "見積の却下に失敗しました。")
      }
    })
  }

  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <Card className="rounded-2xl">
        <CardHeader className="flex-row items-start justify-between">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            <CardTitle className="font-serif">見積書</CardTitle>
          </div>
          <Badge variant={expired ? "destructive" : statusBadgeVariant(estimate.status)}>
            {expired ? "期限切れ" : statusLabel[estimate.status]}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">案件名</p>
              <p className="font-medium">{requestTitle}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">技能者</p>
              <p className="flex items-center gap-1 font-medium">
                <User className="h-3.5 w-3.5" />
                {craftsmanName}
                {craftsmanLocation && (
                  <span className="text-xs text-muted-foreground">（{craftsmanLocation}）</span>
                )}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">見積有効期限</p>
              <p className="flex items-center gap-1 font-medium">
                <Calendar className="h-3.5 w-3.5" />
                {formatDate(estimate.validUntil)}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">作成日</p>
              <p className="font-medium">{formatDate(estimate.createdAt)}</p>
            </div>
          </div>

          <Separator />

          <div className="overflow-x-auto rounded-xl border">
            <Table className="responsive-table">
              <TableHeader>
                <TableRow>
                  <TableHead>項目</TableHead>
                  <TableHead className="text-right">数量</TableHead>
                  <TableHead className="text-right">単価</TableHead>
                  <TableHead className="text-right">金額</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {estimate.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div>{item.name}</div>
                      {item.note && (
                        <p className="text-xs text-muted-foreground">{item.note}</p>
                      )}
                    </TableCell>
                    <TableCell className="text-right">{item.quantity}</TableCell>
                    <TableCell className="text-right">{formatCurrency(item.unitPrice)}</TableCell>
                    <TableCell className="text-right font-medium">
                      {formatCurrency(item.amount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="ml-auto max-w-xs space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">小計</span>
              <span>{formatCurrency(estimate.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">消費税（10%）</span>
              <span>{formatCurrency(estimate.tax)}</span>
            </div>
            <div className="flex justify-between text-lg font-bold">
              <span>合計</span>
              <span className="text-primary">{formatCurrency(estimate.total)}</span>
            </div>
          </div>

          <div className="rounded-xl bg-muted p-4">
            <p className="text-sm font-medium">備考・条件</p>
            <p className="mt-1 text-sm text-muted-foreground">{estimate.description}</p>
            {estimate.notes && (
              <p className="mt-2 text-sm text-muted-foreground">{estimate.notes}</p>
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="gap-1" asChild>
              <Link href={`/request/${requestId}/estimates`}>一覧に戻る</Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" />
              PDF風印刷
            </Button>
            {canApprove && estimate.status === "pending" && (
              <>
                <Button
                  size="sm"
                  className="gap-1"
                  onClick={handleApprove}
                  disabled={isPending || actionTaken || expired}
                >
                  {isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle className="h-4 w-4" />
                  )}
                  承認する
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1 border-destructive text-destructive hover:bg-destructive/10"
                  onClick={handleReject}
                  disabled={isPending || actionTaken}
                >
                  {isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  却下する
                </Button>
              </>
            )}
          </div>
          {canApprove && estimate.status === "pending" && expired && (
            <p className="text-sm text-muted-foreground">
              この見積もりは有効期限が切れているため承認できません。
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
