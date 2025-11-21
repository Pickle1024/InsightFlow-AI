export interface Message {
  id: string;
  role: 'user' | 'model';
  text: string;
  isTyping?: boolean;
  timestamp: number;
}

export interface Highlight {
  id: string;
  text: string;
  sourceMessageId: string;
  sourceRole: 'user' | 'model';
  timestamp: number;
  type: 'auto' | 'manual';
}

export enum ContentFormat {
  TWEET = 'X Post (Tweet)',
  LINKEDIN = 'LinkedIn Post',
  ESSAY = 'Short Essay',
}

export interface GenerationConfig {
  format: ContentFormat;
  tone: string;
}
