'use client'

import { useState } from 'react'
import { Dialog } from '@/components/ui/dialog'
import { notify } from '@/lib/notify'
import { install, useInstall } from '@/lib/pwa'

const STEPS = {
  ios: ['Dans Safari, touchez Partager (parfois rangé dans le menu ···).', 'Choisissez « Sur l’écran d’accueil », puis Ajouter.', 'Ouvrez Whatooz depuis sa nouvelle icône et activez les notifications.'],
  mac: ['Dans Safari, ouvrez le menu Fichier.', 'Choisissez « Ajouter au Dock ».', 'Ouvrez Whatooz depuis le Dock.'],
}

/** Installs where the browser allows it, explains the gesture elsewhere. `guide` has to be on the page. */
export function useInstaller() {
  const how = useInstall()
  const [open, setOpen] = useState(false)
  const start = async () => {
    if (how !== 'ready') return setOpen(true)
    if (await install()) notify.done('Whatooz est installé')
  }
  const guide = (
    <Dialog open={open} onOpenChange={setOpen} title="Installer Whatooz" className="max-w-sm">
      <ol className="space-y-4 pb-2">
        {STEPS[how === 'mac' ? 'mac' : 'ios'].map((step, i) => (
          <li key={step} className="flex gap-3 text-[14.5px] leading-relaxed">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[13px] font-semibold tabular-nums">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
    </Dialog>
  )
  return { how, start, guide }
}
