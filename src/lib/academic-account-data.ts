import { supabase } from './supabase'

type AcademicTable = 'papers' | 'journal_profiles' | 'research_topics' | 'manuscript_drafts'

// Explicit account ownership and stable pagination for the complete archive.
export async function readAcademicRows<T>(table: AcademicTable, userId: string): Promise<T[]> {
  if (!userId) throw new Error('请先登录。')
  const pageSize = 250
  const rows: T[] = []
  const ids = new Set<string>()
  let knownTotal: number | undefined
  for (let offset = 0; ;) {
    // The server can cap a page below pageSize. Use its total when
    // provided, otherwise request the next range until an empty page.
    const { data, error, count } = await (supabase.from(table) as any)
      .select('*', { count: 'exact' }).eq('user_id', userId).order('id').range(offset, offset + pageSize - 1)
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('云端档案返回不完整，请重新读取。')
    if (typeof count === 'number') {
      if (knownTotal !== undefined && count !== knownTotal) throw new Error('云端档案在读取时发生变化，请重新读取。')
      knownTotal = count
    }
    if (!data.length) {
      if (knownTotal !== undefined && offset !== knownTotal) throw new Error('云端档案读取不完整，请重新读取。')
      return rows
    }
    for (const row of data) {
      if (!row?.id || ids.has(row.id)) throw new Error('云端档案在读取时发生变化，请重新读取。')
      ids.add(row.id)
    }
    rows.push(...data)
    offset += data.length
    if (knownTotal !== undefined && offset > knownTotal) throw new Error('云端档案在读取时发生变化，请重新读取。')
    if (offset === knownTotal) return rows
  }
}

export async function readRecentAcademicRows<T extends { updated_at?: string | null }>(table: AcademicTable, userId: string): Promise<T[]> {
  return (await readAcademicRows<T>(table, userId)).sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
}
