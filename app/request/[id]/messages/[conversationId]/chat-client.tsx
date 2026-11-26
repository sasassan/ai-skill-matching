"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  Send,
  Paperclip,
  ImageIcon,
  File,
  Check,
  CheckCheck,
  FileImage,
  FileText,
  FilePlus,
  X,
  Loader2,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Separator } from "@/components/ui/separator"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { supabase } from "@/lib/supabase"
import {
  sendMessage,
  markMessagesRead,
  createChatAttachmentUploadUrl,
  type SendMessageAttachmentInput,
} from "@/lib/conversations"
import { formatDate } from "@/lib/utils"
import type { DbMessage } from "@/lib/types"

interface PendingAttachment {
  id: string
  file: File
  type: "image" | "file"
}

export function ChatClient({
  conversationId,
  requestId,
  requestTitle,
  currentUserId,
  counterpartName,
  counterpartAvatar,
  initialMessages,
  isCraftsman = false,
}: {
  conversationId: string
  requestId: string
  requestTitle: string
  currentUserId: string
  counterpartName: string
  counterpartAvatar: string | null
  initialMessages: DbMessage[]
  isCraftsman?: boolean
}) {
  const [messages, setMessages] = useState<DbMessage[]>(initialMessages)
  const [text, setText] = useState("")
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([])
  const [isSending, setIsSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const knownMessageIds = useRef<Set<string>>(new Set(initialMessages.map((m) => m.id)))

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages])

  // 画面表示時に相手からの未読メッセージを既読にする。
  useEffect(() => {
    void markMessagesRead(conversationId).catch(() => {
      // 既読化の失敗は致命的ではないため、画面上はサイレントに無視する。
    })
  }, [conversationId])

  // Supabase Realtimeで新着メッセージを購読する。
  useEffect(() => {
    const channel = supabase
      .channel(`conversation:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as {
            id: string
            conversation_id: string
            sender_id: string
            text: string
            created_at: string
            read_at: string | null
          }

          if (knownMessageIds.current.has(row.id)) return
          knownMessageIds.current.add(row.id)

          const newMessage: DbMessage = {
            id: row.id,
            conversationId: row.conversation_id,
            senderId: row.sender_id,
            text: row.text,
            createdAt: row.created_at,
            readAt: row.read_at,
            attachments: [],
          }

          setMessages((prev) => [...prev, newMessage])

          // 相手からの新着メッセージは表示と同時に既読化する。
          if (row.sender_id !== currentUserId) {
            void markMessagesRead(conversationId).catch(() => {})
          }
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [conversationId, currentUserId])

  async function handleSend() {
    if ((!text.trim() && pendingAttachments.length === 0) || isSending) return

    setIsSending(true)
    setError(null)

    try {
      const uploaded: SendMessageAttachmentInput[] = []
      for (const pending of pendingAttachments) {
        const { path, signedUrl } = await createChatAttachmentUploadUrl(
          conversationId,
          pending.file.name
        )
        const putResponse = await fetch(signedUrl, {
          method: "PUT",
          headers: { "Content-Type": pending.file.type || "application/octet-stream" },
          body: pending.file,
        })
        if (!putResponse.ok) {
          throw new Error(`添付ファイルのアップロードに失敗しました: ${pending.file.name}`)
        }
        uploaded.push({
          storagePath: path,
          fileName: pending.file.name,
          mimeType: pending.file.type || null,
          sizeBytes: pending.file.size,
        })
      }

      const { id } = await sendMessage(conversationId, text, uploaded)
      knownMessageIds.current.add(id)

      const newMessage: DbMessage = {
        id,
        conversationId,
        senderId: currentUserId,
        text: text.trim(),
        createdAt: new Date().toISOString(),
        readAt: null,
        attachments: uploaded.map((a, i) => ({
          id: `local-${id}-${i}`,
          messageId: id,
          storagePath: a.storagePath,
          fileName: a.fileName,
          mimeType: a.mimeType,
          sizeBytes: a.sizeBytes,
        })),
      }

      setMessages((prev) => [...prev, newMessage])
      setText("")
      setPendingAttachments([])
    } catch (e) {
      setError(e instanceof Error ? e.message : "メッセージの送信に失敗しました。")
    } finally {
      setIsSending(false)
    }
  }

  function handleFileSelect(type: "image" | "file") {
    const input = type === "image" ? imageInputRef.current : fileInputRef.current
    input?.click()
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>, type: "image" | "file") {
    const files = e.target.files
    if (!files) return
    Array.from(files).forEach((file) => {
      setPendingAttachments((prev) => [
        ...prev,
        { id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, file, type },
      ])
    })
    e.target.value = ""
  }

  function removeAttachment(id: string) {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== id))
  }

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8 md:py-10">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">{requestTitle}</p>
          <div className="flex items-center gap-3">
            <Avatar className="h-8 w-8">
              <AvatarImage src={counterpartAvatar ?? undefined} alt={counterpartName} />
              <AvatarFallback>{counterpartName.slice(0, 2)}</AvatarFallback>
            </Avatar>
            <h1 className="font-serif text-xl font-bold md:text-2xl">{counterpartName}</h1>
          </div>
        </div>
        {isCraftsman ? (
          <Button variant="outline" size="sm" asChild className="shrink-0 gap-1.5">
            <Link href={`/craftsman/estimates/new?requestId=${requestId}&conversationId=${conversationId}`}>
              <FilePlus className="h-4 w-4" />
              見積書を作成
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" asChild className="shrink-0 gap-1.5">
            <Link href={`/request/${requestId}/estimates`}>
              <FileText className="h-4 w-4" />
              見積もり
            </Link>
          </Button>
        )}
      </div>

      <Card className="rounded-2xl">
        <CardContent className="space-y-4 p-4 md:p-6">
          <div className="max-h-[50vh] space-y-4 overflow-y-auto pr-2 md:max-h-[60vh]">
            {messages.map((message) => {
              const isMe = message.senderId === currentUserId
              return (
                <div key={message.id} className={`flex gap-3 ${isMe ? "flex-row-reverse" : ""}`}>
                  <Avatar className="h-9 w-9 shrink-0">
                    {!isMe && (
                      <AvatarImage src={counterpartAvatar ?? undefined} alt={counterpartName} />
                    )}
                    <AvatarFallback>
                      {(isMe ? "自分" : counterpartName).slice(0, 2)}
                    </AvatarFallback>
                  </Avatar>
                  <div
                    className={`max-w-[85%] flex flex-col sm:max-w-[80%] ${
                      isMe ? "items-end" : "items-start"
                    }`}
                  >
                    <p className="mb-1 text-xs text-muted-foreground">
                      {isMe ? "自分" : counterpartName}
                    </p>
                    <div
                      className={`rounded-2xl px-4 py-3 text-sm ${
                        isMe ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                      }`}
                    >
                      {message.text && <p>{message.text}</p>}
                      {message.attachments.length > 0 && (
                        <div className="mt-2 space-y-2">
                          {message.attachments.map((att) => (
                            <a
                              key={att.id}
                              href={att.signedUrl ?? "#"}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${
                                isMe
                                  ? "bg-primary-foreground/20 text-primary-foreground"
                                  : "bg-background text-foreground"
                              }`}
                            >
                              {att.mimeType?.startsWith("image/") ? (
                                <FileImage className="h-4 w-4" />
                              ) : (
                                <File className="h-4 w-4" />
                              )}
                              <span className="truncate">{att.fileName}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                      <span>{formatDate(message.createdAt)}</span>
                      {isMe && (
                        <span className="flex items-center gap-0.5">
                          {message.readAt ? (
                            <>
                              <CheckCheck className="h-3 w-3 text-primary" />
                              既読
                            </>
                          ) : (
                            <>
                              <Check className="h-3 w-3" />
                              未読
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
            {messages.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                まだメッセージがありません。
              </p>
            )}
            <div ref={messagesEndRef} />
          </div>

          <Separator />

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          {pendingAttachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {pendingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-2 rounded-xl bg-muted px-3 py-1.5 text-xs"
                >
                  {att.type === "image" ? (
                    <ImageIcon className="h-3.5 w-3.5" />
                  ) : (
                    <File className="h-3.5 w-3.5" />
                  )}
                  <span className="max-w-[120px] truncate">{att.file.name}</span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.id)}
                    className="rounded-full p-0.5 hover:bg-background"
                    aria-label={`${att.file.name}を削除`}
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => onFileChange(e, "file")}
            />
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => onFileChange(e, "image")}
            />
            <Dialog>
              <DialogTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    aria-label="ファイルを添付"
                  />
                }
              >
                <Paperclip className="h-4 w-4" aria-hidden="true" />
              </DialogTrigger>
              <DialogContent className="rounded-2xl">
                <DialogHeader>
                  <DialogTitle className="font-serif">ファイルを添付</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1 gap-2"
                      onClick={() => handleFileSelect("image")}
                    >
                      <ImageIcon className="h-4 w-4" />
                      画像
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1 gap-2"
                      onClick={() => handleFileSelect("file")}
                    >
                      <File className="h-4 w-4" />
                      ファイル
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  void handleSend()
                }
              }}
              placeholder="メッセージを入力..."
              aria-label="メッセージを入力"
              className="min-w-0 flex-1 rounded-xl text-base sm:text-sm"
            />
            <Button
              onClick={() => void handleSend()}
              disabled={(!text.trim() && pendingAttachments.length === 0) || isSending}
              className="shrink-0 gap-1"
            >
              {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              送信
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
