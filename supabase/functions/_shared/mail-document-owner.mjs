// Authoritative owner is the authenticated session, never request JSON.
// Both message and account ownership must be established by caller DB reads.
export function ownerArchivePath(uid,mail){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
 if(!uuid.test(uid)||!mail||mail.user_id!==uid||!uuid.test(mail.account_id)||typeof mail.cloud_archive_path!=='string')return null
 const prefix=uid+'/'+mail.account_id+'/'
 return mail.cloud_archive_path.startsWith(prefix)&&/^[a-f0-9]{64}\.eml$/i.test(mail.cloud_archive_path.slice(prefix.length))?mail.cloud_archive_path:null
}

// An immutable archive pathname is already tied to an authoritative owner and account.
// Verify the actual storage bytes before exposing MIME, matching the translation contract.
export async function matchesArchiveBytes(path,bytes){
 if(typeof path!=='string'||!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>12*1024*1024)return false
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
 return path.endsWith('/'+digest+'.eml')
}
