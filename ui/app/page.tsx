"use client";

import { useState, useRef, useEffect } from "react";

interface TranscriptItem {
  timestamp: string;
  speaker: "ai" | "user";
  text: string;
}

interface ToolCall {
  timestamp: string;
  name: string;
  arguments: Record<string, unknown>;
}

interface CallResult {
  outcome: "success" | "failed" | "unknown";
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
  confidence?: "high" | "medium" | "low";
  nextSteps?: string[];
  reason?: string;
  completedAt?: string;
}

interface ModelInfo {
  id: string;
  created: number;
  owned_by: string;
  description?: string;
}

interface BriefTemplate {
  title: string;
  place: string;
  goal: string;
  facts: string;
  success: string;
}

const BRIEF_TEMPLATES: BriefTemplate[] = [
  {
    title: "Restaurant reservation",
    place: "Restaurant",
    goal:
      "Make a dinner reservation for 2 people this Friday at 7:00 PM. If 7:00 PM is unavailable, ask for 6:30 PM or 7:30 PM.",
    facts:
      "Use my name for the reservation. Ask whether there is a confirmation number.",
    success:
      "Success means the restaurant confirms the reservation date, time, party size, and reservation name.",
  },
  {
    title: "Car wash booking",
    place: "Car wash",
    goal:
      "Call to ask whether they have any car wash appointments available tomorrow afternoon. If yes, book the earliest available full-service wash.",
    facts:
      "Ask for the price, estimated duration, address, and whether I need to bring anything.",
    success:
      "Success means the appointment is booked or they clearly explain availability, price, and how to come in.",
  },
  {
    title: "Return request",
    place: "Store customer service",
    goal:
      "Call about a return. Explain that I bought an item recently, want to return it, and need to know the return window, required receipt or order number, and whether I can return it in store.",
    facts:
      "Use the order number, purchase date, item name, and reason for return if I provide them in the brief.",
    success:
      "Success means they explain the return policy and the exact next step, or they create a return case.",
  },
  {
    title: "Appointment change",
    place: "Clinic or office",
    goal:
      "Call to reschedule an existing appointment. Ask for the earliest available alternative time next week and confirm the new date, time, location, and any cancellation fee.",
    facts:
      "Use my name, appointment type, original appointment date, and preferred time windows if I provide them.",
    success:
      "Success means the appointment is rescheduled or they clearly explain how I can reschedule.",
  },
  {
    title: "Service issue",
    place: "Service provider",
    goal:
      "Call about a service problem. Explain what happened, ask what they can do to fix it, and request a timeline or case number.",
    facts:
      "Use account number, address, service date, photos, or previous case number if I provide them.",
    success:
      "Success means they create a case, provide a fix timeline, or clearly explain the next step.",
  },
];

