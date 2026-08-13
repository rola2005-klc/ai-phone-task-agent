# Autonomous Call Agent

An AI assistant that places outbound phone calls and speaks on the user's behalf. The user enters the phone number, the place or person to call, the full background/context, and the desired outcome. The agent calls through Twilio, responds conversationally to what the other person says using OpenAI Realtime, hangs up when the task is done, then returns a transcript and structured result.

This project is designed as a portfolio-ready prototype: it shows a practical agent workflow, real telephony integration, realtime speech handling, tool use, and post-call outcome reporting.

## What I Added

- Task-oriented call form for place, goal, caller details, and success criteria
- Autonomous outbound calling flow for errands such as restaurant reservations, car wash bookings, returns, appointments, and information requests
- Conversational agent instructions that use the user's context to answer follow-up questions and adapt to what the other party says
- Structured `complete_task` tool so the AI must report `success`, `failed`, or `unknown`
- Demo Mode for showing the product flow before spending API or Twilio credits
- Call templates for common errands such as reservations, returns, appointments, and service issues
- Cost and duration guardrails before starting a paid call
- Safety confirmation for low-risk calls only
- Demo/setup mode: the app can start without paid credentials, while real dialing stays disabled until setup is complete
- Post-call result panel with summary, scheduled time, confirmation number, details, confidence, callback status, and next steps
- Stored transcript and final result after the AI hangs up
- `GET /twilio/call-result/:callSid` endpoint for retrieving call results later
- Mobile-friendly PWA metadata so the hosted UI can be added to a phone home screen

## References and Credits

This project builds on and adapts open-source and official voice-agent examples:

