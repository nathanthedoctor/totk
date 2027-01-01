import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Mark, MARKS } from './art'
import type { GameDetail, Player } from './games'
import { boardOf } from './progress'

type Item = { key: string; mark: number; title: string; text: string }

/** Everything opponents have finished so far: squares, and penalties they were given. */
function finished(game: GameDetail, player: Player): Item[] {
  return game.game_players.filter((p) => p.player_id !== player.id).flatMap((p) => {
    const name = p.players.username
    const tiles = new Map(boardOf(game, p).map((t) => [t.position, t.text]))
    return [
      ...p.marks.map((m) => ({
        key: `${p.player_id}-${m.position}`, mark: p.mark, title: `${name} finished a challenge`, text: tiles.get(m.position) ?? '',
      })),
      ...game.penalty_cards.filter((c) => c.given_to === p.player_id && c.done).map((c) => ({
        key: `${p.player_id}-from-${c.player_id}`, mark: p.mark, title: `${name} completed their penalty`, text: c.penalty,
      })),
    ]
  })
}

/** Briefly says so at the top of the screen when an opponent finishes something. */
export function News({ game, player }: { game: GameDetail; player: Player }) {
  const [items, setItems] = useState<Item[]>([])
  // Starts with what was already done. Never shrinks, so marking a square again is not news.
  const seen = useRef<Set<string>>(undefined)
  seen.current ??= new Set(finished(game, player).map((i) => i.key))

  useEffect(() => {
    // The game reloads when they come back to this tab, and they see it then.
    if (document.hidden) return
    const fresh = finished(game, player).filter((i) => !seen.current!.has(i.key))
    if (!fresh.length) return
    for (const i of fresh) seen.current!.add(i.key)
    setItems((old) => [...old, ...fresh].slice(-3))
  }, [game, player])

  return (
    <div className="news" role="status">
      {items.map((i) => (
        <div
          key={i.key}
          className="news-item"
          style={{ '--theirs': MARKS[i.mark].colour } as CSSProperties}
          // Only its own fade-out ends it, not the mark's animation inside.
          onAnimationEnd={(e) => {
            if (e.animationName === 'news-out') setItems((old) => old.filter((o) => o.key !== i.key))
          }}
        >
          <span className="news-mark"><Mark mark={i.mark} size={28} /></span>
          <div><strong>{i.title}</strong><p className="small">{i.text}</p></div>
        </div>
      ))}
    </div>
  )
}
