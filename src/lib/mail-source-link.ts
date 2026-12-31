type LinkAccount = { provider: string; address: string }
type LinkMessage = { extraction: Record<string, unknown> | null }
export type MailSourceLink = { href: string; label: '查看原邮件' | '打开原邮箱' }

export const webmailHome=(account:LinkAccount):string|null=>{
 const address=account.address.toLowerCase()
 if(account.provider==='qq')return 'https://mail.qq.com/'
 if(account.provider==='126')return 'https://mail.126.com/'
 if(account.provider==='gmail')return 'https://mail.google.com/mail/?authuser='+encodeURIComponent(account.address)
 if(account.provider==='outlook')return /@(?:[a-z0-9.-]*onmicrosoft\.com|[a-z0-9.-]*edu\.[a-z]+)$/i.test(address)
   ?'https://outlook.office.com/mail/':'https://outlook.live.com/mail/'
 if(address.endsWith('@email.cugb.edu.cn'))return 'https://www.email.cugb.edu.cn/coremail/index.jsp?nodetect=true'
 if(address.endsWith('@xju.edu.cn'))return 'https://mail.xju.edu.cn/coremail/index.jsp'
 if(address.endsWith('@mail.cugb.edu.cn'))return 'https://mail.cugb.edu.cn/'
 return null
}

// Use only the actual Outlook Graph WebLink saved by the collector. A provider
// home or unverified generic link must not be advertised as a specific message.
export function messageSourceUrl(account: LinkAccount, message: LinkMessage): MailSourceLink | null {
  if (account.provider === 'outlook' && typeof message.extraction?.graph_message_id === 'string' && message.extraction.graph_message_id.trim()) {
    const raw = message.extraction?.webmail_url
    if (typeof raw === 'string') {
      try {
        const u = new URL(raw)
        const trusted = u.protocol === 'https:' && !u.username && !u.password && !u.port
          && ['outlook.office.com', 'outlook.live.com', 'outlook.office365.com'].includes(u.hostname.toLowerCase())
        const itemQuery = [...u.searchParams.entries()].some(([key, value]) => key.toLowerCase() === 'itemid' && !!value.trim())
        const itemPath = /^\/mail\/(?:[^/]+\/)*id\/[^/]+\/?$/i.test(u.pathname)
        if (trusted && ((/^\/owa\/?$/i.test(u.pathname) && itemQuery) || itemPath))
          return { href: u.href, label: '查看原邮件' }
      } catch {}
    }
  }
  const href = webmailHome(account)
  return href ? { href, label: '打开原邮箱' } : null
}
