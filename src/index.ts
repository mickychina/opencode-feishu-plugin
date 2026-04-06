import lark from '@larksuiteoapi/node-sdk';
import fs from 'fs';
import path from 'path';

const EVENT_DEDUP = createDedupeCache({ ttlMs: 5 * 60 * 1000, maxSize: 2000 });

let feishuClient = null;
let botId = null;
let startupTime = Date.now();

const processedMessages = new Set();
const processingMessages = new Set();
const sessionCache = new Map();

const DEDUP_FILE = path.join(process.env.HOME || '/root', '.opencode-feishu-dedup.json');

function createDedupeCache(options: { ttlMs?: number; maxSize?: number } = {}) {
  const { ttlMs = 5 * 60 * 1000, maxSize = 2000 } = options;
  const cache = new Map();

  return {
    check(key) {
      const now = Date.now();
      const entry = cache.get(key);

      if (entry) {
        if (now - entry.ts < ttlMs) {
          cache.set(key, { ts: now });
          return true;
        }
        cache.delete(key);
      }

      if (cache.size >= maxSize) {
        const firstKey = cache.keys().next().value;
        if (firstKey) cache.delete(firstKey);
      }

      cache.set(key, { ts: now });
      return false;
    },
    delete(key) {
      cache.delete(key);
    },
  };
}

function loadDedupCache() {
  try {
    if (fs.existsSync(DEDUP_FILE)) {
      const data = fs.readFileSync(DEDUP_FILE, 'utf-8');
      const arr = JSON.parse(data);
      arr.forEach((id) => processedMessages.add(id));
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

function createFeishuClient(appId, appSecret) {
  return new lark.Client({
    appId,
    appSecret,
    loggerLevel: lark.LoggerLevel.warn,
  });
}

async function probeBot(client) {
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

async function sendMessage(client, chatId, text) {
  await client.im.message.create({
    params: { receive_id_type: 'chat_id' },
    data: {
      receive_id: chatId,
      msg_type: 'text',
      content: JSON.stringify({ text }),
    },
  });
}

export const FeishuPlugin = async ({ client, $ }) => {
  const appId = process.env.FEISHU_APP_ID || '';
  const appSecret = process.env.FEISHU_APP_SECRET || '';

  // 清除代理，避免代理干扰飞书 API
  process.env.NO_PROXY = 'localhost,127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,open.feishu.cn';
  delete process.env.http_proxy;
  delete process.env.https_proxy;
  delete process.env.HTTP_PROXY;
  delete process.env.HTTPS_PROXY;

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

          // 发送"正在思考"
          const thinkingResp = await feishuClient.im.message.create({
            params: { receive_id_type: 'chat_id' },
            data: {
              receive_id: chatId,
              msg_type: 'text',
              content: JSON.stringify({ text: '🤖 正在思考...' })
            }
          });

          // 发送到 OpenCode 会话
          let response = '';
          try {
            // 使用 client 发送消息到当前会话
            const sessionResp = await client.message.send({
              role: 'user',
              parts: [{ type: 'text', text }]
            });

            if (sessionResp && sessionResp.parts) {
              for (const part of sessionResp.parts) {
                if (part.type === 'text' && part.text) {
                  response = part.text;
                  break;
                }
              }
            }
          } catch (e) {
            console.error('❌ OpenCode 处理失败:', e);
            response = `❌ 处理失败: ${e.message}`;
          }

          // 更新飞书消息
          if (thinkingResp.data?.message_id) {
            await feishuClient.im.message.update({
              path: { message_id: thinkingResp.data.message_id },
              params: { receive_id_type: 'chat_id' },
              data: {
                msg_type: 'text',
                content: JSON.stringify({ text: response })
              }
            });
          } else {
            await sendMessage(feishuClient, chatId, response);
          }

          console.log('✅ 已回复');
        } catch (e) {
          console.error('❌ 处理失败:', e);
          try {
            await sendMessage(feishuClient, chatId, `❌ 处理失败: ${e.message}`);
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
