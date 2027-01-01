import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { MARKS } from './art'
import type { GameDetail, PenaltyCard, Player } from './games'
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

/** Plays each new penalty once per device, one at a time. */
export function PenaltyShows({ game, player }: { game: GameDetail; player: Player }) {
  // Whose card is on screen.
  const [showing, setShowing] = useState<string>()
  const over = game.status === 'finished'
  const keyOf = (from: string) => `totk-bingo-penalty-${game.id}-${from}`
  const next = over ? undefined : game.penalty_cards.find(
    (c) => c.given_to !== null && !c.done && !localStorage.getItem(keyOf(c.player_id)),
  )?.player_id

  useEffect(() => {
    if (!next || showing) return
    // Waits for someone who is in another tab, so that they don't miss it.
    const start = () => {
      if (document.hidden) return
      localStorage.setItem(keyOf(next), '1')
      setShowing(next)
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => document.removeEventListener('visibilitychange', start)
  }, [next, showing])

  const card = over ? undefined : game.penalty_cards.find((c) => c.player_id === showing)
  return card
    ? <PenaltyShow key={card.player_id} card={card} game={game} player={player} onClose={() => setShowing(undefined)} />
    : null
}

/**
 * One penalty, full screen. Whoever got it sees gloom take their mark. Everyone else sees
 * the giver's mark strike it.
 */
function PenaltyShow(props: { card: PenaltyCard; game: GameDetail; player: Player; onClose: () => void }) {
  const { card, game, player, onClose } = props
  const [ended, setEnded] = useState(false)
  const [skipped, setSkipped] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const mine = card.given_to === player.id
  const scene = mine ? 'gloom' : 'strike'
  const words = card.penalty.split(' ')
  const length = WORDS_AT_MS[scene] + words.length * WORD_MS + 300

  useEffect(() => {
    button.current?.focus()
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = setTimeout(() => setEnded(true), still ? 0 : length)
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
      clearTimeout(timer)
    }
  }, [length])

  // The first press only skips the animation, so that nobody misses the penalty itself.
  const next = () => {
    if (ended) return onClose()
    setSkipped(true)
    setEnded(true)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') next()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const markOf = (id: string | null) => MARKS[game.game_players.find((p) => p.player_id === id)?.mark ?? 0]
  const victim = markOf(card.given_to)
  const giver = markOf(card.player_id)
  const byMe = card.player_id === player.id
  const title = mine
    ? 'You got a penalty!'
    : byMe ? `You hit ${nameOf(game, card.given_to)} with a penalty!` : `${nameOf(game, card.given_to)} got a penalty!`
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
          {mine && <p>When you finish, press “I completed it” by your board.</p>}
          <p className="muted">
            {byMe ? 'You' : nameOf(game, card.player_id)} did the penalty challenge: {card.challenge}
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
