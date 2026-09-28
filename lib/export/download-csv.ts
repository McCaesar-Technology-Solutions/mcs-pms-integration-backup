const FORMULA_PREFIX = /^[=+\-@]/
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/

/** Escape one CSV cell. Quote when needed, and stop Excel treating text as a formula. */
export function escapeCsvCell(value: string): string {
  let cell = value ?? ''
  const trimmed = cell.trim()
  if (trimmed && !PLAIN_NUMBER.test(trimmed) && FORMULA_PREFIX.test(trimmed)) {
    cell = `'${cell}`
  }
  if (/[",\r\n]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`
  }
  return cell
}

/** UTF-8 BOM plus CRLF rows. Plain numbers, including negatives, stay numeric. */
export function rowsToCsv(rows: string[][]): string {
  const body = rows
    .map((row) => row.map((cell) => escapeCsvCell(cell == null ? '' : String(cell))).join(','))
    .join('\r\n')
  return `\uFEFF${body}`
}

function triggerDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadCsv(filename: string, rows: string[][]): void {
  triggerDownload(filename, new Blob([rowsToCsv(rows)], { type: 'text/csv;charset=utf-8' }))
}

/** Period files stay stable: `{hotel}-GRA-2026-09.csv`, or `GRA-2026-09.csv` with no hotel. */
export function csvPeriodFilename(hotelName: string, basename: string): string {
  const hotel = csvSlug(hotelName)
  return hotel ? `${hotel}-${basename}` : basename
}

/** Plain GHS amount for a spreadsheet sum. No currency sign or thousands separator. */
export function csvMoney(value: number | null | undefined): string {
  const amount = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return amount.toFixed(2)
}

/** `YYYY-MM-DD` from an ISO timestamp or a date-only string. */
export function csvDate(value: string | null | undefined): string {
  if (!value) return ''
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim())
  if (match) return match[1]
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return parsed.toISOString().slice(0, 10)
}

function csvSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** `{hotel-slug}-{what}-{YYYY-MM-DD}.csv`, or `{what}-{date}.csv` when the hotel name is missing. */
export function csvFilename(hotelName: string, what: string, date = new Date()): string {
  const day = date.toISOString().slice(0, 10)
  const label = csvSlug(what) || 'export'
  const hotel = csvSlug(hotelName)
  return hotel ? `${hotel}-${label}-${day}.csv` : `${label}-${day}.csv`
}

export function csvZipFilename(hotelName: string, what: string, date = new Date()): string {
  return csvFilename(hotelName, what, date).replace(/\.csv$/, '.zip')
}
