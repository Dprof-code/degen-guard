// The only place that talks to Anthropic (CLAUDE.md §4). The key is never logged or returned.
export type Completion = { text: string; inputTokens: number; outputTokens: number };

export type ClaudeClient = {
  complete: (request: {
    model: string;
    system: string;
    user: string;
    maxTokens: number;
    timeoutMs: number;
  }) => Promise<Completion>;
};

/** The provider failed, timed out, or answered something unusable. Not the model's fault. */
export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

export function createClaudeClient(options: { apiKey: string; fetch?: Fetch }): ClaudeClient {
  const doFetch = options.fetch ?? fetch;
  return {
    async complete({ model, system, user, maxTokens, timeoutMs }) {
      let response: Response;
      try {
        response = await doFetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': options.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: maxTokens,
            system,
            messages: [{ role: 'user', content: user }],
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new AiProviderError('The AI provider could not be reached.', null);
      }
      if (!response.ok) {
        throw new AiProviderError(
          `The AI provider answered ${String(response.status)}.`,
          response.status,
        );
      }
      const body = (await response.json().catch(() => null)) as {
        content?: { type?: string; text?: string }[];
        usage?: { input_tokens?: number; output_tokens?: number };
      } | null;
      const text = body?.content
        ?.filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join('');
      if (!text) throw new AiProviderError('The AI provider sent no text.', response.status);
      return {
        text,
        inputTokens: body?.usage?.input_tokens ?? 0,
        outputTokens: body?.usage?.output_tokens ?? 0,
      };
    },
  };
}
