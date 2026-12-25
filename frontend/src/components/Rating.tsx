import { useEffect, useState } from 'react'
import { loadRatings, rateTool, useRatings } from '../lib/ratings'

export function Rating({ toolId }: { toolId: string }) {
  const { tools, mine, loaded } = useRatings()
  const [hover, setHover] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!loaded) void loadRatings()
  }, [loaded])

  const summary = tools[toolId]
  const myStars = mine[toolId] ?? 0
  const shown = hover || myStars

  const pick = async (stars: number) => {
    if (busy) return
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      await rateTool(toolId, stars)
      setSaved(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save rating.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rating-box">
      <div className="rating-head">
        <strong>Rate this tool</strong>
        <span>
          {summary
            ? `${summary.avg.toFixed(1)} ★ (${summary.count})`
            : 'No ratings yet'}
        </span>
      </div>
      <div className="stars" role="group" aria-label="Tool rating" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
            type="button"
            disabled={busy}
            className={n <= shown ? 'star on' : 'star'}
            aria-label={`Rate ${n} out of 5 stars`}
            aria-pressed={myStars === n}
            onMouseEnter={() => setHover(n)}
            onClick={() => pick(n)}
          >★</button>
        ))}
      </div>
      {saved && <p className="rating-note">Thanks for rating {myStars}/5!</p>}
      {!saved && myStars > 0 && <p className="rating-note">Your rating: {myStars}/5</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
