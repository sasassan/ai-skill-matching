import { AlertTriangle } from "lucide-react"

export function DemoModeBanner() {
  return (
    <div className="w-full bg-amber-500 px-4 py-2 text-center text-sm font-medium text-amber-950">
      <span className="inline-flex items-center gap-1.5">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        これはデモ環境です。表示されるデータ・決済・認証はすべて模擬のものです。
      </span>
    </div>
  )
}
