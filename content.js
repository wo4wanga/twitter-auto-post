// ==================== 配置 ====================
const SELECTORS = {
  tweet: 'article[data-testid="tweet"]',
  tweetText: '[data-testid="tweetText"]',
  likeCount: '[data-testid="like"] span, [data-testid="unlike"] span',
  retweetCount: '[data-testid="retweet"] span, [data-testid="unretweet"] span',
  replyCount: '[data-testid="reply"] span',
  time: 'time',
  userLink: 'a[href*="/status/"]',
};

// ==================== 状态 ====================
let isCollecting = false;
let config = null;
let processedTweets = new Set();

// ==================== 工具函数 ====================
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function parseCount(text) {
  if (!text) return 0;
  text = text.trim().toLowerCase();
  if (text.includes('k')) return parseFloat(text) * 1000;
  if (text.includes('m')) return parseFloat(text) * 1000000;
  return parseInt(text.replace(/,/g, '')) || 0;
}

function generateTweetId(tweetText, likes, retweets) {
  const str = `${tweetText.substring(0, 50)}-${likes}-${retweets}`;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return hash.toString(36);
}

// ==================== 提取推文数据 ====================
function extractTweetData(tweetElement) {
  try {
    // 推文文本
    const textEl = tweetElement.querySelector(SELECTORS.tweetText);
    const tweetText = textEl?.innerText?.trim() || '';
    
    if (!tweetText || tweetText.length < 10) return null;
    
    // 互动数据
    const likeEl = tweetElement.querySelector(SELECTORS.likeCount);
    const retweetEl = tweetElement.querySelector(SELECTORS.retweetCount);
    const replyEl = tweetElement.querySelector(SELECTORS.replyCount);
    
    const likes = parseCount(likeEl?.innerText);
    const retweets = parseCount(retweetEl?.innerText);
    const replies = parseCount(replyEl?.innerText);
    
    // 推文链接
    let tweetUrl = '';
    const links = tweetElement.querySelectorAll('a[href*="/status/"]');
    for (const link of links) {
      const href = link.getAttribute('href');
      if (href && href.includes('/status/') && !href.includes('/photo/') && !href.includes('/video/')) {
        tweetUrl = `https://x.com${href}`;
        break;
      }
    }
    
    // 发布时间
    const timeEl = tweetElement.querySelector(SELECTORS.time);
    const publishTime = timeEl?.getAttribute('datetime') || null;
    
    // 生成唯一 ID
    const id = generateTweetId(tweetText, likes, retweets);
    
    return {
      id,
      tweetText,
      likes,
      retweets,
      replies,
      tweetUrl,
      publishTime,
      engagement: likes + retweets * 2 + replies,
    };
  } catch (error) {
    console.error('[Auto Post] 提取推文数据失败:', error);
    return null;
  }
}

// ==================== 判断是否为热门推文 ====================
function isHotTweet(data) {
  // 热门标准：点赞 > 100 或 转发 > 50 或 总互动 > 200
  return data.likes >= 100 || data.retweets >= 50 || data.engagement >= 200;
}

// ==================== 处理推文 ====================
async function processTweet(tweetData) {
  if (processedTweets.has(tweetData.id)) {
    return;
  }
  
  processedTweets.add(tweetData.id);
  
  // 通知已扫描
  chrome.runtime.sendMessage({ type: 'TWEET_SCANNED' }).catch(() => {});
  
  console.log('[Auto Post] 发现热门推文:', tweetData.tweetText.substring(0, 50));
  chrome.runtime.sendMessage({ 
    type: 'LOG', 
    message: `发现热门: ${tweetData.tweetText.substring(0, 40)}...`,
    level: 'info'
  }).catch(() => {});
  
  // 调用 AI 生成帖子
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'GENERATE_POST',
      tweetText: tweetData.tweetText,
      tweetUrl: tweetData.tweetUrl,
      config,
    });
    
    if (response.success && response.post) {
      // 生成成功，通知侧边栏
      chrome.runtime.sendMessage({
        type: 'POST_GENERATED',
        post: response.post,
      }).catch(() => {});
    } else if (response.skip) {
      // 被过滤
      chrome.runtime.sendMessage({
        type: 'TWEET_FILTERED',
        reason: response.reason,
      }).catch(() => {});
    } else if (response.error) {
      chrome.runtime.sendMessage({
        type: 'ERROR',
        message: response.error,
      }).catch(() => {});
    }
  } catch (error) {
    console.error('[Auto Post] 处理失败:', error);
  }
}

