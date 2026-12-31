import { toast } from 'sonner'
import { play } from './sound'

/** A quotation mark never stays alone at the end of a line */
const tidy = <T extends string | undefined>(text: T) => text?.replace(/« /g, '«\u00a0').replace(/ ([»:;!?])/g, '\u00a0$1') as T

/** One way to tell the person how it went: a short message and its sound. */
export const notify = {
  done(message: string, description?: string) {
    play('success')
    toast.success(tidy(message), { description: tidy(description) })
  },
  failed(message: string, description?: string) {
    play('error')
    toast.error(tidy(message), { description: tidy(description) })
  },
  info(message: string, description?: string, action?: { label: string; onClick: () => void }) {
    toast(tidy(message), { description: tidy(description), action })
  },
}
