import { FastifyInstance } from 'fastify';
import { getMissingEnvVars } from '../utils/env.js';

export async function healthRoutes(fastify: FastifyInstance) {
  fastify.get('/twilio/health', async () => {
    const missingEnvVars = getMissingEnvVars();

    return {
      status: 'ok',
      readyForRealCalls: missingEnvVars.length === 0,
      mode: missingEnvVars.length === 0 ? 'live' : 'demo',
      missingEnvVars,
      timestamp: new Date().toISOString(),
    };
  });
}
