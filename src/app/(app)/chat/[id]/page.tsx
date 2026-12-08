import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { ConversationView } from '@/components/chat/ConversationView';
import { getPageAuth } from '@/lib/identity/page-auth';
import { getConversationRepository } from '@/lib/modules/conversation';
import { getDefaultProvider } from '@/lib/modules/intelligence';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Conversation' };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="This conversation is private"
        description="Sign in with the owner passphrase to open it. The identifier alone grants nothing."
      />
    );
  }

  const { id } = await params;
  const [conversation, provider] = await Promise.all([
    getConversationRepository().get(auth.session.subject, id),
    getDefaultProvider().status(),
  ]);

  if (!conversation) notFound();

  return <ConversationView conversation={conversation} provider={provider} />;
}
