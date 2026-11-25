"use client"

import { useState, useTransition } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { saveSpecification } from "@/lib/specifications"
import type { DbSpecification } from "@/lib/types"

export function SpecEditForm({
  requestId,
  spec,
}: {
  requestId: string
  spec: DbSpecification
}) {
  const [title, setTitle] = useState(spec.title)
  const [category, setCategory] = useState(spec.category)
  const [summary, setSummary] = useState(spec.summary)
  const [budget, setBudget] = useState(spec.budget ?? "")
  const [deadline, setDeadline] = useState(spec.deadline ?? "")
  const [notes, setNotes] = useState(spec.notes ?? "")
  const [visibility, setVisibility] = useState<DbSpecification["visibility"]>(spec.visibility)
  const [isPending, startTransition] = useTransition()
  const [message, setMessage] = useState<{ kind: "info" | "error"; text: string } | null>(null)

  function handleSave() {
    setMessage(null)
    startTransition(async () => {
      try {
        await saveSpecification(spec.id, requestId, {
          title,
          category,
          summary,
          budget,
          deadline,
          notes,
          visibility,
        })
        setMessage({ kind: "info", text: "仕様を保存しました。" })
      } catch (e) {
        setMessage({
          kind: "error",
          text: e instanceof Error ? e.message : "仕様の保存に失敗しました。",
        })
      }
    })
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="title">タイトル</Label>
          <Input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-xl"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="category">カテゴリ</Label>
          <Input
            id="category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="summary">要約</Label>
        <Textarea
          id="summary"
          rows={3}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          className="resize-none rounded-xl"
        />
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="budget">予算</Label>
          <Input
            id="budget"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className="rounded-xl"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="deadline">納期</Label>
          <Input
            id="deadline"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="rounded-xl"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="notes">備考・要望</Label>
        <Textarea
          id="notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="resize-none rounded-xl"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="visibility">共有範囲</Label>
        <select
          id="visibility"
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as DbSpecification["visibility"])}
          className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none ring-ring focus-visible:ring-1"
        >
          <option value="matched_craftsmen">マッチング候補の職人のみに共有</option>
          <option value="private">非公開（自分のみ）</option>
          <option value="public">公開</option>
        </select>
      </div>

      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={message.kind === "error" ? "text-sm text-destructive" : "text-sm text-primary"}
        >
          {message.text}
        </p>
      )}

      <Button
        type="button"
        variant="outline"
        className="w-full sm:w-auto"
        onClick={handleSave}
        disabled={isPending}
      >
        {isPending ? "保存中..." : "仕様を保存"}
      </Button>
    </div>
  )
}
