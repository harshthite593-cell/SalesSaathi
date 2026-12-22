import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { coachModel, getChatClient, parseModelJson } from '@/lib/ai';

export const runtime = 'nodejs';
export const maxDuration = 30;
const coachRequestSchema=z.object({
  customer:z.string().max(4000).default(''),
  cards:z.string().max(6000).default(''),
  transcript:z.string().trim().min(6).max(16000)
});
const coachResponseSchema=z.object({say:z.string().min(1),tips:z.array(z.string()).default([]),caution:z.string().nullish()});

export async function POST(request: Request) {
  try {
    const contentLength=Number(request.headers.get('content-length')||0);
    if(contentLength>64*1024)return NextResponse.json({error:'Unexpectedly large coaching request.'},{status:413});
    const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if(!supabaseUrl||!anonKey)return NextResponse.json({error:'Configure Supabase authentication before enabling live coaching.'},{status:503});
    const bearer=request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if(!bearer)return NextResponse.json({error:'Sign in to use the live co-pilot.'},{status:401});
    const authClient=createClient(supabaseUrl,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:authData,error:authError}=await authClient.auth.getUser(bearer);
    if(authError||!authData.user)return NextResponse.json({error:'Your session has expired. Sign in again.'},{status:401});
    if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:'AI coaching is not configured on the server.'},{status:503});

    let requestBody:unknown;
    try{requestBody=await request.json();}catch{return NextResponse.json({error:'Send a valid coaching request.'},{status:400});}
    const validated=coachRequestSchema.safeParse(requestBody);
    if(!validated.success)return NextResponse.json({error:'The coaching request is incomplete or invalid.'},{status:400});
    const {customer,cards,transcript}=validated.data;

    // Reasoning models on OpenAI-compatible providers spend a few hundred tokens thinking before the JSON answer.
    const completion=await getChatClient().chat.completions.create({model:coachModel(),temperature:0.4,max_tokens:1200,response_format:{type:'json_object'},messages:[
      {role:'system',content:'You are listening live to a sales call and coaching the salesperson in real time. Return only JSON matching this shape: {"say":"one natural line the salesperson can say right now","tips":["up to three very short talking points"],"caution":"one short warning if the customer raised an objection, price concern, or competitor, else empty string"}. Match the conversation\'s language style (Hindi, English, or Hinglish). Be specific to what was just said; never generic or repetitive. Keep "say" under 30 words.'},
      {role:'user',content:`Customer memory:\n${customer||'No prior memory.'}\n\nPlaybook lines you can borrow from:\n${cards||'None.'}\n\nLive transcript so far:\n${transcript}\n\nWhat should the salesperson say next?`}
    ]});
    const raw=completion.choices[0]?.message?.content;
    if(!raw)return NextResponse.json({error:'The AI coach did not respond.'},{status:502});
    const parsed=coachResponseSchema.safeParse(parseModelJson(raw));
    if(!parsed.success)return NextResponse.json({error:'The coaching response could not be validated.'},{status:502});
    const coaching={say:parsed.data.say.trim().slice(0,400),tips:parsed.data.tips.map(tip=>tip.trim()).filter(Boolean).slice(0,3).map(tip=>tip.slice(0,240)),caution:(parsed.data.caution??'').trim().slice(0,300)};
    if(!coaching.say)return NextResponse.json({error:'The AI coach did not respond.'},{status:502});
    return NextResponse.json({coaching});
  }catch(error){
    console.error('Live coaching failed',error);
    const message=error instanceof Error?error.message:'Coaching failed';
    return NextResponse.json({error:`Live coaching failed: ${message.slice(0,140)}`},{status:502});
  }
}
