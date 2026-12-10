// Not a 'use server' module: it signs with a server secret. Only import from server code.
//
// /api/upload hands back a receipt for every file a member stores under submissions/. The
// submitPhotos action recomputes it, so the content hash, the stored content type and the
// path it records come from what the upload route really stored, never from the client.
// The key is derived from the service-role key (an existing server secret, so no new
// variable), with a fixed label so it is never used as the key itself.
import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

type ReceiptFields = {
  // 'file' = the stored photo or video; 'thumb' = its poster image.
  kind: 'file' | 'thumb'
  babyId: string
  userId: string
  path: string
  // sha256 hex of the stored bytes; empty for thumbnails.
  contentHash: string
  contentType: string
}

function receiptKey() {
  const secret = process.env.SERVICE_ROLE_KEY
  if (!secret) throw new Error('SERVICE_ROLE_KEY is not set')
  return createHmac('sha256', secret).update('lepetitmonde:upload-receipt:v1').digest()
}

export function signUploadReceipt(fields: ReceiptFields) {
  const payload = ['v1', fields.kind, fields.babyId, fields.userId, fields.path, fields.contentHash, fields.contentType].join('\n')
  return createHmac('sha256', receiptKey()).update(payload).digest('hex')
}

export function verifyUploadReceipt(fields: ReceiptFields, receipt: unknown) {
  if (typeof receipt !== 'string' || !/^[0-9a-f]{64}$/.test(receipt)) return false
  const expected = Buffer.from(signUploadReceipt(fields), 'hex')
  const given = Buffer.from(receipt, 'hex')
  return given.length === expected.length && timingSafeEqual(given, expected)
}
