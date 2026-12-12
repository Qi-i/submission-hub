import type {AiTask} from './ai-task-policy.mjs'
export function intakeSchema(kind:unknown):{label:string;fields:Record<string,string>;enums:Record<string,Record<string,string>>;group:string}|null;
export function intakeTask(kind:string,vision:boolean):AiTask;
export function intakePrompt(kind:string):string;
export function parseIntakeRecords(kind:string,output:string):Record<string,string|null>[];

export type IntakeInstructionDomain='ledger'|'memory'|'submission';
export const INTAKE_INSTRUCTION_DOMAINS:IntakeInstructionDomain[];
export const INTAKE_INSTRUCTION_MAX:number;
export function intakeInstruction(pref:unknown,domain:unknown):string;
export function withIntakeInstructions(system:string,pref:unknown,domain:unknown):string;
