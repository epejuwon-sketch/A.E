export const PENDING_MESSAGE_KEY = 'ae.chat.pending';

export interface PendingMessage {
  conversationId: string;
  content: string;
}

export function stashPendingMessage(message: PendingMessage): void {
  try {
    window.sessionStorage.setItem(PENDING_MESSAGE_KEY, JSON.stringify(message));
  } catch {
    // Navigation still succeeds; the owner can type the message again.
  }
}

export function takePendingMessage(conversationId: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_MESSAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingMessage>;
    window.sessionStorage.removeItem(PENDING_MESSAGE_KEY);
    if (parsed.conversationId !== conversationId || typeof parsed.content !== 'string') return null;
    const content = parsed.content.trim();
    return content.length > 0 ? content : null;
  } catch {
    return null;
  }
}
