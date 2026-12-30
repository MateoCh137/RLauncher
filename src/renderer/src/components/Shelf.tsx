import { type CSSProperties, type KeyboardEvent, useEffect, useRef } from 'react'
import type { Game } from '../../../shared/types.ts'
import { PLATFORM_NAMES } from '../format.ts'

interface Props {
  games: Game[]
  selectedId: number | null
  onSelect(id: number): void
  onConfirm(): void
}

function caseStyle(game: Game): CSSProperties {
  return game.accent ? ({ '--case': game.accent } as CSSProperties) : {}
}

function Front({ game }: { game: Game }) {
  return (
    <span className="front">
      <span className="band">{PLATFORM_NAMES[game.platform]}</span>
      <span className="art">
        {game.hasBackdrop && <img className="art-back" src={`art://backdrop/${game.id}`} alt="" draggable={false} />}
        {game.hasCover ? (
          <img className="art-cover" src={`art://cover/${game.id}`} alt="" draggable={false} />
        ) : (
          <span className="art-title">{game.title}</span>
        )}
      </span>
    </span>
  )
}

export function Shelf({ games, selectedId, onSelect, onConfirm }: Props) {
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const target = list.current?.querySelector(`[data-game="${selectedId}"]`)
    target?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [selectedId])

  const navigate = (event: KeyboardEvent) => {
    const index = games.findIndex((game) => game.id === selectedId)
    const targets: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: games.length - 1,
    }
    const target = games[targets[event.key] ?? -1]
    if (event.key === 'Enter') {
      event.preventDefault()
      onConfirm()
    } else if (target) {
      event.preventDefault()
      onSelect(target.id)
      list.current?.querySelector<HTMLElement>(`[data-game="${target.id}"]`)?.focus({ preventScroll: true })
    }
  }

  return (
    <div className="shelf">
      <div className="cases" role="listbox" aria-label="Juegos" aria-orientation="horizontal" tabIndex={-1} ref={list} onKeyDown={navigate}>
        {games.map((game) => {
          const selected = game.id === selectedId
          return (
            <button
              key={game.id}
              type="button"
              role="option"
              aria-selected={selected}
              aria-label={`${game.title}, ${PLATFORM_NAMES[game.platform]}`}
              tabIndex={selected ? 0 : -1}
              data-game={game.id}
              className={`case case-${game.platform}`}
              style={caseStyle(game)}
              onClick={() => onSelect(game.id)}
              onDoubleClick={onConfirm}
            >
              <span className="spine">
                <span className="band" />
                <span className="spine-title">{game.title}</span>
                {game.favorite && <span className="spine-mark" />}
              </span>
              <Front game={game} />
            </button>
          )
        })}
      </div>
      <div className="board" />
    </div>
  )
}
