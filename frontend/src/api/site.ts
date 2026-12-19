import { api } from './client.ts'
import type { HomeContent } from '../lib/home-content.ts'
import type { PageContents, PageKey } from '../lib/page-content.ts'

// GET /site/home (عام) وGET/PUT /admin/site/home (موظفو المنصة): backend/src/modules/site و
// backend/src/modules/admin/site-admin.routes.ts. `content: null` = ما اتحفظش حاجة، يعني الافتراضي.
// المحتوى بييجي كـ unknown عن قصد: الصفحة بتمرّره على `readHomeContent` قبل ما تعرضه.

export interface HomeSetting {
  content: unknown
  /** 0 لو ما اتحفظش حاجة قبل كده. بيتبعت تاني مع الحفظ عشان مفيش اتنين يكتبوا فوق بعض. */
  version: number
}

export const getPublicHome = () => api<HomeSetting>('GET', '/site/home')

export const getAdminHome = () => api<HomeSetting>('GET', '/admin/site/home')

/** `content: null` بيرجّع المحتوى الافتراضي. 409 `CONTENT_CHANGED` لو حد حفظ بعد ما الصفحة اتفتحت. */
export const saveAdminHome = (expectedVersion: number, content: HomeContent | null) =>
  api<HomeSetting>('PUT', '/admin/site/home', { expectedVersion, content })

// صفحات المعلومات الأربع (ADR-0028): نفس الشكل. `content: null` = ما اتنشرتش. PUT بـ null بيلغي النشر.
export const getPublicPage = (key: PageKey) => api<HomeSetting>('GET', `/site/pages/${key}`)

/** نصوص الموقع المتعدّلة واللوجو (ADR-0061). نفس مسار صفحات المعلومات بالمفتاح `texts`. */
export const getPublicTexts = () => api<HomeSetting>('GET', '/site/pages/texts')

export const getAdminTexts = () => api<HomeSetting>('GET', '/admin/site/pages/texts')

export const saveAdminTexts = (expectedVersion: number, content: { values: Record<string, string>; logo: string | null } | null) =>
  api<HomeSetting>('PUT', '/admin/site/pages/texts', { expectedVersion, content })

export const getAdminPage = (key: PageKey) => api<HomeSetting>('GET', `/admin/site/pages/${key}`)

export const saveAdminPage = (key: PageKey, expectedVersion: number, content: PageContents[PageKey] | null) =>
  api<HomeSetting>('PUT', `/admin/site/pages/${key}`, { expectedVersion, content })

// مكتبة الصور (ADR-0060): backend/src/modules/admin/media-admin.routes.ts. الرفع = الملف نفسه كـ body.
export interface MediaItem {
  id: string
  /** نسخة الـ 960؛ ده اللي بيتحفظ في المحتوى. */
  url: string
  width: number
  height: number
  createdAt: string
}

export const listMedia = () => api<{ items: MediaItem[] }>('GET', '/admin/media')

export const uploadMedia = (file: File) => api<MediaItem>('POST', '/admin/media', file)

export const deleteMedia = (id: string) => api<{ id: string }>('DELETE', `/admin/media/${id}`)
