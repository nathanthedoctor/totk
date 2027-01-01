import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { MARKS } from './art'
import type { GameDetail, Player } from './games'
import { nameOf } from './Penalty'

/** When the first word of the penalty appears. Matches the scenes in styles.css. */
const WORDS_AT_MS = { gloom: 2300, strike: 2100 }
const WORD_MS = 70

/** Tapered arms of gloom, each pointing left with its tip at 0. They close in from all around. */
const ARMS = Array.from({ length: 13 }, (_, i) => {
  const wave = (x: number) => Math.sin(x / 70 + i * 2.1) * Math.min(26, x / 7)
  const half = (x: number) => 1 + 2.1 * x ** 0.55
  const xs = Array.from({ length: 46 }, (_, n) => n * 24)
  const edge = (side: number) => xs.map((x) => `${x} ${(wave(x) + side * half(x)).toFixed(1)}`)
  return {
    d: `M${[...edge(-1), ...edge(1).reverse()].join('L')}Z`,
    angle: i * (360 / 13) + (i % 3) * 7,
    gap: [50, 66, 57][i % 3],
  }
})

/**
 * Plays a new penalty full screen, once per device. Whoever got it sees gloom take their
 * mark. Everyone else sees the giver's mark strike it.
 */
export function PenaltyShow({ game, player }: { game: GameDetail; player: Player }) {
  const [showing, setShowing] = useState(false)
  const [ended, setEnded] = useState(false)
  const [skipped, setSkipped] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const live = game.penalty !== null && !game.penalty_out && game.status !== 'finished'
  const mine = game.penalty_to === player.id
  const scene = mine ? 'gloom' : 'strike'
  const words = game.penalty?.split(' ') ?? []
  const length = WORDS_AT_MS[scene] + words.length * WORD_MS + 300

  useEffect(() => {
    if (!live) return setShowing(false)
    const key = `totk-bingo-penalty-${game.id}`
    // Waits for someone who is in another tab, so that they don't miss it.
    const start = () => {
      if (document.hidden || localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
      setShowing(true)
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => document.removeEventListener('visibilitychange', start)
  }, [game.id, live])

  useEffect(() => {
    if (!showing) return
    button.current?.focus()
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = setTimeout(() => setEnded(true), still ? 0 : length)
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
      clearTimeout(timer)
    }
  }, [showing, length])

  // The first press only skips the animation, so that nobody misses the penalty itself.
  const next = () => {
    if (ended) return setShowing(false)
    setSkipped(true)
    setEnded(true)
  }
  useEffect(() => {
    if (!showing) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') next()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  if (!showing) return null
  const markOf = (id: string | null) => MARKS[game.game_players.find((p) => p.player_id === id)?.mark ?? 0]
  const victim = markOf(game.penalty_to)
  const giver = markOf(game.penalty_by)
  const byMe = game.penalty_by === player.id
  const title = mine
    ? 'You got a penalty!'
    : byMe ? `You hit ${nameOf(game, game.penalty_to)} with a penalty!` : `${nameOf(game, game.penalty_to)} got a penalty!`
  return (
    <div
      className={`show penalty-show ${scene} ${skipped ? 'skipped' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{ '--mine': victim.colour, '--giver': giver.colour } as CSSProperties}
    >
      <div className="penalty-reveal">
        <div className="scene" aria-hidden="true">
          {mine ? (
            <svg className="arms" viewBox="0 0 200 200">
              {ARMS.map((arm, i) => (
                <g key={i} transform={`translate(100 100) rotate(${arm.angle}) translate(${arm.gap} 0)`}>
                  <path d={arm.d} style={{ animationDelay: `${(i * 5) % 13 * 35}ms` }} />
                </g>
              ))}
            </svg>
          ) : (
            <>
              <svg className="burst" viewBox="0 0 200 200" stroke="currentColor" strokeLinecap="round" fill="none">
                <circle cx="100" cy="100" r="62" strokeWidth="3" />
                {Array.from({ length: 12 }, (_, i) => (
                  <path key={i} d={i % 2 ? 'M100 24V12' : 'M100 24V0'} strokeWidth="4" transform={`rotate(${i * 30} 100 100)`} />
                ))}
              </svg>
              <div className="shot"><svg viewBox="0 0 24 24"><path d={giver.path} /></svg></div>
            </>
          )}
          <svg className="victim" viewBox="0 0 24 24"><path d={victim.path} /></svg>
        </div>
        <h1>{title}</h1>
        <p className="what">
          {words.map((w, i) => (
            <span key={i} style={{ animationDelay: `${WORDS_AT_MS[scene] + i * WORD_MS}ms` }}>{w} </span>
          ))}
        </p>
        <div className="after" style={{ animationDelay: `${length - 300}ms` }}>
          {mine && <p>Not doing it? Pay $5 or forfeit from the panel by your board.</p>}
          <p className="muted">
            {byMe ? 'You' : nameOf(game, game.penalty_by)} did the penalty challenge: {game.penalty_challenge}
          </p>
        </div>
      </div>
      <div className="show-actions">
        <button ref={button} className={ended ? 'primary' : ''} onClick={next}>
          {!ended ? 'Skip' : mine ? 'Accept my fate' : 'Back to the game'}
        </button>
      </div>
    </div>
  )
}
