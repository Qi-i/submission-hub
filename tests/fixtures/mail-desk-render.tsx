import React from 'react'
import {createRoot} from 'react-dom/client'
import '../../src/app-styles'
import AcademicMailCenter from '../../src/components/AcademicMailCenter'
const state=window as unknown as {mockCalls:string[]; capabilityChecks:number}
state.mockCalls=[]
state.capabilityChecks=0
window.fetch=async(input,options)=>{
 const path=String(input)
 if(path.endsWith('/mail-translate')&&JSON.parse(String(options?.body||'{}')).action==='capabilities'){
  state.capabilityChecks++
  return Response.json({body_format:'mail-visible-v2',sensitive_mail_gate:true,dedicated_models:true,personal_translate_only:true,plain_recovery:true,translate_only:true})
 }
 state.mockCalls.push(path)
 if(path.endsWith('/mail-translate'))return new Response(JSON.stringify({complete:true,translation:'This is a synthetic translated paragraph.',model:'Fixture model',cached:false}),{status:200})
 throw Error('Unrecognized fixture request')
}
const root=createRoot(document.getElementById('fixture')!)
const renderOwner=(owner:string)=>root.render(<div className="app-layout app-layout-mail"><header className="app-header app-header-refined">投稿工作台</header><AcademicMailCenter userId={owner}/></div>)

renderOwner('synthetic-owner');(window as unknown as {renderOwner:(owner:string)=>void}).renderOwner=renderOwner
