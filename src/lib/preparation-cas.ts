import { nextPaperUpdatedAt } from './paper-field-merge'

type Table = 'journal_profiles' | 'research_topics' | 'manuscript_drafts'
type Row = Record<string, unknown>
type Client = { from: (table: Table) => any }

function requireVersion(expected: string | null | undefined): string {
  if (!expected || !Number.isFinite(Date.parse(expected))) {
    throw new Error('缺少原始记录版本，请重新打开记录后操作。')
  }
  return expected
}

function confirmed(result: { data: Row[] | null; error: unknown }, owner: string, id: string): Row {
  if (result.error) throw result.error
  if (!result.data?.length) {
    throw new Error('记录已被其他设备修改或删除，请重新读取；本次未覆盖云端数据。')
  }
  if (result.data.length !== 1 || result.data[0].id !== id || result.data[0].user_id !== owner) {
    throw new Error('服务端返回的记录身份不一致，尚未确认本次操作。请重新读取。')
  }
  return result.data[0]
}

/** Only mutate the exact row the editor observed. Never turn a failed update into an insert. */
export async function updatePreparationRecord(client: Client, table: Table, owner: string,
  id: string, expected: string | null | undefined, fields: Row): Promise<Row> {
  const version = requireVersion(expected)
  const { id: _id, user_id: _owner, created_at: _created, updated_at: _updated, ...payload } = fields
  const result = await client.from(table).update({ ...payload, updated_at: nextPaperUpdatedAt(version) })
    .eq('id', id).eq('user_id', owner).eq('updated_at', version).select('*')
  const row = confirmed(result, owner, id)
  if (typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at)) || Date.parse(row.updated_at) <= Date.parse(version)) {
    throw new Error('服务端未确认新版本，请重新读取记录。')
  }
  return row
}

export async function deletePreparationRecord(client: Client, table: Table, owner: string,
  id: string, expected: string | null | undefined): Promise<void> {
  const version = requireVersion(expected)
  const result = await client.from(table).delete().eq('id', id).eq('user_id', owner)
    .eq('updated_at', version).select('id,user_id')
  confirmed(result, owner, id)
}

/** Match the native journal deletion policy: linked drafts must be reviewed first. */
export async function assertJournalUnreferenced(client: Client, owner: string, id: string): Promise<void> {
  const [primary, targets] = await Promise.all([
    client.from('manuscript_drafts').select('id').eq('user_id', owner).eq('primary_journal_id', id).limit(1),
    client.from('manuscript_drafts').select('id').eq('user_id', owner).contains('target_journal_ids', [id]).limit(1),
  ])
  if (primary.error || targets.error) throw primary.error || targets.error
  if (primary.data?.length || targets.data?.length) {
    throw new Error('该期刊仍关联草稿，请先解除相关目标期刊或首选期刊关联，再删除。')
  }
}
