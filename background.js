// ==================== 状态管理 ====================
let twitterTabId = null;

// ==================== 侧边栏设置 ====================
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// 监听标签页更新
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    if (tab.url.includes('twitter.com') || tab.url.includes('x.com')) {
      twitterTabId = tabId;
      await chrome.sidePanel.setOptions({
        tabId,
        path: 'sidepanel.html',
        enabled: true,
      });
    }
  }
});

// 标签页关闭时清理
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === twitterTabId) {
    twitterTabId = null;
  }
});

// ==================== 消息路由 ====================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('[Background] 消息:', message.type);
  
  switch (message.type) {
    case 'TEST_API':
      testApiConnection(message).then(sendResponse);
      return true;
    
    case 'GENERATE_POST':
      generatePost(message).then(sendResponse);
      return true;
    
    case 'GET_STATUS':
      sendResponse({ twitterReady: twitterTabId !== null });
      return true;
    
    case 'CONVERT_TWEET':
      convertTweet(message).then(sendResponse);
      return true;
  }
  
  return false;
});

// ==================== 测试 API 连接 ====================
async function testApiConnection({ baseUrl, apiKey, model }) {
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || 'grok-4.1-fast',
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 10,
      }),
    });
    
    if (!response.ok) {
      const error = await response.text();
      return { success: false, error: `HTTP ${response.status}: ${error}` };
    }
    
    const data = await response.json();
    return { success: true, model: data.model };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

// ==================== 生成帖子 ====================
async function generatePost({ tweetText, tweetUrl, config }) {
  const { autoPostConfig } = await chrome.storage.local.get(['autoPostConfig']);
  const apiConfig = autoPostConfig?.apiConfig;
  
  if (!apiConfig?.apiKey) {
    return { success: false, error: '请先配置 API Key' };
  }
  
  const prompt = buildPrompt(tweetText, tweetUrl, config);
  
  try {
    console.log('[Background] 调用 API 生成帖子');
    
    const response = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: apiConfig.model || 'grok-4.1-fast',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: getMaxTokens(config.outputType),
        temperature: 0.8,
      }),
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }
    
    const data = await response.json();
    const result = data.choices?.[0]?.message?.content?.trim();
    
    if (!result) {
      throw new Error('API 返回空内容');
    }
    
    console.log('[Background] API 返回:', result.substring(0, 100));
    
    // 解析结果
    return parseAIResponse(result, tweetUrl, config.outputType);
    
  } catch (error) {
    console.error('[Background] API 调用失败:', error.message);
    return { success: false, error: error.message };
  }
}

// ==================== 根据类型获取 max_tokens ====================
function getMaxTokens(outputType) {
  switch (outputType) {
    case 'article': return 2000;
    case 'long': return 800;
    case 'short': return 200;
    default: return 800;
  }
}

// ==================== 内容类别映射 ====================
const CATEGORY_MAP = {
  web3: 'Web3/加密货币/区块链/NFT/DeFi',
  tech: '科技/AI/编程/互联网/软件',
  finance: '经济/金融/股票/投资/理财',
  news: '时事/新闻/政治/社会热点',
  gaming: '游戏/电竞/主机/手游',
  entertainment: '娱乐/明星/影视/音乐',
  sports: '体育/运动/健身/赛事',
  lifestyle: '生活/日常/美食/旅行',
};

// ==================== 语言映射 ====================
const LANGUAGE_MAP = {
  zh: '中文',
  ja: '日文',
  en: '英文',
};

