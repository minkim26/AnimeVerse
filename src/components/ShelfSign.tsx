import { Link } from 'react-router'

interface ShelfSignProps {
  heading: string
  subline: string
  to?: string
  tilt?: string
}

// The reusable version of the ink-navy signage card: short, instructional
// copy pointing at a real action, staged between shelf rows like a sign
// stuck to the shelving rather than a marketing banner.
export default function ShelfSign({ heading, subline, to, tilt = '-1.5deg' }: ShelfSignProps) {
  const card = (
    <div
      className="bg-[var(--color-ink)] text-[var(--color-paper)] px-6 py-5 shadow-[var(--shadow-lg)] inline-block"
      style={{ borderRadius: 'var(--radius-card)', transform: `rotate(${tilt})` }}
    >
      <h2 className="font-display uppercase leading-[0.95] text-xl sm:text-2xl">{heading}</h2>
      <p className="mt-1.5 text-xs sm:text-sm" style={{ fontFamily: 'var(--font-mono-label)' }}>
        {subline}
      </p>
    </div>
  )

  return (
    <div className="w-fit mx-auto my-10">
      {to ? (
        <Link to={to} className="no-underline block">
          {card}
        </Link>
      ) : (
        card
      )}
    </div>
  )
}
