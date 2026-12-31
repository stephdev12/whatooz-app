import type { MetadataRoute } from 'next'

/** Makes Whatooz an app that can be installed on a phone or a computer. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Whatooz',
    short_name: 'Whatooz',
    description: 'Vos messages, ventes et diffusions WhatsApp.',
    lang: 'fr',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    background_color: '#f4f4f2',
    theme_color: '#f4f4f2',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Messages', url: '/dashboard/inbox' },
      { name: 'Commandes', url: '/dashboard/orders' },
      { name: 'Nouvelle diffusion', url: '/dashboard/campaigns/new' },
    ],
  }
}