// ==================== 扫描页面 ====================
async function scanPage() {
  const tweets = document.querySelectorAll(SELECTORS.tweet);
  
  for (const tweet of tweets) {
    if (!isCollecting) break;
    
    const data = extractTweetData(tweet);
    if (data && isHotTweet(data)) {
      await processTweet(data);
      await sleep(2000); // 每条推文间隔 2 秒
    }
  }
}

// ==================== 自动滚动 ====================
async function autoScroll() {
  window.scrollBy({
    top: window.innerHeight * 0.7,
    behavior: 'smooth'
  });
  await sleep(1500);
}

// ==================== 主循环 ====================
async function mainLoop() {
  console.log('[Auto Post] 开始收集循环');
  
  while (isCollecting) {
    await scanPage();
    await autoScroll();
    await sleep(1000 + Math.random() * 2000); // 随机间隔 1-3 秒
  }
  
  console.log('[Auto Post] 收集循环结束');
}

// ==================== 从详情页提取推文数据 ====================
function extractTweetFromDetailPage() {
  try {
    console.log('[Auto Post] 开始提取推文数据...');
    
    // 详情页的推文通常是第一个 article，但需要找到主推文而不是引用
    const tweets = document.querySelectorAll(SELECTORS.tweet);
    let tweet = null;
    
    // 找到包含主推文文本的 article
    for (const t of tweets) {
      const textEl = t.querySelector(SELECTORS.tweetText);
      if (textEl && textEl.innerText?.trim().length > 0) {
        tweet = t;
        break;
      }
    }
    
    if (!tweet) {
      console.log('[Auto Post] 未找到推文 article');
      return null;
    }
    
    // 推文文本
    const textEl = tweet.querySelector(SELECTORS.tweetText);
    const text = textEl?.innerText?.trim() || '';
    
    console.log('[Auto Post] 找到推文文本:', text.substring(0, 50));
    
    // 作者信息
    let author = '';
    const authorLink = tweet.querySelector('a[href^="/"][role="link"]');
    if (authorLink) {
      const href = authorLink.getAttribute('href');
      if (href && href.startsWith('/') && !href.includes('/status/')) {
        author = href.substring(1);
      }
    }
    
    // 互动数据
    const likeEl = tweet.querySelector(SELECTORS.likeCount);
    const retweetEl = tweet.querySelector(SELECTORS.retweetCount);
    
    const likes = parseCount(likeEl?.innerText);
    const retweets = parseCount(retweetEl?.innerText);
    
    // 发布时间
    const timeEl = tweet.querySelector(SELECTORS.time);
    const publishTime = timeEl?.getAttribute('datetime') || null;
    
    const result = {
      text,
      author,
      stats: { likes, retweets },
      publishTime,
    };
    
    console.log('[Auto Post] 提取结果:', result);
    return result;
  } catch (error) {
    console.error('[Auto Post] 提取详情页推文失败:', error);
    return null;
  }
}

// ==================== 消息监听 ====================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('[Auto Post] 收到消息:', message.type);
  
  switch (message.type) {
    case 'START_COLLECT':
      if (!isCollecting) {
        isCollecting = true;
        config = message.config;
        processedTweets.clear();
        mainLoop();
      }
      sendResponse({ success: true });
      break;
    
    case 'STOP_COLLECT':
      isCollecting = false;
      sendResponse({ success: true });
      break;
    
    case 'GET_STATUS':
      sendResponse({ isCollecting });
      break;
    
    case 'EXTRACT_TWEET_DATA':
      const tweetData = extractTweetFromDetailPage();
      sendResponse(tweetData);
      break;
  }
  
  return true;
});

// ==================== 初始化 ====================
console.log('[Auto Post] Content Script 已加载');
