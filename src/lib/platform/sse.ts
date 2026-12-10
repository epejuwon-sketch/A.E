const encoder = new TextEncoder();

/** Encodes one named Server-Sent Event with a JSON payload. */
export function encodeSseEvent(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function sseHeartbeat(): Uint8Array {
  return encoder.encode(': keep-alive\n\n');
}
