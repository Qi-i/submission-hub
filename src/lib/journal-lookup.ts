export interface JournalLookupResult {
  name?: string
  nameZh?: string
  alternateName?: string
  officialAbbreviation?: string
  publisher?: string
  issn?: string
  eissn?: string
  websiteUrl?: string
  sourceUrl: string
  sourceLabel: string
  note: string
}

type CrossrefResponse = {
  status?: string
  message?: Record<string, any>
}

const DOI_PATTERN = /10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i
const ISSN_PATTERN = /\b\d{4}-?\d{3}[\dXx]\b/

function normalizeIssn(value: string) {
  const compact = value.replace(/[^\dXx]/g, '').toUpperCase()
  return compact.length === 8 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : value.trim()
}

function extractDoi(value: string) {
  let decoded = value.trim()
  try { decoded = decodeURIComponent(decoded) } catch { /* malformed URL escape */ }
  const match = decoded.match(DOI_PATTERN)
  return match?.[0]?.replace(/[.,;]+$/, '') || null
}

function extractIssn(value: string) {
  const match = value.trim().match(ISSN_PATTERN)
  return match ? normalizeIssn(match[0]) : null
}

async function crossref(path: string) {
  const url = `https://api.crossref.org/${path}${path.includes('?') ? '&' : '?'}mailto=submission-hub@example.invalid`
  const response = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`Crossref 返回 ${response.status}`)
  const payload = await response.json() as CrossrefResponse
  if (!payload.message) throw new Error('Crossref 未返回可用元数据')
  return payload.message
}

const chineseName = (value: unknown): value is string => typeof value === 'string' && /\p{Script=Han}/u.test(value)
const firstText = (value: unknown): string | undefined => typeof value === 'string' ? value.trim() || undefined : Array.isArray(value) ? value.find(v => typeof v === 'string' && v.trim())?.trim() : undefined

// Verified official journal identities, keyed by ISSN, not DOI prefix or a
// translated title. Extend with publisher/authoritative catalogue evidence.
const officialIdentities: Record<string, {name: string; alternateName: string; websiteUrl: string}> = {
  '1006-6616': {name:'地质力学学报', alternateName:'Journal of Geomechanics', websiteUrl:'https://journal.geomech.ac.cn/'},
  '1000-2383': {name:'地球科学', alternateName:'Earth Science', websiteUrl:'http://www.earth-science.net/'},
  '1671-2552': {name:'地质通报', alternateName:'Geological Bulletin of China', websiteUrl:'http://dzhtb.cgs.cn/'},
  '1004-9665': {name:'工程地质学报', alternateName:'Journal of Engineering Geology', websiteUrl:'http://www.gcdz.org/'},
}

function applyOfficialIdentity(result: JournalLookupResult): JournalLookupResult {
  const identity = [result.issn,result.eissn].filter((v): v is string => !!v).map(normalizeIssn).map(id=>officialIdentities[id]).find(Boolean)
  if (!identity) return result
  return {...result,...identity,nameZh:identity.name,note:'已按 ISSN 核对官方期刊原名及另一语言名称。'}
}

async function publicJson(url: string, accept = 'application/json') {
  const response = await fetch(url, {headers:{Accept:accept},signal:AbortSignal.timeout(10000)})
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return await response.json()
}

function validIssn(value: string) {
  const id = normalizeIssn(value).replace('-', '')
  return /^\d{7}[\dX]$/.test(id) && [...id].reduce((sum,ch,i)=>sum+(ch==='X'?10:Number(ch))*(8-i),0)%11===0
}

