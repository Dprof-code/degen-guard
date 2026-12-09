// Names and values are verbatim from the docs. Each list doubles as the input to z.enum().

// TDD §8; SCORING §5.1
export const Severity = ['info', 'warning', 'high', 'critical'] as const;
export type Severity = (typeof Severity)[number];

// SCORING §9
export const ScoreKind = ['entry', 'safety', 'exitability'] as const;
export type ScoreKind = (typeof ScoreKind)[number];

// SCORING §9
export const ScoreStatus = ['OK', 'INSUFFICIENT_DATA'] as const;
export type ScoreStatus = (typeof ScoreStatus)[number];

// SCORING §7; PRD §6.4
export const ThesisState = [
  'ACTIVE',
  'CONFIRMED',
  'WEAKENING',
  'INVALIDATED',
  'EXPIRED',
  'BLOCKED',
  'NO_SETUP',
] as const;
export type ThesisState = (typeof ThesisState)[number];

// TDD §8
export const RiskEventState = ['clear', 'candidate', 'active', 'resolved'] as const;
export type RiskEventState = (typeof RiskEventState)[number];

// MONITORING §8
export const AlertType = [
  'PRICE_ABOVE',
  'PRICE_BELOW',
  'PRICE_CHANGE',
  'LIQUIDITY_BELOW',
  'LIQUIDITY_CHANGE',
  'VOLUME_ABOVE',
  'ENTRY_ZONE',
  'TARGET_HIT',
  'STOP_HIT',
  'SCORE_THRESHOLD',
  'SAFETY_RISK',
  'THESIS_STATE',
] as const;
export type AlertType = (typeof AlertType)[number];

// TDD §8
export const AlertStatus = ['ACTIVE', 'PAUSED', 'FIRED', 'DELETED'] as const;
export type AlertStatus = (typeof AlertStatus)[number];

// TDD §8
export const AlertEventState = [
  'OPEN',
  'ACKNOWLEDGED',
  'RESOLVED',
  'SUPERSEDED',
  'EXPIRED',
] as const;
export type AlertEventState = (typeof AlertEventState)[number];

// TDD §8
export const CandidateState = [
  'DISCOVERED',
  'REJECTED',
  'QUALIFIED',
  'ANALYZED',
  'PUBLISHED',
  'EXPIRED',
] as const;
export type CandidateState = (typeof CandidateState)[number];

// TDD §8
export const UserRole = ['user', 'admin'] as const;
export type UserRole = (typeof UserRole)[number];

export const IdentityProvider = ['email', 'wallet', 'telegram'] as const;
export type IdentityProvider = (typeof IdentityProvider)[number];

// TDD §8
export const TelegramStatus = ['ACTIVE', 'PAUSED', 'BLOCKED'] as const;
export type TelegramStatus = (typeof TelegramStatus)[number];

// TDD §8; SCORING §2.1
export const DataStatus = ['observed', 'estimated', 'missing', 'stale', 'expired'] as const;
export type DataStatus = (typeof DataStatus)[number];

// SCORING §5.1
export const FlagCode = [
  'MINT_AUTHORITY_ACTIVE',
  'FREEZE_AUTHORITY_ACTIVE',
  'HONEYPOT',
  'PERMANENT_DELEGATE',
  'LIQUIDITY_CRITICAL_LOW',
  'LIQUIDITY_COLLAPSE',
  'DOMINANT_HOLDER',
  'HIGH_TRANSFER_FEE',
  'PRICE_COLLAPSE',
  'CONCENTRATED_HOLDERS',
  'NEW_POOL',
  'BONDING_CURVE',
  'LIQUIDITY_DROP',
  'ABNORMAL_SELLING',
  'AUTHORITY_UNVERIFIED',
  'ISSUER_CONTROLS',
  'DATA_STALE',
  'DATA_DISAGREEMENT',
] as const;
export type FlagCode = (typeof FlagCode)[number];

// SCORING §2.1
export const DataSource = ['coingecko', 'solana_rpc', 'jupiter', 'derived', 'replay'] as const;
export type DataSource = (typeof DataSource)[number];

// External market and chain providers (TDD §3.3)
export const Provider = ['coingecko', 'solana_rpc', 'jupiter'] as const;
export type Provider = (typeof Provider)[number];

// SCORING §2.2
export const AuthorityStatus = ['active', 'revoked', 'unknown'] as const;
export type AuthorityStatus = (typeof AuthorityStatus)[number];

// SCORING §2.2
export const DexType = ['cpmm', 'clmm', 'dlmm', 'bonding_curve', 'unknown'] as const;
export type DexType = (typeof DexType)[number];

// PRD §14.1
export const TokenProgram = ['spl', 'token2022'] as const;
export type TokenProgram = (typeof TokenProgram)[number];

// SCORING §9
export const ExitMethod = [
  'jupiter_quote',
  'jupiter_quote_via_sol',
  'amm_estimate',
  'bonding_curve',
] as const;
export type ExitMethod = (typeof ExitMethod)[number];

export const AlertMode = ['once', 'repeat'] as const;
export type AlertMode = (typeof AlertMode)[number];

export const AlertChannel = ['web', 'telegram'] as const;
export type AlertChannel = (typeof AlertChannel)[number];

// PRD §14 / TDD FR-WATCH-01 / FR-ALERT-07: per-user caps for the hackathon build.
export const USER_LIMITS = { watchlists: 5, tokensPerWatchlist: 50, alerts: 100 } as const;
export const DEFAULT_WATCHLIST_NAME = 'My watchlist';

// MONITORING §7
export const RiskRuleCode = [
  'R_LIQ_DROP_FAST',
  'R_LIQ_DROP_SLOW',
  'R_LIQ_FLOOR',
  'R_SELL_PRESSURE',
  'R_PRICE_CRASH',
  'R_LARGE_HOLDER_EXIT',
  'R_LARGE_SELL',
  'R_AUTHORITY_CHANGE',
  'R_NEW_CRITICAL_FLAG',
  'R_SAFETY_DROP',
  'R_DATA_STALE',
] as const;
export type RiskRuleCode = (typeof RiskRuleCode)[number];

// MONITORING §6 and §7
export const RISK_JOBS = {
  evaluateRisk: 'evaluate-risk',
  confirmRisk: 'confirm-risk',
  fanoutRiskEvent: 'fanout-risk-event',
} as const;
/** The confirmation fetch runs this long after a rule becomes a candidate. */
export const CONFIRM_DELAY_MS = 20_000;
/** A risk event resolves after its condition is clear for this many evaluations in a row. */
export const RESOLVE_AFTER_CLEAR = 2;

// MONITORING §6
export const ALERT_JOBS = {
  evaluateUserAlerts: 'evaluate-user-alerts',
  expireAlertEvents: 'expire-alert-events',
} as const;

// TDD §8
export const TelegramStatus = ['ACTIVE', 'PAUSED', 'BLOCKED'] as const;
export type TelegramStatus = (typeof TelegramStatus)[number];
