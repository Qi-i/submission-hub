// Both consumers expose only these fixed messages, never provider response bodies.
export const LEASE_MS = 360000;
export function mailProblem(raw) {
  const s = String(raw instanceof Error ? raw.message : raw || '');
  const entries = [
    ['auth','服务商拒绝认证；请核对协议授权',/invalid_grant|AUTHENTICATIONFAILED|invalid credentials|authentication failed|login failed|IMAP command failed: LOGIN|认证失败|拒绝认证|拒绝登录|授权已过期/i],
    ['config','连接配置或授权尚未就绪',/not configured|unsafe|blocked|缺少|尚未就绪|尚未配置/i],
    ['tls','TLS 证书或加密连接校验失败',/certificate|unknown ca|hostname mismatch|证书/i],
    ['dns','邮件服务器域名解析失败',/ENOTFOUND|dns|lookup address|name or service not known|域名解析/i],
    ['dial_timeout','连接邮件服务器超时',/(?:TLS connection|TCP connection|连接邮件服务器).*?(?:timeout|timed out|deadline|超时)/i],
    ['hello_timeout','等待服务器问候超时',/(?:greeting|服务器问候).*?(?:timeout|timed out|deadline|超时)/i],
    ['login_timeout','等待登录响应超时',/(?:LOGIN|登录响应).*?(?:timeout|timed out|deadline|超时)/i],
    ['timeout','邮件服务器响应超时',/ETIMEDOUT|timed?\s*out|timeout|deadline|超时/i],
    ['disconnect','邮件服务器连接中断',/ECONNRESET|ECONNREFUSED|connection (?:refused|reset|closed)|broken pipe|IMAP disconnected|unexpected eof|connection aborted|connection.*forcibly closed|connection .*reset|服务器连接中断|断开连接/i],
    ['unknown','未完成检查；请查看邮箱连接设置',/.*/],
  ];
  const [code, message] = entries.find(entry => entry[2].test(s));
  return {code, message};
}
export function recoveryFor(error, previousFailures, now) {
  const {code,message}=mailProblem(error), failures=Math.min(8,Math.max(0,Number(previousFailures)||0)+1);
  const delay = ({1:10,2:30,3:60})[failures];
  const transient = ['dial_timeout','hello_timeout','login_timeout','timeout','disconnect'].includes(code);
  const next = transient && delay ? new Date(now+delay*60000).toISOString() : null;
  return {code,message,cloud_state:next?'ready':'error',consecutive_failures:failures,next_attempt_at:next};
}
export function activeMailLease(account, now=Date.now()) {
  const next = Date.parse(account.next_attempt_at || ''), start = Date.parse(account.last_checked_at || '');
  return next>now && next-start===LEASE_MS;
}
