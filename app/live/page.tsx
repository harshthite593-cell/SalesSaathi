'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, AudioLines, CheckCircle2, LoaderCircle, Mic, ShieldAlert, Sparkles, Square } from 'lucide-react';
import { AppShell, PageHeading } from '@/components/app-shell';
import { AiLabel, StatusBadge, Tag } from '@/components/ui';
import { useApp } from '@/components/app-provider';
import { battleCards as demoCards } from '@/lib/data';
import { supabase } from '@/lib/supabase';
import type { BattleCard, CallRecord, Customer, CustomerStatus, ObjectionReason } from '@/lib/types';

type Analysis={summary:string;customer_interest:string[];objections:string;evidence:{claim:string;quote:string}[];sentiment:number;objection_reason:ObjectionReason|null;competitor_name:string|null;status:CustomerStatus;follow_up_date:string;next_action:string;pitch_for_next_call:string[]};
type Coaching={say:string;tips:string[];caution:string};
type Phase='idle'|'listening'|'stopped';
const SEGMENT_MS=7000;

function pickMimeType(){if(typeof MediaRecorder==='undefined')return '';const options=['audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/mp4'];return options.find(type=>MediaRecorder.isTypeSupported(type))||'';}
function extensionForMime(mime:string){if(mime.includes('mp4')||mime.includes('m4a'))return 'mp4';if(mime.includes('ogg'))return 'ogg';if(mime.includes('mpeg')||mime.includes('mp3'))return 'mp3';if(mime.includes('wav'))return 'wav';return 'webm';}
function formatDuration(totalSeconds:number){const minutes=Math.floor(totalSeconds/60);const seconds=totalSeconds%60;return `${minutes}:${String(seconds).padStart(2,'0')}`;}
function buildCustomerContext(customer:Customer){
 const recentCalls=[...(customer.calls??[])].sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,2).map(call=>`- Summary: ${call.summary} | Next action: ${call.next_action}`).join('\n');
 return [`Name: ${customer.name}`,`City: ${customer.city}`,`Stage: ${customer.status.replace('_',' ')}`,`Interest tags: ${customer.interest_tags.join(', ')||'none'}`,`Main issue: ${customer.last_issue}`,`Sentiment: ${customer.sentiment_score}/100`,recentCalls?`Recent calls:\n${recentCalls}`:''].filter(Boolean).join('\n');
}

