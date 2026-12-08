import type { Metadata } from 'next';

import { ChatSurface } from '@/components/chat/ChatSurface';
import { conversationRepository } from '@/lib/modules/conversation';
import { getDefaultProvider } from '@/lib/modules/intelligence';

export const metadata: Metadata = { title: 'Chat' };
export const dynamic = 'force-dynamic';

export default async function ChatPage() {
  const [provider, history] = await Promise.all([
    getDefaultProvider().status(),
    conversationRepository.describe(),
  ]);

  return <ChatSurface provider={provider} history={history} />;
}
