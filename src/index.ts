import lark from '@larksuiteoapi/node-sdk';
import type { Plugin } from '@opencode-ai/plugin';
import { createDedupeCache } from './dedup.js';
import type { FeishuMessageEvent } from './types.js';
import fs from 'fs';
import path from 'path';

const EVENT_DEDUP = createDedupeCache({ ttlMs: 5 * 60 * 1000, maxSize: 2000 });

let feishuClient: lark.Client | null = null;
let botId: string | null = null;
let startupTime = Date.now();

const processedMessages = new Set<string>();
const processingMessages = new Set<string>();
const sessionCache = new Map<string, string>();

const DEDUP_FILE = path.join(process.env.HOME || '/root', '.opencode-feishu-dedup.json');

function loadDedupCache() {
  try {
    if (fs.existsSync(DEDUP_FILE)) {
      const data = fs.readFileSync(DEDUP_FILE, 'utf-8');
      const arr = JSON.parse(data);
      arr.forEach((id: string) => processedMessages.add(id));
      console.log(`📥 加载了 ${arr.length} 条历史消息缓存`);
    }
  } catch {}
}

function saveDedupCache() {
  try {
    const arr = Array.from(processedMessages).slice(-1000);
    fs.writeFileSync(DEDUP_FILE, JSON.stringify(arr));
  } catch {}
}

function createFeishuClient(appId: string, appSecret: string): lark.Client {
  return new lark.Client({
    appId,
    appSecret,
    loggerLevel: lark.LoggerLevel.warn,
  });
}

async function probeBot(client: lark.Client): Promise<string> {
  const res = await client.request({
    method: 'POST',
    url: '/open-apis/bot/v1/openclaw_bot/ping',
    data: { needBotInfo: true },
  });
  if (res.code === 0) {
    return res.data.pingBotInfo.open_id;
  }
  throw new Error(res.msg);
}

async function sendMessage(
  client: lark.Client,
  chatId: string,
  text: string
): Promise<void> {
  await client.im.message.create({
    params: { receive_id_type: 'chat_id' },
    data: {
      receive_id: chatId,
      msg_type: 'text',
      content: JSON.stringify({ text }),
    },
  });
}

export interface FeishuPluginConfig {
  appId: string;
  appSecret: string;
  opencodeUrl?: string;
}

export interface FeishuPluginOptions {
  config: FeishuPluginConfig;
  onMessage?: (event: FeishuMessageEvent) => Promise<string>;
}

export function createFeishuPlugin(options: FeishuPluginOptions): Plugin {
  const { config, onMessage } = options;
  const { appId, appSecret, opencodeUrl = 'http://127.0.0.1:4096' } = config;

  return async () => {
    console.log('📱 飞书插件已加载');

    if (!appId || !appSecret) {
      console.error('❌ 请配置 FEISHU_APP_ID 和 FEISHU_APP_SECRET');
      return {};
    }

    feishuClient = createFeishuClient(appId, appSecret);

    try {
      botId = await probeBot(feishuClient);
      console.log(`✅ 飞书机器人已连接: ${botId}`);
    } catch (e) {
      console.error('❌ 飞书机器人连接失败:', e);
    }

    loadDedupCache();
    setInterval(saveDedupCache, 30000);

    const eventDispatcher = new lark.EventDispatcher({
      encryptKey: '',
      verificationToken: '',
    }).register({
      'im.message.receive_v1': async (data) => {
        const message = data.message;
        if (!message) return;

        const msgId = message.message_id;
        const eventKey = `evt:${msgId}`;

        if (EVENT_DEDUP.check(eventKey)) {
          console.log('⏭️ 跳过重复事件:', msgId);
          return;
        }

        if (processedMessages.has(msgId) || processingMessages.has(msgId)) {
          console.log('⏭️ 跳过重复消息:', msgId);
          return;
        }

        const msgTime = parseInt(message.create_time);
        if (!isNaN(msgTime) && msgTime < startupTime) {
          console.log(`⏭️ 消息来自启动前: ${msgId}`);
          EVENT_DEDUP.delete(`evt:${msgId}`);
          processedMessages.add(msgId);
          saveDedupCache();
          return;
        }

        const senderId = data.sender?.sender_id?.open_id;
        if (botId && senderId === botId) {
          return;
        }

        processingMessages.add(msgId);

        const chatId = data.message?.chat_id;
        if (!chatId) return;

        if (message.message_type === 'text' && message.content) {
          try {
            const content = JSON.parse(message.content);
            const text = content.text?.trim();

            if (!text) {
              processedMessages.add(msgId);
              processingMessages.delete(msgId);
              return;
            }

            console.log('💬 收到消息:', text.slice(0, 50));

            if (onMessage) {
              const response = await onMessage({
                messageId: msgId,
                chatId,
                chatType: message.chat_type,
                senderId: senderId || '',
                text,
                createTime: msgTime,
              });

              await sendMessage(feishuClient!, chatId, response);
              console.log('✅ 已回复');
            }
          } catch (e) {
            console.error('❌ 处理失败:', e);
            try {
              await sendMessage(
                feishuClient!,
                chatId,
                `❌ 处理失败: ${e}`
              );
            } catch {}
          } finally {
            processedMessages.add(msgId);
            processingMessages.delete(msgId);
            if (processedMessages.size > 1000) {
              const first = processedMessages.values().next().value;
              if (first) processedMessages.delete(first);
            }
          }
        }
      },
    });

    const wsClient = new lark.WSClient({
      appId,
      appSecret,
      loggerLevel: lark.LoggerLevel.warn,
    });

    wsClient.start({
      eventDispatcher,
    });

    console.log('🔌 飞书连接已启动');

    return {};
  };
}

export function createPlugin(config: FeishuPluginConfig): Plugin {
  return createFeishuPlugin({ config });
}

export const FeishuPlugin = createFeishuPlugin({
  config: {
    appId: process.env.FEISHU_APP_ID || '',
    appSecret: process.env.FEISHU_APP_SECRET || '',
  },
});

export default FeishuPlugin;
