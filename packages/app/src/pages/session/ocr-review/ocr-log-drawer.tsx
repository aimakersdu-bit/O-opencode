import { createSignal, createEffect, For, Show } from "solid-js"
import { Icon } from "@opencode-ai/ui/icon"
import type { OcrReviewStore } from "./ocr-review-store"
import type { OcrLogEntry } from "./types"

export interface OcrLogDrawerProps {
  store: OcrReviewStore
}

export function OcrLogDrawer(props: OcrLogDrawerProps) {
  let logContainerRef: HTMLDivElement | undefined
  const [copied, setCopied] = createSignal(false)
  const [expandedDetails, setExpandedDetails] = createSignal<Record<string, boolean>>({})

  const logs = () => props.store.state.logs
  const isOpen = () => props.store.state.isLogsOpen
  const latestLog = () => logs()[logs().length - 1]

  // Auto-scroll to bottom when new logs arrive if drawer is open
  createEffect(() => {
    if (isOpen() && logContainerRef) {
      const _ = logs().length
      queueMicrotask(() => {
        if (logContainerRef) {
          logContainerRef.scrollTop = logContainerRef.scrollHeight
        }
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
        return "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
      case "success":
        return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
      case "warn":
        return "bg-amber-500/15 text-amber-400 border-amber-500/30"
      case "error":
        return "bg-rose-500/15 text-rose-400 border-rose-500/30"
      case "info":
      default:
        return "bg-zinc-500/15 text-zinc-400 border-zinc-500/30"
    }
  }

  return (
    <div
      data-testid="ocr-log-drawer"
      class="border-t border-border-base bg-[#0c0e14] shrink-0 transition-all duration-200 select-text font-mono text-xs"
    >
      {/* 头部控制栏：收起或展开时均显示 */}
      <div class="flex items-center justify-between px-3 py-1.5 border-b border-border-base/50 bg-[#12151e] select-none">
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
          <span class="px-1.5 py-0.2 rounded-full text-[10px] bg-zinc-800 text-zinc-300 border border-zinc-700/60 shrink-0">
            {logs().length}
          </span>

          <Show when={!isOpen() && latestLog()}>
            {(log) => (
              <span class="truncate text-[10px] text-zinc-400 ml-2 hidden sm:inline">
                [{log().timestamp}] {log().message}
              </span>
            )}
          </Show>
        </button>

        <div class="flex items-center gap-1.5 shrink-0 ml-2">
          <Show when={isOpen()}>
            <button
              type="button"
              class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80 cursor-pointer transition-colors"
              onClick={handleCopyLogs}
              title="复制全部日志"
            >
              <Icon name="copy" class="size-3" />
              <span>{copied() ? "已复制" : "复制"}</span>
            </button>

            <button
              type="button"
              class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-zinc-400 hover:text-rose-400 hover:bg-zinc-800/80 cursor-pointer transition-colors"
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
            class="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-zinc-800/90 hover:bg-brand-500/20 text-zinc-300 hover:text-brand-300 border border-zinc-700/70 cursor-pointer transition-all"
            onClick={() => props.store.toggleLogs()}
            title={isOpen() ? "收起日志界面" : "展开日志界面"}
          >
            <span>{isOpen() ? "收起日志" : "展开日志"}</span>
            <Icon name={isOpen() ? "chevron-down" : "arrow-up"} class="size-3" />
          </button>
        </div>
      </div>

      {/* 展开的日志视窗内容区 */}
      <Show when={isOpen()}>
        <div
          ref={logContainerRef}
          data-testid="ocr-log-content-area"
          class="h-56 overflow-y-auto px-3 py-2 space-y-1.5 bg-[#090b10] text-zinc-300"
        >
          <Show
            when={logs().length > 0}
            fallback={
              <div class="flex flex-col items-center justify-center h-full text-zinc-500 text-[11px] gap-1 py-8">
                <Icon name="terminal" class="size-5 opacity-40" />
                <span>暂无 OCR 执行日志</span>
                <span class="text-[10px] text-zinc-600">切换审查范围、加载规约或触发审查后将在此输出实时指令流</span>
              </div>
            }
          >
            <For each={logs()}>
              {(entry) => {
                const isDetailOpen = () => Boolean(expandedDetails()[entry.id])
                return (
                  <div class="leading-relaxed hover:bg-zinc-900/60 p-1 rounded transition-colors group">
                    <div class="flex items-start gap-1.5">
                      <span class="text-zinc-600 text-[10px] shrink-0 select-none">[{entry.timestamp}]</span>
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
                            ? "text-cyan-300 font-semibold"
                            : entry.level === "error"
                              ? "text-rose-300"
                              : entry.level === "warn"
                                ? "text-amber-300"
                                : entry.level === "success"
                                  ? "text-emerald-300"
                                  : "text-zinc-300"
                        }`}
                      >
                        {entry.message}
                      </span>

                      <Show when={entry.durationMs !== undefined}>
                        <span class="text-zinc-600 text-[10px] shrink-0">{entry.durationMs}ms</span>
                      </Show>

                      <Show when={entry.details}>
                        <button
                          type="button"
                          class="text-[10px] text-brand-400/80 hover:text-brand-300 px-1 rounded bg-brand-500/10 cursor-pointer shrink-0"
                          onClick={() => toggleDetail(entry.id)}
                        >
                          {isDetailOpen() ? "折叠详情" : "查看详情"}
                        </button>
                      </Show>
                    </div>

                    <Show when={entry.details && isDetailOpen()}>
                      <div class="mt-1 ml-6 p-2 rounded bg-black/60 border border-zinc-800 text-[10px] text-zinc-400 whitespace-pre-wrap break-all">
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
