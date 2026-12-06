// Shared by the request action and the download route. No 'server-only': plain numbers.
export const EXPORT_MAX_DOWNLOADS = 3
export const EXPORT_LINK_TTL_MS = 24 * 60 * 60 * 1000
// One export per user and scope per rolling window.
export const EXPORT_RATE_WINDOW_MS = 24 * 60 * 60 * 1000
