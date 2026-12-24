import { useCallback, useMemo, useState } from 'react';

import type { ChatMessage } from '../../types/chat';

/** Who can be named: people who wrote here, are here now, or may open the report. */
export function useMembers(projectId: string, me: string | undefined, messages: ChatMessage[], cloud: boolean) {
	const [found, setFound] = useState<string[]>([]);
	const load = useCallback(async () => {
		if (!cloud) return;
		const { peerReport } = await import('../lab/peerRepository');
		const { github } = await import('../lab/githubClient');
		const { readPlaces } = await import('../lab/peerPlaces');
		const report = peerReport(projectId), awareness = report.provider?.awareness;
		const here = awareness ? readPlaces(awareness).map((person) => person.name) : [];
		setFound((old) => [...new Set([...old, ...here])]);
		// Not everyone is allowed to read this list; the others still see who is here.
		const people = await github<{ login: string }[]>(`/repos/${report.repo.full_name}/collaborators?per_page=100`).catch(() => []);
		setFound((old) => [...new Set([...old, ...people.map((person) => person.login)])]);
	}, [cloud, projectId]);
	const members = useMemo(
		() => [...new Set([...found, ...messages.map((message) => message.user)])].filter((name) => name && name !== me),
		[found, messages, me],
	);
	return { members, load };
}
