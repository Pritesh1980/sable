// Device-local opt-in flag for the Sable Copilot spike (#189).
// Off by default and never synced across devices.
export const COPILOT_FLAG_KEY = 'tattoo_copilot_enabled'

export function readCopilotEnabled() {
  try {
    return localStorage.getItem(COPILOT_FLAG_KEY) === '1'
  } catch {
    return false
  }
}

export function saveCopilotEnabled(enabled) {
  try {
    if (enabled) localStorage.setItem(COPILOT_FLAG_KEY, '1')
    else localStorage.removeItem(COPILOT_FLAG_KEY)
  } catch {
    // private mode: keep the current session usable
  }
}
