import { toast } from 'sonner'
import { play } from './sound'

/** One way to tell the person how it went: a short message and its sound. */
export const notify = {
  done(message: string, description?: string) {
    play('success')
    toast.success(message, { description })
  },
  failed(message: string, description?: string) {
    play('error')
    toast.error(message, { description })
  },
  info(message: string, description?: string, action?: { label: string; onClick: () => void }) {
    toast(message, { description, action })
  },
}
