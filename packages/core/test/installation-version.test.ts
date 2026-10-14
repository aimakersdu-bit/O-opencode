import { describe, expect, it } from "bun:test"
import { isLocalVersion } from "../src/installation/version"

describe("InstallationVersion helper", () => {
  it("treats local, preview and branch builds as local/unpublished", () => {
    expect(isLocalVersion("local", "local")).toBe(true)
    expect(isLocalVersion("0.0.0-model-platform-attributes-202610140350", "model-platform-attributes")).toBe(true)
    expect(isLocalVersion("0.0.0-test", "test")).toBe(true)
    expect(isLocalVersion("1.18.15", "latest")).toBe(false)
  })
})
