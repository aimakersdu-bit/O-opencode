import { describe, expect, test } from "bun:test"
import { RateLimiter } from "../rate-limit"

function makeRequest(ip = "192.168.1.1"): Request {
  return new Request("http://localhost/api", {
    headers: { "x-forwarded-for": ip },
  })
}

describe("RateLimiter", () => {
  test("allows requests under the limit", () => {
    const limiter = RateLimiter.create({ rpm: 5 })
    for (let i = 0; i < 5; i++) {
      expect(limiter(makeRequest())).toBeNull()
    }
  })

  test("returns 429 when limit is exceeded", () => {
    const limiter = RateLimiter.create({ rpm: 3 })
    for (let i = 0; i < 3; i++) {
      expect(limiter(makeRequest())).toBeNull()
    }
    const response = limiter(makeRequest())
    expect(response).not.toBeNull()
    expect(response!.status).toBe(429)
    expect(response!.headers.get("Retry-After")).toBeTruthy()
  })

  test("Retry-After header is a positive number <= 60", () => {
    const limiter = RateLimiter.create({ rpm: 1 })
    limiter(makeRequest())
    const response = limiter(makeRequest())
    const retryAfter = Number(response!.headers.get("Retry-After"))
    expect(retryAfter).toBeGreaterThan(0)
    expect(retryAfter).toBeLessThanOrEqual(60)
  })

  test("tracks clients independently by IP", () => {
    const limiter = RateLimiter.create({ rpm: 2 })
    expect(limiter(makeRequest("10.0.0.1"))).toBeNull()
    expect(limiter(makeRequest("10.0.0.1"))).toBeNull()
    expect(limiter(makeRequest("10.0.0.1"))?.status).toBe(429)
    // Different IP should still be allowed
    expect(limiter(makeRequest("10.0.0.2"))).toBeNull()
  })

  test("extracts first IP from x-forwarded-for with multiple entries", () => {
    const limiter = RateLimiter.create({ rpm: 1 })
    const req = new Request("http://localhost/api", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    })
    expect(limiter(req)).toBeNull()
    // Same first IP should be rate limited
    const req2 = new Request("http://localhost/api", {
      headers: { "x-forwarded-for": "1.2.3.4, 9.9.9.9" },
    })
    expect(limiter(req2)?.status).toBe(429)
  })

  test("uses 'unknown' when no x-forwarded-for header", () => {
    const limiter = RateLimiter.create({ rpm: 1 })
    const req = new Request("http://localhost/api")
    expect(limiter(req)).toBeNull()
    const req2 = new Request("http://localhost/api")
    expect(limiter(req2)?.status).toBe(429)
  })
})
