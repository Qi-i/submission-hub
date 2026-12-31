// One shared server runtime for reader and structured translation; differing
// raster codecs would create different normalized-document fingerprints.
import {parse} from 'npm:parse5@7.3.0'
import jpeg from 'npm:jpeg-js@0.4.4'
import {documentFromMime} from './mail-document.mjs'
export const buildMailDocument=(parsed:unknown,fallback:string)=>documentFromMime(parse,parsed,fallback,jpeg.decode)
