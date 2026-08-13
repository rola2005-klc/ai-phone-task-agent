import { CallMetadata, CallResult, TranscriptEntry } from '../types/index.js';

class CallManager {
  private calls: Map<string, CallMetadata> = new Map();

  addCall(metadata: CallMetadata): void {
    this.calls.set(metadata.callSid, metadata);
  }

  getCall(callSid: string): CallMetadata | undefined {
    return this.calls.get(callSid);
  }

  updateCallStatus(
    callSid: string,
    status: CallMetadata['status']
  ): void {
    const call = this.calls.get(callSid);
    if (call) {
      call.status = status;
      if (status === 'completed' || status === 'failed') {
        call.endedAt = new Date();
      }
    }
  }

  addTranscript(callSid: string, entry: Omit<TranscriptEntry, 'timestamp'>): void {
    const call = this.calls.get(callSid);
    if (call) {
      call.transcript.push({
        ...entry,
        timestamp: new Date(),
      });
    }
  }

  completeTask(callSid: string, result: Omit<CallResult, 'completedAt'>): void {
    const call = this.calls.get(callSid);
    if (call) {
      call.result = {
        ...result,
        completedAt: new Date(),
      };
    }
  }

  finalizeCall(callSid: string): CallMetadata | undefined {
    const call = this.calls.get(callSid);
    if (!call) {
      return undefined;
    }

    call.status = call.result?.outcome === 'failed' ? 'failed' : 'completed';
    call.endedAt = new Date();

    if (!call.result) {
      call.result = {
        outcome: 'unknown',
        summary: 'The call ended before the agent reported a structured result.',
        details: {},
        nextSteps: ['Review the transcript manually.'],
        completedAt: new Date(),
      };
    }

    return call;
  }

  removeCall(callSid: string): void {
    this.finalizeCall(callSid);
  }

  getActiveCalls(): CallMetadata[] {
    return Array.from(this.calls.values()).filter(
      (call) => call.status === 'initiated' || call.status === 'in-progress'
    );
  }

  getCallCount(): number {
    return this.getActiveCalls().length;
  }
}

export const callManager = new CallManager();
