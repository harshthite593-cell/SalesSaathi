-- DealYaad AI — Supabase schema
-- Run in the Supabase SQL editor. New accounts are always created as salesmen;
-- promote managers only through the Supabase SQL editor / trusted admin tooling.
create extension if not exists pgcrypto;

do $$ begin create type public.user_role as enum ('salesman','manager'); exception when duplicate_object then null; end $$;
do $$ begin create type public.customer_status as enum ('new','interested','follow_up','cracked','declined'); exception when duplicate_object then null; end $$;
do $$ begin create type public.objection_reason as enum ('price','trust','timing','competitor','not_interested','other'); exception when duplicate_object then null; end $$;
do $$ begin create type public.follow_up_task_status as enum ('open','completed'); exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  email text not null default '',
  role public.user_role not null default 'salesman',
  avatar_url text,
  created_at timestamptz not null default now()
);
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  salesman_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 120),
  phone text not null unique check (phone ~ '^[0-9]{10}$'),
  city text not null default '',
  interest_tags text[] not null default '{}',
  last_issue text not null default '',
  status_reason text not null default '',
  deal_value numeric(12,2) check (deal_value is null or deal_value >= 0),
  status public.customer_status not null default 'new',
  follow_up_date date not null default current_date,
  sentiment_score integer not null default 50 check (sentiment_score between 0 and 100),
  total_calls integer not null default 0 check (total_calls >= 0),
  created_at timestamptz not null default now()
);
alter table public.customers add column if not exists status_reason text not null default '';
alter table public.customers add column if not exists deal_value numeric(12,2) check (deal_value is null or deal_value >= 0);
create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  salesman_id uuid not null references auth.users(id) on delete cascade,
  audio_url text,
  transcript text not null default '',
  summary text not null default '',
  interested_score integer not null default 50 check (interested_score between 0 and 100),
  objection_reason public.objection_reason,
  competitor_name text,
  next_action text not null default '',
  pitch_for_next_call text[] not null default '{}',
  duration_sec integer not null default 0 check (duration_sec >= 0),
  talk_ratio_salesman integer not null default 50 check (talk_ratio_salesman between 0 and 100),
  created_at timestamptz not null default now()
);
create table if not exists public.battle_cards (
  id uuid primary key default gen_random_uuid(),
  trigger_keyword text[] not null default '{}',
  title text not null,
  what_to_say text not null,
  what_not_to_say text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.follow_up_tasks (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  salesman_id uuid not null references auth.users(id) on delete cascade,
  source_call_id uuid unique references public.calls(id) on delete set null,
  title text not null check (char_length(title) between 1 and 500),
  due_at timestamptz not null,
  status public.follow_up_task_status not null default 'open',
  priority text not null default 'normal' check (priority in ('normal','high')) ,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.deal_events (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  salesman_id uuid not null references auth.users(id) on delete cascade,
  from_status public.customer_status,
  to_status public.customer_status not null,
  reason text,
  deal_value numeric(12,2) check (deal_value is null or deal_value >= 0),
  created_at timestamptz not null default now()
);
create table if not exists public.ai_request_windows (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null check (request_count > 0)
);
alter table public.ai_request_windows enable row level security;
revoke all on public.ai_request_windows from public, anon, authenticated;


create index if not exists customers_salesman_followup_idx on public.customers(salesman_id, follow_up_date);
create index if not exists customers_status_idx on public.customers(status);
create index if not exists calls_customer_created_idx on public.calls(customer_id, created_at desc);
create index if not exists calls_salesman_created_idx on public.calls(salesman_id, created_at desc);
create index if not exists follow_up_tasks_owner_due_idx on public.follow_up_tasks(salesman_id,status,due_at);
create index if not exists deal_events_customer_created_idx on public.deal_events(customer_id,created_at desc);
create index if not exists deal_events_team_created_idx on public.deal_events(salesman_id,created_at desc);

-- Resolve role via a SECURITY DEFINER helper to avoid recursive profiles RLS checks.
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'manager'::public.user_role);
$$;
revoke all on function public.is_manager() from public;
grant execute on function public.is_manager() to authenticated;

create or replace function public.log_customer_status_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' and old.status is not distinct from new.status then return new; end if;
  insert into public.deal_events (customer_id,salesman_id,from_status,to_status,reason,deal_value)
  values (new.id,new.salesman_id,case when TG_OP='INSERT' then null else old.status end,new.status,coalesce(nullif(new.status_reason,''),nullif(new.last_issue,'')),new.deal_value);
  return new;
end;
$$;
drop trigger if exists customers_log_status_change on public.customers;
create trigger customers_log_status_change after insert or update of status on public.customers for each row execute procedure public.log_customer_status_change();

-- Atomic per-user AI quota. Keep this function parameter-free so clients cannot
-- raise their own limit; only authenticated API requests can consume a slot.
create or replace function public.consume_ai_request() returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  current_user_id uuid := (select auth.uid());
  current_window timestamptz := date_trunc('minute', clock_timestamp());
  used integer;
begin
  if current_user_id is null then return false; end if;
  insert into public.ai_request_windows (user_id, window_start, request_count)
  values (current_user_id, current_window, 1)
  on conflict (user_id) do update set
    request_count = case when public.ai_request_windows.window_start < current_window then 1 else public.ai_request_windows.request_count + 1 end,
    window_start = case when public.ai_request_windows.window_start < current_window then current_window else public.ai_request_windows.window_start end
  returning request_count into used;
  return used <= 5;
end;
$$;
revoke all on function public.consume_ai_request() from public;
grant execute on function public.consume_ai_request() to authenticated;

-- Never trust role from user-controlled auth metadata.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, email, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name',''), coalesce(new.email,''), 'salesman')
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

create or replace function public.increment_customer_call_count() returns trigger
language plpgsql security definer set search_path = '' as $$
begin update public.customers set total_calls = total_calls + 1 where id = new.customer_id; return new; end;
$$;
drop trigger if exists calls_increment_customer_count on public.calls;
create trigger calls_increment_customer_count after insert on public.calls for each row execute procedure public.increment_customer_call_count();

alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.calls enable row level security;
alter table public.battle_cards enable row level security;
alter table public.follow_up_tasks enable row level security;
alter table public.deal_events enable row level security;

drop policy if exists "Read own profile or manager profiles" on public.profiles;
create policy "Read own profile or manager profiles" on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "Update own profile name and avatar" on public.profiles;
create policy "Update own profile name and avatar" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- A profile update policy cannot elevate role because clients must never submit role changes.
-- Keep role changes as an admin-only SQL action; client profile update code should whitelist name/avatar_url.

drop policy if exists "Salesmen see own customers; managers see team" on public.customers;
create policy "Salesmen see own customers; managers see team" on public.customers for select to authenticated using (salesman_id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "Salesmen create own customers" on public.customers;
create policy "Salesmen create own customers" on public.customers for insert to authenticated with check (salesman_id = (select auth.uid()));
drop policy if exists "Owners and managers update customers" on public.customers;
create policy "Owners and managers update customers" on public.customers for update to authenticated using (salesman_id = (select auth.uid()) or (select public.is_manager())) with check (salesman_id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "Owners and managers delete customers" on public.customers;
create policy "Owners and managers delete customers" on public.customers for delete to authenticated using (salesman_id = (select auth.uid()) or (select public.is_manager()));

drop policy if exists "Salesmen see own calls; managers see team" on public.calls;
create policy "Salesmen see own calls; managers see team" on public.calls for select to authenticated using (salesman_id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "Salesmen create own calls for accessible customers" on public.calls;
create policy "Salesmen create own calls for accessible customers" on public.calls for insert to authenticated with check (salesman_id = (select auth.uid()) and exists (select 1 from public.customers c where c.id = customer_id and (c.salesman_id = (select auth.uid()) or (select public.is_manager()))));
drop policy if exists "Managers update or delete calls" on public.calls;
create policy "Managers update or delete calls" on public.calls for update to authenticated using ((salesman_id = (select auth.uid()) or (select public.is_manager()))) with check ((salesman_id = (select auth.uid()) or (select public.is_manager())));
drop policy if exists "Managers delete calls" on public.calls;
create policy "Managers delete calls" on public.calls for delete to authenticated using (salesman_id = (select auth.uid()) or (select public.is_manager()));

drop policy if exists "Salesmen manage own follow-up tasks" on public.follow_up_tasks;
create policy "Salesmen manage own follow-up tasks" on public.follow_up_tasks for all to authenticated using (salesman_id=(select auth.uid()) or (select public.is_manager())) with check (salesman_id=(select auth.uid()) or (select public.is_manager()));
drop policy if exists "Salesmen and managers read deal event history" on public.deal_events;
create policy "Salesmen and managers read deal event history" on public.deal_events for select to authenticated using (salesman_id=(select auth.uid()) or (select public.is_manager()));

drop policy if exists "Authenticated users read playbook" on public.battle_cards;
create policy "Authenticated users read playbook" on public.battle_cards for select to authenticated using (true);
drop policy if exists "Managers manage playbook" on public.battle_cards;
create policy "Managers manage playbook" on public.battle_cards for all to authenticated using ((select public.is_manager())) with check ((select public.is_manager()));

grant select on public.profiles to authenticated;
grant update (name, avatar_url) on public.profiles to authenticated;
grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, update, delete on public.calls to authenticated;
grant select, insert, update, delete on public.follow_up_tasks to authenticated;
grant select on public.deal_events to authenticated;

-- Persist the call, customer memory, outcome event, and optional task atomically.
create or replace function public.save_call_memory(p_call jsonb,p_updates jsonb,p_create_task boolean) returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  new_call_id uuid := coalesce(nullif(p_call->>'id','')::uuid,gen_random_uuid());
  customer uuid := nullif(p_call->>'customer_id','')::uuid;
  next_status public.customer_status;
  next_due date;
begin
  if caller is null then raise exception 'Authentication required'; end if;
  insert into public.calls (id,customer_id,salesman_id,audio_url,transcript,summary,interested_score,objection_reason,competitor_name,next_action,pitch_for_next_call,duration_sec,talk_ratio_salesman,created_at)
  values (new_call_id,customer,caller,p_call->>'audio_url',coalesce(p_call->>'transcript',''),coalesce(p_call->>'summary',''),coalesce((p_call->>'interested_score')::integer,50),nullif(p_call->>'objection_reason','')::public.objection_reason,p_call->>'competitor_name',coalesce(p_call->>'next_action',''),coalesce(array(select jsonb_array_elements_text(p_call->'pitch_for_next_call')),'{}'),coalesce((p_call->>'duration_sec')::integer,0),coalesce((p_call->>'talk_ratio_salesman')::integer,50),coalesce((p_call->>'created_at')::timestamptz,now()));
  next_status := nullif(p_updates->>'status','')::public.customer_status;
  next_due := nullif(p_updates->>'follow_up_date','')::date;
  update public.customers set
    interest_tags = case when p_updates ? 'interest_tags' then array(select jsonb_array_elements_text(p_updates->'interest_tags')) else interest_tags end,
    last_issue = coalesce(p_updates->>'last_issue',last_issue),
    status = coalesce(next_status,status),
    status_reason = coalesce(p_updates->>'status_reason',status_reason),
    follow_up_date = coalesce(next_due,follow_up_date),
    sentiment_score = coalesce((p_updates->>'sentiment_score')::integer,sentiment_score),
    deal_value = coalesce((p_updates->>'deal_value')::numeric,deal_value)
  where id=customer;
  if not found then raise exception 'Customer is not available to this account'; end if;
  if p_create_task and next_due is not null then
    insert into public.follow_up_tasks (id,customer_id,salesman_id,source_call_id,title,due_at,priority)
    values (coalesce(nullif(p_updates->>'task_id','')::uuid,gen_random_uuid()),customer,caller,new_call_id,coalesce(nullif(p_call->>'next_action',''),'Follow up with customer'),coalesce(nullif(p_updates->>'task_due_at','')::timestamptz,next_due + time '09:00'),case when coalesce((p_call->>'interested_score')::integer,50)>=75 then 'high' else 'normal' end);
  end if;
  return new_call_id;
end;
$$;
revoke all on function public.save_call_memory(jsonb,jsonb,boolean) from public;
grant execute on function public.save_call_memory(jsonb,jsonb,boolean) to authenticated;
grant select, insert, update, delete on public.battle_cards to authenticated;

insert into public.battle_cards (trigger_keyword,title,what_to_say,what_not_to_say)
select v.trigger_keyword,v.title,v.what_to_say,v.what_not_to_say from (values
 (array['price','expensive','budget','महंगा']::text[],'“Price is too high”','I understand staying within budget matters. If we compare the monthly value and the cost of waiting, would that help you decide?','This is the cheapest you’ll find. Avoid dismissing budget or discounting before understanding the concern.'),
 (array['trust','proof','claim','भरोसा']::text[],'“Can I trust this?”','That’s a fair question. Let me share the written terms and verified outcomes, then we can walk through what is and isn’t covered.','Trust me, it’ll be fine. Never make guarantees that are not in the contract.'),
 (array['competitor','compare','vendor']::text[],'“I’m comparing options”','What are the two or three things you’ll use to compare? I can put the differences side by side.','The other company is worse. Keep it factual and focused on the customer’s criteria.'),
 (array['timing','later','busy']::text[],'“Not right now”','No problem. What would need to change for this to become a priority? Shall I check back on a date that works better?','You’ll miss out if you wait. Respect their timeline and agree a specific next step.')
) as v(trigger_keyword,title,what_to_say,what_not_to_say)
where not exists (select 1 from public.battle_cards b where b.title=v.title);

-- Backfill each existing customer with a baseline stage snapshot when upgrading from an older schema.
insert into public.deal_events (customer_id,salesman_id,from_status,to_status,reason,deal_value,created_at)
select c.id,c.salesman_id,null,c.status,coalesce(nullif(c.status_reason,''),nullif(c.last_issue,'')),c.deal_value,c.created_at
from public.customers c where not exists (select 1 from public.deal_events e where e.customer_id=c.id);

-- Seed realistic demo customers for the first existing salesman profile. For multiple
-- demo workspaces, run a customized seed per profile (phone is globally unique by design).
insert into public.customers (salesman_id,name,phone,city,interest_tags,last_issue,status,follow_up_date,sentiment_score,total_calls)
select p.id, v.name, v.phone, v.city, v.tags, v.issue, v.status::public.customer_status, current_date + v.followup, v.sentiment, v.calls
from (select id from public.profiles where role='salesman' order by created_at limit 1) p
cross join (values
 ('Ramesh Kumar','9876543210','Pune',array['2BHK','Near metro','Home loan']::text[],'Price thoda zyada lag raha hai; wants EMI under ₹35,000.','follow_up',0,78,3),
 ('Priya Sharma','9123456780','Mumbai',array['Term insurance','Family cover','Tax saving']::text[],'Wants claim support proof and policy terms in writing.','interested',1,68,2),
 ('Arjun Mehta','9988776655','Solapur',array['Cloud CRM','Team of 12','Automation']::text[],'Needs to align the team before switching tools.','follow_up',0,86,4),
 ('Sneha Patil','9001122334','Nashik',array['Kitchen remodel','Modular','Warranty']::text[],'Comparing installation timelines with a local competitor.','new',2,59,1),
 ('Vikram Desai','9876501234','Pune',array['Health insurance','Parents','Cashless hospitals']::text[],'Wants cashless hospital list near parents’ home.','cracked',-2,94,5),
 ('Aisha Khan','9012345678','Mumbai',array['Electric scooter','Range','Finance']::text[],'Checking real-world range before deciding.','interested',3,72,2),
 ('Kunal Joshi','9321098765','Thane',array['Business loan','Working capital']::text[],'Timing is not right until the next quarter.','declined',30,31,3),
 ('Meera Iyer','9898989898','Pune',array['Solar rooftop','Subsidy','3kW system']::text[],'Needs clarity on subsidy paperwork and payback period.','follow_up',0,81,3)
) as v(name,phone,city,tags,issue,status,followup,sentiment,calls)
where not exists (select 1 from public.customers c where c.phone=v.phone);

insert into public.follow_up_tasks (customer_id,salesman_id,title,due_at,priority)
select c.id,c.salesman_id,'Follow up: '||coalesce(c.interest_tags[1],c.name),c.follow_up_date + time '09:00',case when c.sentiment_score>=75 then 'high' else 'normal' end
from public.customers c where c.status in ('interested','follow_up')
  and not exists (select 1 from public.follow_up_tasks t where t.customer_id=c.id and t.status='open');

-- Private recording bucket. The first object path segment must be the caller's uid.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('call-recordings','call-recordings',false,26214400,array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/mp4','audio/x-m4a','audio/m4a'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "Users upload own call recordings" on storage.objects;
create policy "Users upload own call recordings" on storage.objects for insert to authenticated with check (bucket_id='call-recordings' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "Users read own call recordings" on storage.objects;
create policy "Users read own call recordings" on storage.objects for select to authenticated using (bucket_id='call-recordings' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select public.is_manager())));
drop policy if exists "Users delete own call recordings" on storage.objects;
create policy "Users delete own call recordings" on storage.objects for delete to authenticated using (bucket_id='call-recordings' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select public.is_manager())));
