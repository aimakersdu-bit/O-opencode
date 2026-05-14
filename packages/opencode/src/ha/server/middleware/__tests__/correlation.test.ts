import { describe, expect, test } from "bun:test"
import { CorrelationId } from "../correlation"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function makeRequest(correlationId?: string): Request {
  const headers: Record<string, string> = {}
  if (correlationId !== undefined) headers["X-Correlation-ID"] = correlationId
  return new Request("http://localhost/api", { headers })
}

describe("CorrelationId", () => {
  test("generates UUID v4 when header is missing", () => {
    const result = CorrelationId.middleware(makeRequest())
    expect(result.id).toMatch(UUID_REGEX)
  })

  test("generates UUID v4 when header is empty", () => {
    const result = CorrelationId.middleware(makeRequest(""))
    expect(result.id).toMatch(UUID_REGEX)
  })

  test("generates UUID v4 when header is whitespace-only", () => {
    const result = CorrelationId.middleware(makeRequest("   "))
    expect(result.id).toMatch(UUID_REGEX)
  })

  test("propagates valid correlation ID unchanged", () => {
    const result = CorrelationId.middleware(makeRequest("abc-123-def"))
    expect(result.id).toBe("abc-123-def")
  })

  test("propagates valid ID with printable ASCII chars (codes 32-126)", () => {
    const validId = "!~abc 123" // ! (33), ~ (126), space (32) in middle
    const result = CorrelationId.middleware(makeRequest(validId))
    expect(result.id).toBe(validId)
  })

  test("propagates ID at exactly 256 characters", () => {
    const id = "a".repeat(256)
    const result = CorrelationId.middleware(makeRequest(id))
    expect(result.id).toBe(id)
  })

  test("discards ID exceeding 256 characters and generates UUID", () => {
    const id = "a".repeat(257)
    const result = CorrelationId.middleware(makeRequest(id))
    expect(result.id).toMatch(UUID_REGEX)
  })

  test("discards ID with non-printable characters and generates UUID", () => {
    const id = "abc\x01def"
    const result = CorrelationId.middleware(makeRequest(id))
    expect(result.id).toMatch(UUID_REGEX)
  })

  test("discards ID with DEL character (127) and generates UUID", () => {
    const id = "abc\x7Fdef"
    const result = CorrelationId.middleware(makeRequest(id))
    expect(result.id).toMatch(UUID_REGEX)
  })

  test("response function adds X-Correlation-ID header", () => {
    const result = CorrelationId.middleware(makeRequest("my-trace-id"))
    const res = new Response("ok", { status: 200 })
    const decorated = result.response(res)
    expect(decorated.headers.get("X-Correlation-ID")).toBe("my-trace-id")
  })

  test("response function adds generated UUID to response header", () => {
    const result = CorrelationId.middleware(makeRequest())
    const res = new Response("ok", { status: 200 })
    const decorated = result.response(res)
    expect(decorated.headers.get("X-Correlation-ID")).toBe(result.id)
    expect(result.id).toMatch(UUID_REGEX)
  })

  test("response function preserves original response status and body", async () => {
    const result = CorrelationId.middleware(makeRequest("trace-1"))
    const res = new Response("hello", { status: 201 })
    const decorated = result.response(res)
    expect(decorated.status).toBe(201)
    expect(await decorated.text()).toBe("hello")
  })
})
