/**
 * Small interface sounds, synthesized: nothing to download.
 * Used where a result matters and the eye may be elsewhere (sent, received, done, refused).
 */
type Sound = 'send' | 'receive' | 'success' | 'error' | 'on' | 'off' | 'drop'

// [frequency, start (s), duration (s), glide to]
const NOTES: Record<Sound, [number, number, number, number?][]> = {
  send: [[520, 0, 0.09, 880]],
  receive: [[784, 0, 0.09], [1046, 0.07, 0.14]],
  success: [[587, 0, 0.1], [784, 0.08, 0.1], [1174, 0.16, 0.2]],
  error: [[233, 0, 0.12], [196, 0.1, 0.16]],
  on: [[660, 0, 0.06, 760]],
  off: [[520, 0, 0.06, 430]],
  drop: [[320, 0, 0.07, 240]],
}
const KEY = 'whatooz_sounds'
let context: AudioContext | null = null

export const soundsEnabled = () => typeof window !== 'undefined' && localStorage.getItem(KEY) !== 'off'
export const setSoundsEnabled = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

export function play(sound: Sound) {
  if (!soundsEnabled()) return
  try {
    context ??= new AudioContext()
    // Browsers keep the audio asleep until the person has touched the page
    if (context.state === 'suspended') {
      if (!navigator.userActivation?.hasBeenActive) return
      void context.resume()
    }
    const now = context.currentTime
    for (const [frequency, at, length, glide] of NOTES[sound]) {
      const tone = context.createOscillator()
      const volume = context.createGain()
      tone.type = sound === 'error' ? 'triangle' : 'sine'
      tone.frequency.setValueAtTime(frequency, now + at)
      if (glide) tone.frequency.exponentialRampToValueAtTime(glide, now + at + length)
      volume.gain.setValueAtTime(0.0001, now + at)
      volume.gain.exponentialRampToValueAtTime(0.06, now + at + 0.012)
      volume.gain.exponentialRampToValueAtTime(0.0001, now + at + length)
      tone.connect(volume).connect(context.destination)
      tone.start(now + at)
      tone.stop(now + at + length + 0.02)
    }
  } catch {
    // A sound is never worth an error
  }
}
