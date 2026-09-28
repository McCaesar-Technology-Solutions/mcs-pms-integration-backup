import { isInternalAuditFailure, resolveActorRole } from '@/lib/audit/present'
import { getProfile } from '@/lib/auth/get-profile'
import { createClient } from '@/lib/supabase/server'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoAuditLog } from '@/lib/demo/page-data'

export const AUDIT_LOG_LIMIT = 200

export interface AuditLogEntry {
  id: string
  actorId: string | null
  actorName: string | null
  actorRole: string | null
  entityType: string
  entityId: string | null
  action: string
  summary: string
  details: Record<string, unknown> | null
  createdAt: string
}

export async function getAuditLog(limit = AUDIT_LOG_LIMIT): Promise<AuditLogEntry[]> {
  {
    const demo = demoRead(() => getDemoAuditLog(limit))
    if (isDemoHit(demo)) return demo
  }
  const profile = await getProfile()
  if (!profile?.hotel_id) return []
  if (!['owner', 'manager'].includes(profile.role)) return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('audit_log')
    .select('*')
    .eq('hotel_id', profile.hotel_id)
    .order('created_at', { ascending: false })
    .limit(limit + 50)

  if (error) return []

  const visible = (data ?? [])
    .filter((row) => !isInternalAuditFailure(row.action))
    .slice(0, limit)

  const actorIds = [
    ...new Set(visible.map((row) => row.actor_id).filter((id): id is string => Boolean(id))),
  ]
  const roles = new Map<string, string>()
  if (actorIds.length > 0) {
    const { data: people } = await supabase.from('profiles').select('id, role').in('id', actorIds)
    for (const person of people ?? []) roles.set(person.id, person.role)
  }

  return visible.map((row) => {
    const details = (row.details as Record<string, unknown> | null) ?? null
    return {
      id: row.id,
      actorId: row.actor_id,
      actorName: row.actor_name,
      actorRole: resolveActorRole(row.actor_id ? roles.get(row.actor_id) : null, details),
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      summary: row.summary,
      details,
      createdAt: row.created_at ?? new Date().toISOString(),
    }
  })
}
