// Plain definitions used by the Term tooltip and the glossary page.
export const GLOSSARY = {
  'mint-address': {
    term: 'Token address',
    meaning:
      'The unique ID of a token on Solana, also called the mint address. Copy it from a source you trust: copies of popular tokens use look-alike names.',
  },
  'mint-authority': {
    term: 'Mint authority',
    meaning:
      'The right to create new tokens. While someone holds it, they can add supply and dilute everyone else.',
  },
  'freeze-authority': {
    term: 'Freeze authority',
    meaning: 'The right to freeze a holder’s tokens so they cannot be moved or sold.',
  },
  liquidity: {
    term: 'Liquidity',
    meaning:
      'The money sitting in the trading pool. The less there is, the more the price moves against you when you trade.',
  },
  pool: {
    term: 'Trading pool',
    meaning: 'The pot of two assets that trades happen against on a decentralised exchange.',
  },
  slippage: {
    term: 'Selling loss',
    meaning:
      'How much less than the current price you would receive for a sale of this size, from fees and from moving the price.',
  },
  holders: {
    term: 'Holder concentration',
    meaning:
      'How much of the supply sits in a few wallets. A large holder selling can move the price sharply.',
  },
  'bonding-curve': {
    term: 'Launch curve',
    meaning:
      'The way new launchpad tokens trade before they move to a normal pool. Prices there behave differently.',
  },
  'gt-score': {
    term: 'GT Score',
    meaning:
      'GeckoTerminal’s own rating of a token’s listing. Shown for reference; it is not part of our scores.',
  },
  confidence: {
    term: 'Confidence',
    meaning:
      'How complete and fresh the data behind a score is. It is not the chance of the price going up or down.',
  },
} as const;

export type TermId = keyof typeof GLOSSARY;
