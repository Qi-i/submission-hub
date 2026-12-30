import {parse} from 'parse5'
import {makeMailReader} from '../../supabase/functions/_shared/mail-readable.mjs'
export const {read:readableMailText,view:readableMailView}=makeMailReader(parse)
