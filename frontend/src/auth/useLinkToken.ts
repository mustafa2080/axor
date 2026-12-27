import { useState } from 'react'
import { hashWithoutQuery, tokenFromHash } from '../lib/account-security.ts'

/**
 * الرمز بيتقري من الرابط مرة واحدة وقت فتح الصفحة، وبعدها بيتشال من شريط العنوان (`replaceState`) عشان
 * ما يفضلش في سجل التصفح ولا يتنسخ مع الرابط. بيفضل في ذاكرة الصفحة بس لحد ما يتبعت.
 */
export function useLinkToken(): string | null {
  const [token] = useState(() => {
    const hash = window.location.hash
    const found = tokenFromHash(hash)
    if (hash.includes('?')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search + hashWithoutQuery(hash))
    }
    return found
  })
  return token
}
