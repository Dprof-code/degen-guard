import { z } from 'zod';

/**
 * The part of a Telegram update we use (Bot API "Update"). Everything else is ignored, so
 * Telegram adding fields does not break us. Only text messages in private chats matter.
 */
export const telegramUpdateSchema = z.looseObject({
  update_id: z.number().int(),
  message: z
    .looseObject({
      message_id: z.number().int(),
      text: z.string().optional(),
      chat: z.looseObject({ id: z.number().int(), type: z.string() }),
      from: z
        .looseObject({
          id: z.number().int(),
          username: z.string().optional(),
          is_bot: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
});
export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>;

export const telegramLinkResponseSchema = z.object({
  deepLink: z.string(),
  expiresAt: z.string(),
});
export type TelegramLinkResponse = z.infer<typeof telegramLinkResponseSchema>;

/** A webhook update waiting on the queue. */
export const telegramUpdateJobSchema = z.object({ update: telegramUpdateSchema });
