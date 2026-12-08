// عنوان الهيرو سطرين (ADR-0057): السطر التاني بلون الإبراز زي الصورة المرجعية. العنوان نص واحد من محرر الموقع،
// فالتقسيم بيتحسب هنا: عند المسافة اللي بتخلّي السطر الأول أقصر من التاني أو قدّه بأقرب فرق.

export interface Headline {
  first: string
  /** السطر الملوّن، أو null لو العنوان كلمة أو كلمتين (سطر واحد من غير تلوين). */
  accent: string | null
}

export function splitHeadline(title: string): Headline {
  const words = title.trim().split(/\s+/).filter((word) => word !== '')
  if (words.length < 3) return { first: words.join(' '), accent: null }
  const total = words.join(' ').length
  let best = 1
  let bestGap = Number.POSITIVE_INFINITY
  for (let cut = 1; cut < words.length; cut += 1) {
    const firstLength = words.slice(0, cut).join(' ').length
    const gap = total - 1 - firstLength - firstLength
    // السطر الأول ما يبقاش أطول من التاني.
    if (gap >= 0 && gap < bestGap) {
      best = cut
      bestGap = gap
    }
  }
  return { first: words.slice(0, best).join(' '), accent: words.slice(best).join(' ') }
}
