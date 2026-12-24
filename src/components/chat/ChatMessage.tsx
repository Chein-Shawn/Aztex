// src/components/chat/ChatMessage.tsx
import type React from 'react';

import { formatDate, formatTimestamp } from '../../utils/dateUtils';
import type { ChatMessage as Message } from '../../types/chat';
import MarkdownContent from '../common/MarkdownContent';
import { boldMentions } from './mentions';

interface ChatMessageProps {
	message: Message;
	isOwnMessage: boolean;
	/** This message names the reader. */
	forMe?: boolean;
}

const ChatMessage: React.FC<ChatMessageProps> = ({ message, isOwnMessage, forMe = false }) => {
	return (
		<div
			className={`chat-message ${isOwnMessage ? 'own-message' : 'other-message'}${forMe ? ' is-for-me' : ''}`}
		>
			<div className='message-content'>
				{!isOwnMessage && <div className='message-user'>{message.user}</div>}
				<MarkdownContent className='message-text' content={boldMentions(message.content, message.mentions)} />
				<div
					className='message-timestamp'
					title={formatDate(message.timestamp)}
				>
					{formatTimestamp(message.timestamp)}
				</div>
			</div>
		</div>
	);
};

export default ChatMessage;
