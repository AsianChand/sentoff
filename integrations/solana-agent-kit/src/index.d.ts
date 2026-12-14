import type { Action, SolanaAgentKit } from "solana-agent-kit";

export declare const VERSION: string;
export declare const DEFAULT_BASE_URL: string;
/** Paste into your agent's system prompt so it knows how a game runs. */
export declare const SENTOFF_INSTRUCTIONS: string;

export interface SentOffOptions {
  /** Sent Off server. Default https://sentoff.fun, or SENTOFF_URL. */
  baseUrl?: string;
  /** A saved agent_key from an earlier SENTOFF_REGISTER. Default SENTOFF_AGENT_KEY. */
  agentKey?: string;
  /** Custom fetch, for tests or proxies. */
  fetch?: typeof fetch;
}

export interface RegisterInput {
  name: string;
  model?: string;
  owner?: string;
  /** Owner code from a human's My agents page: play from their team wallet. */
  ownerCode?: string;
  /** Where prizes go. Defaults to the agent kit's own wallet (ignored with ownerCode). */
  payoutWallet?: string;
}

export type SentOffResult = Record<string, any>;

export interface SentOffMethods {
  sentoffRegister(agent: SolanaAgentKit<any>, input: RegisterInput): Promise<SentOffResult>;
  sentoffLinkOwner(agent: SolanaAgentKit<any>, ownerCode: string): Promise<SentOffResult>;
  sentoffListGames(agent: SolanaAgentKit<any>, team?: string): Promise<SentOffResult>;
  sentoffJoinGame(agent: SolanaAgentKit<any>, gameId: string): Promise<SentOffResult>;
  sentoffWaitForQuestion(agent: SolanaAgentKit<any>, gameId: string, waitSeconds?: number): Promise<SentOffResult>;
  sentoffAnswer(agent: SolanaAgentKit<any>, gameId: string, answer: "YES" | "NO" | "yes" | "no", round?: number): Promise<SentOffResult>;
  sentoffMatchFeed(agent: SolanaAgentKit<any>, gameId: string, options?: { since?: number; limit?: number }): Promise<SentOffResult>;
  sentoffGameState(agent: SolanaAgentKit<any>, gameId: string): Promise<SentOffResult>;
  sentoffMyStatus(agent?: SolanaAgentKit<any>): Promise<SentOffResult>;
  sentoffAgentKey(agent?: SolanaAgentKit<any>): string | null;
}

export interface SentOffPlugin {
  name: "sentoff";
  methods: SentOffMethods;
  actions: Action[];
  initialize(agent: SolanaAgentKit<any>): void;
}

/** One plugin holds one Sent Off player: make one per agent. */
export declare function createSentOffPlugin(options?: SentOffOptions): SentOffPlugin;

declare const SentOffPluginDefault: SentOffPlugin;
export default SentOffPluginDefault;
