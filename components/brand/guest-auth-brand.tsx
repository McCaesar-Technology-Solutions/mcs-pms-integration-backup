'use client'

import { BrandMark } from '@/components/brand/brand-mark'
import { getDemoProductName, isDemoMode } from '@/lib/demo/enabled'

interface GuestAuthBrandProps {
  className?: string
  size?: 'default' | 'large'
}

/** Brand mark + wordmark for light guest auth screens. */
export function GuestAuthBrand({ className = '', size = 'default' }: GuestAuthBrandProps) {
  const label = isDemoMode() ? getDemoProductName() : 'MOJO APARTMENTS'
  return (
    <p
      className={`guest-auth-brand ${size === 'large' ? 'text-3xl' : ''} ${className}`.trim()}
    >
      <BrandMark
        variant="brand"
        className={size === 'large' ? '!h-10 !w-auto' : '!h-8 !w-auto'}
      />
      {isDemoMode() ? <span className="sr-only">{label}</span> : <span>{label}</span>}
    </p>
  )
}
