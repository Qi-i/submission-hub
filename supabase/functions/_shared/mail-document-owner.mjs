// Authoritative owner is the authenticated session, never request JSON.
// Both message and account ownership must be established by caller DB reads.
export function ownerArchivePath(uid,mail){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
 if(!uuid.test(uid)||!mail||mail.user_id!==uid||!uuid.test(mail.account_id)||typeof mail.cloud_archive_path!=='string')return null
 const prefix=uid+'/'+mail.account_id+'/'
 return mail.cloud_archive_path.startsWith(prefix)&&/^[a-f0-9]{64}\.eml$/i.test(mail.cloud_archive_path.slice(prefix.length))?mail.cloud_archive_path:null
}
