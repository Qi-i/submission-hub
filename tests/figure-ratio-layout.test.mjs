import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {solveTiling} from '../src/lib/ratioTiling.mjs';
const source=readFileSync(new URL('../src/lib/figure-composer/layout.ts',import.meta.url),'utf8');
const kernelURL=new URL('../src/lib/ratioTiling.mjs',import.meta.url).href;
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace("'../ratioTiling.mjs'",JSON.stringify(kernelURL)).replace('"../ratioTiling.mjs"',JSON.stringify(kernelURL));
const {applyGridLayout}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const ratios=[.35,.66,2.4,1,.78,1.3,.53];
const label={visible:true,textOverride:null,style:'parena',fontSize:18};
const panels=ratios.map((ratio,i)=>({id:'panel-'+i,assetId:'asset-'+i,originalAspectRatio:ratio,width:100*ratio,height:100,x:i*100,y:0,lockAspectRatio:true,fit:'contain',label:{...label},border:{enabled:false},rowSpan:1,colSpan:1,gridRow:0,gridColumn:i}));
const project={id:'synthetic-project',panels,texts:[],canvas:{width:1200,height:900,margin:16,gap:0,panelWidth:300,layoutScale:100,layoutMode:'grid',layoutPreset:'auto',gridColumns:3,gridRows:3,autoWrap:true},exportSettings:{physicalWidth:178,physicalHeight:null}};
const before=structuredClone(project);
const packed=applyGridLayout(project,'ratio-slicing');
assert.deepEqual(project,before,'layout must not mutate undo history');
assert.equal(packed.canvas.layoutPreset,'ratio-slicing');
assert.equal(packed.panels.length,panels.length);
const area=(packed.canvas.width-32)*(packed.canvas.height-32);
assert.ok(Math.abs(packed.panels.reduce((sum,p)=>sum+p.width*p.height,0)/area-1)<1e-8);
for(let i=0;i<panels.length;i++){
  const p=packed.panels[i];
  assert.equal(p.id,panels[i].id);assert.equal(p.assetId,panels[i].assetId);
  assert.deepEqual(p.label,panels[i].label);
  assert.equal(p.fit,'contain');assert.ok(Math.abs(p.width/p.height-ratios[i])<1e-8);
  assert.ok(p.x>=16-1e-7&&p.y>=16-1e-7&&p.x+p.width<=packed.canvas.width-16+1e-7&&p.y+p.height<=packed.canvas.height-16+1e-7);
  for(let j=0;j<i;j++){
    const q=packed.panels[j];
    assert.ok(Math.min(p.x+p.width,q.x+q.width)-Math.max(p.x,q.x)<1e-7||Math.min(p.y+p.height,q.y+q.height)-Math.max(p.y,q.y)<1e-7);
  }
}
const again=applyGridLayout({...project,canvas:{...project.canvas,gap:12}},'ratio-slicing');
assert.equal(again.panels.length,panels.length);
assert.equal(typeof solveTiling,'function');
console.log('scientific figure ratio layout: preserved source identity, labels, history, geometry and gap behavior');

const previewSource=readFileSync(new URL('../src/lib/figure-composer/preview-raster.ts',import.meta.url),'utf8');
const previewJs=ts.transpileModule(previewSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {planPreviewRaster,PREVIEW_PIXEL_LIMIT,PREVIEW_EDGE_LIMIT}=await import('data:text/javascript;base64,'+Buffer.from(previewJs).toString('base64'));
const fitted=planPreviewRaster(4000,3000,.24,2);
assert.deepEqual(fitted,{width:1920,height:1440,scaleX:.48,scaleY:.48});
assert.equal(fitted.width*fitted.height,2764800);
assert.equal(planPreviewRaster(1000,600,1.25,2).width,2500,'zoom increases preview detail');
for(const dimensions of [[30000,20000],[20000,10],[10,20000],[1,1],[8000,8000]]){
  for(const zoom of [.02,.24,1,4]){
    const raster=planPreviewRaster(...dimensions,zoom,2);
    assert.ok(raster.width>=1&&raster.height>=1);
    assert.ok(raster.width<=PREVIEW_EDGE_LIMIT&&raster.height<=PREVIEW_EDGE_LIMIT);
    assert.ok(raster.width*raster.height<=PREVIEW_PIXEL_LIMIT);
  }
}
const canvasSource=readFileSync(new URL('../src/components/figure-composer/FigureCanvas.tsx',import.meta.url),'utf8');
assert.match(canvasSource,/if \(canvas\.width !== raster\.width\) canvas\.width = raster\.width/);
assert.match(canvasSource,/cancelAnimationFrame\(frame\)/);
assert.match(canvasSource,/assets\.get\(id\)\?\.objectUrl !== entry\.url/);
console.log('scientific figure preview raster: zoom-aware resolution, bounded memory, stable image identities');
