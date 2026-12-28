/** Two slides joined by a flow line. */
export const Logo = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 40 34" className={className} aria-hidden>
    <rect x="1" y="1" width="23" height="15" rx="4.5" className="fill-white stroke-ink dark:fill-canvas" strokeWidth="1.6" />
    <rect x="16" y="18" width="23" height="15" rx="4.5" fill="#8068F5" />
    <path d="M12.5 16c0 6-4 9.5 3.5 9.5" fill="none" className="stroke-ink" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="12.5" cy="16" r="2.4" fill="#FF5798" />
  </svg>
);
