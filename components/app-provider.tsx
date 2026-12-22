'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { customers as seedCustomers, followUpTasks as seedTasks } from '@/lib/data';
import { supabase } from '@/lib/supabase';
import type { Customer, CallRecord, DealEvent, FollowUpTask, FollowUpTaskStatus, CustomerStatus } from '@/lib/types';

type AppUser = { name: string; email: string; role: 'salesman' | 'manager'; id?: string };
type AppContextValue = {
  customers: Customer[]; tasks: FollowUpTask[]; user: AppUser; ready: boolean; error: string;
  setUser: (user: AppUser) => void; addCustomer: (customer: Customer) => Promise<Customer>;
  saveCall: (customerId: string, call: CallRecord, updates: Partial<Customer>) => Promise<void>;
  updateTask: (taskId: string, updates: Partial<Pick<FollowUpTask,'status'|'due_at'>>) => Promise<void>;
  updateCustomerStatus: (customerId: string, status: CustomerStatus, reason?: string, dealValue?: number | null) => Promise<void>;
};
const AppContext = createContext<AppContextValue | null>(null);
const demoUser: AppUser = { name: 'Aarav Shah', email: 'aarav@dealyaad.ai', role: 'salesman' };
const USER_KEY='dealy-aad-user'; const DATA_KEY='dealy-aad-customers'; const TASK_KEY='dealy-aad-tasks';