// ==================== 构建 Prompt ====================
function buildPrompt(tweetText, tweetUrl, config) {
  const { categories, languages, qualityThreshold, outputType } = config;
  
  const categoryList = categories.map(cat => CATEGORY_MAP[cat] || cat).join('、');
  const languageList = languages.map(l => LANGUAGE_MAP[l] || l).join('、');
  
  const outputInstructions = getOutputInstructions(outputType);
  
  return `你需要判断这条推文是否值得参考，并用日语重新表达相同的内容。

【原推文】
${tweetUrl ? `原推链接：${tweetUrl}` : ''}
"${tweetText}"

【筛选条件】
1. 语言：原推必须是 ${languageList} 之一 → 否则回复 false:language
2. 话题：原推必须关于 ${categoryList} → 否则回复 false:category
3. 评分（0-100）：内容是否有价值？→ 低于 ${qualityThreshold} 分回复 false:score:XX

【核心任务】
用你自己的语言重新表达原推的内容。目标是：
- 完整保留原帖的核心信息、观点、数据
- 用日语母语者的思维重新组织句子结构
- 不是逐句翻译，而是"用日语的方式说同样的事"

【写作风格】
- 文体：以「だ・である」体（简体）为主
- 语气：自然、流畅，像真人在发推
- 避免：机翻感、AI 总结感、生硬的书面语

【语序要求 - 重要】
日语和中英文语序不同，必须用日语自然语序重写：
- 不要按原文顺序逐句翻译，会导致倒装或不自然
- 用日语母语者的表达习惯重新组织句子
- 信息的排列顺序可以调整，只要意思完整即可
- 目标：读起来像日本人写的，不像翻译腔

${outputInstructions}

【禁止】
- 一整段不换行（要分段）
- 滥用「マジで」「草」「やばい」
- 开头用「〇〇について」「このツイートでは」等 AI 味开场白
- 结尾加「いかがでしょうか」「参考になれば」等套话
- 丢失原帖的关键信息或数据

【输出】
不通过：false:language / false:category / false:score:XX
通过：
---
SCORE: [分数]
POST:
[日语帖子内容]
---`;
}

// ==================== 获取输出类型指令 ====================
function getOutputInstructions(outputType) {
  switch (outputType) {
    case 'article':
      return `【格式要求 - Articles 长文章】
- 字数：800-1500字日语
- 结构：标题 + 正文（2-3个小节）
- 段落间空行，保持清晰
- 完整呈现原帖的信息，可以适当展开
- emoji 可用于小标题，正文少用`;

    case 'long':
      return `【格式要求 - 长文推文】
- 字数：150-300字日语
- 分 2-4 个段落，段落间空行
- 保留原帖核心内容
- emoji 最多 2 个`;

    case 'short':
    default:
      return `【格式要求 - 短文推文】
- 字数：60-140字日语
- 分 2-3 个段落，段落间空行
- 精炼表达，不丢失关键信息
- emoji 最多 1 个，可以不用`;
  }
}

// ==================== 解析 AI 响应 ====================
function parseAIResponse(result, sourceUrl, outputType) {
  const lower = result.toLowerCase().trim();
  
  // 检查是否为跳过响应
  if (lower.startsWith('false')) {
    const parts = lower.split(':');
    
    if (parts.length >= 3 && parts[1] === 'score') {
      const score = parseInt(parts[2]) || 0;
      return { success: false, skip: true, reason: `评分 ${score} 分，未达阈值` };
    } else if (parts.length >= 2 && parts[1] === 'language') {
      return { success: false, skip: true, reason: '非目标语言' };
    } else if (parts.length >= 2 && parts[1] === 'category') {
      return { success: false, skip: true, reason: '不属于指定分类' };
    } else {
      return { success: false, skip: true, reason: '不符合条件' };
    }
  }
  
  // 解析通过的响应
  const scoreMatch = result.match(/SCORE:\s*(\d+)/i);
  const postMatch = result.match(/POST:\s*([\s\S]*?)(?:---|$)/i);
  
  if (postMatch && postMatch[1]) {
    const generatedText = postMatch[1].trim();
    const score = scoreMatch ? parseInt(scoreMatch[1]) : 80;
    
    return {
      success: true,
      post: {
        generatedText,
        sourceUrl,
        score,
        type: outputType,
        createdAt: Date.now(),
      }
    };
  }
  
  // 如果格式不对，尝试直接使用整个响应（去掉 SCORE 行）
  const cleanResult = result
    .replace(/SCORE:\s*\d+\s*/i, '')
    .replace(/^---\s*/gm, '')
    .replace(/\s*---$/gm, '')
    .trim();
  if (cleanResult && !cleanResult.toLowerCase().startsWith('false')) {
    return {
      success: true,
      post: {
        generatedText: cleanResult,
        sourceUrl,
        score: 80,
        type: outputType,
        createdAt: Date.now(),
      }
    };
  }
  
  return { success: false, error: '无法解析 AI 响应' };
}

