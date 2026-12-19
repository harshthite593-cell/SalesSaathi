import { describe, expect, it } from 'vitest';
import { aiAnalysisSchema, authSchema, customerSchema } from './validation';

const validAnalysis={
  summary:'Customer likes the plan but wants a monthly EMI below ₹35,000.',
  customer_interest:['2BHK','Near metro','Home loan'],
  objections:'Price feels high; compare EMI plans.',
  sentiment:78,
  objection_reason:'price' as const,
  competitor_name:null,
  status:'follow_up' as const,
  follow_up_date:'2026-12-26',
  next_action:'Share two loan plans and confirm a site visit.',
  pitch_for_next_call:['Aapka EMI target yaad hai — I have two plans.','Would you like a side-by-side comparison?','Can we book a short visit this Saturday?']
};

describe('input validation',()=>{
  it('accepts valid account credentials',()=>{
    expect(authSchema.safeParse({email:'rep@example.com',password:'correct-horse'}).success).toBe(true);
  });
  it('rejects malformed email and short password',()=>{
    expect(authSchema.safeParse({email:'not-an-email',password:'123'}).success).toBe(false);
  });
  it('accepts a customer with a ten-digit phone number',()=>{
    expect(customerSchema.safeParse({name:'Ramesh Kumar',phone:'9876543210',city:'Pune',interest_tags:['2BHK']}).success).toBe(true);
  });
  it('rejects a non-ten-digit phone number',()=>{
    expect(customerSchema.safeParse({name:'Ramesh Kumar',phone:'12345',city:'Pune',interest_tags:[]}).success).toBe(false);
  });
});

describe('AI response contract',()=>{
  it('accepts an analysis with a real ISO date and three next-call pitches',()=>{
    expect(aiAnalysisSchema.safeParse(validAnalysis).success).toBe(true);
  });
  it('accepts bounded transcript evidence and rejects unsupported evidence payloads',()=>{
    expect(aiAnalysisSchema.safeParse({...validAnalysis,evidence:[{claim:'Price concern',quote:'The monthly payment is too high.'}]}).success).toBe(true);
    expect(aiAnalysisSchema.safeParse({...validAnalysis,evidence:Array.from({length:4},(_,i)=>({claim:`Claim ${i}`,quote:'A real quote'}))}).success).toBe(false);
    expect(aiAnalysisSchema.safeParse({...validAnalysis,evidence:[{claim:'No quote',quote:''}]}).success).toBe(false);
  });
  it('rejects invalid dates, scores, and pitch counts instead of persisting them',()=>{
    expect(aiAnalysisSchema.safeParse({...validAnalysis,follow_up_date:'2026-99-45'}).success).toBe(false);
    expect(aiAnalysisSchema.safeParse({...validAnalysis,sentiment:101}).success).toBe(false);
    expect(aiAnalysisSchema.safeParse({...validAnalysis,pitch_for_next_call:['Only one']}).success).toBe(false);
  });
});
