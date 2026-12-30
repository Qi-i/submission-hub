"""Render fixture HTML offline with WeasyPrint 67 / pdftoppm and crop CSS viewport.
The tall continuous sheet avoids a pagination-specific grid fragmentation defect.
This is a synthetic CSS print-engine raster, not an interactive browser screenshot.
"""
from pathlib import Path
from weasyprint import HTML
from PIL import Image
import json, logging, subprocess, sys
logging.getLogger('weasyprint').setLevel(logging.WARN)
root=Path(sys.argv[1])
output=[]
for p in sorted(root.glob('*.html')):
    view=json.loads(p.with_suffix('.viewport.json').read_text())
    doc=HTML(filename=str(p)).render()
    assert len(doc.pages)==1, (p.name,len(doc.pages))
    pdf=p.with_suffix('.pdf');doc.write_pdf(pdf)
    subprocess.run(['pdftoppm','-png','-f','1','-singlefile','-r','96',str(pdf),str(p.with_suffix(''))],check=True)
    png=p.with_suffix('.png')
    with Image.open(png) as im:
        im.crop((0,0,view['width'],view['height'])).save(png)
    rows=[]
    for b in doc.pages[0]._page_box.descendants():
        if getattr(b,'element',None) is not None and b.element.get('class')=='ma-task-row' and type(b).__name__ in {'GridBox','BlockBox'}:
            rows.append({'x':round(b.position_x,1),'y':round(b.position_y,1),'width':round(b.width,1),'height':round(b.border_height(),1)})
    assert len(rows)==4, (p.name,len(rows))
    output.append({'file':png.name,'pages':len(doc.pages),'width':view['width'],'height':view['height'],'task_rows':rows})
print(json.dumps(output,ensure_ascii=False))
(root/'layout-metrics.json').write_text(json.dumps(output,indent=2,ensure_ascii=False))
