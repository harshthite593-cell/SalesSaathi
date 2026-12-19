export type CustomerStatus = 'new' | 'interested' | 'follow_up' | 'cracked' | 'declined';
export type ObjectionReason = 'price' | 'trust' | 'timing' | 'competitor' | 'not_interested' | 'other';
export interface CallRecord {
  id: string; customer_id: string; salesman_id: string; audio_url?: string | null; transcript: string; summary: string;
  interested_score: number; objection_reason: ObjectionReason | null; competitor_name?: string | null; next_action: string;
  pitch_for_next_call: string[]; duration_sec: number; talk_ratio_salesman: number; created_at: string;
}
export interface Customer {
  id: string; salesman_id: string; name: string; phone: string; city: string; interest_tags: string[]; last_issue: string;
  status: CustomerStatus; follow_up_date: string; sentiment_score: number; total_calls: number; created_at: string; calls?: CallRecord[];
}
export interface BattleCard { id: string; trigger_keyword: string[]; title: string; what_to_say: string; what_not_to_say: string; }
