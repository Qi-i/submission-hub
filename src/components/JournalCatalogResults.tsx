import {useEffect,useState} from 'react'
import type {JournalProfile} from '../lib/preparation'
import {catalogPage} from '../lib/journal-query.mjs'
import JournalCatalogCard from './JournalCatalogCard'

export default function JournalCatalogResults({rows,filterKey,onOpen,emptyText}:{rows:JournalProfile[];filterKey:string;onOpen:(journal:JournalProfile)=>void;emptyText:string}){
  // The selection is always keyed by the journal ID. Filtering returns to page
  // one synchronously; background refresh preserves the current page.
  const [selection,setSelection]=useState({key:filterKey,page:0})
  const result=catalogPage(rows,selection.key===filterKey?selection.page:0)
  useEffect(()=>{if(selection.key!==filterKey||selection.page!==result.page)setSelection({key:filterKey,page:result.page})},[filterKey,result.page,selection])
  return <>
    <div className="journal-center-grid paper-grid journal-catalog-grid">
      {result.items.map(journal=><JournalCatalogCard key={journal.id} journal={journal} onClick={()=>onOpen(journal)} standalone thirdPartyLinkLimit={(journal.third_party_links||[]).length}/>)}
      {!result.total&&<div className="journal-center-empty">{emptyText}</div>}
    </div>
    {result.total>0&&<nav className="journal-catalog-pagination" aria-label="期刊目录分页">
      <span role="status">{result.start}–{result.end} / {result.total} 种期刊</span>
      <button type="button" disabled={result.page===0} onClick={()=>setSelection({key:filterKey,page:result.page-1})}>上一页</button>
      <span>{result.page+1} / {result.pages}</span>
      <button type="button" disabled={result.page+1===result.pages} onClick={()=>setSelection({key:filterKey,page:result.page+1})}>下一页</button>
    </nav>}
  </>
}
