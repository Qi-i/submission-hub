import assert from 'node:assert/strict'
import {test} from 'node:test'
import {extractAiUsage} from '../supabase/functions/_shared/ai-protocol.mjs'
test('provider usage preserves actual counts, cache categories and missing data',()=>{
 assert.deepEqual(extractAiUsage('chat',{usage:{prompt_tokens:100,completion_tokens:50,total_tokens:150,prompt_tokens_details:{cached_tokens:20},completion_tokens_details:{reasoning_tokens:10}}}),{input:100,output:50,total:150,cached:20,cacheWrite:null,reasoning:10})
 assert.deepEqual(extractAiUsage('messages',{usage:{input_tokens:10,output_tokens:20,cache_read_input_tokens:80,cache_creation_input_tokens:30}}),{input:10,output:20,total:null,cached:80,cacheWrite:30,reasoning:null})
 assert.deepEqual(extractAiUsage('responses',{usage:{input_tokens:20,output_tokens:3,total_tokens:23}}),{input:20,output:3,total:23,cached:null,cacheWrite:null,reasoning:null})
 assert.deepEqual(extractAiUsage('gemini',{usageMetadata:{promptTokenCount:100,candidatesTokenCount:5,thoughtsTokenCount:10,totalTokenCount:115}}),{input:100,output:5,total:115,cached:null,cacheWrite:null,reasoning:10})
 assert.equal(extractAiUsage('chat',{}),null)
 assert.equal(extractAiUsage('chat',{usage:{prompt_tokens:-1,completion_tokens:'50'}}),null)
})
