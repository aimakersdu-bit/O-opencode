import { Match, Switch } from "solid-js"
import { Icon } from "@opencode-ai/ui/icon"
import { IconButton } from "@opencode-ai/ui/icon-button"
import { useOcrReview, type UseOcrReviewProps } from "./use-ocr-review"
import { OcrIdleView } from "./ocr-idle-view"
import { OcrRunningView } from "./ocr-running-view"
import { OcrDoneView } from "./ocr-done-view"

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
            OpenCodeReview (OCR) 代码审查
          </span>
        </div>

        <div class="flex items-center gap-1">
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
              onDiscard={ocr.discardFinding}
              onMarkFalsePositive={ocr.markFalsePositive}
              onViewFile={props.onViewFile}
              onViewFinding={props.onViewFinding}
              onBackToIdle={() => ocr.setStage("idle")}
            />
          </Match>
        </Switch>
      </div>
    </div>
  )
}
