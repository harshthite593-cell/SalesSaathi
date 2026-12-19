'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { customers as seedCustomers } from '@/lib/data';
import { supabase } from '@/lib/supabase';
import type { Customer, CallRecord } from '@/lib/types';

type AppUser = { name: string; email: string; role: 'salesman' | 'manager'; id?: string };
type AppContextValue = { customers: Customer[]; user: AppUser; ready: boolean; error: string; setUser: (user: AppUser) => void; addCustomer: (customer: Customer) => Promise<Customer>; saveCall: (customerId: string, call: CallRecord, updates: Partial<Customer>) => Promise<void>; };
const AppContext = createContext<AppContextValue | null>(null);
const demoUser: AppUser = { name: 'Aarav Shah', email: 'aarav@dealyaad.ai', role: 'salesman' };
const USER_KEY='dealy-aad-user'; const DATA_KEY='dealy-aad-customers';

export function AppProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Customer[]>(seedCustomers);
  const [user, setUserState] = useState<AppUser>(demoUser);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive=true;
    const boot=async()=>{
      if(supabase){
        try{
          const {data:{session}}=await supabase.auth.getSession();
          if(session?.user){
            const [{data:profile,error:profileError},{data:rows,error:rowsError}]=await Promise.all([
              supabase.from('profiles').select('name,role').eq('id',session.user.id).maybeSingle(),
              supabase.from('customers').select('*, calls(*)').order('created_at',{ascending:false})
            ]);
            if(!alive)return;
            setError(profileError?.message||rowsError?.message||'');
            setUserState({id:session.user.id,name:profile?.name||session.user.user_metadata?.name||session.user.email?.split('@')[0]||'Sales Rep',email:session.user.email||'',role:profile?.role==='manager'?'manager':'salesman'});
            if(rows)setItems(rows as Customer[]);
            setReady(true);return;
          }
          if(alive){setError('');setItems([]);setUserState(demoUser);setReady(true);}return;
        }catch(error){console.error('Supabase session setup failed',error);if(alive){setError(error instanceof Error?error.message:'Could not connect to your workspace.');setItems([]);setUserState(demoUser);setReady(true);}return;}
      }
      try{const saved=localStorage.getItem(DATA_KEY);if(saved)setItems(JSON.parse(saved) as Customer[]);const savedUser=localStorage.getItem(USER_KEY);if(savedUser)setUserState(JSON.parse(savedUser) as AppUser);}catch{localStorage.removeItem(DATA_KEY);}
      if(alive)setReady(true);
    };
    void boot();
    return()=>{alive=false;};
  },[]);
  const setUser=useCallback((next:AppUser)=>{setUserState(next);localStorage.setItem(USER_KEY,JSON.stringify(next));},[]);
  const addCustomer=useCallback(async(customer:Customer)=>{
    let saved=customer;
    if(supabase&&user.id){
      const {data,error}=await supabase.from('customers').insert({id:customer.id,salesman_id:user.id,name:customer.name,phone:customer.phone,city:customer.city,interest_tags:customer.interest_tags,last_issue:customer.last_issue,status:customer.status,follow_up_date:customer.follow_up_date,sentiment_score:customer.sentiment_score,total_calls:customer.total_calls,created_at:customer.created_at}).select().single();
      if(error)throw new Error(`Could not save customer: ${error.message}`);
      saved=data as Customer;
    }
    setItems(current=>{const next=[saved,...current];if(!user.id)localStorage.setItem(DATA_KEY,JSON.stringify(next));return next;});
    return saved;
  },[user.id]);
  const saveCall=useCallback(async(customerId:string,call:CallRecord,updates:Partial<Customer>)=>{
    if(supabase&&user.id){
      const {error:callError}=await supabase.from('calls').insert({...call,salesman_id:user.id});
      if(callError)throw new Error(`Call was analyzed but could not be saved: ${callError.message}`);
      const {error:customerError}=await supabase.from('customers').update({interest_tags:updates.interest_tags,last_issue:updates.last_issue,status:updates.status,follow_up_date:updates.follow_up_date,sentiment_score:updates.sentiment_score}).eq('id',customerId);
      if(customerError)throw new Error(`Call was saved, but the customer memory needs a refresh: ${customerError.message}`);
    }
    setItems(current=>{const next=current.map(customer=>customer.id===customerId?{...customer,...updates,calls:[call,...(customer.calls??[])],total_calls:customer.total_calls+1}:customer);if(!user.id)localStorage.setItem(DATA_KEY,JSON.stringify(next));return next;});
  },[user.id]);
  const value=useMemo(()=>({customers:items,user,ready,error,setUser,addCustomer,saveCall}),[items,user,ready,error,setUser,addCustomer,saveCall]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
export function useApp(){const value=useContext(AppContext);if(!value)throw new Error('useApp must be used within AppProvider');return value;}