export default function TwilioPage() {
  const [phoneNumber, setPhoneNumber] = useState("");
  const [placeToCall, setPlaceToCall] = useState("");
  const [callGoal, setCallGoal] = useState(
    "Explain the situation using the background I provide, answer their questions, ask the right follow-ups, and finish the task without asking me to speak unless absolutely necessary."
  );
  const [callerInfo, setCallerInfo] = useState("");
  const [successCriteria, setSuccessCriteria] = useState(
    "Success means the other party clearly answers the request, completes the booking/service/return, or explains the exact next step."
  );
  const [taskPrompt, setTaskPrompt] = useState(
    ""
  );
  const taskType = "custom";
  const [voice, setVoice] = useState("verse");
  const [temperature, setTemperature] = useState(0.8);
  const [noiseReduction, setNoiseReduction] = useState<
    "near_field" | "far_field" | "off"
  >("far_field");
  const [model, setModel] = useState("gpt-realtime");
  const [maxCallMinutes, setMaxCallMinutes] = useState(4);
  const [safetyConfirmed, setSafetyConfirmed] = useState(false);
  const [availableModels, setAvailableModels] = useState<ModelInfo[]>([]);
  const [isCallActive, setIsCallActive] = useState(false);
  const [currentCallSid, setCurrentCallSid] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [toolCalls, setToolCalls] = useState<ToolCall[]>([]);
  const [callResult, setCallResult] = useState<CallResult | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [isListening, setIsListening] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioStreamRef = useRef<WebSocket | null>(null);

  // Get API base URL - use relative path for Cloudflare Tunnel routing
  const getApiBaseUrl = () => {
    if (typeof window !== "undefined") {
      return window.location.origin;
    }
    // Fallback for SSR - use environment variable if available
    return process.env.NEXT_PUBLIC_API_URL || "";
  };

  const getWsBaseUrl = () => {
    if (typeof window !== "undefined") {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      return `${protocol}//${window.location.host}`;
    }
    // Fallback for SSR
    return process.env.NEXT_PUBLIC_WS_URL || "";
  };

  // Validate phone number format
  const isValidPhoneNumber = (phone: string): boolean => {
    // E.164 format: +[country code][number] (10-15 digits total)
    return /^\+\d{10,15}$/.test(phone);
  };

  const estimatedTwilioCost = maxCallMinutes * 0.0184;
  const estimatedOpenAIMin = maxCallMinutes * 0.08;
  const estimatedOpenAIMax = maxCallMinutes * 0.25;

  const applyTemplate = (template: BriefTemplate) => {
    setPlaceToCall(template.place);
    setCallGoal(template.goal);
    setCallerInfo(template.facts);
    setSuccessCriteria(template.success);
  };

  const buildTaskPrompt = () => {
    const sections = [
      "You are making a real outbound phone call on behalf of the user.",
      placeToCall ? `Place to call: ${placeToCall}` : "",
      `Goal: ${callGoal}`,
      callerInfo ? `User/caller details to use when asked: ${callerInfo}` : "",
      `Success criteria: ${successCriteria}`,
      taskPrompt ? `Extra instructions: ${taskPrompt}` : "",
      "Be transparent that you are an AI assistant calling on behalf of the user.",
      "This is an autonomous call: you should speak with the other party yourself, handle ordinary questions, and should not ask the user to take over unless legally or technically required.",
      "Use the user's background and context to handle the task, whether it is a restaurant reservation, car wash booking, return request, appointment, refund question, service change, or information request.",
      "Confirm important details such as date, time, address, names, policy, costs, confirmation numbers, case numbers, and next steps when relevant.",
      "Do not make up missing personal information. If required information is missing, ask what the user should provide next.",
      `Keep the call under ${maxCallMinutes} minutes. If the task is not done by then, collect the best next step and end politely.`,
      "Do not make payments, provide full payment card details, give SSNs, handle emergencies, provide legal or medical advice, or make high-risk commitments.",
      "Before hanging up, report the outcome with complete_task, then say goodbye and call end_call.",
    ].filter(Boolean);

    return sections.join("\n\n");
  };

  // Fetch available models on mount
  useEffect(() => {
    const fetchModels = async () => {
      try {
        const response = await fetch("/api/models");
        const data = await response.json();
        if (data.models && data.models.length > 0) {
          setAvailableModels(data.models);
          addLog(`Loaded ${data.models.length} available models`);
        }
      } catch (error) {
        console.error("Failed to fetch models:", error);
        // Fallback to default models
        setAvailableModels([
          {
            id: "gpt-realtime",
            created: 0,
            owned_by: "openai",
            description: "Latest realtime model",
          },
          {
            id: "gpt-4o-realtime-preview-2025-06-03",
            created: 0,
            owned_by: "openai",
            description: "GPT-4o Realtime (2025-06-03)",
          },
        ]);
      }
    };
    fetchModels();
  }, []);

  const addLog = (message: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setLogs((prev) => [...prev, `[${timestamp}] ${message}`]);
  };

  const initiateCall = async () => {
    try {
      addLog("Initiating call...");
      setTranscript([]);
      setToolCalls([]);
      setCallResult(null);

      const finalPrompt = buildTaskPrompt();
      const response = await fetch(
        `${getApiBaseUrl()}/twilio/outbound-call`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: phoneNumber,
            task: {
              type: taskType,
              prompt: finalPrompt,
              context: {
                placeToCall,
                callGoal,
                callerInfo,
                successCriteria,
                maxCallMinutes,
              },
            },
            agentConfig: {
              voice,
              temperature,
              noiseReduction,
              model,
            },
          }),
        }
      );

      const data = await response.json();
      if (data.success) {
        setCurrentCallSid(data.callSid);
        setIsCallActive(true);
        addLog(`Call initiated: ${data.callSid}`);

        // Start listening for call events via SSE
        startEventStream(data.callSid);
      } else {
        addLog(`Call failed: ${data.error || "Unknown error"}`);
      }
    } catch (error) {
      addLog(
        `Error: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  };

  const startEventStream = (callSid: string) => {
    // Close existing connection
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    // Connect to WebSocket for real-time events
    const ws = new WebSocket(
      `${getWsBaseUrl()}/twilio/events`
    );

    ws.onopen = () => {
      addLog("Connected to event stream");
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        // Only process events for this call
        if (data.callSid !== callSid) return;

        if (data.type === "transcript.ai") {
          setTranscript((prev) => [
            ...prev,
            {
              timestamp: new Date(data.timestamp).toLocaleTimeString(),
              speaker: "ai",
              text: data.data.text,
            },
          ]);
        } else if (data.type === "transcript.user") {
          setTranscript((prev) => [
            ...prev,
            {
              timestamp: new Date(data.timestamp).toLocaleTimeString(),
              speaker: "user",
              text: data.data.text,
            },
          ]);
        } else if (data.type === "tool.called") {
          setToolCalls((prev) => [
            ...prev,
            {
              timestamp: new Date(data.timestamp).toLocaleTimeString(),
              name: data.data.name,
              arguments: data.data.arguments,
            },
          ]);
          addLog(`🔧 Tool called: ${data.data.name}`);
        } else if (data.type === "call.ending") {
          addLog(`🔚 AI ending call: ${data.data.reason}`);
        } else if (data.type === "task.completed") {
          setCallResult(data.data.result);
          addLog(`Task result: ${data.data.result.outcome}`);
        } else if (data.type === "call.ended") {
          setIsCallActive(false);
          if (data.data?.result) {
            setCallResult(data.data.result);
          }
          addLog("✅ Call ended");
        }
      } catch (error) {
        console.error("Error parsing event:", error);
      }
    };

    ws.onerror = (error) => {
      addLog(`WebSocket error: ${error}`);
    };

    ws.onclose = () => {
      addLog("Disconnected from event stream");
    };

    eventSourceRef.current = ws as unknown as EventSource;
  };

  const endCall = async () => {
    if (!currentCallSid) return;

    try {
      addLog("Ending call...");

      // Call the backend to end the Twilio call
      const response = await fetch(
        `${getApiBaseUrl()}/twilio/end-call/${currentCallSid}`,
        { method: "POST" }
      );

      if (!response.ok) {
        throw new Error("Failed to end call");
      }

      setIsCallActive(false);
      setCurrentCallSid(null);
      addLog("Call ended successfully");
    } catch (error) {
      addLog(
        `Error ending call: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  };

  const clearTranscript = () => {
    setTranscript([]);
    setToolCalls([]);
    setLogs([]);
    setCallResult(null);
  };

  const runDemoCall = () => {
    const now = new Date();
    const time = (offsetSeconds: number) =>
      new Date(now.getTime() + offsetSeconds * 1000).toLocaleTimeString();

    setIsCallActive(false);
    setCurrentCallSid("DEMO-CALL");
    setToolCalls([
      {
        timestamp: time(36),
        name: "complete_task",
        arguments: {
          outcome: "success",
          confidence: "medium",
          callbackNeeded: false,
        },
      },
      {
        timestamp: time(40),
        name: "end_call",
        arguments: { reason: "Demo task completed" },
      },
    ]);
    setTranscript([
      {
        timestamp: time(0),
        speaker: "ai",
        text: `Hello, this is an AI assistant calling on behalf of my user about ${placeToCall || "this request"}. I am calling to explain the situation and see what options are available.`,
      },
      {
        timestamp: time(8),
        speaker: "user",
        text: "Sure. What do you need help with?",
      },
      {
        timestamp: time(13),
        speaker: "ai",
        text: callGoal || "My user wants help completing this task and understanding the next step.",
      },
      {
        timestamp: time(22),
        speaker: "user",
        text: "We can help with that. I just need the name and a callback number, then I can confirm the next step.",
      },
      {
        timestamp: time(29),
        speaker: "ai",
        text: "Thank you. I can provide the details my user gave me, and if anything is missing I will report that back instead of guessing.",
      },
      {
        timestamp: time(38),
        speaker: "ai",
        text: "Great, thank you. I will pass this along. Goodbye.",
      },
    ]);
    setCallResult({
      outcome: "success",
      summary:
        "Demo call completed. The AI used the brief, answered the other party's question, avoided inventing missing facts, and captured the next step.",
      whoAnswered: "Demo staff member",
      businessName: placeToCall || "Demo business",
      requestedAction: callGoal,
      finalOutcome:
        "The other party said they could help and asked for any missing identifying details.",
      callbackNeeded: false,
      confidence: "medium",
      nextSteps: [
        "Replace the demo phone number with a real E.164 phone number before running a paid call.",
        "Add any missing facts the other party is likely to ask for.",
        "Keep the first real test to your own phone number.",
      ],
      details: {
        demoMode: true,
        maxCallMinutes,
        safetyBoundaries:
          "No payments, SSNs, emergencies, legal/medical advice, or high-risk commitments.",
      },
    });
    setLogs((prev) => [
      ...prev,
      `[${new Date().toLocaleTimeString()}] Demo call generated without using Twilio or OpenAI`,
    ]);
  };

  const formatTranscript = () => {
    const resultLines = callResult
      ? [
          "CALL RESULT",
          `Outcome: ${callResult.outcome}`,
          `Summary: ${callResult.summary}`,
          callResult.whoAnswered ? `Who answered: ${callResult.whoAnswered}` : "",
          callResult.businessName ? `Business: ${callResult.businessName}` : "",
          callResult.requestedAction ? `Requested action: ${callResult.requestedAction}` : "",
          callResult.finalOutcome ? `Final outcome: ${callResult.finalOutcome}` : "",
          callResult.scheduledFor ? `Scheduled for: ${callResult.scheduledFor}` : "",
          callResult.confirmationNumber ? `Confirmation: ${callResult.confirmationNumber}` : "",
          callResult.priceOrFee ? `Price or fee: ${callResult.priceOrFee}` : "",
          callResult.callbackNeeded !== undefined ? `Callback needed: ${callResult.callbackNeeded ? "yes" : "no"}` : "",
          callResult.confidence ? `Confidence: ${callResult.confidence}` : "",
          callResult.reason ? `Reason: ${callResult.reason}` : "",
          "",
        ].filter(Boolean)
      : [];

    const transcriptLines = transcript.map(
      (item) => `${item.timestamp} ${item.speaker.toUpperCase()}: ${item.text}`
    );

    return [...resultLines, "TRANSCRIPT", ...transcriptLines].join("\n");
  };

  const copyTranscript = async () => {
    try {
      await navigator.clipboard.writeText(formatTranscript());
      addLog("Transcript copied");
    } catch (error) {
      addLog(
        `Could not copy transcript: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  };

  const downloadTranscript = () => {
    const blob = new Blob([formatTranscript()], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ai-call-${currentCallSid || "transcript"}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    addLog("Transcript downloaded");
  };

  const startListening = async () => {
    if (!currentCallSid) {
      addLog("No active call to listen to");
      return;
    }

    try {
      // Create AudioContext
      const AudioContextClass = window.AudioContext ||
        (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioContext = new AudioContextClass();
      audioContextRef.current = audioContext;

      // Create gain node for volume control
      const gainNode = audioContext.createGain();
      gainNode.gain.value = 0.8; // Default volume
      gainNode.connect(audioContext.destination);

      // Connect to audio stream WebSocket
      const ws = new WebSocket(
        `${getWsBaseUrl()}/twilio/audio-stream/${currentCallSid}`
      );
      audioStreamRef.current = ws;

      ws.onopen = () => {
        addLog("🎧 Started listening to call audio");
        setIsListening(true);
      };

      ws.onmessage = async (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "audio") {
            // Decode base64 audio
            const audioData = atob(data.payload);
            const audioArray = new Uint8Array(audioData.length);
            for (let i = 0; i < audioData.length; i++) {
              audioArray[i] = audioData.charCodeAt(i);
            }

            // Convert to Float32Array based on codec
            let float32Array: Float32Array;
            let sourceSampleRate: number;
            if (data.codec === "g711_ulaw") {
              // Decode μ-law to PCM (8kHz for phone audio)
              float32Array = decodeULaw(audioArray);
              sourceSampleRate = 8000;
            } else {
              // PCM16 from OpenAI (24kHz)
              float32Array = decodePCM16(audioArray);
              sourceSampleRate = 24000;
            }

            // Resample to AudioContext sample rate if needed
            const targetSampleRate = audioContext.sampleRate;
            if (sourceSampleRate !== targetSampleRate) {
              float32Array = resampleAudio(
                float32Array,
                sourceSampleRate,
                targetSampleRate
              );
            }

            // Create audio buffer and play
            const audioBuffer = audioContext.createBuffer(
              1,
              float32Array.length,
              targetSampleRate
            );
            audioBuffer.getChannelData(0).set(float32Array);

            const source = audioContext.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(gainNode);
            source.start();
          }
        } catch (error) {
          console.error("Error playing audio:", error);
        }
      };

      ws.onerror = (error) => {
        addLog("Audio stream error");
        console.error(error);
      };

      ws.onclose = () => {
        addLog("🎧 Stopped listening to call audio");
        setIsListening(false);
      };
    } catch (error) {
      addLog(
        `Error starting audio: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      setIsListening(false);
    }
  };

  const stopListening = () => {
    if (audioStreamRef.current) {
      audioStreamRef.current.close();
      audioStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    setIsListening(false);
    addLog("Stopped listening");
  };

  // μ-law decoder
  const decodeULaw = (ulaw: Uint8Array): Float32Array => {
    const ULAW_BIAS = 33;
    const ULAW_CLIP = 32635;
    const pcm = new Float32Array(ulaw.length);

    for (let i = 0; i < ulaw.length; i++) {
      let sample = ~ulaw[i];
      const sign = (sample & 0x80) >> 7;
      const exponent = (sample >> 4) & 0x07;
      const mantissa = sample & 0x0f;

      sample = mantissa << (exponent + 3);
      sample += exponent === 0 ? 0 : (1 << (exponent + 7)) - ULAW_BIAS;

      if (sign) sample = -sample;

      pcm[i] = Math.max(-ULAW_CLIP, Math.min(ULAW_CLIP, sample)) / 32768.0;
    }

    return pcm;
  };

  // PCM16 decoder
  const decodePCM16 = (pcm16: Uint8Array): Float32Array => {
    const float32 = new Float32Array(pcm16.length / 2);
    const view = new DataView(pcm16.buffer);

    for (let i = 0; i < float32.length; i++) {
      const sample = view.getInt16(i * 2, true); // little-endian
      float32[i] = sample / 32768.0;
    }

    return float32;
  };

  // Simple linear resampling
  const resampleAudio = (
    audioData: Float32Array,
    sourceSampleRate: number,
    targetSampleRate: number
  ): Float32Array => {
    if (sourceSampleRate === targetSampleRate) {
      return audioData;
    }

    const ratio = sourceSampleRate / targetSampleRate;
    const newLength = Math.round(audioData.length / ratio);
    const result = new Float32Array(newLength);

    for (let i = 0; i < newLength; i++) {
      const srcIndex = i * ratio;
      const srcIndexInt = Math.floor(srcIndex);
      const fraction = srcIndex - srcIndexInt;

      if (srcIndexInt + 1 < audioData.length) {
        // Linear interpolation
        result[i] =
          audioData[srcIndexInt] * (1 - fraction) +
          audioData[srcIndexInt + 1] * fraction;
      } else {
        result[i] = audioData[srcIndexInt];
      }
    }

    return result;
  };


  return (
    <div className="min-h-screen bg-gray-900 text-gray-100">
      <div className="container mx-auto p-6">
        <div className="mb-6">
          <h1 className="text-3xl font-bold mb-2">
            Autonomous Call Agent
          </h1>
          <p className="text-gray-400">
            Give it the full story. The AI calls, talks through the situation, hangs up, and returns the transcript.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left Panel - Call Setup */}
          <div className="space-y-4">
            <div className="bg-gray-800 rounded-lg p-6">
              <h2 className="text-xl font-semibold mb-4">Call Brief</h2>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">
                    Place or Person to Call
                  </label>
                  <input
                    type="text"
                    value={placeToCall}
                    onChange={(e) => setPlaceToCall(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-700 rounded border border-gray-600 focus:border-blue-500 focus:outline-none"
                    placeholder="e.g., Sushi Garden, car wash, store returns desk"
                    disabled={isCallActive}
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className={`w-full px-3 py-2 bg-gray-700 rounded border focus:outline-none ${
                      phoneNumber && !isValidPhoneNumber(phoneNumber)
                        ? "border-red-500 focus:border-red-500"
                        : "border-gray-600 focus:border-blue-500"
                    }`}
                    placeholder="+14155551234"
                    disabled={isCallActive}
                  />
                  {phoneNumber && !isValidPhoneNumber(phoneNumber) && (
                    <p className="text-xs text-red-400 mt-1">
                      Invalid format. Use E.164: +[country code][number] (e.g., +14165551234)
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">
                    Background and Goal
                  </label>
                  <textarea
                    value={callGoal}
                    onChange={(e) => setCallGoal(e.target.value)}
                    rows={4}
                    className="w-full px-3 py-2 bg-gray-700 rounded border border-gray-600 focus:border-blue-500 focus:outline-none"
                    placeholder="Tell the whole story: what happened, what you want, what details matter, and how the AI should answer likely questions."
                    disabled={isCallActive}
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">
                    Facts the AI Can Use
                  </label>
                  <textarea
                    value={callerInfo}
                    onChange={(e) => setCallerInfo(e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 bg-gray-700 rounded border border-gray-600 focus:border-blue-500 focus:outline-none"
                    placeholder="Your name, order number, preferred times, address, membership info, item details, or anything they may ask for."
                    disabled={isCallActive}
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">
                    Success Criteria
                  </label>
                  <textarea
                    value={successCriteria}
                    onChange={(e) => setSuccessCriteria(e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 bg-gray-700 rounded border border-gray-600 focus:border-blue-500 focus:outline-none"
                    placeholder="Define what counts as success for this specific call."
                    disabled={isCallActive}
                  />
                </div>

                <details className="rounded bg-gray-900/60 p-3">
                  <summary className="cursor-pointer text-sm font-medium text-gray-300">
                    Advanced voice settings
                  </summary>
                  <div className="mt-4 space-y-4">
                    <div>
                      <label className="block text-sm font-medium mb-2">
                        Voice
                      </label>
                      <select
                        value={voice}
                        onChange={(e) => setVoice(e.target.value)}
                        className="w-full px-3 py-2 bg-gray-700 rounded border border-gray-600 focus:border-blue-500 focus:outline-none"
                        disabled={isCallActive}
                      >
                        <option value="alloy">Alloy (Neutral)</option>
                        <option value="ash">Ash</option>
                        <option value="ballad">Ballad</option>
                        <option value="coral">Coral</option>
                        <option value="echo">Echo (Male)</option>
                        <option value="sage">Sage</option>
                        <option value="verse">Verse (Default)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-2">
                        Temperature: {temperature.toFixed(2)}
                      </label>
                      <input
                        type="range"
                        min="0.0"
                        max="1.0"
                        step="0.05"
                        value={temperature}
                        onChange={(e) => setTemperature(parseFloat(e.target.value))}
                        className="w-full"
                        disabled={isCallActive}
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-2">
                        Noise Reduction
                      </label>
                      <select
                        value={noiseReduction}
                        onChange={(e) =>
                          setNoiseReduction(
                            e.target.value as "near_field" | "far_field" | "off"
                          )
                        }
                        className="w-full px-3 py-2 bg-gray-700 rounded border border-gray-600 focus:border-blue-500 focus:outline-none"
                        disabled={isCallActive}
                      >
                        <option value="far_field">
                          Far Field (Recommended for phones)
                        </option>
                        <option value="near_field">
                          Near Field (For close microphones)
                        </option>
                        <option value="off">Off</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-2">
                        Max Call Minutes: {maxCallMinutes}
                      </label>
                      <input
                        type="range"
                        min="1"
                        max="10"
                        step="1"
                        value={maxCallMinutes}
                        onChange={(e) => setMaxCallMinutes(parseInt(e.target.value, 10))}
                        className="w-full"
                        disabled={isCallActive}
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-2">
                        Model
                      </label>
                      <select
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        className="w-full px-3 py-2 bg-gray-700 rounded border border-gray-600 focus:border-blue-500 focus:outline-none"
                        disabled={isCallActive}
                      >
                        {availableModels.length > 0 ? (
                          availableModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.id}
                              {m.description && ` - ${m.description}`}
                            </option>
                          ))
                        ) : (
                          <>
                            <option value="gpt-realtime">
                              gpt-realtime (Latest)
                            </option>
                            <option value="gpt-4o-realtime-preview-2025-06-03">
                              gpt-4o-realtime-preview-2025-06-03
                            </option>
                          </>
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-2">
                        Extra Instructions
                      </label>
                      <textarea
                        value={taskPrompt}
                        onChange={(e) => setTaskPrompt(e.target.value)}
                        rows={4}
                        className="w-full px-3 py-2 bg-gray-700 rounded border border-gray-600 focus:border-blue-500 focus:outline-none"
                        placeholder="Optional tone, language, limits, or special handling."
                        disabled={isCallActive}
                      />
                    </div>
                  </div>
                </details>

                <div className="rounded bg-gray-900/60 p-4 text-sm">
                  <div className="font-medium text-gray-200">Cost guardrail</div>
                  <div className="mt-2 text-gray-400">
                    Max duration: {maxCallMinutes} min. Twilio estimate: $
                    {estimatedTwilioCost.toFixed(2)}. OpenAI voice estimate: $
                    {estimatedOpenAIMin.toFixed(2)}-${estimatedOpenAIMax.toFixed(2)}.
                  </div>
                </div>

                <label className="flex gap-3 rounded bg-gray-900/60 p-4 text-sm text-gray-300">
                  <input
                    type="checkbox"
                    checked={safetyConfirmed}
                    onChange={(e) => setSafetyConfirmed(e.target.checked)}
                    className="mt-1"
                    disabled={isCallActive}
                  />
                  <span>
                    I confirm this is a low-risk call. The AI will not make payments, share SSNs,
                    handle emergencies, give legal/medical advice, or make high-risk commitments.
                  </span>
                </label>

                <div className="flex gap-3">
                  <button
                    onClick={initiateCall}
                    disabled={isCallActive || !phoneNumber || !isValidPhoneNumber(phoneNumber) || !callGoal || !safetyConfirmed}
                    className="flex-1 px-4 py-2 bg-green-600 hover:bg-green-700 disabled:bg-gray-600 disabled:cursor-not-allowed rounded font-medium transition-colors"
                    title={
                      !phoneNumber
                        ? "Enter a phone number"
                        : !isValidPhoneNumber(phoneNumber)
                        ? "Invalid phone number format (use E.164: +1234567890)"
                        : !safetyConfirmed
                        ? "Confirm the safety boundary first"
                        : "Initiate call"
                    }
                  >
                    {isCallActive ? "AI Is Calling..." : "Start AI Call"}
                  </button>
                  <button
                    onClick={runDemoCall}
                    disabled={isCallActive}
                    className="px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-600 disabled:cursor-not-allowed rounded font-medium transition-colors"
                  >
                    Run Demo
                  </button>

                  {isCallActive && (
                    <>
                      <button
                        onClick={endCall}
                        className="px-4 py-2 bg-red-600 hover:bg-red-700 rounded font-medium transition-colors"
                      >
                        End Call
                      </button>
                      {!isListening ? (
                        <button
                          onClick={startListening}
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded font-medium transition-colors"
                        >
                          🎧 Listen In
                        </button>
                      ) : (
                        <button
                          onClick={stopListening}
                          className="px-4 py-2 bg-orange-600 hover:bg-orange-700 rounded font-medium transition-colors"
                        >
                          🔇 Stop Listening
                        </button>
                      )}
                    </>
                  )}
                </div>

                {currentCallSid && (
                  <div className="text-sm text-gray-400">
                    Call SID:{" "}
                    <code className="text-blue-400">{currentCallSid}</code>
                  </div>
                )}
              </div>
            </div>

            {/* Quick Presets */}
            <div className="bg-gray-800 rounded-lg p-6">
              <h3 className="text-lg font-semibold mb-3">Example Briefs</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {BRIEF_TEMPLATES.map((template) => (
                  <button
                    key={template.title}
                    onClick={() => applyTemplate(template)}
                    className="w-full px-3 py-2 bg-gray-700 hover:bg-gray-600 rounded text-left text-sm transition-colors"
                    disabled={isCallActive}
                  >
                    {template.title}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Panel - Live Monitor */}
          <div className="space-y-4">
            {/* Result */}
            <div className="bg-gray-800 rounded-lg p-6">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xl font-semibold">Call Result</h2>
                {callResult && (
                  <span
                    className={`rounded px-2 py-1 text-xs font-semibold uppercase ${
                      callResult.outcome === "success"
                        ? "bg-green-900 text-green-200"
                        : callResult.outcome === "failed"
                        ? "bg-red-900 text-red-200"
                        : "bg-yellow-900 text-yellow-200"
                    }`}
                  >
                    {callResult.outcome}
                  </span>
                )}
              </div>

              {!callResult ? (
                <p className="text-gray-500 text-sm">
                  The final outcome will appear here after the agent reports it.
                </p>
              ) : (
                <div className="space-y-3 text-sm">
                  <p className="text-gray-100">{callResult.summary}</p>

                  {(callResult.scheduledFor || callResult.confirmationNumber) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {callResult.scheduledFor && (
                        <div className="rounded bg-gray-700 p-3">
                          <div className="text-xs text-gray-400 mb-1">
                            Scheduled For
                          </div>
                          <div>{callResult.scheduledFor}</div>
                        </div>
                      )}
                      {callResult.confirmationNumber && (
                        <div className="rounded bg-gray-700 p-3">
                          <div className="text-xs text-gray-400 mb-1">
                            Confirmation
                          </div>
                          <div>{callResult.confirmationNumber}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {(callResult.whoAnswered ||
                    callResult.businessName ||
                    callResult.finalOutcome ||
                    callResult.priceOrFee ||
                    callResult.confidence ||
                    callResult.callbackNeeded !== undefined) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {callResult.whoAnswered && (
                        <div className="rounded bg-gray-700 p-3">
                          <div className="text-xs text-gray-400 mb-1">
                            Who Answered
                          </div>
                          <div>{callResult.whoAnswered}</div>
                        </div>
                      )}
                      {callResult.businessName && (
                        <div className="rounded bg-gray-700 p-3">
                          <div className="text-xs text-gray-400 mb-1">
                            Business
                          </div>
                          <div>{callResult.businessName}</div>
                        </div>
                      )}
                      {callResult.priceOrFee && (
                        <div className="rounded bg-gray-700 p-3">
                          <div className="text-xs text-gray-400 mb-1">
                            Price or Fee
                          </div>
                          <div>{callResult.priceOrFee}</div>
                        </div>
                      )}
                      {callResult.confidence && (
                        <div className="rounded bg-gray-700 p-3">
                          <div className="text-xs text-gray-400 mb-1">
                            Confidence
                          </div>
                          <div className="capitalize">{callResult.confidence}</div>
                        </div>
                      )}
                      {callResult.callbackNeeded !== undefined && (
                        <div className="rounded bg-gray-700 p-3">
                          <div className="text-xs text-gray-400 mb-1">
                            Callback Needed
                          </div>
                          <div>{callResult.callbackNeeded ? "Yes" : "No"}</div>
                        </div>
                      )}
                      {callResult.finalOutcome && (
                        <div className="rounded bg-gray-700 p-3 sm:col-span-2">
                          <div className="text-xs text-gray-400 mb-1">
                            Final Outcome
                          </div>
                          <div>{callResult.finalOutcome}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {callResult.reason && (
                    <div className="text-gray-300">
                      <span className="text-gray-400">Reason: </span>
                      {callResult.reason}
                    </div>
                  )}

                  {callResult.nextSteps && callResult.nextSteps.length > 0 && (
                    <div>
                      <div className="text-xs font-medium text-gray-400 mb-2">
                        Next Steps
                      </div>
                      <ul className="list-disc space-y-1 pl-5 text-gray-300">
                        {callResult.nextSteps.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {callResult.details && Object.keys(callResult.details).length > 0 && (
                    <pre className="max-h-48 overflow-auto rounded bg-gray-900 p-3 text-xs text-gray-300">
                      {JSON.stringify(callResult.details, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </div>

            {/* Transcript */}
            <div className="bg-gray-800 rounded-lg p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-semibold">Live Transcript</h2>
                <div className="flex gap-2">
                  <button
                    onClick={copyTranscript}
                    disabled={transcript.length === 0 && !callResult}
                    className="px-3 py-1 text-sm bg-gray-700 hover:bg-gray-600 disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed rounded transition-colors"
                  >
                    Copy
                  </button>
                  <button
                    onClick={downloadTranscript}
                    disabled={transcript.length === 0 && !callResult}
                    className="px-3 py-1 text-sm bg-gray-700 hover:bg-gray-600 disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed rounded transition-colors"
                  >
                    Download
                  </button>
                  <button
                    onClick={clearTranscript}
                    className="px-3 py-1 text-sm bg-gray-700 hover:bg-gray-600 rounded transition-colors"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="space-y-3 max-h-96 overflow-y-auto">
                {transcript.length === 0 ? (
                  <p className="text-gray-500 text-sm">
                    No conversation yet. Start a call to see the transcript.
                  </p>
                ) : (
                  transcript.map((item, idx) => (
                    <div key={idx} className="flex gap-3">
                      <div
                        className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
                          item.speaker === "ai" ? "bg-blue-500" : "bg-green-500"
                        }`}
                      />
                      <div className="flex-1">
                        <div className="text-xs text-gray-400 mb-1">
                          {item.speaker === "ai" ? "🤖 AI Agent" : "👤 User"} •{" "}
                          {item.timestamp}
                        </div>
                        <div className="text-sm">{item.text}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Tool Calls */}
            <div className="bg-gray-800 rounded-lg p-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-lg font-semibold">Tool Calls</h3>
                <span className="text-xs text-gray-400">
                  Available: complete_task, send_dtmf, end_call
                </span>
              </div>
              <div className="space-y-3 max-h-64 overflow-y-auto">
                {toolCalls.length === 0 ? (
                  <p className="text-gray-500 text-sm">
                    No tools called yet
                  </p>
                ) : (
                  toolCalls.map((call, idx) => (
                    <div key={idx} className="bg-gray-700 rounded p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-orange-400">🔧</span>
                        <span className="font-mono text-sm font-semibold">
                          {call.name}
                        </span>
                        <span className="text-xs text-gray-400">
                          {call.timestamp}
                        </span>
                      </div>
                      <div className="ml-6 text-xs font-mono text-gray-300">
                        {JSON.stringify(call.arguments, null, 2)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Logs */}
            <div className="bg-gray-800 rounded-lg p-6">
              <h3 className="text-lg font-semibold mb-3">Activity Log</h3>
              <div className="space-y-1 max-h-64 overflow-y-auto font-mono text-xs">
                {logs.length === 0 ? (
                  <p className="text-gray-500">No activity yet</p>
                ) : (
                  logs.map((log, idx) => (
                    <div key={idx} className="text-gray-300">
                      {log}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
