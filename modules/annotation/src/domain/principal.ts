export type Role = 'reviewer' | 'viewer' | 'ai-reader' | 'ai-judge' | 'ai-writer' | 'notifier';

export interface Actor {
  kind: 'human' | 'ai' | 'service';
  id: string;
  model?: string;
}

export interface Principal {
  kind: 'human' | 'service' | 'ai';
  role: Role;
  actor: Actor;
  onBehalfOf?: { kind: 'human'; id: string };
  /** Audit identity. Email, GitHub login, or api-key:<prefix>. Never exported. */
  principal: string;
  channel: 'ui' | 'mcp' | 'ci';
}
