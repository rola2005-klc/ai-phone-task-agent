import { FastifyInstance } from 'fastify';
import { callManager } from '../services/call-manager.js';

export async function callResultRoutes(fastify: FastifyInstance) {
  fastify.get<{ Params: { callSid: string } }>(
    '/twilio/call-result/:callSid',
    async (request, reply) => {
      const call = callManager.getCall(request.params.callSid);

      if (!call) {
        return reply.code(404).send({
          success: false,
          error: 'Call not found',
          code: 'CALL_NOT_FOUND',
        });
      }

      return reply.send({
        success: true,
        callSid: call.callSid,
        to: call.to,
        status: call.status,
        startedAt: call.startedAt,
        endedAt: call.endedAt,
        task: call.task,
        result: call.result,
        transcript: call.transcript,
      });
    }
  );
}
