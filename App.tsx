import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Message, Highlight, ContentFormat } from './types';
import { streamChatResponse, analyzeForHighlights, generateContentFromHighlights, transcribeAudio } from './services/geminiService';
import { ChatBubble } from './components/ChatBubble';
import { HighlightCard } from './components/HighlightCard';
import { Send, PenTool, RefreshCw, Copy, Wand2, Plus, Sparkles, Mic, Square, Loader2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';

export default function App() {
  // --- State ---
  const [messages, setMessages] = useState<Message[]>([
    { id: '1', role: 'model', text: "Hello. I'm your creative companion. Let's explore some ideas together. What's on your mind?", timestamp: Date.now() }
  ]);
  const [input, setInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  
  // Voice Input State
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  
  // Generator State
  const [selectedFormat, setSelectedFormat] = useState<ContentFormat>(ContentFormat.LINKEDIN);
  const [generatedContent, setGeneratedContent] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false); // Toggle between highlight list and generator

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // --- Scrolling ---
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // --- Audio Recording Setup ---
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        setIsTranscribing(true);
        try {
          const audioBlob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          const base64Audio = await blobToBase64(audioBlob);
          const transcript = await transcribeAudio(base64Audio, audioBlob.type);
          
          if (transcript) {
            setInput(prev => {
              const spacer = (prev.length > 0 && !prev.endsWith(' ') && !prev.endsWith('\n')) ? ' ' : '';
              return prev + spacer + transcript;
            });
          }
        } catch (err) {
          console.error("Transcription failed", err);
        } finally {
          setIsTranscribing(false);
          // Stop all tracks to release mic
          stream.getTracks().forEach(track => track.stop());
        }
      };

      recorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Error accessing microphone:", err);
      alert("Unable to access microphone. Please check permissions.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const toggleRecording = () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        // Remove data URL prefix (e.g. "data:audio/webm;base64,")
        const base64 = result.split(',')[1];
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  // --- Chat Logic ---
  const handleSend = async () => {
    if (!input.trim() || isProcessing || isRecording || isTranscribing) return;
    
    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      text: input,
      timestamp: Date.now()
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsProcessing(true);

    // 1. Trigger auto-highlight analysis for USER message in background
    analyzeAndHighlight(userMsg);

    // 2. Start AI Stream
    const aiMsgId = (Date.now() + 1).toString();
    const initialAiMsg: Message = {
      id: aiMsgId,
      role: 'model',
      text: '',
      isTyping: true,
      timestamp: Date.now()
    };

    setMessages(prev => [...prev, initialAiMsg]);

    try {
      let accumulatedText = '';
      await streamChatResponse(
        [...messages, userMsg], // History excluding the empty placeholder
        userMsg.text,
        (chunk) => {
           accumulatedText += chunk;
           setMessages(prev => prev.map(m => 
             m.id === aiMsgId ? { ...m, text: accumulatedText, isTyping: false } : m
           ));
        }
      );
      
      // Finalize AI message state
      const finalAiMsg = { ...initialAiMsg, text: accumulatedText, isTyping: false };
      setMessages(prev => prev.map(m => m.id === aiMsgId ? finalAiMsg : m));

      // 3. Trigger auto-highlight analysis for AI message
      analyzeAndHighlight(finalAiMsg);

    } catch (error) {
      console.error("Chat error", error);
      setMessages(prev => prev.map(m => 
        m.id === aiMsgId ? { ...m, text: "Sorry, I encountered an error.", isTyping: false } : m
      ));
    } finally {
      setIsProcessing(false);
    }
  };

  // --- Auto Highlight Logic ---
  const analyzeAndHighlight = async (msg: Message) => {
    // Don't analyze very short messages
    if (msg.text.length < 20) return;

    const extracted = await analyzeForHighlights(msg.text, msg.role);
    if (extracted && extracted.length > 0) {
      const newHighlights: Highlight[] = extracted.map((text, idx) => ({
        id: `${msg.id}-h-${idx}`,
        text,
        sourceMessageId: msg.id,
        sourceRole: msg.role,
        timestamp: Date.now(),
        type: 'auto'
      }));
      
      // Avoid duplicates
      setHighlights(prev => {
        const existingTexts = new Set(prev.map(h => h.text));
        const uniqueNew = newHighlights.filter(h => !existingTexts.has(h.text));
        return [...prev, ...uniqueNew];
      });
    }
  };

  // --- Manual Highlight Logic ---
  const [selectionData, setSelectionData] = useState<{text: string, x: number, y: number} | null>(null);

  const handleMouseUp = (e: React.MouseEvent) => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      setSelectionData(null);
      return;
    }

    const text = selection.toString().trim();
    if (text.length > 0) {
      // Calculate position for the floating button
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      
      setSelectionData({
        text,
        x: rect.left + (rect.width / 2),
        y: rect.top - 40 // Show above
      });
    }
  };

  const confirmHighlight = () => {
    if (!selectionData) return;
    
    const newHighlight: Highlight = {
      id: Date.now().toString(),
      text: selectionData.text,
      sourceMessageId: 'manual',
      sourceRole: 'user', // Defaulting to user for manual, or could be 'mixed'
      timestamp: Date.now(),
      type: 'manual'
    };

    setHighlights(prev => [...prev, newHighlight]);
    setSelectionData(null);
    window.getSelection()?.removeAllRanges();
  };

  // --- Generation Logic ---
  const handleGenerate = async () => {
    if (highlights.length === 0) return;
    setIsGenerating(true);
    setShowGenerator(true); // Switch view
    try {
      const content = await generateContentFromHighlights(highlights, selectedFormat, '');
      setGeneratedContent(content);
    } catch (e) {
      console.error(e);
    } finally {
      setIsGenerating(false);
    }
  };

  // --- Render ---
  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 overflow-hidden">
      
      {/* --- LEFT: Chat Area --- */}
      <div 
        className="flex-1 flex flex-col h-full relative" 
        onMouseUp={handleMouseUp}
      >
        {/* Header */}
        <header className="h-16 border-b border-slate-200 bg-white/80 backdrop-blur-md flex items-center px-6 justify-between z-10">
          <div className="flex items-center gap-2 text-indigo-600">
             <Wand2 className="w-6 h-6" />
             <h1 className="font-bold text-lg tracking-tight text-slate-800">InsightFlow</h1>
          </div>
          <div className="text-xs text-slate-400 hidden md:block">
            Highlight text to add to inspiration
          </div>
        </header>

        {/* Messages */}
        <div 
          ref={chatContainerRef}
          className="flex-1 overflow-y-auto px-4 md:px-8 py-6 scroll-smooth"
        >
          <div className="max-w-3xl mx-auto">
            {messages.map(msg => (
              <ChatBubble key={msg.id} message={msg} />
            ))}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Floating Highlight Button */}
        {selectionData && (
          <div 
            className="fixed z-50 transform -translate-x-1/2 animate-in zoom-in-90 fade-in duration-200"
            style={{ left: selectionData.x, top: selectionData.y }}
          >
            <button 
              onClick={confirmHighlight}
              className="bg-indigo-600 text-white text-xs font-medium py-1.5 px-3 rounded-full shadow-lg hover:bg-indigo-700 flex items-center gap-1"
            >
              <Plus size={12} />
              Add Highlight
            </button>
          </div>
        )}

        {/* Input Area */}
        <div className="p-4 md:p-6 bg-white border-t border-slate-200">
          <div className="max-w-3xl mx-auto relative">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={isRecording ? "Recording..." : isTranscribing ? "Transcribing..." : "Share your thoughts..."}
              disabled={isTranscribing}
              className={`w-full bg-slate-100 text-slate-800 rounded-2xl pl-5 pr-24 py-4 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-none shadow-inner transition-all ${
                isRecording ? 'ring-2 ring-red-400 bg-red-50 placeholder-red-400' : ''
              }`}
              rows={1}
              style={{ minHeight: '60px' }}
            />
            
            <div className="absolute right-3 top-1/2 transform -translate-y-1/2 flex items-center gap-1">
              <button
                onClick={toggleRecording}
                disabled={isTranscribing || isProcessing}
                className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                  isRecording 
                    ? 'bg-red-500 text-white shadow-md scale-110 animate-pulse' 
                    : 'text-slate-400 hover:text-slate-600 hover:bg-slate-200/50'
                } ${isTranscribing ? 'opacity-50 cursor-not-allowed' : ''}`}
                title={isRecording ? "Stop Recording" : "Voice Input (High Accuracy)"}
              >
                {isTranscribing ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : isRecording ? (
                  <Square size={16} fill="currentColor" />
                ) : (
                  <Mic size={18} />
                )}
              </button>

              <button 
                onClick={handleSend}
                disabled={!input.trim() || isProcessing || isRecording || isTranscribing}
                className="p-2 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-50 disabled:hover:bg-indigo-600 transition-colors shadow-sm"
              >
                <Send size={18} />
              </button>
            </div>
          </div>
          {isRecording && (
            <div className="text-center mt-2 text-xs text-red-500 font-medium animate-pulse">
              Recording... Click stop to transcribe.
            </div>
          )}
          {isTranscribing && (
            <div className="text-center mt-2 text-xs text-indigo-500 font-medium flex items-center justify-center gap-1">
              <Loader2 size={10} className="animate-spin" />
              Processing audio with Gemini...
            </div>
          )}
        </div>
      </div>

      {/* --- RIGHT: Inspiration Panel --- */}
      <div className="w-[350px] md:w-[400px] bg-white border-l border-slate-200 flex flex-col h-full shadow-xl z-20 transition-all duration-300 absolute md:relative right-0 transform translate-x-full md:translate-x-0">
        {/* Panel Header */}
        <div className="h-16 border-b border-slate-100 flex items-center justify-between px-5 bg-slate-50/50">
          <h2 className="font-semibold text-slate-700 flex items-center gap-2">
            {showGenerator ? <PenTool size={18} /> : <Sparkles size={18} />}
            {showGenerator ? 'Content Studio' : 'Inspiration Stream'}
          </h2>
          <button 
            onClick={() => setShowGenerator(!showGenerator)}
            className="text-xs text-indigo-600 font-medium hover:underline"
          >
            {showGenerator ? 'Back to Stream' : 'Go to Studio'}
          </button>
        </div>

        {/* Panel Content */}
        <div className="flex-1 overflow-y-auto p-5 bg-slate-50/30">
          
          {!showGenerator ? (
            // --- Highlight List View ---
            <>
              {highlights.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 text-center p-4">
                  <Sparkles className="w-10 h-10 mb-3 opacity-20" />
                  <p className="text-sm">Key insights from the chat will appear here automatically.</p>
                  <p className="text-xs mt-2">Or select text to add manually.</p>
                </div>
              ) : (
                <div className="space-y-2">
                   {highlights.map(h => (
                     <HighlightCard 
                       key={h.id} 
                       highlight={h} 
                       onRemove={(id) => setHighlights(prev => prev.filter(i => i.id !== id))} 
                     />
                   ))}
                </div>
              )}
            </>
          ) : (
            // --- Generator View ---
            <div className="h-full flex flex-col animate-in slide-in-from-right-4 fade-in">
               <div className="mb-4 space-y-3">
                 <label className="text-xs font-semibold text-slate-500 uppercase">Format</label>
                 <div className="grid grid-cols-3 gap-2">
                   {Object.values(ContentFormat).map((fmt) => (
                     <button
                       key={fmt}
                       onClick={() => setSelectedFormat(fmt)}
                       className={`text-xs py-2 px-1 rounded-lg border transition-all ${
                         selectedFormat === fmt 
                           ? 'bg-indigo-50 border-indigo-200 text-indigo-700 font-medium' 
                           : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-200'
                       }`}
                     >
                       {fmt.split(' ')[0]}
                     </button>
                   ))}
                 </div>
                 
                 <div className="flex items-center justify-between mt-4">
                   <span className="text-xs text-slate-400">
                     {highlights.length} insights selected
                   </span>
                   <button
                     onClick={handleGenerate}
                     disabled={isGenerating || highlights.length === 0}
                     className="bg-indigo-600 text-white text-sm px-4 py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-2 transition-colors shadow-sm"
                   >
                     {isGenerating ? <RefreshCw className="animate-spin w-4 h-4" /> : <Wand2 className="w-4 h-4" />}
                     Generate
                   </button>
                 </div>
               </div>

               <div className="flex-1 relative mt-2">
                 {isGenerating ? (
                   <div className="absolute inset-0 flex items-center justify-center bg-white/50 backdrop-blur-sm z-10 rounded-xl">
                     <div className="flex flex-col items-center gap-2">
                        <div className="w-8 h-8 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
                        <p className="text-xs text-indigo-600 font-medium">Crafting content...</p>
                     </div>
                   </div>
                 ) : null}
                 
                 <textarea
                   value={generatedContent}
                   onChange={(e) => setGeneratedContent(e.target.value)}
                   placeholder="Your generated content will appear here..."
                   className="w-full h-full p-4 bg-white border border-slate-200 rounded-xl text-sm leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 resize-none shadow-sm font-mono"
                 />
                 
                 {generatedContent && (
                    <button 
                      onClick={() => navigator.clipboard.writeText(generatedContent)}
                      className="absolute bottom-4 right-4 p-2 bg-white border border-slate-200 rounded-lg shadow-sm hover:bg-slate-50 text-slate-500 hover:text-indigo-600 transition-colors"
                      title="Copy to clipboard"
                    >
                      <Copy size={16} />
                    </button>
                 )}
               </div>
            </div>
          )}
        </div>
        
        {/* Panel Footer: Generate Action (Only on List view) */}
        {!showGenerator && highlights.length > 0 && (
           <div className="p-4 bg-white border-t border-slate-200">
             <button
               onClick={() => { setShowGenerator(true); }}
               className="w-full bg-slate-900 text-white py-3 rounded-xl hover:bg-slate-800 flex items-center justify-center gap-2 font-medium text-sm transition-all shadow-lg shadow-slate-200/50"
             >
               <PenTool size={16} />
               Create Content ({highlights.length})
             </button>
           </div>
        )}
      </div>
    </div>
  );
}