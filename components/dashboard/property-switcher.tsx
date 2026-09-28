'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Building2, Check, ChevronDown, Plus } from 'lucide-react'
import { useProperty } from '@/lib/property-context'
import { AddPropertyDialog } from '@/components/dashboard/add-property-dialog'
import { PropertyThumb } from '@/components/dashboard/property-thumb'
import { SidebarDropdownPanel } from '@/components/dashboard/sidebar-dropdown-panel'
import { Skeleton } from '@/components/ui/skeleton'

interface PropertySwitcherProps {
  collapsed?: boolean
  compact?: boolean
}

export function PropertySwitcher({ collapsed = false, compact = false }: PropertySwitcherProps) {
  const pathname = usePathname()
  const router = useRouter()
  const {
    properties,
    activeProperty,
    activePropertyId,
    switchProperty,
    isAdmin,
    canSwitchProperty,
    loading,
  } = useProperty()
  const [open, setOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  const shellClass = compact
    ? collapsed
      ? 'sidebar-property-switcher sidebar-property-switcher--collapsed'
      : 'sidebar-property-switcher flex w-full items-center gap-2 rounded-lg bg-white/10 p-2 text-left shadow-elevation-1'
    : 'flex w-full items-center gap-3 rounded-xl bg-white/10 p-3 text-left shadow-elevation-1'

  if (loading) {
    return (
      <div
        className={`${shellClass} ${collapsed && !compact ? 'justify-center' : ''}`}
        aria-busy
        aria-label="Loading properties"
      >
        <Skeleton tone="sidebar" className={`shrink-0 rounded-lg ${collapsed || compact ? 'h-9 w-9' : 'h-9 w-9'}`} />
        {!collapsed && (
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton tone="sidebar" className={`rounded-md ${compact ? 'h-3 w-24' : 'h-3 w-24'}`} />
            {!compact && <Skeleton tone="sidebar" className="h-2.5 w-32 rounded-md" />}
          </div>
        )}
      </div>
    )
  }

  // Receptionists / technicians (and managers on a single property) stay on
  // a static badge. Owners, and managers assigned to more than one property,
  // get the switcher. Only owners see "Add property".
  if (!canSwitchProperty) {
    return (
      <div
        title={collapsed ? activeProperty.name : undefined}
        className={shellClass}
      >
        <PropertyThumb
          imageUrl={activeProperty.imageUrl}
          className={collapsed ? 'h-9 w-9' : compact ? '!h-7 !w-7' : undefined}
        />
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className={`truncate font-semibold text-white ${compact ? 'text-xs' : 'text-sm'}`}>
              {activeProperty.name}
            </p>
            {!compact && (
              <p className="truncate text-xs font-medium text-[var(--sidebar-muted)]">
                {activeProperty.totalRooms} rooms · {activeProperty.city}
              </p>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <div className={`relative ${collapsed ? 'flex w-full justify-center' : ''}`}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-haspopup="listbox"
          title={collapsed ? activeProperty.name : undefined}
          className={`${shellClass} transition-all hover:bg-white/14 ${
            open ? 'ring-1 ring-white/20' : ''
          }`}
        >
          {collapsed ? (
            <PropertyThumb imageUrl={activeProperty.imageUrl} className="h-9 w-9" />
          ) : (
            <>
              <div
                className={`flex shrink-0 items-center justify-center rounded-lg bg-white/10 shadow-elevation-2 ${
                  compact ? 'h-7 w-7' : 'h-9 w-9'
                }`}
              >
                <Building2 className={`text-[var(--accent)] ${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'}`} />
              </div>
              <div className="min-w-0 flex-1">
                <p className={`truncate font-semibold text-white ${compact ? 'text-xs' : 'text-sm'}`}>
                  {activeProperty.name}
                </p>
                {!compact && (
                  <p className="truncate text-xs font-medium text-[var(--sidebar-muted)]">
                    {properties.length > 1 ? `${properties.length} properties · ` : ''}
                    {activeProperty.totalRooms} rooms · {activeProperty.city}
                  </p>
                )}
              </div>
              <ChevronDown
                className={`shrink-0 text-[var(--sidebar-muted)] transition-transform ${
                  compact ? 'h-3.5 w-3.5' : 'h-4 w-4'
                } ${open ? 'rotate-180' : ''}`}
              />
            </>
          )}
        </button>

        <SidebarDropdownPanel
          open={open}
          anchorRef={triggerRef}
          preferSide={collapsed}
          onClose={() => setOpen(false)}
          className="sidebar-property-menu overflow-hidden rounded-xl border border-[rgba(212,166,46,0.22)] bg-[var(--brand-menu)] shadow-elevation-3"
        >
          <div
            role="listbox"
            aria-label="Select property"
            className="flex max-h-[min(16rem,calc(100dvh-2rem))] flex-col"
          >
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
              {properties.map((property) => {
                const isActive = property.id === activePropertyId
                return (
                  <button
                    key={property.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onClick={() => {
                      if (property.id === activePropertyId) {
                        setOpen(false)
                        return
                      }
                      startTransition(async () => {
                        const ok = await switchProperty(property.id)
                        if (ok) {
                          setOpen(false)
                          router.refresh()
                        }
                      })
                    }}
                    disabled={pending}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                      isActive
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--sidebar-muted)] hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    <PropertyThumb imageUrl={property.imageUrl} className="h-8 w-8" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{property.name}</p>
                      <p className="truncate text-xs opacity-80">
                        {property.city} · {property.totalRooms} rooms
                      </p>
                    </div>
                    {isActive && <Check className="h-4 w-4 shrink-0 text-amber-300" />}
                  </button>
                )
              })}
            </div>

            {isAdmin && (
              <div className="shrink-0 border-t border-white/10 p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    setAddOpen(true)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-amber-200 transition-colors hover:bg-white/8 hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                  Add property
                </button>
              </div>
            )}
          </div>
        </SidebarDropdownPanel>
      </div>

      <AddPropertyDialog open={addOpen} onClose={() => setAddOpen(false)} />
    </>
  )
}
