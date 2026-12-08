import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { ConversationView } from '@/components/chat/ConversationView';
import { getPageAuth } from '@/lib/identity/page-auth';
import { getConversationRepository } from '@/lib/modules/conversation';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { getPlanningService } from '@/lib/modules/planning';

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

  let initialPlan = null;
  try {
    const plans = await getPlanningService().listPlans(auth.session.subject, {
      conversationId: id,
      limit: 1,
    });
    const latest = plans.items[0];
    if (latest) initialPlan = await getPlanningService().getPlan(auth.session.subject, latest.id);
  } catch {
    // Planning is optional; the conversation must still open if its store is unavailable.
  }

  return (
    <ConversationView conversation={conversation} provider={provider} initialPlan={initialPlan} />
  );
}
