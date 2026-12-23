import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Mark, MARKS } from './art'
import { celebrate, chooseShow, matchStory } from './celebrate'
import type { GameDetail, Player } from './games'
import { formatTime } from './progress'

/** Full-screen celebration of a finished game. It has its own copy of the board to take apart. */
export function WinShow({ game, player, onClose }: { game: GameDetail; player: Player; onClose: () => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const banner = useRef<HTMLDivElement>(null)
  const ring = useRef<SVGSVGElement>(null)
  const clock = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  // A finished game never changes, so later reloads must not restart the show.
  const [final] = useState(game)
  const [round, setRound] = useState(0)
  const [ended, setEnded] = useState(false)

  const winner = final.game_players.find((p) => p.player_id === final.winner_id)!
  const others = final.game_players.filter((p) => p !== winner)
  const tiles = [...final.game_tiles].sort((a, b) => a.position - b.position)

  useEffect(() => {
    setEnded(false)
    return celebrate(
      {
        stage: stage.current!, board: board.current!, banner: banner.current!,
        ring: ring.current!, clock: clock.current!, canvas: canvas.current!,
      },
      {
        ...matchStory(final),
        winner: final.game_players.find((p) => p.player_id === final.winner_id)!.mark,
        colours: MARKS.map((m) => m.colour),
        elapsed: final.elapsed_ms,
      },
      chooseShow(final),
      () => setEnded(true),
    )
  }, [final, round])

  useEffect(() => {
    closeButton.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.body.style.overflow = 'hidden'
    addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const title = winner.player_id === player.id ? 'You win!' : `${winner.players.username} wins!`
  return (
    <div
      className="show"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{ '--mine': MARKS[winner.mark].colour } as CSSProperties}
    >
      <div className="stage" ref={stage}>
        <div className="show-clock" ref={clock} aria-hidden="true" />
        <svg className="show-ring" ref={ring} viewBox="0 0 200 200" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="100" cy="100" r="96" strokeWidth="1" />
          <circle cx="100" cy="100" r="90" strokeWidth="6" strokeDasharray="3 8 14 8 3 20.55" opacity="0.7" />
        </svg>
        <div className="show-board" ref={board} aria-hidden="true">
          {tiles.map((t) => (
            <div key={t.position} className={`show-tile ${t.text === null ? 'free' : ''}`}>
              <svg className="show-stamp" viewBox="0 0 24 24"><path d={MARKS[winner.mark].path} /></svg>
              <b>{t.text ?? 'Free'}</b>
              <span className="badges">
                {others.map((p) => (
                  <span key={p.mark} data-mark={p.mark} hidden><Mark mark={p.mark} size={14} /></span>
                ))}
              </span>
            </div>
          ))}
        </div>
        <canvas className="fx" ref={canvas} aria-hidden="true" />
        <div className="banner" ref={banner}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={MARKS[winner.mark].path} /></svg>
          <p>{title}</p>
          <small>{formatTime(final.elapsed_ms)}</small>
        </div>
      </div>
      <div className="show-actions">
        <button ref={closeButton} className={ended ? 'primary' : ''} onClick={onClose}>
          {ended ? 'See the final board' : 'Skip'}
        </button>
        {ended && <button onClick={() => setRound((r) => r + 1)}>Watch again</button>}
      </div>
    </div>
  )
}
