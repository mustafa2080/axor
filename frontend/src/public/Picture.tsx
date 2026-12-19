import { useState } from 'react'
import { builtinImageSize, builtinImageSources, isBuiltinImage, uploadedImage, uploadedImageSources } from '../lib/home-content.ts'
import type { SceneImage } from '../lib/home-content.ts'

/**
 * صورة من محتوى الموقع (ADR-0039 وADR-0057). الصورة المدمجة بتطلع `<picture>` بنسخ WebP وJPG وكل عروضها،
 * بأبعاد مكتوبة عشان المتصفح يحجز مكانها. صورة من برّه (قائمة مسموحة فقط، ADR-0027) بتطلع `<img>` عادية.
 * كل الصور `lazy` ما عدا واحدة في الصفحة (`eager`): صورة الهيرو، وبتاخد `fetchpriority=high`.
 * لو التحميل فشل بيتحط مكانها سطح بنفس المقاس بدل أيقونة مكسورة.
 */
export function Picture({
  image,
  sizes,
  className,
  eager = false,
  externalSize = { width: 960, height: 640 },
}: {
  image: SceneImage
  /** قيمة `sizes`: العرض اللي الصورة بتاخده فعلاً في التخطيط. */
  sizes: string
  className?: string
  eager?: boolean
  /** الأبعاد المكتوبة لصورة خارجية (أبعادها الحقيقية مش معروفة، والـ CSS بيقصّها بـ object-fit). */
  externalSize?: { width: number; height: number }
}) {
  const [failed, setFailed] = useState(false)
  const { url, alt } = image
  if (failed) {
    return <span className={className === undefined ? 'photo-missing' : `${className} photo-missing`} role={alt === '' ? undefined : 'img'} aria-label={alt === '' ? undefined : alt} />
  }
  const loading = eager ? 'eager' : 'lazy'
  const priority = eager ? 'high' : undefined
  if (isBuiltinImage(url)) {
    const sources = builtinImageSources(url)
    const size = builtinImageSize(url)
    return (
      <picture>
        <source type="image/webp" srcSet={sources.webp} sizes={sizes} />
        <img className={className} src={url} srcSet={sources.jpg} sizes={sizes} width={size.width} height={size.height} alt={alt} loading={loading} decoding="async" fetchPriority={priority} onError={() => setFailed(true)} />
      </picture>
    )
  }
  const uploaded = uploadedImage(url)
  if (uploaded !== null) {
    // صورة مرفوعة (ADR-0060): من نفس الموقع، WebP بتلات عروض، وأبعادها مكتوبة في اسمها.
    return (
      <img className={className} src={url} srcSet={uploadedImageSources(uploaded.base)} sizes={sizes} width={uploaded.width} height={uploaded.height} alt={alt} loading={loading} decoding="async" fetchPriority={priority} onError={() => setFailed(true)} />
    )
  }
  return (
    <img
      className={className}
      src={url}
      width={externalSize.width}
      height={externalSize.height}
      alt={alt}
      loading={loading}
      decoding="async"
      fetchPriority={priority}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  )
}