export default function LiveCallPage(){
 const {customers,user,ready,saveCall}=useApp();
 const [customerId,setCustomerId]=useState('');
 const [phase,setPhase]=useState<Phase>('idle');
 const [transcript,setTranscript]=useState('');
 const [coaching,setCoaching]=useState<Coaching|null>(null);
 const [coachingLoading,setCoachingLoading]=useState(false);
 const [elapsed,setElapsed]=useState(0);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const [saved,setSaved]=useState(false);
 const [saveError,setSaveError]=useState('');
 const [cards,setCards]=useState<BattleCard[]>(demoCards);

 const streamRef=useRef<MediaStream|null>(null);
 const recorderRef=useRef<MediaRecorder|null>(null);
 const timerRef=useRef<number|null>(null);
 const runningRef=useRef(false);
 const queueRef=useRef<Promise<void>>(Promise.resolve());
 const transcriptRef=useRef('');
 const coachingRef=useRef<Coaching|null>(null);
 const segmentsSinceCoachRef=useRef(0);
 const coachInFlightRef=useRef(false);
 const startedAtRef=useRef(0);
 const elapsedRef=useRef(0);
 const runIdRef=useRef(0);
 const customerRef=useRef<Customer|undefined>(undefined);
 const cardsRef=useRef<BattleCard[]>(demoCards);

 const customer=customers.find(item=>item.id===customerId);
 customerRef.current=customer;
 cardsRef.current=cards;

 useEffect(()=>{const id=new URLSearchParams(window.location.search).get('customer');if(id)setCustomerId(id);},[]);
 useEffect(()=>{if(!supabase||!user.id)return;supabase.from('battle_cards').select('id,trigger_keyword,title,what_to_say,what_not_to_say').then(({data,error:cardsError})=>{if(!cardsError&&data?.length)setCards(data as BattleCard[]);},()=>undefined);},[user.id]);
 useEffect(()=>{if(phase!=='listening')return;const interval=window.setInterval(()=>{const seconds=Math.max(0,Math.floor((Date.now()-startedAtRef.current)/1000));elapsedRef.current=seconds;setElapsed(seconds);},1000);return()=>window.clearInterval(interval);},[phase]);
 useEffect(()=>()=>{runningRef.current=false;runIdRef.current+=1;if(timerRef.current)window.clearTimeout(timerRef.current);const recorder=recorderRef.current;if(recorder&&recorder.state!=='inactive'){try{recorder.stop();}catch{}}streamRef.current?.getTracks().forEach(track=>track.stop());streamRef.current=null;},[]);

 const requestCoaching=async()=>{
   if(coachInFlightRef.current)return;
   const currentCustomer=customerRef.current;
   const text=transcriptRef.current.trim();
   if(!currentCustomer||!supabase||text.length<8)return;
   const runId=runIdRef.current;
   coachInFlightRef.current=true;setCoachingLoading(true);
   try{
     const {data:{session}}=await supabase.auth.getSession();
     if(!session){setError('Your session has expired. Sign in again to keep listening.');return;}
     const cardsText=cardsRef.current.map(card=>`- ${card.title}: try "${card.what_to_say}" (avoid: ${card.what_not_to_say})`).join('\n').slice(0,5500);
     const response=await fetch('/api/live/coach',{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({customer:buildCustomerContext(currentCustomer),cards:cardsText,transcript:text.slice(-6000)})});
     const payload=await response.json().catch(()=>({})) as {coaching?:Coaching;error?:string};
     if(runId!==runIdRef.current)return;
     if(response.ok&&payload.coaching){setCoaching(payload.coaching);coachingRef.current=payload.coaching;}
     else if(payload.error)setNotice(`Live coaching: ${payload.error}`);
   }catch{if(runId===runIdRef.current)setNotice('Live coaching is temporarily unavailable — your call is still being transcribed.');}
   finally{coachInFlightRef.current=false;if(runId===runIdRef.current)setCoachingLoading(false);}
 };

 const sendSegment=async(blob:Blob)=>{
   if(blob.size<1200||!supabase)return;
   const runId=runIdRef.current;
   const {data:{session}}=await supabase.auth.getSession();
   if(!session){setError('Your session has expired. Sign in again to keep listening.');return;}
   const mime=(blob.type||'audio/webm').split(';')[0].trim().toLowerCase()||'audio/webm';
   const form=new FormData();
   form.append('audio',blob,`segment.${extensionForMime(mime)}`);
   try{
     const response=await fetch('/api/live/transcribe',{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`},body:form});
     const payload=await response.json().catch(()=>({})) as {text?:string;error?:string};
     if(runId!==runIdRef.current)return;
     if(!response.ok){console.warn('Live segment transcription failed',payload.error);if(runningRef.current)setNotice('A moment of audio could not be transcribed — still listening.');return;}
     const text=payload.text?.trim();
     if(!text)return;
     transcriptRef.current=(transcriptRef.current?transcriptRef.current+' ':'')+text;
     setTranscript(transcriptRef.current);
     if(!runningRef.current)return;
     segmentsSinceCoachRef.current+=1;
     if(!coachingRef.current||segmentsSinceCoachRef.current>=2){segmentsSinceCoachRef.current=0;void requestCoaching();}
   }catch{if(runId===runIdRef.current&&runningRef.current)setNotice('Live transcription hiccup — still listening, will keep trying.');}
 };

 const recordSegment=()=>{
   const stream=streamRef.current;if(!runningRef.current||!stream)return;
   const mime=pickMimeType();
   let recorder:MediaRecorder;
   try{recorder=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);}catch{recorder=new MediaRecorder(stream);}
   const chunks:Blob[]=[];
   recorder.ondataavailable=event=>{if(event.data.size>0)chunks.push(event.data);};
   recorder.onstop=()=>{
     const type=(recorder.mimeType||'audio/webm').split(';')[0]||'audio/webm';
     const blob=new Blob(chunks,{type});
     if(runningRef.current)recordSegment();
     queueRef.current=queueRef.current.then(()=>sendSegment(blob)).catch(()=>undefined);
   };
   recorder.start();
   recorderRef.current=recorder;
   timerRef.current=window.setTimeout(()=>{if(recorder.state!=='inactive')recorder.stop();},SEGMENT_MS);
 };

 const startListening=async()=>{
   if(!customerRef.current)return;
   setError('');setNotice('');setCoaching(null);coachingRef.current=null;setTranscript('');transcriptRef.current='';segmentsSinceCoachRef.current=0;setSaved(false);setSaveError('');
   if(typeof navigator==='undefined'||!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){setError('Live listening needs a browser with microphone recording support (Chrome or Edge) on a secure page.');return;}
   try{
     const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
     runIdRef.current+=1;
     streamRef.current=stream;runningRef.current=true;startedAtRef.current=Date.now();elapsedRef.current=0;setElapsed(0);setPhase('listening');
     recordSegment();
   }catch(cause){
     const name=cause instanceof DOMException?cause.name:'';
     setError(name==='NotAllowedError'||name==='SecurityError'?'Microphone permission was blocked. Allow microphone access for this site and try again.':name==='NotFoundError'?'No microphone was found. Connect one and try again.':'Could not start the microphone. Check your device settings and try again.');
   }
 };

 const stopListening=()=>{
   runningRef.current=false;
   if(timerRef.current){window.clearTimeout(timerRef.current);timerRef.current=null;}
   const recorder=recorderRef.current;
   if(recorder&&recorder.state!=='inactive'){try{recorder.stop();}catch{}}
   streamRef.current?.getTracks().forEach(track=>track.stop());
   streamRef.current=null;
   setPhase('stopped');
 };

 const saveMemory=async()=>{
   if(!customer||!supabase||!user.id)return;
   setSaving(true);setSaveError('');
   try{
     await queueRef.current;
     const fullTranscript=transcriptRef.current.trim();
     if(fullTranscript.length<20)throw new Error('Not enough conversation was captured to save a memory.');
     const {data:{session}}=await supabase.auth.getSession();
     if(!session)throw new Error('Sign in again to save this call.');
     const durationSeconds=Math.max(1,Math.round(elapsedRef.current));
     const response=await fetch('/api/analyze',{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({transcript:fullTranscript,customerName:customer.name,customerContext:customer.last_issue,duration_sec:durationSeconds})});
     const payload=await response.json() as {error?:string;transcript?:string;analysis?:Analysis;duration_sec?:number};
     if(!response.ok||!payload.analysis||!payload.transcript)throw new Error(payload.error||'Could not analyze this call.');
     const a=payload.analysis;
     const record:CallRecord={id:crypto.randomUUID(),customer_id:customer.id,salesman_id:user.id,audio_url:null,transcript:payload.transcript,summary:a.summary,interested_score:a.sentiment,objection_reason:a.objection_reason,competitor_name:a.competitor_name,next_action:a.next_action,pitch_for_next_call:a.pitch_for_next_call,duration_sec:payload.duration_sec??durationSeconds,talk_ratio_salesman:50,created_at:new Date().toISOString()};
     await saveCall(customer.id,record,{interest_tags:a.customer_interest,last_issue:a.objections||a.next_action,sentiment_score:a.sentiment});
     setSaved(true);
   }catch(cause){setSaveError(cause instanceof Error?cause.message:'Could not save this call memory.');}
   finally{setSaving(false);}
 };

 if(!ready)return <AppShell><div className="glass rounded-2xl p-12 text-center text-xs text-slate-400">Loading the live co-pilot…</div></AppShell>;
 if(!customer)return <AppShell><Link href="/customers" className="mb-6 inline-flex items-center gap-2 text-xs text-slate-400"><ArrowLeft size={14}/>Back to customers</Link><div className="glass rounded-2xl p-12 text-center"><h1 className="font-display text-xl font-semibold">Pick a customer to listen in on</h1><p className="mt-2 text-sm text-slate-400">Open a customer and choose “Listen live” so the co-pilot has their memory at hand.</p><Link href="/customers" className="mt-5 inline-flex text-sm text-violet-300">Browse customers</Link></div></AppShell>;

 const words=transcript.trim()?transcript.trim().split(/\s+/).length:0;
 return <AppShell><PageHeading eyebrow="Live call co-pilot" title={<>Listen live, <span className="gradient-text">stay one step ahead.</span></>} description="Put the call on speakerphone and let your co-pilot listen alongside — suggesting what to say next while the conversation unfolds."/>
  <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[1.15fr_.85fr]">
   <div className="space-y-5">
    <section className="glass relative overflow-hidden rounded-2xl p-5 sm:p-6">
     <div className="flex flex-wrap items-start justify-between gap-4"><div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-400/30 to-cyan-300/20 text-sm font-bold text-violet-100">{customer.name.split(' ').map(v=>v[0]).slice(0,2).join('')}</span><div><div className="flex flex-wrap items-center gap-2"><Link href={`/customers/${customer.id}`} className="font-display text-base font-semibold hover:text-violet-200">{customer.name}</Link><StatusBadge status={customer.status}/></div><p className="mt-1 text-[11px] text-slate-500">{customer.city} · {customer.phone}</p></div></div><Link href={`/customers/${customer.id}`} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 hover:text-slate-200">Open memory<ArrowRight size={12}/></Link></div>
     <div className="mt-4 flex flex-wrap gap-1.5">{customer.interest_tags.map(tag=><Tag key={tag}>{tag}</Tag>)}</div>
     <p className="mt-3 text-xs leading-5 text-slate-400"><span className="text-slate-500">Last issue: </span>{customer.last_issue}</p>
     <div className="mt-5 flex flex-wrap items-center gap-3">{phase==='listening'?<><button onClick={stopListening} className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-400"><Square size={13}/>Stop listening</button><span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-medium text-emerald-200"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-70"/><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-300"/></span>Listening · {formatDuration(elapsed)}</span><span className="text-[10px] text-slate-500">Keep the call on speakerphone near this device</span></>:<><button onClick={()=>void startListening()} disabled={saving} className="gradient-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-60"><Mic size={14}/>{phase==='stopped'?'Listen again':'Start listening'}</button><span className="text-[10px] text-slate-500">Uses your device microphone · nothing is saved until you choose to</span></>}</div>
     {notice&&<div role="status" className="mt-4 rounded-xl border border-amber-400/15 bg-amber-400/[.05] px-4 py-2.5 text-[11px] text-amber-200">{notice}</div>}
     {error&&<div role="alert" className="mt-4 rounded-xl border border-rose-400/15 bg-rose-400/[.06] px-4 py-3 text-xs text-rose-200">{error}</div>}
    </section>
    <section className="glass rounded-2xl p-5 sm:p-6">
     <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2"><AudioLines size={15} className="text-violet-300"/><h2 className="font-display text-sm font-semibold">Live transcript</h2></div><span className="text-[10px] text-slate-500">{words?`${words} words`:'Waiting for audio'}</span></div>
     <div className="max-h-[320px] min-h-[170px] overflow-y-auto rounded-xl border border-white/[.06] bg-black/20 p-4"><p className="whitespace-pre-wrap text-xs leading-6 text-slate-300">{transcript||'Start listening and the conversation will appear here in near real time — Hindi, English, or Hinglish.'}</p></div>
    </section>
    {phase==='stopped'&&<section className="glass rounded-2xl p-5 sm:p-6">
     <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-sm font-semibold">{saved?'Call saved to customer memory':'Call ended'}</h2><p className="mt-1 text-[11px] text-slate-500">{formatDuration(elapsed)} · {words?`${words} words`:'No speech captured'}</p></div>{saved?<Link href={`/customers/${customer.id}`} className="gradient-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold"><CheckCircle2 size={14}/>Open customer memory<ArrowRight size={13}/></Link>:<button onClick={()=>void saveMemory()} disabled={saving||transcript.trim().length<20} className="gradient-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-60">{saving?<LoaderCircle size={14} className="animate-spin"/>:<Sparkles size={14}/>}{saving?'Analyzing call…':'Save call as memory'}</button>}</div>
     {saved&&<p className="mt-3 text-[11px] leading-5 text-emerald-200">AI summary, sentiment, tags, and next action were added to {customer.name}’s memory timeline.</p>}
     {!saved&&transcript.trim().length<20&&<p className="mt-3 text-[10px] text-slate-500">Capture at least a few lines of conversation to save a call memory. You can also log it from Call intelligence with a pasted transcript.</p>}
     {saveError&&<div role="alert" className="mt-3 rounded-xl border border-rose-400/15 bg-rose-400/[.06] px-4 py-3 text-xs text-rose-200">{saveError}</div>}
    </section>}
   </div>
   <div className="space-y-5">
    <section className="glass relative overflow-hidden rounded-2xl p-5">
     <div className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-violet-500/20 blur-3xl"/>
     <div className="relative">
      <div className="flex items-center justify-between"><AiLabel>LIVE CO-PILOT</AiLabel><span className="flex items-center gap-1.5 text-[10px] text-slate-400">{coachingLoading?<><LoaderCircle size={11} className="animate-spin"/>Thinking…</>:phase==='listening'?<><span className="h-1.5 w-1.5 rounded-full bg-emerald-300"/>Coaching live</>:<span>Standby</span>}</span></div>
      {coaching?<div className="mt-4 space-y-4">
       <div className="rounded-xl border border-emerald-400/15 bg-emerald-400/[.055] p-4"><p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">Try saying now</p><p className="text-sm leading-6 text-slate-100">“{coaching.say}”</p></div>
       {coaching.tips.length>0&&<div><p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Talking points</p><ul className="space-y-2">{coaching.tips.map((tip,index)=><li key={index} className="flex gap-2.5 rounded-lg border border-white/[.06] bg-white/[.02] p-2.5 text-[11px] leading-5 text-slate-300"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-300"/>{tip}</li>)}</ul></div>}
       {coaching.caution&&<div className="flex gap-2 rounded-xl border border-amber-400/15 bg-amber-400/[.05] p-3 text-[11px] leading-5 text-amber-200"><ShieldAlert size={13} className="mt-0.5 shrink-0"/><span>{coaching.caution}</span></div>}
      </div>:<p className="mt-4 text-xs leading-5 text-slate-400">{phase==='listening'?'Listen along — as soon as the first words are transcribed, your co-pilot suggests what to say next.':'Start listening and live guidance will appear here as the conversation unfolds.'}</p>}
     </div>
    </section>
    <section className="glass rounded-2xl p-5"><h2 className="mb-3 font-display text-sm font-semibold">What you already know</h2><div className="space-y-3 text-xs leading-5 text-slate-300"><div><p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Main issue</p><p>{customer.last_issue}</p></div><div><p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Sentiment</p><p>{customer.sentiment_score}/100 · {customer.total_calls} earlier call{customer.total_calls===1?'':'s'} remembered</p></div></div></section>
    <section className="rounded-2xl border border-white/[.06] bg-white/[.02] p-5"><div className="mb-2 flex items-center gap-2 text-slate-300"><ShieldAlert size={14} className="text-violet-300"/><span className="text-xs font-semibold">How live listening works</span></div><ul className="space-y-1.5 text-[10px] leading-5 text-slate-500"><li>• Uses your device microphone — phone on speaker, or an in-person meeting, works best.</li><li>• Audio is transcribed in ~7 second chunks and is not stored; only the words you save become a memory.</li><li>• Only listen to calls you are permitted to record.</li></ul></section>
   </div>
  </div>
 </AppShell>;
}
