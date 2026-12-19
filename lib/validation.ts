import { z } from 'zod';
export const phoneSchema = z.string().regex(/^\d{10}$/, 'Enter a valid 10-digit phone number');
export const authSchema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(8, 'Use at least 8 characters') });
export const customerSchema = z.object({ name: z.string().min(2), phone: phoneSchema, city: z.string().min(2), interest_tags: z.array(z.string()).default([]) });
export const aiAnalysisSchema = z.object({
  summary: z.string().min(1), customer_interest: z.array(z.string()).min(1).max(5), objections: z.string().default(''), sentiment: z.number().int().min(0).max(100),
  objection_reason: z.enum(['price','trust','timing','competitor','not_interested','other']).nullable(), competitor_name: z.string().nullable(),
  evidence: z.array(z.object({claim:z.string().min(1).max(240),quote:z.string().min(1).max(500)})).max(3).default([]),
  status: z.enum(['new','interested','follow_up','cracked','declined']), follow_up_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use an ISO date').refine(value => { const date = new Date(`${value}T00:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === value; }, 'Use a real calendar date'), next_action: z.string().min(1), pitch_for_next_call: z.array(z.string().min(1)).length(3)
});
