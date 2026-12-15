import { Show } from "solid-js"
import { Button } from "@opencode-ai/ui/button"
import { Icon } from "@opencode-ai/ui/icon"
import type { OcrFinding } from "./types"

export interface OcrFindingCardProps {
  finding: OcrFinding
  onApplyFix: (finding: OcrFinding) => void
  onDiscard: (finding: OcrFinding) => void
  onMarkFalsePositive: (finding: OcrFinding) => void
  onViewFile?: (file: string) => void
  onViewFinding?: (finding: OcrFinding) => void
}

export function OcrFindingCard(props: OcrFindingCardProps) {
  const isResolved = () => props.finding.status !== "open"

  return (
    <div
      class="flex flex-col gap-2.5 p-3 rounded-lg border bg-background-base transition-colors cursor-pointer hover:border-border-strong-base"
      classList={{
        "border-rose-500/30 bg-rose-500/5": props.finding.severity === "critical" && !isResolved(),
        "border-amber-500/30 bg-amber-500/5": props.finding.severity === "high" && !isResolved(),
        "border-blue-500/20": (props.finding.severity === "medium" || props.finding.severity === "low") && !isResolved(),
        "opacity-60 border-border-base bg-background-base/40": isResolved(),
      }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return
        if (props.onViewFinding) props.onViewFinding(props.finding)
        else props.onViewFile?.(props.finding.file)
      }}
    >
      {/* 头部元信息 */}
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span
            class="px-1.5 py-0.5 text-[10px] font-bold rounded uppercase tracking-wider shrink-0"
            classList={{
              "bg-rose-500/20 text-rose-400 border border-rose-500/40": props.finding.severity === "critical",
              "bg-amber-500/20 text-amber-400 border border-amber-500/40": props.finding.severity === "high",
              "bg-blue-500/20 text-blue-400 border border-blue-500/30": props.finding.severity === "medium",
              "bg-slate-500/20 text-slate-400 border border-slate-500/30": props.finding.severity === "low",
            }}
          >
            {props.finding.severity}
          </span>
          <Show when={props.finding.ruleId}>
            <span class="text-xs font-mono text-text-weak truncate">
              {props.finding.ruleId}
            </span>
          </Show>
        </div>

        {/* 状态徽标 */}
        <Show when={props.finding.status === "applied"}>
          <span class="text-[11px] font-medium text-emerald-400 flex items-center gap-1 shrink-0">
            <Icon name="check" class="size-3" /> 已应用修复
          </span>
        </Show>
        <Show when={props.finding.status === "discarded"}>
          <span class="text-[11px] font-medium text-text-weak flex items-center gap-1 shrink-0">
            已忽略
          </span>
        </Show>
        <Show when={props.finding.status === "false_positive"}>
          <span class="text-[11px] font-medium text-amber-400/80 flex items-center gap-1 shrink-0">
            标记误报
          </span>
        </Show>
      </div>

      {/* 定位与跳转 */}
      <div
        class="flex items-center justify-between gap-1.5 text-xs font-mono text-brand-400 hover:text-brand-300 cursor-pointer w-full group/loc py-0.5"
        onClick={() => {
          if (props.onViewFinding) props.onViewFinding(props.finding)
          else props.onViewFile?.(props.finding.file)
        }}
      >
        <div class="flex items-center gap-1.5 min-w-0">
          <Icon name="folder" class="size-3.5 shrink-0" />
          <span class="underline decoration-dotted truncate">{props.finding.file}:{props.finding.line}</span>
        </div>
        <span class="text-[10px] font-sans text-text-weak group-hover/loc:text-brand-400 transition-colors shrink-0">
          打开文件并查看行间注释 ↗
        </span>
      </div>

      {/* 问题描述 */}
      <div class="text-xs text-text-strong leading-relaxed">
        {props.finding.issue}
      </div>

      {/* 修复建议代码块 */}
      <Show when={props.finding.recommendation}>
        <div class="flex flex-col gap-1 p-2 rounded bg-background-stronger/70 border border-border-base text-xs font-mono text-text-base overflow-x-auto">
          <div class="text-[10px] text-text-weak uppercase font-sans">修复建议:</div>
          <pre class="whitespace-pre-wrap">{props.finding.recommendation}</pre>
        </div>
      </Show>

      {/* 操作按钮组 */}
      <Show when={!isResolved()}>
        <div class="flex items-center justify-end gap-2 pt-1 border-t border-border-base/50">
          <button
            type="button"
            onClick={() => props.onDiscard(props.finding)}
            class="px-2 py-1 text-xs text-text-weak hover:text-text-base rounded cursor-pointer transition-colors"
          >
            忽略
          </button>
          <button
            type="button"
            onClick={() => props.onMarkFalsePositive(props.finding)}
            class="px-2 py-1 text-xs text-text-weak hover:text-text-base rounded cursor-pointer transition-colors"
          >
            误报
          </button>
          <Button
            size="small"
            variant="primary"
            onClick={() => props.onApplyFix(props.finding)}
            class="px-2.5 py-1 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Icon name="edit" class="size-3" />
            <span>应用修复</span>
          </Button>
        </div>
      </Show>
    </div>
  )
}
