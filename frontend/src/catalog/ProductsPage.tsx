import { NOUNS, countFigure } from '../lib/plural.ts'
import { useState } from 'react'
import {
  ACTIVITY_STATUSES,
  PRODUCT_STATUSES,
  createActivity,
  createProduct,
  updateActivity,
  updateProduct,
} from '../api/catalog.ts'
import type { Activity, ActivityStatus, Product, ProductStatus } from '../api/catalog.ts'
import { DataTable, EmptyState, PageHeader, Section, Status } from '../components/ui.tsx'
import type { Column, StatusKind } from '../components/ui.tsx'
import { activityStatusLabel, productStatusLabel } from '../lib/labels.ts'
import '../app-screens.css'
import { EntityFormModal } from './EntityFormModal.tsx'

type Dialog =
  | { kind: 'new-product' }
  | { kind: 'edit-product'; product: Product }
  | { kind: 'new-activity'; product: Product }
  | { kind: 'edit-activity'; activity: Activity }

const productKind: Record<ProductStatus, StatusKind> = {
  available: 'active',
  coming_soon: 'pending',
  disabled: 'ended',
}

const activityKind: Record<ActivityStatus, StatusKind> = { active: 'active', disabled: 'ended' }

/**
 * نظام واحد: الشريط فيه الاسم والكود والحالة وإجراءات النظام (نص)، والمحتوى جدول أنشطته. النظام من غير
 * أنشطة بياخد جملة واحدة بدل جدول فاضي.
 */
export function ProductSection({
  product,
  onEdit,
  onAddActivity,
  onEditActivity,
}: {
  product: Product
  onEdit: () => void
  onAddActivity: () => void
  onEditActivity: (activity: Activity) => void
}) {
  const activities = Array.isArray(product.activities) ? product.activities : []
  const columns: readonly Column<Activity>[] = [
    { key: 'name', header: 'النشاط', cell: (activity) => activity.name },
    { key: 'code', header: 'الكود', cell: (activity) => <span className="code-text">{activity.code}</span> },
    {
      key: 'status',
      header: 'الحالة',
      cell: (activity) => <Status kind={activityKind[activity.status] ?? 'ended'}>{activityStatusLabel[activity.status] ?? 'غير محدد'}</Status>,
    },
    {
      key: 'actions',
      header: 'إجراءات',
      actions: true,
      cell: (activity) => (
        <button type="button" className="btn-link" onClick={() => onEditActivity(activity)}>
          تعديل<span className="sr-only"> {activity.name}</span>
        </button>
      ),
    },
  ]
  return (
    <Section
      label={product.name}
      rail={
        <div className="rail-meta">
          <span className="code-text">{product.code}</span>
          <Status kind={productKind[product.status] ?? 'ended'}>{productStatusLabel[product.status] ?? 'غير محدد'}</Status>
          <div className="rail-actions">
            <button type="button" className="btn-link" onClick={onEdit}>
              تعديل النظام
            </button>
            <button type="button" className="btn-link" onClick={onAddActivity}>
              نشاط جديد
            </button>
          </div>
        </div>
      }
    >
      {activities.length === 0 ? (
        <p className="section-empty">مفيش أنشطة للنظام ده.</p>
      ) : (
        <DataTable caption={`أنشطة ${product.name}`} count={activities.length} columns={columns} rows={activities} rowKey={(activity) => activity.id} />
      )}
    </Section>
  )
}

/** الأنظمة (STARK وCAPRINA...) وأنشطة كل نظام. */
export function ProductsPage({
  products,
  reload,
}: {
  products: Product[]
  reload: () => Promise<void>
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)

  return (
    <>
      <PageHeader
        title="الأنظمة والأنشطة"
        text="كل نظام بتبيعه المنصة، والأنشطة اللي باقاته بتتقسّم عليها."
        figure={products.length === 0 ? undefined : { ...countFigure(products.length, NOUNS.system), label: 'في الكتالوج' }}
      >
        <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'new-product' })}>
          نظام جديد
        </button>
      </PageHeader>

      {products.length === 0 ? (
        <EmptyState title="مفيش أنظمة لسه" text="ابدأ بإضافة أول نظام (مثلاً STARK)، وبعدها أضف أنشطته وباقاته." />
      ) : null}

      {products.map((product) => (
        <ProductSection
          key={product.id}
          product={product}
          onEdit={() => setDialog({ kind: 'edit-product', product })}
          onAddActivity={() => setDialog({ kind: 'new-activity', product })}
          onEditActivity={(activity) => setDialog({ kind: 'edit-activity', activity })}
        />
      ))}

      {dialog?.kind === 'new-product' ? (
        <EntityFormModal<ProductStatus>
          title="نظام جديد"
          statuses={PRODUCT_STATUSES}
          statusLabels={productStatusLabel}
          defaultStatus="coming_soon"
          onClose={close}
          onSubmit={async (values) => {
            await createProduct(values)
            await reload()
          }}
        />
      ) : null}

      {dialog?.kind === 'edit-product' ? (
        <EntityFormModal<ProductStatus>
          title={`تعديل النظام: ${dialog.product.name}`}
          existing={dialog.product}
          statuses={PRODUCT_STATUSES}
          statusLabels={productStatusLabel}
          defaultStatus="coming_soon"
          onClose={close}
          onSubmit={async (values) => {
            const { product } = dialog
            const changes = {
              ...(values.name !== product.name && { name: values.name }),
              ...(values.status !== product.status && { status: values.status }),
            }
            if (Object.keys(changes).length > 0) await updateProduct(product.id, changes)
            await reload()
          }}
        />
      ) : null}

      {dialog?.kind === 'new-activity' ? (
        <EntityFormModal<ActivityStatus>
          title={`نشاط جديد في ${dialog.product.name}`}
          statuses={ACTIVITY_STATUSES}
          statusLabels={activityStatusLabel}
          defaultStatus="active"
          onClose={close}
          onSubmit={async (values) => {
            await createActivity(dialog.product.id, values)
            await reload()
          }}
        />
      ) : null}

      {dialog?.kind === 'edit-activity' ? (
        <EntityFormModal<ActivityStatus>
          title={`تعديل النشاط: ${dialog.activity.name}`}
          existing={dialog.activity}
          statuses={ACTIVITY_STATUSES}
          statusLabels={activityStatusLabel}
          defaultStatus="active"
          onClose={close}
          onSubmit={async (values) => {
            const { activity } = dialog
            const changes = {
              ...(values.name !== activity.name && { name: values.name }),
              ...(values.status !== activity.status && { status: values.status }),
            }
            if (Object.keys(changes).length > 0) await updateActivity(activity.id, changes)
            await reload()
          }}
        />
      ) : null}
    </>
  )
}
