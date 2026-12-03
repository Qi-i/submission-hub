const labels={
 'expense.create':'消费','income.create':'收入','transfer.create':'转账','credit.repay':'信用卡还款',
 'installment.link':'分期关联','refund.create':'退款','reimbursement.link':'报销关联',
 'prepaid.event':'储值卡 / 次卡','investment.trade':'投资交易','account.adjust':'余额校准',
 'booking.record':'预订 / 预授权','benefit.redeem':'权益核销','transaction.update':'修改交易'
}
export function ledgerDraftType(type){
 return typeof type==='string'&&Object.hasOwn(labels,type)?labels[type]:'待核对类型'
}
const fallbackCurrencies=['CNY','USD','JPY','EUR','HKD','GBP','KRW','TWD','AUD','CAD','SGD','KWD','BHD','THB','CHF']
const currencies=new Set(typeof Intl.supportedValuesOf==='function'?Intl.supportedValuesOf('currency'):fallbackCurrencies)
export function ledgerDraftAmount(amount,currency){
 if(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<0)return '待核对金额'
 if(typeof currency!=='string'||!currencies.has(currency))return String(amount)+' 最小货币单位 · 币种待核对'
 try{
  const formatter=new Intl.NumberFormat('zh-CN',{style:'currency',currency,currencyDisplay:'code'})
  const digits=formatter.resolvedOptions().maximumFractionDigits
  return formatter.format(amount/10**digits)
 }catch{return String(amount)+' 最小货币单位 · '+currency}
}
export function ledgerDraftDetails(operation){
 const record=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{}
 const str=v=>typeof v==='string'?v.trim():''
 const account=record(operation.account),category=record(operation.category),source=record(operation.source)
 const parts=[]
 const acc=[str(account.institution),str(account.last4)].filter(Boolean).join(' ')
 if(acc)parts.push(acc)
 const cat=[str(category.main),str(category.sub)].filter(Boolean).join(' / ')
 if(cat)parts.push(cat)
 if(str(source.platform))parts.push(str(source.platform))
 if(str(operation.occurredAt))parts.push(str(operation.occurredAt))
 if(Array.isArray(operation.items)&&operation.items.length)parts.push(operation.items.length+' 项商品')
 if(Array.isArray(operation.paymentLegs)&&operation.paymentLegs.length)parts.push(operation.paymentLegs.length+' 路支付')
 return parts
}
