import type { ReactNode } from 'react'
import { BUILTIN_IMAGES } from '../lib/home-content.ts'
import { Picture } from '../public/Picture.tsx'
import '../auth.css'

/** الرسم التوضيحي جنب النموذج حسب الشاشة. رسوم عامة مش صور منتج، وزينة بس (النص البديل فاضي). */
const SCENES = {
  login: '/images/ai/security-960.jpg',
  register: '/images/ai/datacenter-960.jpg',
  link: '/images/ai/neural-network-960.jpg',
} as const
export type AuthScene = keyof typeof SCENES

/** الصورة نص عرض الشاشة من 960px، وتحت كده مخفية (والمتصفح ما بيحمّلهاش: `loading="lazy"` وهي `display: none`). */
const SCENE_SIZES = '(min-width: 960px) 50vw, 1px'

/**
 * تخطيط صفحات الحساب (دخول، تسجيل، روابط البريد) حسب ADR-0057: نصين. النموذج في لوح على حافة البداية،
 * ورسم توضيحي بيدوب في الكحلي على حافة النهاية (مخفي تحت 960px). هادي: من غير حركة ولا توهّج، الصفحة دي
 * شغلها النموذج بس. `scene={null}` = اللوح لوحده في النص (أول خطوات موظف المنصة جوه اللوحة).
 */
export function AuthLayout({ title, text, scene = 'link', children }: { title: string; text?: ReactNode; scene?: AuthScene | null; children: ReactNode }) {
  const image = scene === null ? undefined : BUILTIN_IMAGES.find((item) => item === SCENES[scene])
  return (
    <main className={image === undefined ? 'auth auth-solo' : 'auth'}>
      <div className="auth-panel">
        <div className="auth-card panel">
          <header className="auth-head">
            <h1>{title}</h1>
            {text === undefined || (typeof text === 'string' && text.trim() === '') ? null : <p className="auth-text">{text}</p>}
          </header>
          <div className="auth-body">{children}</div>
        </div>
      </div>
      {image === undefined ? null : (
        <div className="auth-scene band-dark" aria-hidden="true">
          <Picture image={{ url: image, alt: '' }} sizes={SCENE_SIZES} className="auth-scene-img" />
        </div>
      )}
    </main>
  )
}
