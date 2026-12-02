export type PersonObligation = {
 id:string; owner_id?:string; type:string; amount:number; total_amount?:number;
 description:string|null; reason?:string|null; status:string; is_emi?:boolean; created_at:string;
 creditor_profile_id:string|null; debtor_profile_id:string|null; contact_id?:string|null; shadow_contact_id?:string|null
}
export const activeDebt = (row:PersonObligation) => ['ACCEPTED','ACTIVE','PENDING'].includes(row.status) && Number(row.amount)>0
export function owedToViewer(row:PersonObligation, viewerId:string) {
 return row.shadow_contact_id || row.contact_id ? row.type==='lent' : row.creditor_profile_id===viewerId
}
export function canSettleDebt(row:PersonObligation,viewerId:string) {
 if (!activeDebt(row) || !['PENDING','ACCEPTED'].includes(row.status)) return false
 return row.shadow_contact_id || row.contact_id ? row.owner_id===viewerId : row.debtor_profile_id===viewerId && Boolean(row.creditor_profile_id && row.creditor_profile_id!==viewerId)
}
export function debtTotals(rows:PersonObligation[],viewerId:string) {
 return rows.filter(activeDebt).reduce((sum,row)=>{const amount=Math.round(Number(row.amount)*100);if(owedToViewer(row,viewerId))sum.lent+=amount;else sum.borrowed+=amount;return sum},{lent:0,borrowed:0})
}
