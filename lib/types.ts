export type CustomerStatus = 'new' | 'interested' | 'follow_up' | 'cracked' | 'declined';
export type ObjectionReason = 'price' | 'trust' | 'timing' | 'competitor' | 'not_interested' | 'other';
export type FollowUpTaskStatus = 'open' | 'completed';
export interface CallRecord {
  id: string; customer_id: string; salesman_id: string; audio_url?: string | null; transcript: string; summary: string;
  interested_score: number; objection_reason: ObjectionReason | null; competitor_name?: string | null; next_action: string;
  pitch_for_next_call: string[]; duration_sec: number; talk_ratio_salesman: number; created_at: string;
}
export interface DealEvent {
  id: string; customer_id: string; salesman_id: string; from_status: CustomerStatus | null; to_status: CustomerStatus;
  reason: string | null; deal_value: number | null; created_at: string;
}
export interface FollowUpTask {
  id: string; customer_id: string; salesman_id: string; title: string; due_at: string;
  status: FollowUpTaskStatus; priority: 'normal' | 'high'; source_call_id?: string | null; completed_at?: string | null; created_at: string;
}
export interface Customer {
  id: string; salesman_id: string; name: string; phone: string; city: string; interest_tags: string[]; last_issue: string;
  status: CustomerStatus; status_reason?: string; deal_value?: number | null; follow_up_date: string; sentiment_score: number; total_calls: number; created_at: string;
  calls?: CallRecord[]; deal_events?: DealEvent[];
}
export interface BattleCard { id: string; trigger_keyword: string[]; title: string; what_to_say: string; what_not_to_say: string; }
