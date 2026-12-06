import { z } from 'zod';

export type Button = { text: string } & ({ callback_data: string } | { url: string });
export type Keyboard = Button[][];
export type ReplyKeyboard = string[][];

export type TelegramResult =
  | { state: 'SENT'; messageId?: string }
  | { state: 'RETRY'; afterSeconds: number }
  | { state: 'FAILED'; failure: 'BLOCKED' | 'REJECTED' }
  | { state: 'UNKNOWN'; failure: 'UNCONFIRMED' };

export type TelegramBot = {
  message: (chat: string, text: string, buttons?: Keyboard, menu?: ReplyKeyboard) => Promise<TelegramResult>;
  document: (chat: string, name: string, pdf: Buffer) => Promise<TelegramResult>;
  answer: (callbackId: string) => Promise<TelegramResult>;
};

const telegramResponse = z.object({
  ok: z.boolean(),
  result: z.union([z.boolean(), z.object({ message_id: z.number().int().positive().safe() })]).optional(),
  error_code: z.number().int().optional(),
  parameters: z.object({ retry_after: z.number().int().nonnegative() }).optional(),
});

export function createTelegramBot(token: string): TelegramBot {
  async function call(method: 'sendMessage' | 'sendDocument' | 'answerCallbackQuery', payload: object): Promise<TelegramResult> {
    try {
      const multipart = payload instanceof FormData;
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7_000),
        ...(multipart ? { body: payload } : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      });
      if (response.status >= 500) return { state: 'UNKNOWN', failure: 'UNCONFIRMED' };
      const parsed = telegramResponse.safeParse(await response.json());
      if (!parsed.success) return { state: 'UNKNOWN', failure: 'UNCONFIRMED' };
      const data = parsed.data;
      if (response.ok && data.ok) {
        return { state: 'SENT', messageId: typeof data.result === 'object' ? String(data.result.message_id) : undefined };
      }
      if (!data.ok && data.error_code === 429) {
        return { state: 'RETRY', afterSeconds: data.parameters?.retry_after ?? 60 };
      }
      if (!data.ok && data.error_code && data.error_code >= 400 && data.error_code < 500) {
        return { state: 'FAILED', failure: data.error_code === 403 ? 'BLOCKED' : 'REJECTED' };
      }
      return { state: 'UNKNOWN', failure: 'UNCONFIRMED' };
    } catch {
      // The request may have reached Telegram. Logging the exception could expose its URL and token.
      return { state: 'UNKNOWN', failure: 'UNCONFIRMED' };
    }
  }

  return {
    message: (chat, text, buttons, menu) => call('sendMessage', {
      chat_id: chat, text, protect_content: true, link_preview_options: { is_disabled: true },
      reply_markup: buttons ? { inline_keyboard: buttons }
        : menu ? { keyboard: menu.map((row) => row.map((label) => ({ text: label }))), resize_keyboard: true }
          : undefined,
    }),
    document: (chat, name, pdf) => {
      const input = new FormData();
      input.append('chat_id', chat);
      input.append('protect_content', 'true');
      input.append('document', new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), name);
      return call('sendDocument', input);
    },
    answer: (callbackId) => call('answerCallbackQuery', { callback_query_id: callbackId }),
  };
}
