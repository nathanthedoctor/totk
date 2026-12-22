/** Each player's colour and symbol, so nothing depends on colour alone. */
export const MARKS = [
  { name: 'Ember', colour: '#ff7a66', path: 'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 3 4 1-2 2-5 1-9z' },
  { name: 'Tide', colour: '#5db4ff', path: 'M12 2c4 5 7 8 7 12.5a7 7 0 0 1-14 0C5 10 8 7 12 2z' },
  { name: 'Spark', colour: '#f7cc4d', path: 'M14 2 4 14h6l-2 8 12-13h-7z' },
  { name: 'Dusk', colour: '#bb94ff', path: 'M15 2a10 10 0 1 0 7 14A9 9 0 0 1 15 2z' },
  { name: 'Leaf', colour: '#a5d94f', path: 'M21 3C9 3 3 8 3 15c0 2 0 3 1 4L14 10 6 21c9 2 16-5 15-18z' },
  { name: 'Prism', colour: '#ff8fcf', path: 'M12 1 20 12 12 23 4 12z' },
]

export function Mark({ mark, size = 24 }: { mark: number; size?: number }) {
  const m = MARKS[mark]
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={m.colour} aria-hidden="true">
      <path d={m.path} />
    </svg>
  )
}

/** Slow-turning ring for the entry, waiting and loading screens. Never on the board. */
export function Ring({ size }: { size: number }) {
  return (
    <svg className="ring" width={size} height={size} viewBox="0 0 200 200" fill="none" stroke="currentColor" aria-hidden="true">
      <g className="turn">
        <circle cx="100" cy="100" r="92" strokeWidth="1.5" />
        <circle cx="100" cy="100" r="82" strokeWidth="9" strokeDasharray="3 8 14 8 3 22.4" opacity="0.7" />
      </g>
      <g className="turn back">
        <circle cx="100" cy="100" r="66" strokeWidth="1.5" strokeDasharray="90 13.7" />
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <path key={a} d="M100 42l5 8-5 8-5-8z" fill="currentColor" stroke="none" transform={`rotate(${a} 100 100)`} />
        ))}
      </g>
    </svg>
  )
}

export function Loading() {
  return (
    <div className="loading" role="status">
      <Ring size={96} />
      <span>Loading…</span>
    </div>
  )
}