// ==================== 广播消息 ====================
function broadcastToSidePanel(message) {
  chrome.runtime.sendMessage(message).catch(() => {});
}

// ==================== 手动转换推文 ====================
async function convertTweet({ tweetData, outputType, categories, qualityThreshold }) {
  console.log('[Background] convertTweet 开始, tweetData:', tweetData);
  
  try {
    const { autoPostConfig } = await chrome.storage.local.get(['autoPostConfig']);
    const apiConfig = autoPostConfig?.apiConfig;
    
    if (!apiConfig?.apiKey) {
      return { success: false, error: '请先配置 API Key' };
    }
    
    if (!tweetData || !tweetData.text) {
      return { success: false, error: '推文内容为空' };
    }
    
    // 构建简化的 prompt（手动模式跳过筛选，直接生成）
    const prompt = buildManualConvertPrompt(tweetData, outputType);
    
    console.log('[Background] 手动转换推文:', tweetData.tweetId || 'unknown');
    
    const response = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: apiConfig.model || 'grok-4.1-fast',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: getMaxTokens(outputType),
        temperature: 0.8,
      }),
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }
    
    const data = await response.json();
    const result = data.choices?.[0]?.message?.content?.trim();
    
    if (!result) {
      throw new Error('API 返回空内容');
    }
    
    console.log('[Background] 手动转换结果:', result.substring(0, 100));
    
    // 提取生成的内容
    let content = result;
    const scoreMatch = result.match(/SCORE:\s*(\d+)/i);
    const postMatch = result.match(/POST:\s*([\s\S]*?)(?:---|$)/i);
    
    if (postMatch && postMatch[1]) {
      content = postMatch[1].trim();
    } else {
      content = result
        .replace(/SCORE:\s*\d+\s*/i, '')
        .replace(/^---\s*/gm, '')
        .replace(/\s*---$/gm, '')
        .trim();
    }
    
    const score = scoreMatch ? parseInt(scoreMatch[1]) : 85;
    
    return {
      success: true,
      content,
      score,
    };
    
  } catch (error) {
    console.error('[Background] 手动转换失败:', error.message);
    return { success: false, error: error.message };
  }
}

// ==================== 构建手动转换 Prompt ====================
function buildManualConvertPrompt(tweetData, outputType) {
  const outputInstructions = getOutputInstructions(outputType);
  
  return `请用日语重新表达以下推文的内容。

【原推文】
${tweetData.url ? `原推链接：${tweetData.url}` : ''}
${tweetData.author ? `作者：@${tweetData.author}` : ''}
"${tweetData.text}"
${tweetData.stats ? `（${tweetData.stats.likes || 0} 点赞 / ${tweetData.stats.retweets || 0} 转发）` : ''}

【核心任务】
用你自己的语言重新表达原推的内容。目标是：
- 完整保留原帖的核心信息、观点、数据
- 用日语母语者的思维重新组织句子结构
- 不是逐句翻译，而是"用日语的方式说同样的事"

【写作风格】
- 文体：以「だ・である」体（简体）为主
- 语气：自然、流畅，像真人在发推
- 避免：机翻感、AI 总结感、生硬的书面语

【语序要求 - 重要】
日语和中英文语序不同，必须用日语自然语序重写：
- 不要按原文顺序逐句翻译，会导致倒装或不自然
- 用日语母语者的表达习惯重新组织句子
- 信息的排列顺序可以调整，只要意思完整即可
- 目标：读起来像日本人写的，不像翻译腔

${outputInstructions}

【禁止】
- 一整段不换行（要分段）
- 滥用「マジで」「草」「やばい」
- 开头用「〇〇について」「このツイートでは」等 AI 味开场白
- 结尾加「いかがでしょうか」「参考になれば」等套话
- 丢失原帖的关键信息或数据

【输出】
---
SCORE: [话题热度/价值 0-100]
POST:
[日语帖子内容]
---`;
}

console.log('[Background] Twitter Auto Post 启动');
