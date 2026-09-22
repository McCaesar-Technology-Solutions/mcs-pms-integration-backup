/** A room in these states cannot be sold until staff release it. */
export function roomStatusBlocksAssignment(status: string | null | undefined): boolean {
  return status === 'cleaning' || status === 'needs_inspection' || status === 'maintenance'
}

export function roomSellBlockLabel(status: string | null | undefined): string | null {
  if (status === 'cleaning') return 'cleaning'
  if (status === 'needs_inspection') return 'needs inspection'
  if (status === 'maintenance') return 'maintenance'
  return null
}
