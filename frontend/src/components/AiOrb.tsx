/** نواة AI صغيرة بتلف 3D في شريط التنقل وقائمة الموبايل (depth.css). زينة: aria-hidden، ومن غير WebGL. */
export function AiOrb({ className }: { className?: string }) {
  return (
    <span className={className === undefined ? 'ai-orb' : `ai-orb ${className}`} aria-hidden="true">
      <span className="ai-orb-spin">
        <i />
        <i />
        <i />
      </span>
    </span>
  )
}
