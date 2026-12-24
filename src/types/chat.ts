// src/types/chat.ts
export interface ChatMessage {
	id: string;
	user: string;
	content: string;
	timestamp: number;
	/** Members named with @ in this message. */
	mentions?: string[];
}

export interface ChatContextType {
	messages: ChatMessage[];
	isConnected: boolean;
	sendMessage: (content: string, mentions?: string[]) => void;
}
