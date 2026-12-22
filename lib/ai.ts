import OpenAI from 'openai';

export const analysisModel=()=>process.env.OPENAI_ANALYSIS_MODEL?.trim()||'gpt-4o-mini';
export const coachModel=()=>process.env.OPENAI_COACH_MODEL?.trim()||analysisModel();
export const transcribeModel=()=>process.env.OPENAI_TRANSCRIBE_MODEL?.trim()||'whisper-1';

export function getChatClient(){
  const baseURL=process.env.OPENAI_BASE_URL?.trim()||undefined;
  return new OpenAI({apiKey:process.env.OPENAI_API_KEY,...(baseURL?{baseURL}:{}),timeout:48_000,maxRetries:0});
}

export function getTranscribeClient(){
  const baseURL=process.env.OPENAI_BASE_URL?.trim()||undefined;
  const apiKey=process.env.OPENAI_TRANSCRIBE_API_KEY?.trim()||process.env.OPENAI_API_KEY;
  const transcribeBaseURL=process.env.OPENAI_TRANSCRIBE_BASE_URL?.trim()||baseURL;
  return new OpenAI({apiKey,...(transcribeBaseURL?{baseURL:transcribeBaseURL}:{}),timeout:48_000,maxRetries:0});
}

export async function transcribeAudio(audio:File):Promise<string>{
  const transcription=await getTranscribeClient().audio.transcriptions.create({file:audio,model:transcribeModel(),response_format:'text',prompt:'The recording may contain Hindi, English, or natural Hinglish. Preserve the language and speaker meaning.'});
  return typeof transcription==='string'?transcription:String(transcription);
}

export const parseModelJson=(raw:string):unknown=>{
  try{return JSON.parse(raw);}catch{}
  const fenced=raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if(fenced){try{return JSON.parse(fenced[1]);}catch{}}
  const start=raw.indexOf('{'),end=raw.lastIndexOf('}');
  if(start!==-1&&end>start){try{return JSON.parse(raw.slice(start,end+1));}catch{}}
  return null;
};
