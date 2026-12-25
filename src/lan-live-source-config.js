export const LAN_LIVE_SOURCE_CONFIG_KEY = 'vela-lan-live-source-config'

export function createEmptyLanLiveSourceConfig() {
  return {
    schemaVersion: 1,
    enabled: false,
    scope: 'local-device-only',
    sources: [],
  }
}