async function lookupAlternativeDoi(doi: string): Promise<JournalLookupResult> {
  const sourceUrl = `https://doi.org/${doi}`
  try {
    const data=await publicJson(sourceUrl,'application/vnd.citationstyles.csl+json')
    const name=firstText(data['container-title'])
    if (data.type==='article-journal' && name && String(data.DOI||'').toLowerCase()===doi.toLowerCase()) {
      return {name, nameZh:chineseName(name)?name:undefined, publisher:firstText(data.publisher),...splitIssns(data.ISSN),sourceUrl,sourceLabel:'DOI 注册机构元数据',note:'已识别期刊名称与出版信息。'}
    }
  } catch { /* not every registration agency exposes CSL metadata */ }
  try {
    const work=await publicJson(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}`)
    const source=work.primary_location?.source
    if (String(work.doi||'').replace(/^https?:\/\/doi\.org\//i,'').toLowerCase()===doi.toLowerCase() && source?.type==='journal' && firstText(source.display_name)) {
      const name=firstText(source.display_name)!
      const zh=[name,...(Array.isArray(source.alternate_titles)?source.alternate_titles:[])].find(chineseName)
      const preferChinese=chineseName(name)||(/^zh(?:-|$)/i.test(String(work.language||''))&&Boolean(zh))
      return {name:preferChinese?zh||name:name,nameZh:zh,alternateName:preferChinese&&!chineseName(name)?name:zh!==name?zh:undefined,...splitIssns(source.issn),sourceUrl,sourceLabel:'OpenAlex DOI',note:'已匹配 DOI 所属期刊，请核对原名和 ISSN。'}
    }
  } catch { /* OpenAlex coverage and access vary */ }
  const embedded=doi.match(/(?:^|[./])issn[.-]?(\d{4}-?\d{3}[\dXx])(?:[./]|$)/i)?.[1]
  if (embedded && validIssn(embedded)) {
    try { return {...await lookupByIssn(embedded),sourceUrl,sourceLabel:'DOI 内 ISSN 匹配'} } catch { return {issn:normalizeIssn(embedded),sourceUrl,sourceLabel:'DOI 内 ISSN',note:'已提取 DOI 中的有效 ISSN；未取得期刊元数据，请填写官方刊名。'} }
  }
  return {sourceUrl,sourceLabel:'DOI',note:'未取得期刊元数据。可打开 DOI 查看期刊原名，或输入 ISSN；不会自动猜测期刊。'}
}

function splitIssns(values: unknown): { issn?: string; eissn?: string } {
  const rows = Array.isArray(values) ? values.filter(item => typeof item === 'string').map(normalizeIssn) : []
  return { issn: rows[0], eissn: rows[1] }
}

async function lookupByIssn(issn: string): Promise<JournalLookupResult> {
  const normalized = normalizeIssn(issn)
  const message = await crossref(`journals/${encodeURIComponent(normalized)}`)
  const ids = splitIssns(message.ISSN)
  return {
    name: typeof message.title === 'string' ? message.title : undefined,
    publisher: typeof message.publisher === 'string' ? message.publisher : undefined,
    issn: ids.issn || normalized,
    eissn: ids.eissn,
    sourceUrl: `https://api.crossref.org/journals/${encodeURIComponent(normalized)}`,
    sourceLabel: 'Crossref ISSN',
    note: '已自动识别期刊名称、出版社和 ISSN。分区、费用、开放获取和审稿周期仍需人工核对。',
  }
}

