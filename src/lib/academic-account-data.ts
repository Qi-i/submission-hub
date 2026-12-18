import { supabase } from './supabase'

type AcademicTable = 'papers' | 'journal_profiles' | 'research_topics' | 'manuscript_drafts'

// Explicit account ownership and stable pagination for the complete archive.
export async function readAcademicRows<T>(table: AcademicTable, userId: string): Promise<T[]> {
  if (!userId) throw new Error('请先登录。')
  const pageSize = 250
  const rows: T[] = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await (supabase.from(table) as any)
      .select('*').eq('user_id', userId).order('id').range(offset, offset + pageSize - 1)
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('云端档案返回不完整，请重新读取。')
    rows.push(...data)
    if (data.length < pageSize) return rows
  }
}
