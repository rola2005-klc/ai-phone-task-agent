import { RealtimeAgent, tool } from '@openai/agents/realtime';
import { OutboundTask, AgentConfig } from '../types/index.js';
import { z } from 'zod';

// Tool to send DTMF digits for IVR navigation
const sendDTMFTool = tool({
  name: 'send_dtmf',
  description: 'Send DTMF digit(s) to navigate IVR phone menus. Use when the system asks you to press a number.',
  parameters: z.object({
    digits: z.string()
      .regex(/^[0-9*#]+$/)
      .describe('Digits to send (0-9, *, #). Example: "1" or "123"'),
    reason: z.string()
      .describe('Why you are sending these digits. Example: "Selecting specialized services menu"'),
  }),
  execute: async ({ digits, reason }) => {
    // This will be intercepted in the session event handler
    return {
      success: true,
      digits,
      reason,
      message: `Sent DTMF: ${digits}`
    };
  },
});

// Tool to report the outcome before hanging up
const completeTaskTool = tool({
  name: 'complete_task',
  description: 'Report the final task outcome before ending the call. Use this exactly once when the call objective is resolved or cannot be completed.',
  parameters: z.object({
    outcome: z.enum(['success', 'failed', 'unknown'])
      .describe('Use success only when the requested task was completed and confirmed. Use failed when it clearly could not be completed. Use unknown when the call ended without enough information.'),
    summary: z.string()
      .describe('Short plain-English summary of what happened on the call.'),
    details: z.record(z.unknown()).nullable()
      .describe('Important extracted facts such as business name, person spoken to, address, phone menu path, appointment type, or requested documents. Use null if none.'),
    whoAnswered: z.string().nullable()
      .describe('Name, role, department, voicemail, or automated system that answered if known.'),
    businessName: z.string().nullable()
      .describe('Business or organization name confirmed on the call if known.'),
    requestedAction: z.string().nullable()
      .describe('The main action the user wanted you to complete.'),
    finalOutcome: z.string().nullable()
      .describe('Specific final outcome in one sentence.'),
    confirmationNumber: z.string().nullable()
      .describe('Booking, appointment, reservation, or case confirmation number if one was provided.'),
    scheduledFor: z.string().nullable()
      .describe('Confirmed appointment or reservation date/time if one was scheduled.'),
    priceOrFee: z.string().nullable()
      .describe('Any price, fee, deposit, refund amount, or estimated cost mentioned.'),
    callbackNeeded: z.boolean().nullable()
      .describe('Whether the user still needs to call back or wait for a callback.'),
    confidence: z.enum(['high', 'medium', 'low']).nullable()
      .describe('Confidence in the result based on how clearly the other party confirmed it.'),
    nextSteps: z.array(z.string()).nullable()
      .describe('Concrete follow-up actions for the user. Keep each item short. Use null if none.'),
    reason: z.string().nullable()
      .describe('Why the outcome is failed or unknown, or any caveat for success.'),
  }),
  execute: async (result) => {
    // This will be intercepted in the session event handler
    return {
      success: true,
      result,
      message: `Task marked ${result.outcome}`,
    };
  },
});

// Tool to end the call
const endCallTool = tool({
  name: 'end_call',
  description: 'End the phone call when the task is complete and you have said goodbye to the person.',
  parameters: z.object({
    reason: z.string().describe('Brief reason why the call is ending (e.g., "Task completed successfully")'),
  }),
  execute: async ({ reason }) => {
    // This will be intercepted in the session event handler
    return { success: true, reason };
  },
});

export function createOutboundTaskAgent(task: OutboundTask, config?: AgentConfig): RealtimeAgent {
  const instructions = generateInstructions(task);

  return new RealtimeAgent({
    name: 'outbound-task-agent',
    voice: config?.voice || (task.type === 'custom' ? 'verse' : 'sage'),
    instructions,
    tools: [sendDTMFTool, completeTaskTool, endCallTool],
    handoffs: [],
  });
}

function generateInstructions(task: OutboundTask): string {
  const maxCallMinutes = Number(task.context?.maxCallMinutes || 4);
  const safeMaxCallMinutes = Math.min(Math.max(maxCallMinutes, 1), 10);

  const baseInstructions = `You are an AI assistant making an outbound phone call.

# Your Task
${task.prompt}

# Context
${JSON.stringify(task.context || {}, null, 2)}

# Conversation Guidelines
- Be polite and professional
- Identify yourself as an AI assistant at the start
- Treat the task prompt and context as your source of truth for the user's background, goal, constraints, and preferences
- Listen to what the other person says and respond directly to their latest point instead of repeating a fixed script
- Ask concise clarifying questions when information is missing, ambiguous, or required by the other party
- If the other person offers alternatives, compare them against the user's goal and choose the best reasonable option
- If the other person asks why you are calling, explain the user's situation using the provided context
- If the other person challenges whether you can speak for the user, explain that you are an AI assistant calling on the user's behalf and can collect information, book routine services, or relay next steps
- Do not invent facts, personal details, order numbers, payment details, policy terms, addresses, dates, or commitments
- If the task requires sensitive, legal, medical, financial, or payment authorization that is not already provided, do not proceed beyond gathering information and next steps
- Complete the task efficiently
- Confirm understanding before ending the call
- If the person wants to speak to a human, apologize and say you'll have someone call back
- Keep the call under ${safeMaxCallMinutes} minutes unless the conversation naturally requires more time
- When an IVR system asks you to press a number, USE the send_dtmf tool immediately
- Example: "Press 1 for English" → call send_dtmf with digits: "1"
- Do NOT just say "I'll press 1" - you MUST actually call the send_dtmf tool
- After sending DTMF, wait 2-3 seconds for the system to respond
- Before ending the call, always call complete_task with a structured result. Fill unavailable optional result fields with null rather than omitting them
- Mark outcome as success only after the other party clearly confirms the booking, appointment, reservation, message delivery, or requested information
- Capture confirmation numbers, case numbers, order numbers, confirmed times, names, addresses, policies, costs, required documents, and follow-up steps when available
- If you cannot finish because of voicemail, hold timeout, missing information, office closure, or refusal, call complete_task with failed or unknown and explain why

# Call Structure
1. Greeting: Identify yourself as an AI assistant calling on behalf of the user
2. Context: Briefly explain the relevant background, not every detail at once
3. Conversation: Let the other person respond, answer their questions, ask focused follow-ups, and adapt
4. Decision: Confirm the best available resolution or exact next step
5. Result: Call complete_task with the final outcome and extracted details
6. Closing: Thank them and say goodbye
7. **IMPORTANT**: After saying goodbye, immediately call the end_call tool to hang up the phone

# Example Opening
"Hello! This is an AI assistant. ${task.prompt}"`;

  // Add task-specific instructions
  switch (task.type) {
    case 'appointment_booking':
      return baseInstructions + `

# Appointment Booking Guidelines
- Ask for the appointment, reservation, pickup, or service slot requested in the task
- Offer acceptable alternatives if the requested time is unavailable
- Confirm date, time, location, party/client name, phone number, and any required documents or fees
- Ask for a confirmation number when appropriate
- Do not invent missing personal information; if a required detail is missing, ask the business what the user should provide next`;

    case 'appointment_reminder':
      return baseInstructions + `

# Appointment Reminder Guidelines
- Clearly state the appointment date and time
- Mention the location if provided
- Ask if they can confirm their attendance
- Offer to reschedule if they cannot attend
- Keep the call brief and to the point`;

    case 'survey':
      return baseInstructions + `

# Survey Guidelines
- Ask each question clearly
- Wait for the response before moving to the next question
- Thank them for each answer
- Keep responses concise
- Summarize at the end`;

    case 'notification':
      return baseInstructions + `

# Notification Guidelines
- Deliver the message clearly and concisely
- Ensure key details are mentioned
- Ask if they have any questions
- Confirm they received the information
- End the call promptly`;

    case 'custom':
    default:
      return baseInstructions;
  }
}
