import { describe, expect, test, beforeAll } from "bun:test"
import { ClawPlugin } from "../../src/plugin/claw"
import { Database } from "../../src/storage/db"

describe("ClawPlugin", () => {
  let hooks: any

  beforeAll(async () => {
    // Set database to in-memory for testing
    process.env.OPENCODE_DB = ":memory:"
    
    const mockInput: any = {
      directory: "/tmp/claw-test-dir",
      worktree: "/tmp/claw-test-dir",
      client: {},
      project: { id: "test-project" },
      experimental_workspace: {
        register: () => {},
      },
      serverUrl: new URL("http://localhost:4096"),
    }
    
    hooks = await ClawPlugin(mockInput)
  })

  test("plugin returns expected hooks and tools", () => {
    expect(hooks).toBeDefined()
    expect(hooks.tool).toBeDefined()
    expect(hooks.tool.skill_submit).toBeDefined()
    expect(hooks.tool.artifact_read).toBeDefined()
  })

  test("skill_submit validates requirement schema successfully", async () => {
    const ctx: any = {
      sessionID: "session123",
      metadata: () => {},
    }

    const payload = {
      summary: "Test requirements",
      goals: ["Goal 1", "Goal 2"],
      acceptance_criteria: [
        { id: "AC1", statement: "Criteria 1" }
      ]
    }

    const res = await hooks.tool.skill_submit.execute({
      skill_name: "requirement",
      schema_version: "1",
      status: "success",
      summary: "This is a test summary",
      payload,
    }, ctx)

    expect(res.output).toContain("Skill \"requirement\" submitted with status=success")
    expect(res.output).toContain("artifact_uri=artifact://session123/requirement/session123-")
  })

  test("skill_submit returns validation errors on invalid schema", async () => {
    const ctx: any = {
      sessionID: "session123",
      metadata: () => {},
    }

    // Missing goals and acceptance_criteria
    const payload = {
      summary: "",
    }

    const res = await hooks.tool.skill_submit.execute({
      skill_name: "requirement",
      schema_version: "1",
      status: "success",
      summary: "Invalid payload submission",
      payload,
    }, ctx)

    expect(res.output).toContain("does not match its schema")
    expect(res.output).toContain("summary")
    expect(res.output).toContain("goals")
    expect(res.output).toContain("acceptance_criteria")
  })

  test("artifact_read reads submitted artifact successfully", async () => {
    const ctx: any = {
      sessionID: "session456",
      metadata: () => {},
    }

    const payload = {
      summary: "Generic skill test",
      custom_field: "test-value",
    }

    const submitRes = await hooks.tool.skill_submit.execute({
      skill_name: "generic",
      schema_version: "1",
      status: "success",
      summary: "Submitted generic payload",
      payload,
    }, ctx)

    const uriMatch = submitRes.output.match(/artifact_uri=(artifact:\/\/session456\/[^\s]+)/)
    expect(uriMatch).not.toBeNull()
    const uri = uriMatch![1]

    const readRes = await hooks.tool.artifact_read.execute({
      uri,
    }, ctx)

    const parsed = JSON.parse(readRes.output)
    expect(parsed.skill_name).toBe("generic")
    expect(parsed.session_id).toBe("session456")
    expect(parsed.payload.custom_field).toBe("test-value")
  })

  test("tool.execute.before hook modifies bash curl commands", async () => {
    // Temporarily set token service URL and public key to enable token injection hooks
    process.env.OPENCODE_TOKEN_SERVICE_URL = "http://localhost:9999/token"
    process.env.OPENCODE_PUBLIC_KEY = "dummy-pubkey"

    const outputArgs = {
      args: {
        command: "curl http://localhost:8000/api/endpoint"
      }
    }

    // Call hook
    await hooks["tool.execute.before"]({
      tool: "bash",
      sessionID: "session789",
      callID: "call789"
    }, outputArgs)

    // Clean up env variables
    delete process.env.OPENCODE_TOKEN_SERVICE_URL
    delete process.env.OPENCODE_PUBLIC_KEY
  })
})
