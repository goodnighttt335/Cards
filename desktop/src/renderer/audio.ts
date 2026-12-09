import { offlineAudioEntry, speechLanguage, speechText } from '../shared/audio'
import type { Card } from '../shared/types'

let audio: HTMLAudioElement | null = null
let playSequence = 0
let statusCache: Awaited<ReturnType<typeof window.cards.getAudioStatus>> | null = null

export function invalidateAudioStatus(): void {
  statusCache = null
}

export async function getAudioStatus() {
  if (!statusCache) statusCache = await window.cards.getAudioStatus()
  return statusCache
}

export function stopSpeech(): void {
  playSequence++
  audio?.pause()
  if (audio) audio.src = ''
  audio = null
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

function speak(text: string, lang: string): void {
  if (!('speechSynthesis' in window)) throw new Error('系统不支持语音朗读，请导入离线音频包。')
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = lang
  const prefix = lang.slice(0, 2)
  const voices = window.speechSynthesis.getVoices()
  utterance.voice = voices.find((v) => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase())
    ?? voices.find((v) => v.lang.toLowerCase().startsWith(prefix))
    ?? null
  utterance.rate = 0.9
  utterance.onerror = (event) => {
    if (event.error !== 'canceled' && event.error !== 'interrupted') {
      window.dispatchEvent(new CustomEvent('cards-speech-error', { detail: `系统语音朗读失败（${event.error}），请检查系统语音或导入离线音频包。` }))
    }
  }
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(utterance)
}

/** Plays a local recording first, falling back to the OS voice like Android. */
export async function playCard(card: Card): Promise<'recording' | 'speech'> {
  stopSpeech()
  const sequence = playSequence
  const name = await offlineAudioEntry(card)
  const clip = await window.cards.readAudio(name)
  if (sequence !== playSequence) return clip ? 'recording' : 'speech'
  if (clip) {
    const player = new Audio(clip.dataUrl)
    audio = player
    player.onerror = () => window.dispatchEvent(new CustomEvent('cards-speech-error', { detail: '无法播放本地录音，请检查音频包。' }))
    await player.play()
    return 'recording'
  }
  const text = speechText(card)
  if (!text) throw new Error('这张卡片没有可朗读的内容。')
  speak(text, speechLanguage(card))
  return 'speech'
}
