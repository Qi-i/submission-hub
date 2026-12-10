import type {AiTask} from './ai-task-policy.mjs'
export function intakeSchema(kind:unknown):{label:string;fields:Record<string,string>;enums:Record<string,Record<string,string>>;group:string}|null;
export function intakeTask(kind:string,vision:boolean):AiTask;
export function intakePrompt(kind:string):string;
export function parseIntakeRecords(kind:string,output:string):Record<string,string|null>[];
