export interface OutboundTask {
  type: 'appointment_booking' | 'appointment_reminder' | 'survey' | 'notification' | 'custom';
  prompt: string;
  context?: Record<string, unknown>;
}

export interface AgentConfig {
  voice?: string;
  temperature?: number;
  noiseReduction?: 'near_field' | 'far_field' | 'off';
  model?: string;
}

export interface OutboundCallRequest {
  to: string;
  task: OutboundTask;
  agentConfig?: AgentConfig;
}

export interface OutboundCallResponse {
  success: boolean;
  callSid?: string;
  status?: string;
  estimatedDuration?: string;
  error?: string;
  code?: string;
}

export interface TranscriptEntry {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
}

export interface CallResult {
  outcome: 'success' | 'failed' | 'unknown';
  summary: string;
  details?: Record<string, unknown>;
  whoAnswered?: string;
  businessName?: string;
  requestedAction?: string;
  finalOutcome?: string;
  confirmationNumber?: string;
  scheduledFor?: string;
  priceOrFee?: string;
  callbackNeeded?: boolean;
  confidence?: 'high' | 'medium' | 'low';
  nextSteps?: string[];
  reason?: string;
  completedAt: Date;
}

export interface CallMetadata {
  callSid: string;
  to: string;
  task: OutboundTask;
  agentConfig?: AgentConfig;
  startedAt: Date;
  endedAt?: Date;
  status: 'initiated' | 'in-progress' | 'completed' | 'failed';
  transcript: TranscriptEntry[];
  result?: CallResult;
}
