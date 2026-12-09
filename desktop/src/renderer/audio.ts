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
  if (audio) {
    audio.onerror = null
    audio.pause()
    audio.src = ''
  }
  audio = null
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

let voicesPromise: Promise<SpeechSynthesisVoice[]> | null = null

/**
 * Chromium 首次调用 getVoices() 常常返回空数组：语音列表是异步枚举的。
 * 必须等 voiceschanged（或最多 1.5 秒），否则会拿不到 voice 而静默不出声。
 */
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return Promise.resolve([])
  const synth = window.speechSynthesis
  const ready = synth.getVoices()
  if (ready.length) return Promise.resolve(ready)
  if (!voicesPromise) {
    voicesPromise = new Promise<SpeechSynthesisVoice[]>((resolve) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        synth.removeEventListener('voiceschanged', done)
        resolve(synth.getVoices())
      }
      synth.addEventListener('voiceschanged', done)
      window.setTimeout(done, 1500)
    })
  }
  return voicesPromise
}

const LANG_NAMES: Record<string, string> = { ja: '日语', en: '英语', zh: '中文' }

async function speak(text: string, lang: string, sequence: number, onError?: (message: string) => void): Promise<void> {
  if (!('speechSynthesis' in window)) throw new Error('此系统不支持语音朗读，请先导入离线音频包。')
  const synth = window.speechSynthesis
  const voices = await loadVoices()
  if (sequence !== playSequence) return
  const prefix = lang.slice(0, 2).toLowerCase()
  const voice = voices.find((v) => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase())
    ?? voices.find((v) => v.lang.toLowerCase().startsWith(prefix))
  if (!voice) {
    // 没有对应语言的语音时，Chromium 会静默失败，必须主动报错，否则用户只会觉得“没声音”。
    const name = LANG_NAMES[prefix] ?? '对应语言'
    throw new Error(
      voices.length
        ? `系统未安装${name}语音（${lang}）。可在 Windows「设置 → 时间和语言 → 语音」添加，或导入这张卡所在牌组的录音。`
        : '系统没有可用的语音引擎，请先导入离线音频包。',
    )
  }
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = voice.lang
  utterance.voice = voice
  utterance.rate = 0.9
  utterance.onerror = (event) => {
    if (sequence === playSequence && event.error !== 'canceled' && event.error !== 'interrupted') {
      onError?.(`系统语音朗读失败（${event.error}），请检查系统语音设置或导入离线音频包。`)
    }
  }
  synth.cancel()
  synth.speak(utterance)
}

/** Plays a local recording first, falling back to the OS voice like Android. */
export async function playCard(card: Card, onError?: (message: string) => void): Promise<'recording' | 'speech'> {
  stopSpeech()
  const sequence = playSequence
  const name = await offlineAudioEntry(card)
  const clip = await window.cards.readAudio(name)
  if (sequence !== playSequence) return clip ? 'recording' : 'speech'
  if (clip) {
    const player = new Audio(clip.dataUrl)
    audio = player
    player.onerror = () => {
      if (sequence === playSequence) onError?.('无法播放本地录音，请检查音频包。')
    }
    await player.play()
    return 'recording'
  }
  const text = speechText(card)
  if (!text) throw new Error('这张卡片没有可朗读的内容。')
  await speak(text, speechLanguage(card), sequence, onError)
  return 'speech'
}
