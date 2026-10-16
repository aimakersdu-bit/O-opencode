import { Match, Switch, Show } from "solid-js"
import { Icon } from "@opencode-ai/ui/icon"
import { IconButton } from "@opencode-ai/ui/icon-button"
import { useOcrReview, type UseOcrReviewProps } from "./use-ocr-review"
import { OcrIdleView } from "./ocr-idle-view"
import { OcrRunningView } from "./ocr-running-view"
import { OcrDoneView } from "./ocr-done-view"
import { OcrLogDrawer } from "./ocr-log-drawer"

export interface OcrReviewPanelProps extends UseOcrReviewProps {
  onClose?: () => void
}

export function OcrReviewPanel(props: OcrReviewPanelProps) {
  const ocr = useOcrReview(props)

  return (
    <div class="flex flex-col h-full bg-background-base overflow-hidden select-none">
      {/* 顶部标题栏 */}
      <div class="flex items-center justify-between px-4 py-2.5 border-b border-border-base bg-background-base/80 shrink-0">
        <div class="flex items-center gap-2">
          <div class="flex items-center justify-center size-6 rounded bg-brand-500/15 text-brand-400">
            <Icon name="code" class="size-3.5" />
          </div>
          <span class="text-xs font-bold text-text-strong tracking-wide">
            AICodeReview
          </span>
        </div>

        <div class="flex items-center gap-2">
          {/* 日志快速切换按钮 */}
          <button
            type="button"
            data-testid="ocr-header-log-toggle"
            class={`text-xs px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer transition-colors border ${
              ocr.state.isLogsOpen
                ? "bg-brand-500/20 text-brand-300 border-brand-500/40 font-semibold"
                : "text-text-weak hover:text-text-base hover:bg-background-muted border-border-base/40"
            }`}
            onClick={() => ocr.toggleLogs()}
            title={ocr.state.isLogsOpen ? "点击收起日志" : "点击展开日志"}
          >
            <Icon name="terminal" class="size-3" />
            <span>日志</span>
            <Show when={ocr.state.logs.length > 0}>
              <span class="px-1 text-[10px] rounded-full bg-surface-base text-text-strong border border-border-base font-mono">
                {ocr.state.logs.length}
              </span>
            </Show>
          </button>

          <Show when={ocr.state.stage !== "idle"}>
            <button
              type="button"
              class="text-xs text-text-weak hover:text-brand-400 flex items-center gap-1 cursor-pointer transition-colors"
              onClick={() => ocr.setStage("idle")}
              title="重置为初始配置状态"
            >
              <Icon name="arrow-undo-down" class="size-3" />
              <span>重新配置</span>
            </button>
          </Show>
          {props.onClose && (
            <IconButton
              icon="close-small"
              variant="ghost"
              class="size-6 text-text-weak hover:text-text-base cursor-pointer"
              onClick={props.onClose}
              aria-label="关闭审查面板"
            />
          )}
        </div>
      </div>

      {/* 视图状态机切换 */}
      <div class="flex-1 min-h-0 overflow-hidden">
        <Switch>
          <Match when={ocr.state.stage === "idle"}>
            <OcrIdleView
              store={ocr}
              onStartReview={ocr.startReview}
              onChangeMode={ocr.changeMode}
              onReload={ocr.loadModeFiles}
              onViewFile={props.onViewFile}
            />
          </Match>
          <Match when={ocr.state.stage === "running"}>
            <OcrRunningView
              store={ocr}
              onCancel={ocr.cancelReview}
            />
          </Match>
          <Match when={ocr.state.stage === "done"}>
            <OcrDoneView
              store={ocr}
              onRereview={ocr.startReview}
              onApplyFix={ocr.applyFix}
              onApplyAllFixes={ocr.applyAllFixes}
              onDiscard={ocr.discardFinding}
              onMarkFalsePositive={ocr.markFalsePositive}
              onViewFile={props.onViewFile}
              onViewFinding={props.onViewFinding}
              onBackToIdle={() => ocr.setStage("idle")}
            />
          </Match>
        </Switch>
      </div>

      {/* 底部可折叠收起的 OCR 日志抽屉 */}
      <OcrLogDrawer store={ocr} />
    </div>
  )
}
