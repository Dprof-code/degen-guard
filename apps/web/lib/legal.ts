// Plain-language legal pages. These are drafts for the owner to review before launch; they are
// not legal advice (DECISIONS D-217).
export type LegalPage = { title: string; paragraphs: string[] };

export const LEGAL: Record<string, LegalPage> = {
  terms: {
    title: 'Terms of use',
    paragraphs: [
      'DegenGuard is a free tool that reads public market and blockchain data and shows scores and warnings about Solana tokens. By using it you agree to these terms.',
      'You use DegenGuard at your own risk. What you do with a token is your decision. We do not trade for you, hold your money or give advice about what to do.',
      'Data comes from third parties and can be late, incomplete or wrong. Every score shows how old its data is. We do not promise that a score or alert is correct, timely or complete.',
      'Do not use DegenGuard to harm others or to overload it. We can limit or end access to anyone who does.',
      'We may change the tool or these terms. The page shows the current version.',
    ],
  },
  privacy: {
    title: 'Privacy',
    paragraphs: [
      'We keep what is needed to run your account: your email address, wallet address or Telegram identity, whichever you sign in with, your watchlists, positions you enter, settings and the alerts we sent.',
      'Signing in with a wallet only asks you to sign a message. We never ask for a seed phrase, private key or a transaction, and we never see your keys.',
      'We read what a linked wallet holds from the public Solana network, only for wallets you proved are yours.',
      'Explanations are written by an AI service from token data. Your personal details are not sent to it.',
      'Sessions use a cookie that is only for signing you in. You can disconnect Telegram and remove sign-in methods in settings.',
    ],
  },
  disclaimer: {
    title: 'Disclaimer',
    paragraphs: [
      'Scores describe current data. They are indicators, not predictions and not financial advice. A high score does not mean a token is without risk, and a low score does not mean it will fall.',
      'DegenGuard cannot see everything. Risks that are not in the data we read will not appear in a score.',
      'Replayed or simulated data is always labelled as a simulation and is never shown as live.',
      'Trading tokens can lose all of your money. Decide for yourself and never risk more than you can afford to lose.',
    ],
  },
};
