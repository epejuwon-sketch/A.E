import type { Metadata } from 'next';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { ChatSurface } from '@/components/chat/ChatSurface';
import { getPageAuth } from '@/lib/identity/page-auth';
import { getConversationRepository } from '@/lib/modules/conversation';
import { getDefaultProvider } from '@/lib/modules/intelligence';

export const metadata: Metadata = { title: 'Chat' };
export const dynamic = 'force-dynamic';

export default async function ChatPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Your conversations are private"
        description="Sign in to start a conversation. Messages are stored under your session and are never readable without one."
      />
    );
  }

  const [provider, storage] = await Promise.all([
    getDefaultProvider().status(),
    getConversationRepository().describe(),
  ]);

  return <ChatSurface provider={provider} storageReady={storage.state === 'ready'} />;
}
