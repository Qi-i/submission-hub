function readDatePrefix(line: string) {
  const match = line.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=\D|$)\s*(.*)$/)
  if (!match) return null
  const [year, month, day] = match.slice(1, 4).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null
  return { date: date.toISOString().slice(0, 10), title: match[4].split(/\s+-\s+/)[0].trim() }
}

function parseTimeline(value: string) {
  return value.split('\n').map(line => line.trim()).filter(Boolean)
    .map((line, index) => ({ line, index, event: readDatePrefix(line) }))
    .sort((a,b) => (a.event?.date || '9999-99-99').localeCompare(b.event?.date || '9999-99-99') || a.index - b.index)
}

export function normalizeTimelineText(value: string) {
  return parseTimeline(value).map(row => row.line).join('\n')
}

export function latestTimelineState(value: string, fallbackStatus: string, fallbackDate: string) {
  const row = parseTimeline(value).filter(item => item.event).pop()
  // Free-form notes and undated events belong to the timeline, not to the dated
  // system status. A user-entered fallback is retained when there are no dates.
  return { status: row?.event?.title || fallbackStatus || null, date: row?.event?.date || fallbackDate || null }
}
