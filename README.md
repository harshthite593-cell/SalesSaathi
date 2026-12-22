# DealYaad AI — Sales Memory Co-Pilot

A polished sales workspace for remembering customer conversations, generating thoughtful follow-ups, and spotting patterns in the pipeline. Built with Next.js 15 App Router, TypeScript, Tailwind CSS, shadcn-style accessible primitives, Framer Motion, Lucide, Recharts, Supabase, OpenAI, Zod, React Hook Form, and date-fns.

**Security note:** the brief requested Next.js 14, but its latest release is affected by current security advisories. This implementation uses patched Next.js 15.5.31 (compatible with React 18) rather than shipping a known-vulnerable framework version.

## What’s included

- Responsive dashboard and an action center: AI-suggested reminders, overdue follow-ups, one-tap completion, and next-day snoozing.
- Customer catalog with search, status filtering, sentiment, and a per-customer call timeline.
- Audio analysis flow for MP3/WAV/M4A recordings up to 25 MB (or a pasted transcript): Whisper transcription, structured analysis, transcript evidence quotes, and memory/pitch summaries in Hinglish.
- Live call co-pilot (`/live?customer=…`, opened from “Listen live” on a customer page): listens through the device microphone in ~7-second chunks, transcribes in near real time, and suggests what to say next using the customer’s memory and playbook; the call can be saved as a memory when you stop.
- Customer stage confirmation with reason/deal value history; analytics use recorded stage-change events for period trends and decline-reason learning.
- Manager analytics, sales objection playbook, and validated email sign-in/sign-up.
- Supabase schema with profiles, customers, calls, tasks, deal-stage event history, battle cards, role-aware RLS, atomic call/task persistence, and realistic seed data.
- Local demo mode when Supabase is not configured. Demo customer edits are stored in the browser; AI processing is unavailable without Supabase authentication. The upload review presents evidence quotes and allows the user to opt into applying the suggested stage and creating a reminder.

## Run locally

1. Install Node.js 20 or later.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Copy `.env.example` to `.env.local` and fill in your project URL, Supabase anon key, and server-only OpenAI API key.
4. In the Supabase SQL editor, run `supabase/schema.sql`. The script creates the tables, indexes, RLS policies, user-profile trigger, call counter, private `call-recordings` Storage bucket and policies, per-user AI request limiter, playbook cards, and example customers for the first existing salesman profile. Create/sign up a user first, then rerun the seed section if you want sample rows assigned to that user.
5. Start the app:

   ```bash
   npm run dev
   ```

   Visit [http://localhost:3000](http://localhost:3000).

Without Supabase settings, the app starts with eight local sample customers and browser-local changes. AI analysis is intentionally disabled until Supabase authentication is configured, so an OpenAI key cannot be used by unauthenticated visitors.

## Environment variables

| Variable | Where it is used | Required for |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser Supabase client | Authentication and database persistence |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser Supabase client | Authentication and database persistence |
| `OPENAI_API_KEY` | Server only (`/api/analyze`, `/api/live/*`) | Chat analysis and live coaching |
| `OPENAI_BASE_URL`, `OPENAI_ANALYSIS_MODEL`, `OPENAI_COACH_MODEL` | Server only, optional | Point analysis/coaching at any OpenAI-compatible provider |
| `OPENAI_TRANSCRIBE_BASE_URL`, `OPENAI_TRANSCRIBE_API_KEY`, `OPENAI_TRANSCRIBE_MODEL` | Server only, optional | Separate transcription provider (e.g. Groq Whisper); defaults to the main OpenAI settings |

Never expose the OpenAI key with a `NEXT_PUBLIC_` prefix. Never put a Supabase service-role key in browser code. API requests are validated server-side; database access relies on Supabase RLS.

## Supabase notes

- New users are assigned the `salesman` role by the database trigger, regardless of client-supplied metadata.
- To grant manager access, use a trusted admin session / SQL editor, for example:

  ```sql
  update public.profiles set role = 'manager' where email = 'manager@yourcompany.com';
  ```

- RLS scopes salesmen to their own customer and call records; manager reads are team-wide. Review `supabase/schema.sql` before production use and adapt retention, consent, access, and storage policies to your organization.
- Customer phone is globally unique, as requested. If the same phone should be allowed in separate tenants, change the uniqueness model before launch.

## AI processing and privacy

`POST /api/analyze` requires a valid Supabase access token, accepts a bounded JSON request for a recording uploaded directly to private Storage (avoiding Vercel’s function body limit), validates ownership and file type/size, transcribes with Whisper, and validates GPT JSON with Zod before returning it. The database-backed limiter caps a user at five analysis requests per minute. Call transcripts, generated memories, and the original recording are persisted to Supabase for signed-in users; recordings are stored in the private `call-recordings` bucket under the user’s ID. In local demo mode, edits are kept in browser local storage and audio analysis is disabled. Only process recordings for which you have appropriate consent and rights.

The live co-pilot uses `POST /api/live/transcribe` (authenticated short audio chunks, not stored) and `POST /api/live/coach` (authenticated transcript context to the chat model). It requires microphone permission and a secure context (localhost or HTTPS). Only the transcript you explicitly save becomes a call memory.

AI output can be wrong. Salespeople should review follow-up dates, sentiment, and suggestions before contacting a customer. Do not use generated scores as automated decisions about customers.

## Checks and deployment

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Deploy to Vercel by importing the repository, setting the three environment variables in Project Settings, running `supabase/schema.sql` in the target Supabase project, then deploying. The OpenAI key must remain a server environment variable. Configure production auth redirect URLs in Supabase and test RLS with both a salesman and a manager before onboarding a team.
