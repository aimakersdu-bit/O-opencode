import { createSignal, createEffect, For, Show } from "solid-js"
import { Icon } from "@opencode-ai/ui/icon"
import type { OcrReviewStore } from "./ocr-review-store"
import type { OcrLogEntry } from "./types"

export interface OcrLogDrawerProps {
  store: OcrReviewStore
}

export function OcrLogDrawer(props: OcrLogDrawerProps) {
  const [logContainer, setLogContainer] = createSignal<HTMLDivElement | null>(null)
  const [copied, setCopied] = createSignal(false)
  const [expandedDetails, setExpandedDetails] = createSignal<Record<string, boolean>>({})

  const logs = () => props.store.state.logs
  const isOpen = () => props.store.state.isLogsOpen
  const latestLog = () => logs()[logs().length - 1]

  // Auto-scroll to bottom when new logs arrive if drawer is open
  createEffect(() => {
    const el = logContainer()
    const _ = logs().length
    if (isOpen() && el) {
      queueMicrotask(() => {
        el.scrollTop = el.scrollHeight
      })
    }
  })

  const toggleDetail = (id: string) => {
    setExpandedDetails((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const handleCopyLogs = async () => {
    const text = logs()
      .map((l) => {
        const header = `[${l.timestamp}] [${l.level.toUpperCase()}] ${l.message}`
        const dur = l.durationMs ? ` (${l.durationMs}ms)` : ""
        const detail = l.details ? `\n  Details: ${l.details.replace(/\n/g, "\n  ")}` : ""
        return `${header}${dur}${detail}`
      })
      .join("\n")

    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  const getBadgeClass = (level: OcrLogEntry["level"]) => {
    switch (level) {
      case "cmd":
        return "bg-[#0284c7]/20 text-[#38bdf8] border-[#38bdf8]/40"
      case "success":
        return "bg-[#16a34a]/20 text-[#4ade80] border-[#4ade80]/40"
      case "warn":
        return "bg-[#d97706]/20 text-[#fbbf24] border-[#fbbf24]/40"
      case "error":
        return "bg-[#dc2626]/20 text-[#f87171] border-[#f87171]/40"
      case "info":
      default:
        return "bg-[#475569]/30 text-[#cbd5e1] border-[#94a3b8]/40"
    }
  }

  return (
    <div
      data-testid="ocr-log-drawer"
      class="border-t border-border-base shrink-0 transition-all duration-200 select-text font-mono text-xs"
    >
      {/* 头部控制栏：收起或展开时均显示 */}
      <div class="flex items-center justify-between px-3 py-1.5 border-b border-border-base bg-surface-raised-base select-none">
        <button
          type="button"
          class="flex items-center gap-2 text-left cursor-pointer hover:opacity-90 transition-opacity min-w-0 flex-1 py-0.5"
          onClick={() => props.store.toggleLogs()}
          title={isOpen() ? "点击收起日志面板" : "点击展开日志面板"}
        >
          <div class="flex items-center justify-center size-4 rounded bg-brand-500/20 text-brand-400 shrink-0">
            <Icon name="terminal" class="size-2.5" />
          </div>
          <span class="font-bold text-text-strong text-[11px] shrink-0 tracking-wide">OCR 执行日志</span>
          <span class="px-1.5 py-0.2 rounded-full text-[10px] bg-surface-base text-text-strong border border-border-base shrink-0 font-semibold">
            {logs().length}
          </span>

          <Show when={!isOpen() && latestLog()}>
            {(log) => (
              <span class="truncate text-[10px] text-text-weak ml-2 hidden sm:inline">
                [{log().timestamp}] {log().message}
              </span>
            )}
          </Show>
        </button>

        <div class="flex items-center gap-1.5 shrink-0 ml-2">
          <Show when={isOpen()}>
            <button
              type="button"
              class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-text-base hover:text-text-strong hover:bg-surface-base cursor-pointer transition-colors"
              onClick={handleCopyLogs}
              title="复制全部日志"
            >
              <Icon name="copy" class="size-3" />
              <span>{copied() ? "已复制" : "复制"}</span>
            </button>

            <button
              type="button"
              class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-text-base hover:text-rose-400 hover:bg-surface-base cursor-pointer transition-colors"
              onClick={() => props.store.clearLogs()}
              title="清空日志"
            >
              <Icon name="trash" class="size-3" />
              <span>清空</span>
            </button>
          </Show>

          {/* 核心显眼收起/展开按钮 */}
          <button
            type="button"
            data-testid="ocr-log-toggle-btn"
            class="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-surface-base hover:bg-surface-raised-base text-text-strong border border-border-base cursor-pointer transition-all shadow-xs"
            onClick={() => props.store.toggleLogs()}
            title={isOpen() ? "收起日志界面" : "展开日志界面"}
          >
            <span>{isOpen() ? "收起日志" : "展开日志"}</span>
            <Icon name={isOpen() ? "chevron-down" : "arrow-up"} class="size-3" />
          </button>
        </div>
      </div>

      {/* 展开的日志视窗内容区：采用深色终端控制台配色，文字采用高对比度亮色 */}
      <Show when={isOpen()}>
        <div
          ref={setLogContainer}
          data-testid="ocr-log-content-area"
          class="h-56 overflow-y-auto px-3 py-2 space-y-1.5 bg-[#0d1117] text-[#f8fafc]"
        >
          <Show
            when={logs().length > 0}
            fallback={
              <div class="flex flex-col items-center justify-center h-full text-[#94a3b8] text-[11px] gap-1 py-8">
                <Icon name="terminal" class="size-5 opacity-40 text-[#94a3b8]" />
                <span class="text-[#cbd5e1]">暂无 OCR 执行日志</span>
                <span class="text-[10px] text-[#94a3b8]">切换审查范围、加载规约或触发审查后将在此输出实时指令流</span>
              </div>
            }
          >
            <For each={logs()}>
              {(entry) => {
                const isDetailOpen = () => Boolean(expandedDetails()[entry.id])
                return (
                  <div class="leading-relaxed hover:bg-[#161b22] p-1 rounded transition-colors group">
                    <div class="flex items-start gap-1.5">
                      <span class="text-[#8b949e] text-[10px] shrink-0 select-none font-semibold">[{entry.timestamp}]</span>
                      <span
                        class={`px-1 py-0.2 rounded text-[9px] uppercase font-bold border shrink-0 ${getBadgeClass(
                          entry.level,
                        )}`}
                      >
                        {entry.level}
                      </span>
                      <span
                        class={`break-all text-[11px] flex-1 ${
                          entry.level === "cmd"
                            ? "text-[#38bdf8] font-bold"
                            : entry.level === "error"
                              ? "text-[#f87171] font-semibold"
                              : entry.level === "warn"
                                ? "text-[#fbbf24] font-semibold"
                                : entry.level === "success"
                                  ? "text-[#4ade80] font-medium"
                                  : "text-[#f8fafc]"
                        }`}
                      >
                        {entry.message}
                      </span>

                      <Show when={entry.durationMs !== undefined}>
                        <span class="text-[#8b949e] text-[10px] shrink-0 font-medium">{entry.durationMs}ms</span>
                      </Show>

                      <Show when={entry.details}>
                        <button
                          type="button"
                          class="text-[10px] text-[#38bdf8] hover:underline px-1 rounded bg-[#38bdf8]/15 cursor-pointer shrink-0 font-medium"
                          onClick={() => toggleDetail(entry.id)}
                        >
                          {isDetailOpen() ? "折叠详情" : "查看详情"}
                        </button>
                      </Show>
                    </div>

                    <Show when={entry.details && isDetailOpen()}>
                      <div class="mt-1 ml-6 p-2 rounded bg-[#161b22] border border-[#30363d] text-[10px] text-[#c9d1d9] whitespace-pre-wrap break-all font-mono">
                        {entry.details}
                      </div>
                    </Show>
                  </div>
                )
              }}
            </For>
          </Show>
        </div>
      </Show>
    </div>
  )
}
