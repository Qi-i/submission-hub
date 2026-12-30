import {parse} from 'npm:parse5@7.3.0'
import {makeMailReader} from './mail-readable.mjs'
export const mailReader=makeMailReader(parse)