async function lookupByDoi(doi: string): Promise<JournalLookupResult> {
  const message = await crossref(`works/${encodeURIComponent(doi)}`)
  const containers = Array.isArray(message['container-title']) ? message['container-title'] : []
  const container = containers[0]
  const shortContainer = Array.isArray(message['short-container-title']) ? message['short-container-title'][0] : undefined
  const ids = splitIssns(message.ISSN)

  let journal: JournalLookupResult | null = null
  if (ids.issn) {
    try { journal = await lookupByIssn(ids.issn) } catch { journal = null }
  }

  const names = [...containers,journal?.name].filter((v): v is string=>typeof v==='string'&&!!v.trim())
  const nameZh = names.find(chineseName)
  const primary = journal?.name || (typeof container === 'string' ? container : undefined)
  const preferChinese=chineseName(primary)||(/^zh(?:-|$)/i.test(String(message.language||''))&&Boolean(nameZh))
  return {
    name: preferChinese ? nameZh || primary : primary,
    nameZh,
    alternateName: preferChinese ? names.find(v=>!chineseName(v)) : nameZh!==primary?nameZh:undefined,
    officialAbbreviation: typeof shortContainer === 'string' && shortContainer.trim() ? shortContainer.trim() : undefined,
    publisher: journal?.publisher || (typeof message.publisher === 'string' ? message.publisher : undefined),
    issn: journal?.issn || ids.issn,
    eissn: journal?.eissn || ids.eissn,
    sourceUrl: `https://doi.org/${doi}`,
    sourceLabel: 'Crossref DOI',
    note: '已从 DOI 识别所属期刊及基础出版信息。',
  }
}

async function enrichIdentity(result: JournalLookupResult, embedded?: string): Promise<JournalLookupResult> {
  const found=applyOfficialIdentity({...result,issn:result.issn||(embedded&&validIssn(embedded)?normalizeIssn(embedded):undefined)})
  if(found.alternateName||!found.issn||chineseName(found.name))return found
  // A second source may supply aliases omitted by the DOI registration agency.
  // An alias alone is not proof that an English journal publishes in Chinese.
  try {
    const source=await publicJson(`https://api.openalex.org/sources/issn:${encodeURIComponent(found.issn)}`)
    if(source.type==='journal'&&Array.isArray(source.issn)&&source.issn.some((v:unknown)=>typeof v==='string'&&normalizeIssn(v)===found.issn)) {
      const alias=[source.display_name,...(Array.isArray(source.alternate_titles)?source.alternate_titles:[])].find(chineseName)
      if(alias)return {...found,nameZh:alias,alternateName:alias,note:'已取得中英文刊名；原名请按期刊官网核对。'}
    }
  } catch { /* keep verified metadata when aliases are unavailable */ }
  return found
}

export function journalLookupHint(value: string) {
  if (extractDoi(value)) return '识别为 DOI'
  if (extractIssn(value)) return '识别为 ISSN'
  if (/^https?:\/\//i.test(value.trim())) return '普通网页无法可靠抓取；将作为期刊官网保存'
  return '请输入 DOI、doi.org 链接、ISSN 或期刊官网'
}

export async function lookupJournalMetadata(value: string): Promise<JournalLookupResult> {
  const input = value.trim()
  if (!input) throw new Error('请输入 DOI、ISSN 或期刊官网')

  const doi = extractDoi(input)
  if (doi) {
    const embedded=doi.match(/(?:^|[./])issn[.-]?(\d{4}-?\d{3}[\dXx])(?:[./]|$)/i)?.[1]
    try { const found=await lookupByDoi(doi); if(found.name)return enrichIdentity(found,embedded) } catch { /* try other DOI metadata sources */ }
    return enrichIdentity(await lookupAlternativeDoi(doi),embedded)
  }

  const issn = extractIssn(input)
  if (issn) {
    if (!validIssn(issn)) throw new Error('ISSN 校验失败，请检查号码。')
    const verified=officialIdentities[issn]
    if(verified)return applyOfficialIdentity({issn,sourceUrl:verified.websiteUrl,sourceLabel:'期刊官网',note:''})
    return enrichIdentity(await lookupByIssn(issn))
  }

  if (/^https?:\/\//i.test(input)) {
    return {
      websiteUrl: input,
      sourceUrl: input,
      sourceLabel: '期刊官网',
      note: '已保存期刊官网。受浏览器跨域限制，普通网页不能可靠自动抓取；建议再粘贴该期刊 DOI 或 ISSN 识别基础信息。',
    }
  }

  throw new Error('未识别到有效 DOI、ISSN 或网址')
}
