declare global {
  const OPENCODE_VERSION: string
  const OPENCODE_CHANNEL: string
}

export function isLocalVersion(version: string, channel: string) {
  return channel === "local" || version === "local" || version.startsWith("0.0.0-")
}

export const InstallationVersion = typeof OPENCODE_VERSION === "string" ? OPENCODE_VERSION : "local"
export const InstallationChannel = typeof OPENCODE_CHANNEL === "string" ? OPENCODE_CHANNEL : "local"
export const InstallationLocal = isLocalVersion(InstallationVersion, InstallationChannel)
