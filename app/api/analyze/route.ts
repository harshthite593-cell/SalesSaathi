import OpenAI from 'openai';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { aiAnalysisSchema } from '@/lib/validation';

export const runtime = 'nodejs';
export const maxDuration = 60;
const maxFileBytes = 25 * 1024 * 1024;
const mimeByExtension: Record<string,string> = { mp3:'audio/mpeg', wav:'audio/wav', m4a:'audio/mp4' };
const allowedTypes = new Set(['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/mp4','audio/x-m4a','audio/m4a','application/octet-stream']);
const analysisRequestSchema=z.object({audio_path:z.string().min(1).max(512),duration_sec:z.number().int().min(0).max(86400),customerName:z.string().max(120).default('Customer'),customerContext:z.string().max(1000).default('')});

export async function POST(request: Request) {
  try {
    // Audio is uploaded directly to the private Supabase bucket. Keeping the
    // function payload tiny avoids Vercel's serverless request-body limit.
    const contentLength=Number(request.headers.get('content-length')||0);
    if(contentLength>16*1024)return NextResponse.json({error:'Unexpectedly large analysis request.'},{status:413});
    const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if(!supabaseUrl||!anonKey)return NextResponse.json({error:'Configure Supabase authentication before enabling AI call processing.'},{status:503});
    const bearer=request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if(!bearer)return NextResponse.json({error:'Sign in to analyze a call.'},{status:401});
    const authClient=createClient(supabaseUrl,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:authData,error:authError}=await authClient.auth.getUser(bearer);
    if(authError||!authData.user)return NextResponse.json({error:'Your session has expired. Sign in again.'},{status:401});
    if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:'AI processing is not configured. Add OPENAI_API_KEY to your server environment.'},{status:503});

    let requestBody:unknown;
    try{requestBody=await request.json();}catch{return NextResponse.json({error:'Send a valid JSON analysis request.'},{status:400});}
    const validatedRequest=analysisRequestSchema.safeParse(requestBody);
    if(!validatedRequest.success)return NextResponse.json({error:'The analysis request is incomplete or invalid.'},{status:400});
    const {audio_path:audioPath,duration_sec:durationSec,customerName,customerContext}=validatedRequest.data;
    const pathParts=audioPath.split('/');
    if(pathParts.length!==3||pathParts[0]!==authData.user.id||!pathParts[2])return NextResponse.json({error:'Choose a recording stored in your own workspace.'},{status:403});
    const extension=pathParts[2].split('.').pop()?.toLowerCase()||'';
    if(!Object.hasOwn(mimeByExtension,extension))return NextResponse.json({error:'Use an MP3, WAV, or M4A recording.'},{status:400});

    const userClient=createClient(supabaseUrl,anonKey,{global:{headers:{Authorization:`Bearer ${bearer}`}},auth:{persistSession:false,autoRefreshToken:false}});
    const {data:quotaAllowed,error:quotaError}=await userClient.rpc('consume_ai_request');
    if(quotaError)return NextResponse.json({error:'AI usage protection is not configured. Run the latest Supabase schema and retry.'},{status:503});
    if(!quotaAllowed)return NextResponse.json({error:'You’ve reached the call-analysis limit of five recordings per minute. Try again shortly.'},{status:429,headers:{'Retry-After':'60'}});
    const {data:signed,error:signedError}=await userClient.storage.from('call-recordings').createSignedUrl(audioPath,90);
    if(signedError||!signed?.signedUrl)return NextResponse.json({error:'The recording could not be accessed. Upload it again and retry.'},{status:403});
    const storedResponse=await fetch(signed.signedUrl,{signal:AbortSignal.timeout(25_000)});
    if(!storedResponse.ok)return NextResponse.json({error:'The secure recording could not be downloaded for transcription.'},{status:502});
    const storedBlob=await storedResponse.blob();
    if(storedBlob.size<=0||storedBlob.size>maxFileBytes)return NextResponse.json({error:'Use an audio recording up to 25 MB.'},{status:413});
    const contentType=storedBlob.type||mimeByExtension[extension];
    if(!allowedTypes.has(contentType))return NextResponse.json({error:'The stored file is not a supported audio type.'},{status:400});
    const audio=new File([await storedBlob.arrayBuffer()],pathParts[2],{type:contentType});

    const openai=new OpenAI({apiKey:process.env.OPENAI_API_KEY,timeout:48_000,maxRetries:0});
    const transcription=await openai.audio.transcriptions.create({file:audio,model:'whisper-1',response_format:'text',prompt:'The recording may contain Hindi, English, or natural Hinglish. Preserve the language and speaker meaning.'});
    const transcript=typeof transcription==='string'?transcription:String(transcription);
    if(!transcript.trim())return NextResponse.json({error:'No speech could be detected. Try a clearer recording.'},{status:422});
    const completion=await openai.chat.completions.create({model:'gpt-4o-mini',temperature:0.2,response_format:{type:'json_object'},messages:[
      {role:'system',content:`You are a careful sales call analyst. Return only JSON matching this shape: {"summary":"string","customer_interest":["up to five short tags"],"objections":"string","evidence":[{"claim":"brief factual claim","quote":"verbatim transcript excerpt"}],"sentiment":0,"objection_reason":"price|trust|timing|competitor|not_interested|other|null","competitor_name":"string or null","status":"new|interested|follow_up|cracked|declined","follow_up_date":"YYYY-MM-DD","next_action":"string","pitch_for_next_call":["three concise actionable Hinglish bullets"]}. Infer dates relative to today (${new Date().toISOString().slice(0,10)}). If no timing is agreed, use seven days from today. Be conservative: do not invent commitments, customer facts, or a deal outcome. Provide up to three evidence entries; each quote must be copied exactly from the transcript and support its claim. If no exact quote supports a claim, omit that evidence. Use the transcript's language in suggestions.`},
      {role:'user',content:`Customer: ${customerName}\nExisting context: ${customerContext}\n\nCall transcript:\n${transcript}`}
    ]});
    const raw=completion.choices[0]?.message?.content;
    if(!raw)return NextResponse.json({error:'The AI did not return an analysis. Please retry.'},{status:502});
    const parsed=aiAnalysisSchema.safeParse(JSON.parse(raw));
    if(!parsed.success)return NextResponse.json({error:'The AI response could not be validated. Please retry.'},{status:502});
    return NextResponse.json({transcript,analysis:parsed.data,duration_sec:Math.round(durationSec)});
  }catch(error){
    console.error('Call analysis failed',error);
    const message=error instanceof Error?error.message:'Unexpected processing error';
    return NextResponse.json({error:`Call processing failed: ${message.slice(0,180)}`},{status:500});
  }
}
