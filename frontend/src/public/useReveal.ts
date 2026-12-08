import { useEffect } from 'react'
import { initReveal } from '../lib/reveal.ts'

/**
 * بيسلّح ظهور الأقسام اللي عليها `data-reveal` (تحت أول شاشة بس). `key` بيتغيّر لما محتوى الصفحة يتبدّل
 * (الكتالوج وصل، صفحة تانية)، فالأقسام الجديدة تتسلّح. من غير سكربت أو مع «تقليل الحركة» كل حاجة ظاهرة.
 */
export function useReveal(key: string = ''): void {
  useEffect(() => initReveal(), [key])
}
