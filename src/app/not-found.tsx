import Link from 'next/link'
import { AuthShell } from '@/components/auth/auth-shell'
import { buttonClass } from '@/components/ui/button'

export default function NotFound() {
  return (
    <AuthShell mood="sad" title="Cette page n’existe pas" text="Le lien est peut-être ancien, ou incomplet.">
      <Link href="/" className={buttonClass('default', 'lg', 'w-full')}>Retour à l’accueil</Link>
    </AuthShell>
  )
}
