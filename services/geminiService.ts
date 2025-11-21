import { GoogleGenAI, Type } from "@google/genai";
import { Message, Highlight, ContentFormat } from "../types";

// We use a fresh client for each request to ensure statelessness where needed, 
// or reuse if we wanted to manage connection pools. For this app, direct instantiation is fine.
const getAIClient = () => new GoogleGenAI({ apiKey: process.env.API_KEY });

export const streamChatResponse = async (
  history: Message[], 
  newMessage: string,
  onChunk: (text: string) => void
): Promise<string> => {
  const ai = getAIClient();
  const model = "gemini-2.5-flash";
  
  // Transform history for the chat API
  // Filter out isTyping or failed messages if any
  const historyContent = history.map(m => ({
    role: m.role,
    parts: [{ text: m.text }]
  }));

  const chat = ai.chats.create({
    model,
    history: historyContent,
    config: {
      systemInstruction: "You are a helpful, intellectual, and concise AI companion. Engage in deep conversation. Keep responses clear and structured.",
    }
  });

  const result = await chat.sendMessageStream({ message: newMessage });
  
  let fullText = "";
  for await (const chunk of result) {
    const text = chunk.text;
    if (text) {
      fullText += text;
      onChunk(text);
    }
  }
  return fullText;
};

export const analyzeForHighlights = async (text: string, role: 'user' | 'model'): Promise<string[]> => {
  const ai = getAIClient();
  const model = "gemini-2.5-flash";

  const prompt = `
    Analyze the following text from a ${role === 'user' ? 'user' : 'AI assistant'} in a conversation.
    Extract 0 to 2 key sentences that are profound, insightful, or summarize a core idea perfectly.
    They must be exact substrings of the original text.
    If nothing is worth highlighting (e.g. greetings, short confirmations), return an empty array.
    
    Text: "${text}"
  `;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        }
      }
    });

    const rawJSON = response.text;
    if (!rawJSON) return [];
    return JSON.parse(rawJSON) as string[];
  } catch (e) {
    console.error("Error analyzing highlights:", e);
    return [];
  }
};

export const generateContentFromHighlights = async (
  highlights: Highlight[],
  format: ContentFormat,
  tone: string
): Promise<string> => {
  const ai = getAIClient();
  const model = "gemini-2.5-flash";

  const context = highlights.map(h => `- "${h.text}"`).join('\n');
  
  const prompt = `
    You are an expert content creator.
    Draft a ${format} using the following collected insights/highlights from a conversation.
    
    Tone: ${tone || 'Professional but engaging'}
    
    Insights:
    ${context}
    
    Requirements:
    - For Tweets: Keep it under 280 characters if possible, or a short thread.
    - For LinkedIn: Professional, spaced out paragraphs, engaging hook.
    - For Essay: Structured, flowing narrative.
    
    Output ONLY the content, no preamble.
  `;

  const response = await ai.models.generateContent({
    model,
    contents: prompt
  });

  return response.text || "Failed to generate content.";
};

export const transcribeAudio = async (audioBase64: string, mimeType: string): Promise<string> => {
  const ai = getAIClient();
  const model = "gemini-2.5-flash";

  try {
    const response = await ai.models.generateContent({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType,
              data: audioBase64
            }
          },
          { text: "Transcribe the spoken audio into text exactly as spoken. Do not add any commentary, just the transcription." }
        ]
      }
    });
    return response.text || "";
  } catch (error) {
    console.error("Transcription error:", error);
    return "";
  }
};
