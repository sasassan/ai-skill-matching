import Link from "next/link"
import { FileText, CreditCard } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { StatusBadge } from "@/components/status-badge"
import {
  transactions,
  getEscrowForTransaction,
  getTransactionCraftsmanName,
} from "@/lib/demo-data"
import { formatDate, formatCurrency } from "@/lib/utils"
import { isDemoMode } from "@/lib/env"
import { getServerProfile, createServerSupabaseClient } from "@/lib/supabase-server"
import { listMyTransactions } from "@/lib/estimates"
import { getCraftsmanProfileWithUserById } from "@/lib/craftsmen"
import type { TransactionStatus } from "@/lib/types"

const transactionStatusLabel: Record<TransactionStatus, string> = {
  contracted: "契約済",
  in_progress: "製作中",
  delivered: "納品済",
  completed: "完了",
}

export default async function TransactionsPage() {
  if (isDemoMode()) {
    return <DemoTransactionsPage />
  }

  const profile = await getServerProfile()
  if (!profile) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">ログインが必要です</h1>
      </div>
    )
  }

  const transactionList = await listMyTransactions()

  const supabase = await createServerSupabaseClient()
  const requestIds = Array.from(new Set(transactionList.map((t) => t.requestId)))
  const { data: requestRows } =
    requestIds.length > 0
      ? await supabase.from("requests").select("id, title").in("id", requestIds)
      : { data: [] as { id: string; title: string }[] }
  const requestTitleMap = new Map(
    (requestRows ?? []).map((r) => [r.id as string, r.title as string])
  )

  const craftsmanIds = Array.from(new Set(transactionList.map((t) => t.craftsmanId)))
  const craftsmen = await Promise.all(
    craftsmanIds.map((cid) => getCraftsmanProfileWithUserById(cid))
  )
  const craftsmanNameMap = new Map(
    craftsmen
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .map((c) => [c.id, c.userName])
  )

  return (
    <div className="container mx-auto px-4 py-10">
      <div className="mb-8">
        <h1 className="font-serif text-xl font-bold md:text-2xl">取引管理</h1>
        <p className="mt-2 text-muted-foreground">
          進行中の取引と過去の取引を確認できます。
        </p>
      </div>

      <Card className="rounded-2xl">
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            <CardTitle className="font-serif">取引一覧</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table className="responsive-table">
            <TableHeader>
              <TableRow>
                <TableHead>案件名</TableHead>
                <TableHead>技能者</TableHead>
                <TableHead>金額</TableHead>
                <TableHead>ステータス</TableHead>
                <TableHead>更新日</TableHead>
                <TableHead className="text-right">アクション</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactionList.map((tx) => (
                <TableRow key={tx.id}>
                  <TableCell className="font-medium">
                    {requestTitleMap.get(tx.requestId) ?? "依頼"}
                  </TableCell>
                  <TableCell>{craftsmanNameMap.get(tx.craftsmanId) ?? "不明"}</TableCell>
                  <TableCell>{formatCurrency(tx.amount)}</TableCell>
                  <TableCell>
                    <Badge variant="default">{transactionStatusLabel[tx.status]}</Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(tx.updatedAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/transactions/${tx.id}`}>詳細</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {transactionList.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    取引はありません。
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

function DemoTransactionsPage() {
  return (
    <div className="container mx-auto px-4 py-10">
      <div className="mb-8">
        <h1 className="font-serif text-xl font-bold md:text-2xl">取引管理</h1>
        <p className="mt-2 text-muted-foreground">
          進行中の取引と過去の取引を確認できます。
        </p>
      </div>

      <Card className="rounded-2xl">
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            <CardTitle className="font-serif">取引一覧</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table className="responsive-table">
            <TableHeader>
              <TableRow>
                <TableHead>案件名</TableHead>
                <TableHead>技能者</TableHead>
                <TableHead>金額</TableHead>
                <TableHead>ステータス</TableHead>
                <TableHead>更新日</TableHead>
                <TableHead className="text-right">アクション</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactions.map((tx) => {
                const escrow = getEscrowForTransaction(tx.id)
                return (
                  <TableRow key={tx.id}>
                    <TableCell className="font-medium">{tx.title}</TableCell>
                    <TableCell>{getTransactionCraftsmanName(tx)}</TableCell>
                    <TableCell>{formatCurrency(tx.amount)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusBadge status={tx.status} />
                        {escrow && escrow.status === "held" && (
                          <CreditCard className="h-3.5 w-3.5 text-primary" />
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(tx.updatedAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/transactions/${tx.id}`}>詳細</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
              {transactions.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    取引はありません。
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
