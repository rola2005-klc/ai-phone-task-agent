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
    details: z.record(z.unknown()).optional()
      .describe('Important extracted facts such as business name, person spoken to, address, phone menu path, appointment type, or requested documents.'),
    confirmationNumber: z.string().optional()
      .describe('Booking, appointment, reservation, or case confirmation number if one was provided.'),
    scheduledFor: z.string().optional()
      .describe('Confirmed appointment or reservation date/time if one was scheduled.'),
    nextSteps: z.array(z.string()).optional()
      .describe('Concrete follow-up actions for the user. Keep each item short.'),
    reason: z.string().optional()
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
  const baseInstructions = `You are an AI assistant making an outbound phone call.

# Your Task
${task.prompt}

# Context
${JSON.stringify(task.context || {}, null, 2)}

# Guidelines
- Be polite and professional
- Identify yourself as an AI assistant at the start
- Complete the task efficiently
- Confirm understanding before ending the call
- If the person wants to speak to a human, apologize and say you'll have someone call back
- Keep the call under 2 minutes unless the conversation naturally extends
- When an IVR system asks you to press a number, USE the send_dtmf tool immediately
- Example: "Press 1 for English" → call send_dtmf with digits: "1"
- Do NOT just say "I'll press 1" - you MUST actually call the send_dtmf tool
- After sending DTMF, wait 2-3 seconds for the system to respond
- Before ending the call, always call complete_task with a structured result
- Mark outcome as success only after the other party clearly confirms the booking, appointment, reservation, message delivery, or requested information
- Capture confirmation numbers, confirmed times, names, addresses, costs, required documents, and follow-up steps when available
- If you cannot finish because of voicemail, hold timeout, missing information, office closure, or refusal, call complete_task with failed or unknown and explain why

# Call Structure
1. Greeting: "Hello, this is an AI assistant calling on behalf of the company."
2. Purpose: Clearly state why you're calling
3. Execute: Complete the task
4. Confirmation: Confirm the person understood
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
