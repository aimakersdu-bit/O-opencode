import { Show } from "solid-js"
import { Button } from "@opencode-ai/ui/button"
import { Icon } from "@opencode-ai/ui/icon"
import { Spinner } from "@opencode-ai/ui/spinner"
import type { OcrReviewStore } from "./ocr-review-store"

export interface OcrRunningViewProps {
  store: OcrReviewStore
  onCancel: () => void
}

export function OcrRunningView(props: OcrRunningViewProps) {
  return (
    <div class="flex flex-col items-center justify-center h-full px-6 py-12 text-center gap-6">
      {/* 动画中心环 */}
      <div class="relative flex items-center justify-center size-24 rounded-full bg-brand-500/10 border border-brand-500/20 shadow-glow">
        <Spinner class="size-12 text-brand-500 animate-spin" />
        <div class="absolute inset-0 flex items-center justify-center">
          <Icon name="code" class="size-6 text-brand-400" />
        </div>
      </div>

      {/* 状态与文字 */}
      <div class="flex flex-col gap-1.5 max-w-sm">
        <h3 class="text-base font-semibold text-text-strong">AI 正在深度审查代码变更</h3>
        <p class="text-xs text-text-weak leading-relaxed">
          正调用 OpenCode 企业统一模型，根据工程架构与企业规约进行静态审计与漏洞排查...
        </p>
      </div>

      {/* 进度条与当前文件 */}
      <div class="w-full max-w-xs flex flex-col gap-2">
        <div class="flex items-center justify-between text-xs font-mono">
          <span class="text-text-weak">审查进度</span>
          <span class="text-brand-400 font-bold">{props.store.state.progressPercent}%</span>
        </div>
        <div class="w-full h-2 rounded-full bg-background-base overflow-hidden border border-border-base">
          <div
            class="h-full bg-gradient-to-r from-brand-500 to-cyan-400 transition-all duration-300 rounded-full"
            style={{ width: `${props.store.state.progressPercent}%` }}
          />
        </div>
        <Show when={props.store.state.currentReviewingFile}>
          <div class="truncate text-[11px] font-mono text-text-weak/80 text-left">
            正在分析: <span class="text-text-base">{props.store.state.currentReviewingFile}</span>
          </div>
        </Show>
      </div>

      {/* 取消操作 */}
      <div class="pt-4">
        <Button variant="secondary" size="small" onClick={props.onCancel} class="text-xs text-text-weak hover:text-text-base">
          取消审查
        </Button>
      </div>
    </div>
  )
}
