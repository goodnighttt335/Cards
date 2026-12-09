import { useEffect, useState } from 'react'
import type { Card } from '../shared/types'
import { playCard } from './audio'

export function SpeakButton({ card, className = '' }: { card: Card; className?: string }) {
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const onError = (event: Event) => setError((event as CustomEvent<string>).detail)
    window.addEventListener('cards-speech-error', onError)
    return () => window.removeEventListener('cards-speech-error', onError)
  }, [])

  async function speak() {
    setError('')
    setPlaying(true)
    try {
      await playCard(card)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPlaying(false)
    }
  }

  return (
    <span className={`speak-button ${className}`} title={error || '朗读单词（优先本地录音，其次系统语音）'}>
      <button type="button" className="icon-btn" aria-label="朗读单词" onClick={(event) => { event.stopPropagation(); void speak() }}>
        {playing ? '…' : '音'}
      </button>
      {error && <span className="speak-error" role="alert">{error}</span>}
    </span>
  )
}
