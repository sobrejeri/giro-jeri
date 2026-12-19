// Ícones próprios das Publicações (19/12/2026): o "anel de destaque" do
// Instagram e o "novo story" (anel com +). Os outros vêm do lucide.
export function IconeDestaque({ size = 18, className = '' }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" strokeDasharray="3 2.4" />
      <circle cx="12" cy="12" r="5.6" />
    </svg>
  )
}
export function IconeNovoStory({ size = 18, className = '' }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M12 2.5a9.5 9.5 0 1 1-6.7 2.8" strokeDasharray="3 2.4" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  )
}
