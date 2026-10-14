import { describe, expect, test } from "bun:test"
import { normalizeRoute } from "@/model-platform/model-platform"

describe("model-platform route adapter", () => {
  test("normalizes route with vision support and custom context window", () => {
    const raw = {
      route_alias: "coding",
      upstream_models: [
        {
          model: "model-a",
          attributes: {
            context_window: { description: "上下文窗口", value: 128000 },
            supports_vision: { description: "是否支持视觉输入", value: true },
          },
        },
      ],
    }

    const result = normalizeRoute(raw)
    expect(result).toEqual({
      alias: "coding",
      capabilities: {
        vision: true,
        reasoning: true,
        toolcall: true,
      },
      constraints: {
        contextWindow: 128000,
        maxOutput: 8192,
      },
    })
  })

  test("normalizes route with vision false", () => {
    const raw = {
      route_alias: "coding-text-only",
      upstream_models: [
        {
          model: "model-text",
          attributes: {
            supports_vision: { description: "是否支持视觉输入", value: false },
          },
        },
      ],
    }

    const result = normalizeRoute(raw)
    expect(result?.capabilities.vision).toBe(false)
    expect(result?.constraints.contextWindow).toBe(200000)
  })

  test("falls back to safe defaults when attributes are empty or missing", () => {
    const raw = {
      route_alias: "coding-empty",
      upstream_models: [
        {
          model: "model-empty",
          attributes: {},
        },
      ],
    }

    const result = normalizeRoute(raw)
    expect(result).toEqual({
      alias: "coding-empty",
      capabilities: {
        vision: false,
        reasoning: true,
        toolcall: true,
      },
      constraints: {
        contextWindow: 200000,
        maxOutput: 8192,
      },
    })
  })

  test("aggregates attributes across multiple upstream models", () => {
    const raw = {
      route_alias: "coding-multi",
      upstream_models: [
        {
          model: "model-empty-first",
          attributes: {},
        },
        {
          model: "model-with-attrs",
          attributes: {
            context_window: { description: "上下文窗口", value: 300000 },
            supports_vision: { description: "是否支持视觉输入", value: true },
          },
        },
        {
          model: "model-third",
          attributes: {
            context_window: { description: "第二个窗口", value: 500000 },
          },
        },
      ],
    }

    const result = normalizeRoute(raw)
    expect(result?.capabilities.vision).toBe(true)
    expect(result?.constraints.contextWindow).toBe(300000)
  })

  test("returns undefined for invalid route missing route_alias", () => {
    expect(normalizeRoute({})).toBeUndefined()
    expect(normalizeRoute({ route_alias: "" })).toBeUndefined()
    expect(normalizeRoute({ route_alias: "   " })).toBeUndefined()
  })
})
