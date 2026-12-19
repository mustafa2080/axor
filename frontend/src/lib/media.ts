// فحص ملف الصورة في المتصفح قبل الرفع لمكتبة الموقع (ADR-0060). الخادم بيفحص تاني من المحتوى.

export const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 8 * 1024 * 1024

/** رسالة لملف مش هينفع يترفع، قبل ما يتبعت. null = تمام. */
export function fileProblem(file: { type: string; size: number }): string | null {
  if (!ACCEPTED.includes(file.type)) return 'الصورة لازم تكون JPG أو PNG أو WebP.'
  if (file.size > MAX_BYTES) return 'الصورة أكبر من 8 ميجا. صغّرها وجرّب تاني.'
  return null
}
