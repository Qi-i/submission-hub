// Software-only, isolated offline rendering of React fixture trees.
// Never navigates a live service or the user's browser. Network requests blocked.
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const root=process.argv[2],executablePath=process.argv[3]||'/usr/bin/chromium'
if(!root)throw Error('fixture directory required')
const browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND']})
const results=[]
try{
 for(const file of fs.readdirSync(root).filter(x=>x.endsWith('.html')).sort()){
  const base=file.slice(0,-5),view=JSON.parse(fs.readFileSync(path.join(root,base+'.viewport.json'),'utf8'))
  const context=await browser.newContext({viewport:view,deviceScaleFactor:1,hasTouch:view.width<660,colorScheme:base.includes('dark')?'dark':'light',reducedMotion:'reduce',offline:true})
  await context.route('**/*',route=>route.request().url().startsWith('file:')||route.request().url().startsWith('data:')?route.continue():route.abort())
  const page=await context.newPage();await page.goto(pathToFileURL(path.resolve(root,file)).href)
  await page.evaluate(()=>document.fonts.ready)
  const metrics=await page.evaluate(()=>{
   const box=e=>{const r=e.getBoundingClientRect();return {x:Math.round(r.x*10)/10,y:Math.round(r.y*10)/10,width:Math.round(r.width*10)/10,height:Math.round(r.height*10)/10,right:r.right,bottom:r.bottom}}
   const rows=[...document.querySelectorAll('.ma-task-row')].map(box)
   const overflow=[...document.querySelectorAll('.ma-task-row,.ma-task-current,.ma-task-actions,.ma-task-identity,.ma-option-row,.ma-failed,.ma-picker,.ma-library-row')].filter(e=>e.scrollWidth>e.clientWidth+2||e.getBoundingClientRect().right>innerWidth+1).map(e=>({class:e.className,width:e.clientWidth,scroll:e.scrollWidth}))
   return {width:innerWidth,height:innerHeight,bodyScrollWidth:document.documentElement.scrollWidth,rows,overflow,fonts:document.fonts.check('12px "Noto Sans CJK SC"')}
  })
  assert.equal(metrics.rows.length,4)
  await page.screenshot({path:path.join(root,base+'-chromium.png'),animations:'disabled'})
  results.push({file:base+'-chromium.png',...metrics})
  await context.close()
 }
}finally{await browser.close()}
fs.writeFileSync(path.join(root,'chromium-layout.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results))
