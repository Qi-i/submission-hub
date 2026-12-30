export const LEASE_MS:number;
export function mailProblem(raw:unknown):{code:string;message:string};
export function recoveryFor(error:unknown,previousFailures:number,now:number):{code:string;message:string;cloud_state:string;consecutive_failures:number;next_attempt_at:string|null};
export function activeMailLease(account:{next_attempt_at?:string|null;last_checked_at?:string|null},now?:number):boolean;
