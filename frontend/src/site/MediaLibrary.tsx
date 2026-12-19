import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client.ts'
import { deleteMedia, listMedia, uploadMedia } from '../api/site.ts'
import type { MediaItem } from '../api/site.ts'
import { ConfirmModal, ErrorNote, Field, Loading, Modal } from '../components/ui.tsx'
import { uploadedImage } from '../lib/home-content.ts'
import { errorMessage } from '../lib/labels.ts'
import { ACCEPTED, fileProblem } from '../lib/media.ts'

// مكتبة الصور في محرر الموقع (ADR-0060): رفع صورة من الجهاز، واختيار صورة مرفوعة قبل كده.

function uploadError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_IMAGE') return 'الملف ده مش صورة سليمة نقدر نقراها. جرّب صورة تانية.'
    if (error.status === 413) return 'الصورة أكبر من 8 ميجا. صغّرها وجرّب تاني.'
    if (error.status === 415) return 'الصورة لازم تكون JPG أو PNG أو WebP.'
  }
  return errorMessage(error)
}

function deleteError(error: unknown): string {
  if (error instanceof ApiError && error.code === 'MEDIA_IN_USE') {
    return 'الصورة دي مستخدمة في صفحة محفوظة. غيّرها هناك واحفظ الأول، وبعدين امسحها.'
  }
  return errorMessage(error)
}

/** نافذة المكتبة: زرار رفع فوق، وتحته الصور المرفوعة (الأحدث الأول). الضغط على صورة بيختارها ويقفل. */
export function MediaLibraryModal({ onPick, onClose }: { onPick: (url: string) => void; onClose: () => void }) {
  const [items, setItems] = useState<MediaItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [toDelete, setToDelete] = useState<MediaItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    listMedia()
      .then((data) => setItems(data.items))
      .catch((caught: unknown) => {
        setItems([])
        setError(errorMessage(caught))
      })
  }, [])

  async function upload(file: File) {
    const problem = fileProblem(file)
    if (problem !== null) {
      setError(problem)
      return
    }
    setError(null)
    setUploading(true)
    try {
      const item = await uploadMedia(file)
      setItems((current) => [item, ...(current ?? [])])
    } catch (caught) {
      setError(uploadError(caught))
    } finally {
      setUploading(false)
      if (input.current !== null) input.current.value = ''
    }
  }

  async function remove(item: MediaItem) {
    setDeleting(true)
    setError(null)
    try {
      await deleteMedia(item.id)
      setItems((current) => (current ?? []).filter((other) => other.id !== item.id))
    } catch (caught) {
      setError(deleteError(caught))
    } finally {
      setDeleting(false)
      setToDelete(null)
    }
  }

  return (
    <Modal title="مكتبة الصور" wide onClose={onClose}>
      <div className="media-upload">
        <input
          ref={input}
          type="file"
          accept={ACCEPTED.join(',')}
          className="sr-only"
          id="media-upload-input"
          // الزرار المرئي بيفتحه؛ الحقل نفسه برّه ترتيب Tab وقارئ الشاشة عشان ما يتقريش مرتين.
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file !== undefined) void upload(file)
          }}
        />
        <button type="button" className="btn btn-primary" disabled={uploading} onClick={() => input.current?.click()}>
          {uploading ? 'جاري الرفع…' : 'رفع صورة من جهازك'}
        </button>
        <span className="field-hint">JPG أو PNG أو WebP، لحد 8 ميجا. الصورة بتتصغّر وبتتشال منها بيانات الكاميرا والموقع.</span>
      </div>
      <ErrorNote message={error} />
      {items === null ? (
        <Loading label="جاري تحميل الصور…" />
      ) : items.length === 0 ? (
        <p className="rows-empty">لسه مفيش صور مرفوعة.</p>
      ) : (
        <ul className="media-grid" aria-label="الصور المرفوعة">
          {items.map((item) => (
            <li key={item.id}>
              <button type="button" className="media-pick" onClick={() => onPick(item.url)}>
                <img src={item.url.replace(/-960\.webp$/, '-480.webp')} width={item.width} height={item.height} alt="" loading="lazy" />
                <span className="sr-only">اختار الصورة دي</span>
              </button>
              <button type="button" className="btn-link media-delete" onClick={() => setToDelete(item)}>
                مسح
              </button>
            </li>
          ))}
        </ul>
      )}
      {toDelete === null ? null : (
        <ConfirmModal
          title="مسح الصورة"
          message="الصورة هتتمسح من المكتبة نهائياً. لو صفحة محفوظة بتستخدمها، المسح هيترفض."
          confirmLabel="امسح الصورة"
          danger
          busy={deleting}
          onClose={() => setToDelete(null)}
          onConfirm={() => void remove(toDelete)}
        />
      )}
    </Modal>
  )
}

/**
 * حقل صورة في المحرر: معاينة صغيرة وزرار «اختار من المكتبة»، وتحتهم الرابط نفسه لو حد عايز يحط رابط من
 * المواقع المسموحة أو صورة مدمجة.
 */
export function ImageField({
  label,
  hint,
  value,
  max,
  onChange,
}: {
  label: string
  hint: string
  value: string
  max: number
  onChange: (url: string) => void
}) {
  const [open, setOpen] = useState(false)
  const uploaded = uploadedImage(value.trim())
  const preview = uploaded === null ? value.trim() : `${uploaded.base}-480.webp`
  return (
    <>
      <div className="media-field">
        {preview === '' ? null : <img className="media-thumb" src={preview} alt="" referrerPolicy="no-referrer" />}
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          اختار من المكتبة
        </button>
        {value.trim() === '' ? null : (
          <button type="button" className="btn-link" onClick={() => onChange('')}>
            شيل الصورة
          </button>
        )}
      </div>
      <Field label={label} hint={hint}>
        <input type="text" dir="ltr" value={value} maxLength={max} onChange={(event) => onChange(event.target.value)} />
      </Field>
      {open ? (
        <MediaLibraryModal
          onClose={() => setOpen(false)}
          onPick={(url) => {
            onChange(url)
            setOpen(false)
          }}
        />
      ) : null}
    </>
  )
}
