// Presentation only: never mutate a submitted draft or infer an unknown currency.
const labels:Readonly<Record<string,string>>=Object.freeze({
  'expense.create':'支出','income.create':'收入','transfer.create':'转账','credit.repay':'信用卡还款',
  'installment.link':'分期','refund.create':'退款','reimbursement.link':'报销','prepaid.event':'储值',
  'investment.trade':'投资交易','account.adjust':'账户调整','booking.record':'预订','benefit.redeem':'权益核销',
  'transaction.update':'更新账单'
})
export function draftKind(type:unknown):string {
  return typeof type==='string' && Object.prototype.hasOwnProperty.call(labels,type) ? labels[type] : '待核对类型'
}
export function draftMoney(minor:unknown,currency:unknown):string {
  if(typeof minor!=='number'||!Number.isSafeInteger(minor)||minor<0)return '待核对金额'
  if(currency==='CNY')return '¥'+Math.floor(minor/100)+'.'+String(minor%100).padStart(2,'0')
  return (typeof currency==='string'&&/^[A-Z]{3}$/.test(currency)?currency:'币种待核')+' · '+minor+'（最小货币单位）'
}
