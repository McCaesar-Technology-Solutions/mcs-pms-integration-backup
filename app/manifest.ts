import { getDemoProductName, isDemoMode } from '@/lib/demo/enabled'
import { loginPath } from '@/lib/auth/paths'
import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  const demo = isDemoMode()
  const name = demo ? getDemoProductName() : 'MOJO Apartments'
  return {
    id: '/',
    name,
    short_name: demo ? getDemoProductName() : 'MOJO',
    description: demo
      ? `${name} interactive demo.`
      : 'Property management for MOJO Apartments — owners, managers, and staff.',
    start_url: loginPath(),
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#22124c',
    theme_color: '#22124c',
    categories: ['business', 'productivity'],
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
}