- Base repository: [rbarazi/twilio-voice-agent](https://github.com/rbarazi/twilio-voice-agent)
- Twilio sample: [twilio-samples/speech-assistant-openai-realtime-api-python](https://github.com/twilio-samples/speech-assistant-openai-realtime-api-python)
- OpenAI realtime agent patterns: [openai/openai-realtime-agents](https://github.com/openai/openai-realtime-agents)

The original base project demonstrates Twilio Voice, Media Streams, and OpenAI Realtime API integration. This version extends that foundation into a task-completion phone agent with structured outcome tracking.

## Architecture

The system consists of two main components:

1. **Twilio Server** (Port 5050) - Fastify-based WebSocket server that handles:
   - Outbound and incoming phone calls
   - Real-time audio streaming between Twilio and OpenAI
   - Call state management
   - Server-Sent Events for UI updates

2. **Next.js UI** (Port 3000) - Web interface for:
   - Initiating and monitoring calls
   - Viewing live transcripts
   - Tracking tool calls
   - "Listen In" feature for live call audio

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for detailed architecture documentation.

## Quick Start

### Prerequisites

- Node.js 18+ and npm
- OpenAI API key with Realtime API access
- Twilio account with:
  - Account SID
  - Auth Token
  - Phone number
- Public domain with HTTPS (for Twilio webhooks)

### Installation

1. Clone this repository:
```bash
git clone <your-repo-url>
cd twilio-voice-agent
```

2. Install dependencies:
```bash
npm install
```

3. Configure environment variables:
```bash
cp .env.sample .env
```

Edit `.env` and add your credentials before making real phone calls:
```
OPENAI_API_KEY=sk-...
TWILIO_ACCOUNT_SID=ACxxx...
TWILIO_AUTH_TOKEN=xxx...
TWILIO_PHONE_NUMBER=+1234567890
PUBLIC_DOMAIN=your-domain.com
```

You can still run the UI and Demo Mode before adding these values. Real outbound calls return a setup-required message until the environment is complete.

4. Start both servers:
```bash
npm run dev
```

Or start them separately:
```bash
# Terminal 1: UI
npm run ui:dev

# Terminal 2: Twilio Server
npm run server:dev
```

### Cloudflare Tunnel Setup

For production deployment with public HTTPS access:

1. Install Cloudflare Tunnel (cloudflared)
2. Configure tunnel with ingress rules:
   - `/*` → `localhost:3000` (Next.js UI)
   - `/twilio/*` → `localhost:5050` (Twilio Server)

See [docs/CLOUDFLARE_TUNNEL_SETUP.md](docs/CLOUDFLARE_TUNNEL_SETUP.md) for detailed setup.

## Usage

### Making Calls

1. Open the UI at `http://localhost:3000`
2. Configure the call brief:
   - Place or person to call
   - Phone number
   - What the AI should say or do
   - Details the AI can use
   - Success criteria
3. Choose an example brief or run Demo Mode to preview the conversation flow without using paid services
4. Review safety and cost guardrails:
   - Confirm the call is low-risk
   - Set max call duration
   - Check the estimated Twilio + OpenAI cost
5. Optionally adjust advanced voice settings:
   - Voice (alloy, ash, ballad, coral, echo, sage, verse)
   - Temperature (0.0-1.0)
   - Noise reduction (far_field, near_field, off)
   - OpenAI model
6. Click "Start AI Call"
7. Monitor the live transcript, tool calls, and final result
8. Optionally click "Listen In" to hear the call audio

### Using It From a Phone

The UI is mobile-friendly and can be opened from a phone browser.

For local testing, your laptop must stay awake, connected to the internet, and running both the app server and public tunnel. In that setup, the phone is only a remote control for the app; the backend still runs on your laptop.

For everyday use without keeping a laptop open, deploy both the UI and Twilio server to an always-on host and set `PUBLIC_DOMAIN` to that hosted domain. Then open the hosted URL on your phone and add it to the home screen.

### Quick Presets

The UI includes pre-configured presets:
- Restaurant reservation
- Car wash booking
- Return request
- Appointment change
- Service issue

### API Endpoints

**Twilio Server (Port 5050)**

- `POST /twilio/outbound-call` - Initiate outbound call
- `POST /twilio/incoming-call` - Handle incoming calls (TwiML)
- `WS /twilio/media-stream` - WebSocket audio streaming
- `POST /twilio/end-call/:callSid` - End active call
- `WS /twilio/events` - Server-Sent Events for UI
- `WS /twilio/audio-stream/:callSid` - Live audio broadcast
- `GET /twilio/call-result/:callSid` - Retrieve transcript and structured result
- `GET /twilio/health` - Health check

**Next.js Server (Port 3000)**

- `GET /api/models` - List available OpenAI Realtime models

See [docs/twilio-integration.md](docs/twilio-integration.md) for full API documentation.

## Features

### Autonomous Call Agent

This fork adds a task-oriented outbound calling flow for errands like appointment booking, reservation booking, returns, service calls, and information gathering:

- Structured task form for the place, goal, caller details, and success criteria
- `complete_task` tool that forces the agent to report `success`, `failed`, or `unknown`
- Stored call transcript and final result after the call ends
- `GET /twilio/call-result/:callSid` endpoint for retrieving the result later
- UI result panel with summary, confirmed time, confirmation number, details, and next steps

### Dynamic Agent Creation

Agents are created per-call with task-specific instructions:

```typescript
{
  to: "+1234567890",
  task: {
    type: "custom",
    prompt: "Your custom instructions here",
    context: {}
  },
  agentConfig: {
    voice: "verse",
    temperature: 0.8,
    noiseReduction: "far_field",
    model: "gpt-realtime"
  }
}
```

### Tool Execution

Built-in `end_call` tool allows AI to terminate calls:

```typescript
// AI can call this when task is complete
end_call({ reason: "Task completed successfully" })
```

### Noise Reduction

Configure audio noise reduction for phone environments:
- `far_field` - Recommended for phone calls (default)
- `near_field` - For close microphones
- `off` - Disable noise reduction

### Listen In Feature

Monitor live call audio in your browser via WebSocket streaming with real-time G.711 μ-law decoding and playback.

## Project Structure

```
twilio-voice-agent/
├── server/              # Fastify server (port 5050)
│   ├── routes/          # API endpoints and WebSocket handlers
│   ├── agents/          # Agent configurations
│   ├── services/        # Twilio client and call management
│   ├── types/           # TypeScript interfaces
│   └── utils/           # Logger and utilities
├── ui/                  # Next.js app (port 3000)
│   └── app/
│       ├── api/         # API routes
│       └── page.tsx     # Main UI component
├── docs/                # Documentation
├── scripts/             # Helper scripts
├── package.json         # Dependencies and scripts
└── README.md            # This file
```

## Development Scripts

```bash
# Development
npm run dev              # Start both UI and server
npm run ui:dev           # Start UI only
npm run server:dev       # Start server only

# Production
npm run build            # Build UI for production
npm run start            # Start both in production mode
npm run ui:start         # Start UI in production
npm run server:start     # Start server in production

# Testing
npm run call             # Test call script
npm run call:reminder    # Test appointment reminder
npm run call:survey      # Test survey call
```

## Testing

See [docs/twilio-testing-guide.md](docs/twilio-testing-guide.md) for:
- Local testing procedures
- End-to-end testing
- Debugging guides
- Performance testing
- Example curl commands

## Configuration

### Voice Options

- `alloy` - Neutral voice
- `ash` - Conversational
- `ballad` - Expressive
- `coral` - Warm
- `echo` - Male voice
- `sage` - Clear
- `verse` - Default

### Task Types

- `custom` - Free-form custom task
- `appointment_reminder` - Appointment confirmations
- `survey` - Customer surveys
- `notification` - Information delivery

### Audio Settings

- **Temperature**: 0.0 (focused) to 1.0 (creative)
- **Noise Reduction**: far_field, near_field, off
- **Codec**: G.711 μ-law (8kHz) ↔ PCM16 (24kHz)

## Troubleshooting

### Common Issues

1. **Call not connecting**
   - Check Twilio credentials in `.env`
   - Verify PUBLIC_DOMAIN is accessible
   - Check Cloudflare Tunnel is running

2. **No audio**
   - Verify WebSocket connection in browser console
   - Check microphone permissions
   - Ensure noise reduction is configured

3. **Transcript not appearing**
   - Check Server-Sent Events connection
   - Verify callSid matches active call
   - Check browser console for errors

### Debug Mode

Enable detailed logging:
```bash
LOG_LEVEL=debug npm run server:dev
```

## Performance

- **Target Latency**: <200ms end-to-end
- **Concurrent Calls**: No artificial limits
- **Memory per Call**: ~10MB
- **CPU**: Minimal (I/O bound)

## Future Enhancements

- Multi-instance deployment with Redis
- Call recording and storage
- Analytics and metrics dashboard
- Custom tool integration
- Multi-language support

See [docs/FUTURE_IMPROVEMENTS.md](docs/FUTURE_IMPROVEMENTS.md) for the roadmap.

## License

See [LICENSE](LICENSE) file for details.

## Support

For issues and questions:
- Check [docs/](docs/) directory for detailed documentation
- Review [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system design
- See [docs/twilio-testing-guide.md](docs/twilio-testing-guide.md) for debugging

## Contributing

This is a demonstration project. Feel free to fork and customize for your use case.
