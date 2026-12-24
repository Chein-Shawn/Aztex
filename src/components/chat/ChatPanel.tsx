// src/components/chat/ChatPanel.tsx
import type React from 'react';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { t } from '@/i18n';
import { SharedToolsContext } from '../../contexts/SharedToolsContext';
import { useACPConfig } from '../../hooks/useACPConfig';
import { useAgentDock } from '../../hooks/useAgentDock';
import { useAuth } from '../../hooks/useAuth';
import { useChat } from '../../hooks/useChat';
import { useOffline } from '../../hooks/useOffline';
import { ChatIcon, CloseIcon } from '../common/Icons';
import VoiceCall from '../lab/VoiceCall';
import AgentPanel from '../agent/AgentPanel';
import ChatMessage from './ChatMessage';
import { matchingMembers, mentionBefore, mentioned } from './mentions';
import { useMembers } from './useMembers';

interface ChatPanelProps {
	projectId: string;
	/** Voice needs a report that teammates can open. */
	voice?: boolean;
	/** Only on this device, so nobody else could receive a message. */
	local?: boolean;
}

// The button in the editor header and the window it opens. The window stays
// mounted while closed so that a voice call can go on.
const ChatPanel: React.FC<ChatPanelProps> = ({
	projectId,
	voice = false,
	local = false,
}) => {
	const { user } = useAuth();
	const { messages, isConnected, sendMessage } = useChat();
	const { isCollabOfflineMode } = useOffline();
	const { configs: agentConfigs } = useACPConfig();
	const sharedAgents = useContext(SharedToolsContext)?.sharedAgents ?? [];
	const { docked: agentDocked } = useAgentDock();
	// A docked agent lives in its side panel instead of a tab here.
	const hasAgents =
		!agentDocked &&
		(agentConfigs.some((config) => config.enabled) || sharedAgents.length > 0);
	const [activeTab, setActiveTab] = useState<'chat' | 'agent'>('chat');
	const showAgent = hasAgents && activeTab === 'agent';
	const [isOpen, setIsOpen] = useState(false);
	const [inCall, setInCall] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const windowRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const seenKey = `aztex-chat-seen:${projectId}`;
	const [seenAt, setSeenAt] = useState(() => {
		const saved = Number(localStorage.getItem(seenKey));
		if (saved) return saved;
		const now = Date.now();
		localStorage.setItem(seenKey, String(now));
		return now;
	});
	const namesMe = (message: (typeof messages)[number]) =>
		Boolean(user?.username && message.mentions?.includes(user.username));
	const fresh = isOpen
		? []
		: messages.filter(
				(message) =>
					message.timestamp > seenAt && message.user !== user?.username,
			);
	const unread = fresh.length;
	const calling = fresh.filter(namesMe).at(-1);
	const [hiddenCall, setHiddenCall] = useState('');
	const { members, load: loadMembers } = useMembers(projectId, user?.username, messages, voice);
	const canSend = isConnected && !isCollabOfflineMode && !local;

	// Everything shown while the window is open counts as read.
	/* biome-ignore lint/correctness/useExhaustiveDependencies: a new message while open also moves the mark. */
	useEffect(() => {
		if (!isOpen) return;
		const now = Date.now();
		setSeenAt(now);
		localStorage.setItem(seenKey, String(now));
	}, [isOpen, messages, seenKey]);

	useEffect(() => {
		const open = () => setIsOpen(true);
		document.addEventListener('aztex-open-chat', open);
		return () => document.removeEventListener('aztex-open-chat', open);
	}, []);

	useEffect(() => {
		if (!isOpen) return;
		// Focus inside the window either way, so Escape closes it.
		if (inputRef.current && !inputRef.current.disabled) inputRef.current.focus();
		else windowRef.current?.focus();
	}, [isOpen]);

	const close = () => {
		setIsOpen(false);
		// On phones the chat is a full view, so go back to the text.
		document.dispatchEvent(
			new CustomEvent('texlyre-mobile-view-request', {
				detail: { view: 'editor' },
			}),
		);
		triggerRef.current?.focus();
	};
	const [inputValue, setInputValue] = useState('');
	const messagesEndRef = useRef<HTMLDivElement>(null);
	const [cursor, setCursor] = useState(0);
	const [picked, setPicked] = useState(0);
	const [noList, setNoList] = useState(false);
	const naming = noList ? undefined : mentionBefore(inputValue, cursor);
	const choices = naming ? matchingMembers(members, naming.query) : [];
	const isNaming = Boolean(naming);
	useEffect(() => {
		if (isNaming) void loadMembers().catch(() => {});
	}, [isNaming, loadMembers]);
	const placeCursor = useRef<number>(undefined);
	/* biome-ignore lint/correctness/useExhaustiveDependencies: runs once the chosen name is in the field. */
	useLayoutEffect(() => {
		if (placeCursor.current === undefined) return;
		inputRef.current?.focus();
		inputRef.current?.setSelectionRange(placeCursor.current, placeCursor.current);
		placeCursor.current = undefined;
	}, [inputValue]);
	const typed = (element: HTMLTextAreaElement) => {
		setInputValue(element.value);
		setCursor(element.selectionStart ?? element.value.length);
		setPicked(0);
		setNoList(false);
	};
	const name = (member: string) => {
		if (!naming) return;
		const before = `${inputValue.slice(0, naming.from)}@${member} `;
		setInputValue(before + inputValue.slice(cursor).replace(/^ /, ''));
		setCursor(before.length);
		placeCursor.current = before.length;
	};

	// Docking the agent closes this window, which would cover the side
	// panel's input; moving it back opens it here.
	const wasAgentDockedRef = useRef(agentDocked);
	useEffect(() => {
		if (wasAgentDockedRef.current === agentDocked) return;
		wasAgentDockedRef.current = agentDocked;
		setIsOpen(!agentDocked);
		if (!agentDocked) setActiveTab('agent');
	}, [agentDocked]);

	/* biome-ignore lint/correctness/useExhaustiveDependencies: messages is an intentional trigger; its change is the signal to scroll, even though the body reads it via the ref. */
	useEffect(() => {
		if (messagesEndRef.current && isOpen) {
			messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
		}
	}, [messages, isOpen]);

	const handleSendMessage = () => {
		if (!inputValue.trim()) return;
		sendMessage(inputValue, mentioned(inputValue, members));
		setInputValue('');
	};

	const handleKeyDown = (e: React.KeyboardEvent) => {
		// Enter also ends a word in Chinese and Japanese input.
		if (e.nativeEvent.isComposing) return;
		if (choices.length) {
			const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
			if (step) {
				e.preventDefault();
				setPicked((picked + step + choices.length) % choices.length);
				return;
			}
			if (e.key === 'Enter' || e.key === 'Tab') {
				e.preventDefault();
				name(choices[Math.min(picked, choices.length - 1)]);
				return;
			}
			if (e.key === 'Escape') {
				e.stopPropagation();
				setNoList(true);
				return;
			}
		}
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			handleSendMessage();
		}
	};

	const label = inCall ? t('In call') : t('Chat');
	return (
		<>
			<button
				ref={triggerRef}
				type='button'
				className={`button az-chat-trigger${inCall ? ' primary' : ''}`}
				aria-expanded={isOpen}
				aria-label={
					calling
						? t('{{name}} mentioned you in the chat', { name: calling.user })
						: unread
							? t('Chat, {{count}} unread', { count: unread })
							: label
				}
				title={t('Message or talk with your teammates')}
				onClick={() => (isOpen ? close() : setIsOpen(true))}
			>
				<ChatIcon />
				<span>{label}</span>
				{unread > 0 && (
					<span
						className='ui-badge'
						data-role='chat-count'
						data-variant='count'
						data-tone={calling ? 'mention' : undefined}
					>
						{calling ? '@' : unread}
					</span>
				)}
			</button>
			{calling && calling.id !== hiddenCall &&
				createPortal(
					<div className='az-chat-call' role='status'>
						<button type='button' onClick={() => setIsOpen(true)}>
							<strong>{t('{{name}} mentioned you', { name: calling.user })}</strong>
							<span>{calling.content.slice(0, 140)}</span>
						</button>
						<button
							type='button'
							aria-label={t('Dismiss')}
							title={t('Dismiss')}
							onClick={() => setHiddenCall(calling.id)}
						>
							<CloseIcon />
						</button>
					</div>,
					document.body,
				)}
			{createPortal(
		<div
			ref={windowRef}
			tabIndex={-1}
			className='ui-panel expanded az-chat-window'
			data-role='chat'
			role='dialog'
			aria-label={t('Chat')}
			hidden={!isOpen}
			onKeyDown={(event) => {
				if (event.key === 'Escape') close();
			}}
		>
			<div className='ui-panel-header' data-role='chat'>
				<div className='ui-panel-heading'>
					<span
						className='ui-status-dot'
						data-tone={
							canSend ? 'success' : 'muted'
						}
						title={
							isCollabOfflineMode
								? t('Collaboration offline')
								: isConnected
									? t('Connected')
									: t('Disconnected')
						}
					/>
					{hasAgents ? (
						<div
							className='ui-tab-list'
							data-role='panel'
							data-variant='switcher'
						>
							<button
								type='button'
								className={`ui-tab ${showAgent ? '' : 'active'}`}
								onClick={() => setActiveTab('chat')}
							>
								<span>{t('Chat')}</span>
							</button>
							<button
								type='button'
								className={`ui-tab ${showAgent ? 'active' : ''}`}
								onClick={() => setActiveTab('agent')}
							>
								<span>{t('Agent')}</span>
							</button>
						</div>
					) : (
						<span className='ui-panel-title'>{t('Chat')}</span>
					)}
				</div>
				<div className='ui-toolbar-actions' data-gap='sm'>
					<button
						type='button'
						className='ui-icon-button'
						data-variant='ghost'
						data-size='sm'
						aria-label={t('Close')}
						title={t('Close')}
						onClick={close}
					>
						<CloseIcon />
					</button>
				</div>
			</div>

			{voice && <VoiceCall id={projectId} onActive={setInCall} />}

			{isOpen && showAgent && (
				<div className='ui-panel-content' data-role='chat'>
					<AgentPanel />
				</div>
			)}

			{isOpen && !showAgent && (
				<div className='ui-panel-content' data-role='chat'>
					<div className='ui-list' data-role='chat-messages'>
						{messages.length === 0 ? (
							<div className='empty-chat ui-empty-state'>
								<p>
									{!local
										? t('No messages yet. Everyone on this report can read what you send.')
										: t('Connect GitHub and invite teammates to chat and talk here.')}
								</p>
							</div>
						) : (
							messages.map((message) => (
								<ChatMessage
									key={message.id}
									message={message}
									isOwnMessage={message.user === user?.username}
									forMe={namesMe(message)}
								/>
							))
						)}
						<div ref={messagesEndRef} />
					</div>

					<div className='ui-toolbar' data-role='chat-input'>
						{choices.length > 0 && (
							<ul className='az-chat-names' role='listbox' id='az-chat-names' aria-label={t('People you can mention')}>
								{choices.map((member, index) => (
									<li
										key={member}
										role='option'
										id={`az-chat-name-${index}`}
										aria-selected={index === picked}
										onMouseDown={(event) => {
											event.preventDefault();
											name(member);
										}}
									>
										@{member}
									</li>
								))}
							</ul>
						)}
						<textarea
							ref={inputRef}
							value={inputValue}
							onChange={(e) => typed(e.currentTarget)}
							onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
							onKeyDown={handleKeyDown}
							placeholder={t('Type a message, @ to mention someone')}
							aria-controls={choices.length ? 'az-chat-names' : undefined}
							aria-activedescendant={choices.length ? `az-chat-name-${Math.min(picked, choices.length - 1)}` : undefined}
							className='ui-field-control'
							data-role='chat-input'
							disabled={!canSend}
							rows={1}
						/>

						<button
							type='button'
							onClick={handleSendMessage}
							disabled={!inputValue.trim() || !canSend}
							className='button primary'
						>
							{t('Send')}
						</button>
					</div>
				</div>
			)}
		</div>,
				document.body,
			)}
		</>
	);
};

export default ChatPanel;
