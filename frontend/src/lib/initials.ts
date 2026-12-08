// الحرف اللي بيتعرض في دايرة المستخدم (نقي). الاسم اختياري، فالحرف بييجي من الاسم لو موجود، وإلا من البريد،
// وإلا علامة محايدة. عمره ما يرجّع نص فاضي ولا «undefined».

/** أول حرف مرئي (حرف أو رقم بأي لغة) من النص، أو null. */
function firstLetter(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const match = /[\p{L}\p{N}]/u.exec(value.trim())
  return match === null ? null : match[0].toLocaleUpperCase('en')
}

export function userInitial(fullName: string | null | undefined, email: string | null | undefined): string {
  return firstLetter(fullName) ?? firstLetter(email) ?? '؟'
}