export function AppProvider({ children }: { children: ReactNode }) {
  const [items,setItems]=useState<Customer[]>(seedCustomers);
  const [tasks,setTasks]=useState<FollowUpTask[]>(seedTasks);
  const [user,setUserState]=useState<AppUser>(demoUser);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let alive=true;
    const loadWorkspace=async(sessionUser:{id:string;email?:string;user_metadata?:Record<string,unknown>})=>{
      if(!supabase)return;
      const [{data:profile,error:profileError},{data:rows,error:rowsError},{data:taskRows,error:taskError}]=await Promise.all([
        supabase.from('profiles').select('name,role').eq('id',sessionUser.id).maybeSingle(),
        supabase.from('customers').select('*, calls(*), deal_events(*)').order('created_at',{ascending:false}),
        supabase.from('follow_up_tasks').select('*').order('due_at',{ascending:true})
      ]);
      if(!alive)return;
      setError(profileError?.message||rowsError?.message||taskError?.message||'');
      setUserState({id:sessionUser.id,name:profile?.name||(sessionUser.user_metadata?.name as string|undefined)||sessionUser.email?.split('@')[0]||'Sales Rep',email:sessionUser.email||'',role:profile?.role==='manager'?'manager':'salesman'});
      if(rows)setItems(rows as Customer[]);if(taskRows)setTasks(taskRows as FollowUpTask[]);
      setReady(true);
    };
    const boot=async()=>{
      if(supabase){
        try{
          const {data:{session}}=await supabase.auth.getSession();
          if(!alive)return;
          if(session?.user){await loadWorkspace(session.user);return;}
          setError('');setItems([]);setTasks([]);setUserState(demoUser);setReady(true);return;
        }catch(cause){console.error('Supabase session setup failed',cause);if(alive){setError(cause instanceof Error?cause.message:'Could not connect to your workspace.');setItems([]);setTasks([]);setUserState(demoUser);setReady(true);}return;}
      }
      try{
        const saved=localStorage.getItem(DATA_KEY);if(saved)setItems(JSON.parse(saved) as Customer[]);
        const savedTasks=localStorage.getItem(TASK_KEY);if(savedTasks)setTasks(JSON.parse(savedTasks) as FollowUpTask[]);
        const savedUser=localStorage.getItem(USER_KEY);if(savedUser)setUserState(JSON.parse(savedUser) as AppUser);
      }catch{localStorage.removeItem(DATA_KEY);localStorage.removeItem(TASK_KEY);}
      if(alive)setReady(true);
    };
    void boot();
    const subscription=supabase?.auth.onAuthStateChange((event,session)=>{
      if(event==='SIGNED_OUT'){setError('');setItems([]);setTasks([]);setUserState(demoUser);setReady(true);}
      else if(event==='SIGNED_IN'&&session?.user){setReady(false);setTimeout(()=>{void loadWorkspace(session.user).catch(cause=>{if(alive){setError(cause instanceof Error?cause.message:'Could not load your workspace.');setReady(true);}});},0);}
    });
    return()=>{alive=false;subscription?.data.subscription.unsubscribe();};
  },[]);
  const setUser=useCallback((next:AppUser)=>{setUserState(next);localStorage.setItem(USER_KEY,JSON.stringify(next));},[]);
  const addCustomer=useCallback(async(customer:Customer)=>{
    let saved=customer;
    if(supabase&&user.id){
      const {data,error}=await supabase.from('customers').insert({id:customer.id,salesman_id:user.id,name:customer.name,phone:customer.phone,city:customer.city,interest_tags:customer.interest_tags,last_issue:customer.last_issue,status:customer.status,follow_up_date:customer.follow_up_date,sentiment_score:customer.sentiment_score,total_calls:customer.total_calls,created_at:customer.created_at}).select().single();
      if(error)throw new Error(`Could not save customer: ${error.message}`);saved=data as Customer;
    }
    setItems(current=>{const next=[saved,...current];if(!user.id)localStorage.setItem(DATA_KEY,JSON.stringify(next));return next;});return saved;
  },[user.id]);
  const saveCall=useCallback(async(customerId:string,call:CallRecord,updates:Partial<Customer>)=>{
    const dueAt=updates.follow_up_date?new Date(`${updates.follow_up_date}T09:00:00`).toISOString():null;
    const task:FollowUpTask|undefined=dueAt?{id:crypto.randomUUID(),customer_id:customerId,salesman_id:user.id??call.salesman_id,title:call.next_action,due_at:dueAt,status:'open',priority:call.interested_score>=75?'high':'normal',source_call_id:call.id,created_at:new Date().toISOString()}:undefined;
    if(supabase&&user.id){
      const {error:saveError}=await supabase.rpc('save_call_memory',{p_call:{...call,salesman_id:user.id},p_updates:{...updates,task_due_at:dueAt,task_id:task?.id??null},p_create_task:Boolean(task)});
      if(saveError)throw new Error(`Could not save the call and customer memory: ${saveError.message}`);
    }
    setItems(current=>{const next=current.map(customer=>customer.id===customerId?{...customer,...updates,calls:[call,...(customer.calls??[])],total_calls:customer.total_calls+1}:customer);if(!user.id)localStorage.setItem(DATA_KEY,JSON.stringify(next));return next;});
    if(task)setTasks(current=>{const next=[task,...current];if(!user.id)localStorage.setItem(TASK_KEY,JSON.stringify(next));return next;});
  },[user.id]);
  const updateTask=useCallback(async(taskId:string,updates:Partial<Pick<FollowUpTask,'status'|'due_at'>>)=>{
    const patch={...updates,...(updates.status==='completed'?{completed_at:new Date().toISOString()}:{})};
    if(supabase&&user.id){const {error}=await supabase.from('follow_up_tasks').update(patch).eq('id',taskId);if(error)throw new Error(`Could not update reminder: ${error.message}`);}
    setTasks(current=>{const next=current.map(task=>task.id===taskId?{...task,...patch}:task);if(!user.id)localStorage.setItem(TASK_KEY,JSON.stringify(next));return next;});
  },[user.id]);
  const updateCustomerStatus=useCallback(async(customerId:string,status:CustomerStatus,reason='',dealValue:number|null=null)=>{
    const customer=items.find(item=>item.id===customerId);if(!customer)throw new Error('Customer not found.');if(customer.status===status)return;
    if(supabase&&user.id){const {error}=await supabase.from('customers').update({status,status_reason:reason,deal_value:dealValue}).eq('id',customerId);if(error)throw new Error(`Could not update deal status: ${error.message}`);}
    const event:DealEvent={id:crypto.randomUUID(),customer_id:customerId,salesman_id:user.id??customer.salesman_id,from_status:customer.status,to_status:status,reason:reason||customer.last_issue||null,deal_value:dealValue,created_at:new Date().toISOString()};
    setItems(current=>{const next=current.map(item=>item.id===customerId?{...item,status,status_reason:reason,deal_value:dealValue,deal_events:[event,...(item.deal_events??[])]}:item);if(!user.id)localStorage.setItem(DATA_KEY,JSON.stringify(next));return next;});
  },[items,user.id]);
  const value=useMemo(()=>({customers:items,tasks,user,ready,error,setUser,addCustomer,saveCall,updateTask,updateCustomerStatus}),[items,tasks,user,ready,error,setUser,addCustomer,saveCall,updateTask,updateCustomerStatus]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
export function useApp(){const value=useContext(AppContext);if(!value)throw new Error('useApp must be used within AppProvider');return value;}
