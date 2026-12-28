import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { MissingPartError } from '../lib/load-part.ts'
import { ErrorPage } from './ErrorPage.tsx'

interface State {
  failed: boolean
  /** جزء من كود الصفحة ما اتحمّلش: إعادة الرسم مش هتجيبه (React بيفتكر الفشل)، تحميل الصفحة بس. */
  missingPart: boolean
}

/**
 * آخر شبكة أمان: لو أي component رمى خطأ أثناء الرسم، بدل الشاشة البيضا بنعرض صفحة 500 بزرار
 * إعادة المحاولة. بنسجّل في الكونسول بس (مفيش خدمة مراقبة أخطاء لسه، TASKS.md §12)، وبنعرض للمستخدم
 * نص ثابت من غير رسالة الخطأ أو الـ stack.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false, missingPart: false }

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, missingPart: error instanceof MissingPartError }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI crashed', error, info.componentStack)
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <main className="crash">
        <ErrorPage kind="crashed">
          {this.state.missingPart ? null : (
            <button type="button" className="btn btn-primary" onClick={() => this.setState({ failed: false })}>
              إعادة المحاولة
            </button>
          )}
          <button type="button" className={this.state.missingPart ? 'btn btn-primary' : 'btn'} onClick={() => window.location.reload()}>
            تحميل الصفحة من جديد
          </button>
        </ErrorPage>
      </main>
    )
  }
}
