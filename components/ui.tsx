'use client';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useEffect } from 'react';
import type { ElementType } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ArrowRight, Sparkles, UsersRound } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CustomerStatus } from '@/lib/types';

export function StatCard({label,value,change,icon:Icon,tone='violet',delay=0}:{label:string,value:number|string,change:string,icon:ElementType,tone?:'violet'|'cyan'|'green'|'amber',delay?:number}) {
 const colors={violet:'text-violet-300 bg-violet-400/10',cyan:'text-cyan-300 bg-cyan-400/10',green:'text-emerald-300 bg-emerald-400/10',amber:'text-amber-300 bg-amber-400/10'};
 const numeric=typeof value==='number'?value:/^\d+$/.test(value)?Number(value):null;const count=useMotionValue(0);const rounded=useTransform(count,current=>Math.round(current).toLocaleString());
 useEffect(()=>{if(numeric===null)return;const controls=animate(count,numeric,{duration:.75,delay});return controls.stop;},[count,numeric,delay]);
 return <motion.div initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} transition={{delay,duration:.35}} className="glass rounded-2xl p-4 sm:p-5"><div className="flex items-start justify-between"><span className="text-xs font-medium text-slate-400">{label}</span><span className={`flex h-8 w-8 items-center justify-center rounded-xl ${colors[tone]}`}><Icon size={16}/></span></div><div className="mt-4 flex items-end justify-between"><strong className="font-display text-[27px] font-bold tracking-tight">{numeric===null?value:<motion.span>{rounded}</motion.span>}</strong><span className="flex items-center gap-1 pb-1 text-[10px] font-medium text-emerald-300"><ArrowUpRight size={12}/>{change}</span></div></motion.div>;
}
export function StatusBadge({status}:{status:CustomerStatus}) {
 const styles:Record<CustomerStatus,string>={new:'bg-slate-400/10 text-slate-300 border-slate-400/15',interested:'bg-cyan-400/10 text-cyan-300 border-cyan-400/15',follow_up:'bg-violet-400/10 text-violet-300 border-violet-400/15',cracked:'bg-emerald-400/10 text-emerald-300 border-emerald-400/15',declined:'bg-rose-400/10 text-rose-300 border-rose-400/15'};
 return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold capitalize ${styles[status]}`}>{status.replace('_',' ')}</span>;
}
export function Sentiment({score}:{score:number}) { const color=score>=75?'#34d399':score>=50?'#a78bfa':'#fb7185'; return <div className="flex items-center gap-2"><div className="relative h-8 w-8 rounded-full" style={{background:`conic-gradient(${color} ${score*3.6}deg,rgba(255,255,255,.08) 0deg)`}}><div className="absolute inset-[3px] flex items-center justify-center rounded-full bg-[#11141e] text-[9px] font-bold">{score}</div></div><span className="text-[10px] text-slate-500">sentiment</span></div>; }
export function Tag({children}:{children:ReactNode}) { return <span className="rounded-md border border-white/[.07] bg-white/[.035] px-2 py-1 text-[10px] text-slate-400">{children}</span>; }
export function EmptyState({title,description,href,action}:{title:string,description:string,href:string,action:string}) { return <div className="glass flex min-h-[260px] flex-col items-center justify-center rounded-2xl px-6 text-center"><span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-400/10 text-violet-300"><UsersRound size={21}/></span><h3 className="font-display text-base font-semibold">{title}</h3><p className="mt-2 max-w-sm text-xs leading-5 text-slate-400">{description}</p><Link href={href} className="gradient-button mt-5 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold">{action}<ArrowRight size={14}/></Link></div>; }
export function SectionTitle({title,action,href}:{title:string,action?:string,href?:string}) { return <div className="mb-4 flex items-center justify-between"><h2 className="font-display text-[15px] font-semibold text-slate-100">{title}</h2>{action&&href&&<Link href={href} className="flex items-center gap-1 text-[11px] font-medium text-violet-300 hover:text-violet-200">{action}<ArrowRight size={13}/></Link>}</div>; }
export function AiLabel({children}:{children:ReactNode}) { return <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/15 bg-violet-400/[.08] px-2.5 py-1 text-[10px] font-semibold text-violet-200"><Sparkles size={11}/>{children}</span>; }
