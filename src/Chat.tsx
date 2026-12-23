import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Mark, MARKS } from './art'
import { fetchMessages, play, useAction, useLive, type Game, type Player } from './games'

const TABLES = ['messages']
const PREVIEW_MS = 5000

/** Chat for the players of a game. The server deletes it an hour after the game ends. */
export function Chat({ game, player }: { game: Game; player: Player }) {
  const load = useCallback(() => fetchMessages(game.id), [game.id])
  const { data: messages, failed, reload } = useLive(load, TABLES, () => game.id)
  const { busy, error, run } = useAction()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const log = useRef<HTMLOListElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLButtonElement>(null)

  // The last message read on this device.
  const key = `totk-bingo-chat-${game.id}`
  const [seen, setSeen] = useState(() => Number(localStorage.getItem(key)))
  const newest = messages?.at(-1)?.id ?? 0
  const unread = messages?.filter((m) => m.id > seen && m.player_id !== player.id) ?? []

  useEffect(() => {
    if (!open) return
    log.current?.scrollTo(0, log.current.scrollHeight)
    if (newest <= seen) return
    localStorage.setItem(key, String(newest))
    setSeen(newest)
  }, [open, newest, seen, key])

  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])

  // Shows a message briefly when it arrives while the chat is closed.
  const [preview, setPreview] = useState<number>()
  const known = useRef<number>(undefined)
  useEffect(() => {
    if (!messages) return
    const isNew = known.current !== undefined && newest > known.current
    known.current = newest
    if (!isNew) return
    setPreview(newest)
    const timer = setTimeout(() => setPreview(undefined), PREVIEW_MS)
    return () => clearTimeout(timer)
  }, [messages === undefined, newest])
  const shown = open ? undefined : unread.find((m) => m.id === preview)

  const sender = (id: string) => game.game_players.find((p) => p.player_id === id)

  function close() {
    setOpen(false)
    opener.current?.focus()
  }

  function send(e: FormEvent) {
    e.preventDefault()
    if (busy || !text.trim()) return
    void run(async () => {
      await play('send_message', { p_game: game.id, p_text: text })
      setText('')
      await reload()
    })
  }

  return (
    <aside className="chat" aria-label="Chat">
      {shown && (
        <button className="chat-preview" onClick={() => setOpen(true)}>
          <strong style={{ color: MARKS[sender(shown.player_id)?.mark ?? 0].colour }}>
            {sender(shown.player_id)?.players.username}
          </strong>{' '}
          {shown.text}
        </button>
      )}
      <button
        ref={opener}
        className="chat-open"
        aria-expanded={open}
        aria-label={unread.length ? `Chat, ${unread.length} unread` : 'Chat'}
        onClick={() => setOpen(!open)}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 5v-5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
        </svg>
        Chat
        {unread.length > 0 && <span className="count">{unread.length > 99 ? '99+' : unread.length}</span>}
      </button>

      {open && (
        <div
          className="chat-panel"
          onKeyDown={(e) => {
            if (e.key === 'Escape') close()
          }}
        >
          <header>
            <h2>Chat</h2>
            <button className="link" onClick={close}>Close</button>
          </header>
          <ol ref={log} role="log" aria-live="polite" tabIndex={0} aria-label="Messages">
            {messages?.length === 0 && (
              <li className="muted small">No messages yet. The chat is deleted an hour after the game ends.</li>
            )}
            {messages?.map((m, i) => {
              const from = sender(m.player_id)
              const follows = messages[i - 1]?.player_id === m.player_id
              return (
                <li key={m.id} className={follows ? 'follows' : ''} title={new Date(m.created_at).toLocaleString()}>
                  {!follows && (
                    <span className="from" style={{ color: from && MARKS[from.mark].colour }}>
                      {from && <Mark mark={from.mark} size={14} />}
                      <strong>{m.player_id === player.id ? 'You' : from?.players.username ?? 'Left the game'}</strong>
                      <time className="muted" dateTime={m.created_at}>
                        {new Date(m.created_at).toLocaleTimeString(undefined, { timeStyle: 'short' })}
                      </time>
                    </span>
                  )}
                  <span className="text">{m.text}</span>
                </li>
              )
            })}
          </ol>
          {(error || failed) && (
            <p className="error small" role="alert">{error || 'Could not load the chat. Trying again soon.'}</p>
          )}
          <form onSubmit={send}>
            <input
              ref={input}
              aria-label="Message"
              placeholder="Message"
              maxLength={300}
              autoComplete="off"
              enterKeyHint="send"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button className="primary" disabled={busy || !text.trim()}>Send</button>
          </form>
        </div>
      )}
    </aside>
  )
}
