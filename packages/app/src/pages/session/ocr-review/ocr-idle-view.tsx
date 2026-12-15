import { For, Show, type JSX } from "solid-js"
import { Button } from "@opencode-ai/ui/button"
import { Icon } from "@opencode-ai/ui/icon"
import { Spinner } from "@opencode-ai/ui/spinner"
import type { OcrReviewStore } from "./ocr-review-store"
import type { OcrReviewMode } from "./types"

export interface OcrIdleViewProps {
  store: OcrReviewStore
  onStartReview: () => void
  onChangeMode?: (mode: OcrReviewMode, customRef?: string) => void
  onReload?: (ref?: string) => void
  onViewFile?: (file: string) => void
}

export function OcrIdleView(props: OcrIdleViewProps) {
  const selectedCount = () => props.store.state.files.filter((f) => f.selected).length
  const totalCount = () => props.store.state.files.length

  const handleModeChange = (mode: OcrReviewMode) => {
    props.onChangeMode?.(mode)
  }

  const handleSelectAll = () => {
    const allSelected = selectedCount() === totalCount()
    props.store.setAllFilesSelected(!allSelected)
  }

  return (
    <div class="flex flex-col h-full overflow-y-auto px-4 py-3 gap-3.5 text-sm text-text-base">
      {/* 头部审查模式切换 */}
      <div class="flex flex-col gap-2">
        <div class="text-xs font-semibold text-text-weak uppercase tracking-wider">审查范围</div>
        <div class="grid grid-cols-3 gap-1.5 p-1 bg-background-base rounded-lg border border-border-base">
          <button
            type="button"
            onClick={() => handleModeChange("uncommitted")}
            class="px-2 py-1 text-xs font-medium rounded transition-colors text-center cursor-pointer"
            classList={{
              "bg-background-stronger text-text-strong shadow-xs": props.store.state.mode === "uncommitted",
              "text-text-weak hover:text-text-base": props.store.state.mode !== "uncommitted",
            }}
          >
            未提交修改
          </button>
          <button
            type="button"
            onClick={() => handleModeChange("branch")}
            class="px-2 py-1 text-xs font-medium rounded transition-colors text-center cursor-pointer"
            classList={{
              "bg-background-stronger text-text-strong shadow-xs": props.store.state.mode === "branch",
              "text-text-weak hover:text-text-base": props.store.state.mode !== "branch",
            }}
          >
            对比基准分支
          </button>
          <button
            type="button"
            onClick={() => handleModeChange("commit")}
            class="px-2 py-1 text-xs font-medium rounded transition-colors text-center cursor-pointer"
            classList={{
              "bg-background-stronger text-text-strong shadow-xs": props.store.state.mode === "commit",
              "text-text-weak hover:text-text-base": props.store.state.mode !== "commit",
            }}
          >
            指定提交
          </button>
        </div>

        {/* 分支对比配置条 */}
        <Show when={props.store.state.mode === "branch"}>
          <div class="flex flex-col gap-2 p-2.5 bg-background-base rounded-lg border border-border-base text-xs">
            <div class="flex items-center justify-between text-text-weak">
              <span class="font-medium text-text-strong">基准对比目标分支：</span>
              <Show when={props.store.state.currentBranch}>
                <span class="font-mono text-[11px] text-text-weak">当前分支: {props.store.state.currentBranch}</span>
              </Show>
            </div>
            <div class="flex items-center gap-1.5">
              <input
                type="text"
                value={props.store.state.customRef ?? props.store.state.defaultBranch ?? "dev"}
                onInput={(e) => props.store.setCustomRef(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    props.onReload?.(props.store.state.customRef)
                  }
                }}
                placeholder="例如: dev, main, master, origin/dev"
                class="flex-1 px-2.5 py-1 text-xs font-mono bg-background-stronger border border-border-base rounded focus:outline-none focus:border-brand-500 text-text-strong"
              />
              <button
                type="button"
                onClick={() => props.onReload?.(props.store.state.customRef)}
                class="px-3 py-1 text-xs font-medium bg-brand-500/15 hover:bg-brand-500/25 text-brand-400 rounded transition-colors cursor-pointer shrink-0"
              >
                对比
              </button>
            </div>
            <div class="flex items-center gap-1.5 text-[11px] text-text-weak">
              <span>快捷:</span>
              <For each={["dev", "main", "master", "origin/dev"]}>
                {(b) => (
                  <button
                    type="button"
                    onClick={() => {
                      props.store.setCustomRef(b)
                      props.onReload?.(b)
                    }}
                    class="px-1.5 py-0.5 rounded bg-background-stronger hover:bg-border-base hover:text-text-strong transition-colors font-mono cursor-pointer"
                  >
                    {b}
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>

        {/* 指定 Commit 配置条 */}
        <Show when={props.store.state.mode === "commit"}>
          <div class="flex flex-col gap-2 p-2.5 bg-background-base rounded-lg border border-border-base text-xs">
            <div class="flex items-center justify-between text-text-weak">
              <span class="font-medium text-text-strong">指定 Commit SHA 或 Ref：</span>
            </div>
            <div class="flex items-center gap-1.5">
              <input
                type="text"
                value={props.store.state.customRef ?? "HEAD~1"}
                onInput={(e) => props.store.setCustomRef(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    props.onReload?.(props.store.state.customRef)
                  }
                }}
                placeholder="例如: HEAD~1, a1b2c3d"
                class="flex-1 px-2.5 py-1 text-xs font-mono bg-background-stronger border border-border-base rounded focus:outline-none focus:border-brand-500 text-text-strong"
              />
              <button
                type="button"
                onClick={() => props.onReload?.(props.store.state.customRef)}
                class="px-3 py-1 text-xs font-medium bg-brand-500/15 hover:bg-brand-500/25 text-brand-400 rounded transition-colors cursor-pointer shrink-0"
              >
                查询
              </button>
            </div>
            <div class="flex items-center gap-1.5 text-[11px] text-text-weak">
              <span>快捷:</span>
              <For each={[{ label: "上一提交 (HEAD~1)", ref: "HEAD~1" }, { label: "前两提交 (HEAD~2)", ref: "HEAD~2" }, { label: "前五提交 (HEAD~5)", ref: "HEAD~5" }]}>
                {(item) => (
                  <button
                    type="button"
                    onClick={() => {
                      props.store.setCustomRef(item.ref)
                      props.onReload?.(item.ref)
                    }}
                    class="px-1.5 py-0.5 rounded bg-background-stronger hover:bg-border-base hover:text-text-strong transition-colors font-mono cursor-pointer"
                  >
                    {item.label}
                  </button>
                )}
              </For>
            </div>

            {/* Git History 提交历史快速选择 */}
            <div class="flex flex-col gap-1.5 pt-1.5 border-t border-border-base">
              <div class="flex items-center justify-between text-[11px] text-text-weak">
                <span class="font-medium text-text-strong">最近提交历史 (Git History)：</span>
                <span class="text-[10px]">点击选择 Commit 并查询差异</span>
              </div>
              <div class="flex flex-col gap-1 max-h-40 overflow-y-auto rounded bg-background-stronger/60 p-1 divide-y divide-border-base/50">
                <Show
                  when={props.store.state.commits.length > 0}
                  fallback={
                    <div class="py-2.5 text-center text-[11px] text-text-weak">
                      暂无或正在载入提交历史...
                    </div>
                  }
                >
                  <For each={props.store.state.commits}>
                    {(commit) => {
                      const isSelected = () =>
                        props.store.state.customRef === commit.shortHash ||
                        props.store.state.customRef === commit.hash
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            props.store.setCustomRef(commit.shortHash)
                            props.onReload?.(commit.shortHash)
                          }}
                          class="flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left transition-colors cursor-pointer group"
                          classList={{
                            "bg-brand-500/15 text-brand-400": isSelected(),
                            "hover:bg-background-base text-text-base": !isSelected(),
                          }}
                        >
                          <div class="flex items-center gap-2 min-w-0 flex-1">
                            <span class="font-mono text-[11px] px-1 py-0.5 rounded bg-background-base border border-border-base font-semibold shrink-0">
                              {commit.shortHash}
                            </span>
                            <span class="truncate text-xs text-text-strong group-hover:text-brand-400">
                              {commit.message}
                            </span>
                          </div>
                          <div class="flex items-center gap-2 text-[10px] text-text-weak shrink-0">
                            <span class="truncate max-w-[80px]">{commit.author}</span>
                            <span>{commit.time}</span>
                          </div>
                        </button>
                      )
                    }}
                  </For>
                </Show>
              </div>
            </div>
          </div>
        </Show>

        {/* 未提交修改提示条 */}
        <Show when={props.store.state.mode === "uncommitted"}>
          <div class="flex items-center justify-between px-2.5 py-1.5 bg-background-base rounded-lg border border-border-base text-xs text-text-weak">
            <div class="flex items-center gap-1.5">
              <span class="size-1.5 rounded-full bg-emerald-400"></span>
              <span>工作区尚未提交的代码变更 (Working Tree)</span>
            </div>
            <button
              type="button"
              onClick={() => props.onReload?.()}
              class="text-[11px] text-brand-400 hover:text-brand-300 cursor-pointer font-medium"
            >
              刷新
            </button>
          </div>
        </Show>
      </div>

      {/* 待审文件精选列表 */}
      <div class="flex flex-col flex-1 min-h-0 gap-2">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold text-text-weak uppercase tracking-wider">待审文件清单</span>
            <span class="text-xs px-1.5 py-0.5 rounded-full bg-background-stronger text-text-weak">
              {selectedCount()} / {totalCount()}
            </span>
          </div>
          <Show when={totalCount() > 0}>
            <button
              type="button"
              onClick={handleSelectAll}
              class="text-xs text-brand-500 hover:text-brand-400 font-medium cursor-pointer"
            >
              {selectedCount() === totalCount() ? "取消全选" : "全选"}
            </button>
          </Show>
        </div>

        <div class="flex-1 overflow-y-auto rounded-lg border border-border-base bg-background-base divide-y divide-border-base min-h-[160px]">
          <Show
            when={!props.store.state.loading}
            fallback={
              <div class="flex flex-col items-center justify-center h-full py-10 text-text-weak gap-2">
                <Spinner class="size-5 text-brand-400" />
                <span class="text-xs">正在计算代码变更差异...</span>
              </div>
            }
          >
            <Show
              when={totalCount() > 0}
              fallback={
                <div class="flex flex-col items-center justify-center h-full py-8 text-text-weak gap-2">
                  <Icon name="code" class="size-6 opacity-40" />
                  <span class="text-xs">
                    {props.store.state.mode === "branch"
                      ? "未发现与该基准分支存在差异的代码变更"
                      : props.store.state.mode === "commit"
                        ? "未获取到该提交的文件变更或提交不存在"
                        : "当前工作区暂无未提交的代码变更"}
                  </span>
                </div>
              }
            >
            <For each={props.store.state.files}>
              {(file) => (
                <div class="flex items-center justify-between px-3 py-2 hover:bg-background-stronger/50 transition-colors group">
                  <div class="flex items-center gap-2.5 flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={file.selected}
                      onChange={() => props.store.toggleFile(file.path)}
                      class="size-4 rounded border-border-strong text-brand-600 focus:ring-brand-500 cursor-pointer shrink-0"
                    />
                    <button
                      type="button"
                      class="truncate font-mono text-xs text-text-strong group-hover:text-brand-400 hover:underline text-left cursor-pointer"
                      title={file.path}
                      onClick={() => props.onViewFile?.(file.path)}
                    >
                      {file.path}
                    </button>
                  </div>
                  <div class="flex items-center gap-1.5 text-[11px] shrink-0 font-mono">
                    <Show when={file.additions > 0}>
                      <span class="text-emerald-500">+{file.additions}</span>
                    </Show>
                    <Show when={file.deletions > 0}>
                      <span class="text-rose-500">-{file.deletions}</span>
                    </Show>
                  </div>
                </div>
              )}
            </For>
            </Show>
          </Show>
        </div>
      </div>

      {/* 命中企业规约卡片 */}
      <Show when={props.store.state.ruleGroups.length > 0}>
        <div class="flex flex-col gap-2 p-3 rounded-lg border border-border-base bg-background-base/60">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-text-weak uppercase tracking-wider flex items-center gap-1.5">
              <Icon name="folder" class="size-3.5 text-brand-500" />
              企业与项目审查规约 (.opencodereview/rule.json)
            </span>
          </div>
          <div class="flex flex-col gap-1.5">
            <For each={props.store.state.ruleGroups[0]?.rules}>
              {(rule) => (
                <div class="flex items-center gap-2 text-xs text-text-base">
                  <span
                    class="px-1.5 py-0.5 text-[10px] font-semibold rounded font-mono uppercase"
                    classList={{
                      "bg-rose-500/15 text-rose-400 border border-rose-500/30": rule.severity === "critical",
                      "bg-amber-500/15 text-amber-400 border border-amber-500/30": rule.severity === "high",
                      "bg-blue-500/15 text-blue-400 border border-blue-500/30":
                        rule.severity === "medium" || !rule.severity,
                    }}
                  >
                    {rule.id}
                  </span>
                  <span class="truncate">{rule.name}</span>
                </div>
              )}
            </For>
          </div>
        </div>
      </Show>

      {/* 底部发起按钮 */}
      <div class="pt-2">
        <Button
          variant="primary"
          class="w-full py-2.5 flex items-center justify-center gap-2 text-sm font-semibold shadow-glow cursor-pointer disabled:opacity-50"
          disabled={selectedCount() === 0}
          onClick={props.onStartReview}
        >
          <Icon name="code" class="size-4" />
          <span>开始 AI 深度审查 ({selectedCount()} 个文件)</span>
        </Button>
      </div>
    </div>
  )
}
