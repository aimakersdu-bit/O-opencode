import { createSignal, For, Show, type JSX } from "solid-js"
import { Button } from "@opencode-ai/ui/button"
import { Icon } from "@opencode-ai/ui/icon"
import { OcrFindingCard } from "./ocr-finding-card"
import type { OcrReviewStore } from "./ocr-review-store"
import type { OcrFinding } from "./types"

export interface OcrDoneViewProps {
  store: OcrReviewStore
  onRereview: () => void
  onApplyFix: (finding: OcrFinding) => void
  onApplyAllFixes?: () => void
  onDiscard: (finding: OcrFinding) => void
  onMarkFalsePositive: (finding: OcrFinding) => void
  onViewFile?: (file: string) => void
  onViewFinding?: (finding: OcrFinding) => void
  onBackToIdle: () => void
}

export function OcrDoneView(props: OcrDoneViewProps) {
  const [filter, setFilter] = createSignal<"all" | "unresolved" | "blocking">("all")

  const summary = () => props.store.state.summary
  const findings = () => props.store.state.findings

  const filteredFindings = () => {
    const list = findings()
    if (filter() === "unresolved") {
      return list.filter((f) => f.status === "open")
    }
    if (filter() === "blocking") {
      return list.filter((f) => (f.severity === "critical" || f.severity === "high") && f.status === "open")
    }
    return list
  }

  const unresolvedCount = () => findings().filter((f) => f.status === "open").length

  return (
    <div class="flex flex-col h-full overflow-y-auto px-4 py-3 gap-4 text-sm text-text-base">
      {/* 综合健康度仪表盘卡片 */}
      <Show when={summary()}>
        {(sum) => (
          <div class="flex flex-col gap-3 p-4 rounded-xl border border-border-base bg-background-base shadow-xs">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-3">
                <div
                  class="flex items-center justify-center size-12 rounded-xl text-lg font-bold font-mono"
                  classList={{
                    "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30": sum().score >= 85,
                    "bg-amber-500/15 text-amber-400 border border-amber-500/30":
                      sum().score >= 60 && sum().score < 85,
                    "bg-rose-500/15 text-rose-400 border border-rose-500/30": sum().score < 60,
                  }}
                >
                  {sum().score}
                </div>
                <div class="flex flex-col">
                  <div class="text-xs text-text-weak">质量评审结论</div>
                  <div class="text-sm font-semibold text-text-strong">
                    <Show when={sum().verdict === "passed"}>
                      <span class="text-emerald-400">审查通过 (零高危缺陷)</span>
                    </Show>
                    <Show when={sum().verdict === "needs_fix"}>
                      <span class="text-amber-400">需改进 (存在中高风险项)</span>
                    </Show>
                    <Show when={sum().verdict === "blocked"}>
                      <span class="text-rose-400">门禁阻断 (存在严重安全或规约违规)</span>
                    </Show>
                  </div>
                </div>
              </div>

              <div class="flex items-center gap-2 shrink-0">
                <Show when={unresolvedCount() > 0 && props.onApplyAllFixes}>
                  <Button
                    size="small"
                    variant="primary"
                    onClick={props.onApplyAllFixes}
                    class="flex items-center gap-1.5 text-xs font-semibold cursor-pointer shadow-xs"
                    title="一站式将全部待处理缺陷生成 Superpowers Bugfix 任务并发起修复"
                  >
                    <Icon name="edit" class="size-3.5" />
                    <span>一站应用修复 ({unresolvedCount()})</span>
                  </Button>
                </Show>

                <Button size="small" variant="secondary" onClick={props.onRereview} class="flex items-center gap-1.5 text-xs">
                  <Icon name="arrow-undo-down" class="size-3.5" />
                  <span>重新复审</span>
                </Button>
              </div>
            </div>

            {/* 统计指标网格 */}
            <div class="grid grid-cols-4 gap-2 pt-2 border-t border-border-base/50 text-center">
              <div class="flex flex-col p-1.5 rounded bg-background-stronger/40">
                <span class="text-[10px] text-rose-400 font-medium">Critical</span>
                <span class="text-sm font-bold font-mono text-rose-400">{sum().counts.critical}</span>
              </div>
              <div class="flex flex-col p-1.5 rounded bg-background-stronger/40">
                <span class="text-[10px] text-amber-400 font-medium">High</span>
                <span class="text-sm font-bold font-mono text-amber-400">{sum().counts.high}</span>
              </div>
              <div class="flex flex-col p-1.5 rounded bg-background-stronger/40">
                <span class="text-[10px] text-blue-400 font-medium">Medium</span>
                <span class="text-sm font-bold font-mono text-blue-400">{sum().counts.medium}</span>
              </div>
              <div class="flex flex-col p-1.5 rounded bg-background-stronger/40">
                <span class="text-[10px] text-slate-400 font-medium">Low</span>
                <span class="text-sm font-bold font-mono text-slate-400">{sum().counts.low}</span>
              </div>
            </div>
          </div>
        )}
      </Show>

      {/* 缺陷列表过滤器 */}
      <div class="flex items-center justify-between pt-1">
        <div class="flex items-center gap-1 bg-background-base p-0.5 rounded-lg border border-border-base text-xs">
          <button
            type="button"
            onClick={() => setFilter("all")}
            class="px-2 py-0.5 rounded transition-colors"
            classList={{
              "bg-background-stronger text-text-strong font-medium": filter() === "all",
              "text-text-weak hover:text-text-base": filter() !== "all",
            }}
          >
            全部 ({findings().length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("unresolved")}
            class="px-2 py-0.5 rounded transition-colors"
            classList={{
              "bg-background-stronger text-text-strong font-medium": filter() === "unresolved",
              "text-text-weak hover:text-text-base": filter() !== "unresolved",
            }}
          >
            待处理 ({unresolvedCount()})
          </button>
          <button
            type="button"
            onClick={() => setFilter("blocking")}
            class="px-2 py-0.5 rounded transition-colors"
            classList={{
              "bg-background-stronger text-rose-400 font-medium": filter() === "blocking",
              "text-text-weak hover:text-text-base": filter() !== "blocking",
            }}
          >
            阻断项
          </button>
        </div>

        <button
          type="button"
          onClick={props.onBackToIdle}
          class="text-xs text-brand-400 hover:text-brand-300 cursor-pointer font-medium"
        >
          返回文件选择
        </button>
      </div>

      {/* 缺陷卡片列表 */}
      <div class="flex flex-col gap-3 flex-1 min-h-0">
        <Show
          when={filteredFindings().length > 0}
          fallback={
            <div class="flex flex-col items-center justify-center py-12 text-center text-text-weak gap-2">
              <Icon name="check" class="size-8 text-emerald-400/60" />
              <span class="text-xs">无匹配的审查缺陷</span>
            </div>
          }
        >
          <For each={filteredFindings()}>
            {(finding) => (
              <OcrFindingCard
                finding={finding}
                onApplyFix={props.onApplyFix}
                onDiscard={props.onDiscard}
                onMarkFalsePositive={props.onMarkFalsePositive}
                onViewFile={props.onViewFile}
                onViewFinding={props.onViewFinding}
              />
            )}
          </For>
        </Show>
      </div>
    </div>
  )
}
