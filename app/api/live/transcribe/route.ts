import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { transcribeAudio } from '@/lib/ai';

export const runtime = 'nodejs';
export const maxDuration = 30;
const maxChunkBytes = 6 * 1024 * 1024;
const allowedAudioTypes = new Set(['audio/webm','video/webm','audio/ogg','application/ogg','audio/mp4','video/mp4','audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/m4a','audio/x-m4a']);

export async function POST(request: Request) {
  try {
    const contentLength=Number(request.headers.get('content-length')||0);
    if(contentLength>maxChunkBytes)return NextResponse.json({error:'Audio segment is too large.'},{status:413});
    const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if(!supabaseUrl||!anonKey)return NextResponse.json({error:'Configure Supabase authentication before enabling live transcription.'},{status:503});
    const bearer=request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if(!bearer)return NextResponse.json({error:'Sign in to use the live co-pilot.'},{status:401});
    const authClient=createClient(supabaseUrl,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:authData,error:authError}=await authClient.auth.getUser(bearer);
    if(authError||!authData.user)return NextResponse.json({error:'Your session has expired. Sign in again.'},{status:401});
    if(!process.env.OPENAI_TRANSCRIBE_API_KEY&&!process.env.OPENAI_API_KEY)return NextResponse.json({error:'Transcription is not configured on the server.'},{status:503});

    let form:FormData;
    try{form=await request.formData();}catch{return NextResponse.json({error:'Send a valid audio segment.'},{status:400});}
    const audio=form.get('audio');
    if(!(audio instanceof File)||audio.size<=0)return NextResponse.json({error:'Send a short audio segment.'},{status:400});
    if(audio.size>maxChunkBytes)return NextResponse.json({error:'Audio segment is too large.'},{status:413});
    const baseType=(audio.type||'').split(';')[0].trim().toLowerCase();
    if(baseType&&!allowedAudioTypes.has(baseType))return NextResponse.json({error:'Unsupported audio segment type.'},{status:400});
    const text=await transcribeAudio(audio);
    return NextResponse.json({text:text.trim()});
  }catch(error){
    console.error('Live transcription failed',error);
    const message=error instanceof Error?error.message:'Transcription failed';
    return NextResponse.json({error:`Live transcription failed: ${message.slice(0,140)}`},{status:502});
  }
}
