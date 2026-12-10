// Limits shared by the album Server Actions and their client forms. Kept in a
// dependency-free module so inputs can set matching `maxLength` / `maxFiles`.
export const ALBUM_LIMITS = {
  name: 100,
  filesPerUpload: 30,
} as const

// Photos and videos members send for an admin to review (photo_submissions). The caps count
// pending rows per sender and baby; without the video cap, 200 x 500 MB would be 100 GB.
export const SUBMISSION_LIMITS = {
  filesPerBatch: ALBUM_LIMITS.filesPerUpload,
  pendingPerUser: 200,
  pendingVideosPerUser: 10,
  // Admins are pushed at most once per sender in this window.
  notifyWindowMinutes: 10,
  // Budget of the files stored under submissions/<userId>/ that are not part of the library
  // yet (pending or orphaned: stored but never recorded), thumbnails included. Rows do not
  // count, because an orphan has none. Sized for the caps above: 10 videos of 500 MB plus
  // 190 photos of 50 MB, and a thumbnail for each item.
  folderMaxFiles: 400,
  folderMaxBytes: 10 * 500 * 1024 * 1024 + 190 * 50 * 1024 * 1024,
} as const

export const SHARE_DURATIONS_HOURS = {
  '24h': 24,
  '7d': 168,
  '30d': 720,
} as const

export const SHARE_LIMITS = {
  photosPerShare: 100,
  label: 100,
  accessLogRows: 200,
  accessRetentionDays: 90,
  // Ended links stay in the admin list this long.
  endedListDays: 30,
} as const
