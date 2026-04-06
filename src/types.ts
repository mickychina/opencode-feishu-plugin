export interface FeishuMessage {
  message_id: string;
  message_type: string;
  chat_id: string;
  chat_type: string;
  sender: {
    sender_id: {
      open_id?: string;
      user_id?: string;
    };
  };
  body: {
    text?: string;
  };
  create_time: string;
}

export interface FeishuConfig {
  appId: string;
  appSecret: string;
}

export interface PluginOptions {
  onMessage: (msg: FeishuMessageEvent) => Promise<void>;
}

export interface FeishuMessageEvent {
  messageId: string;
  chatId: string;
  chatType: string;
  senderId: string;
  text: string;
  createTime: number;
}

export interface DedupeCacheOptions {
  ttlMs?: number;
  maxSize?: number;
}

export interface DedupeCache {
  check(key: string): boolean;
  delete(key: string): void;
}

export interface SessionCache {
  get(userId: string): string | undefined;
  set(userId: string, sessionId: string): void;
  has(userId: string): boolean;
}
