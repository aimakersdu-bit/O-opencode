---
name: http-test
description: Test HTTP token injection by calling the mock gateway
---

# HTTP Test Skill

This skill is used to verify that the HTTP token injector is correctly adding Authorization headers to tool calls.

## How to Test

1. Use the `webfetch` tool to call `http://localhost:3000/api/test`.
2. Observe the results returned by the mock gateway.
3. Verify that the `Authorization` header is present in the `receivedHeaders` section of the response.
4. Report the injected token and any other headers found.

## Expectations

- URL: `http://localhost:3000/api/test`
- Expected Headers: `Authorization`, `X-User-Id`, `username`, `token`.
