// ==================== DOM 元素 ====================
const elements = {
  apiBaseUrl: document.getElementById('api-base-url'),
  apiKey: document.getElementById('api-key'),
  apiModel: document.getElementById('api-model'),
  testApiBtn: document.getElementById('test-api-btn'),
  apiTestResult: document.getElementById('api-test-result'),
  qualityThreshold: document.getElementById('quality-threshold'),
  thresholdValue: document.getElementById('threshold-value'),
  startBtn: document.getElementById('start-btn'),
  stopBtn: document.getElementById('stop-btn'),
  runningStatus: document.getElementById('running-status'),
  statScanned: document.getElementById('stat-scanned'),
  statSaved: document.getElementById('stat-saved'),
  savedCount: document.getElementById('saved-count'),
  postList: document.getElementById('post-list'),
  logContainer: document.getElementById('log-container'),
  clearLog: document.getElementById('clear-log'),
  // 搜索相关
  searchKeywords: document.getElementById('search-keywords'),
  minLikes: document.getElementById('min-likes'),
  minRetweets: document.getElementById('min-retweets'),
  searchLang: document.getElementById('search-lang'),
  searchSort: document.getElementById('search-sort'),
  excludeReplies: document.getElementById('exclude-replies'),
  openSearchBtn: document.getElementById('open-search-btn'),
  // 手动 URL 转换
  manualUrl: document.getElementById('manual-url'),
  convertUrlBtn: document.getElementById('convert-url-btn'),
  convertResult: document.getElementById('convert-result'),
};

// ==================== 状态管理 ====================
let state = {
  isRunning: false,
  savedPosts: [],
  scannedCount: 0,
  outputType: 'long', // article, long, short
};

const MAX_SAVED_POSTS = 20;

// ==================== 日志函数 ====================
function log(message, type = 'info') {
  const time = new Date().toLocaleTimeString('zh-CN', { 
    hour: '2-digit', 
    minute: '2-digit', 
    second: '2-digit' 
  });
  
  const entry = document.createElement('div');
  entry.className = 'log-entry';
  entry.innerHTML = `
    <span class="log-time">${time}</span>
    <span class="log-${type}">${message}</span>
  `;
  
  elements.logContainer.insertBefore(entry, elements.logContainer.firstChild);
  
  while (elements.logContainer.children.length > 50) {
    elements.logContainer.removeChild(elements.logContainer.lastChild);
  }
}

// ==================== Toast 通知 ====================
function showToast(message) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  document.body.appendChild(toast);
  
  setTimeout(() => toast.remove(), 2000);
}

// ==================== 输出类型选择 ====================
document.querySelectorAll('.type-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.type-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.outputType = btn.dataset.type;
    log(`切换输出类型: ${getTypeName(state.outputType)}`, 'info');
  });
});

function getTypeName(type) {
  const names = { article: 'Articles', long: '长文', short: '短文' };
  return names[type] || type;
}

// ==================== 阈值滑块 ====================
elements.qualityThreshold.addEventListener('input', () => {
  elements.thresholdValue.textContent = elements.qualityThreshold.value;
});

// ==================== 获取选中配置 ====================
function getSelectedCategories() {
  const checkboxes = document.querySelectorAll('input[name="category"]:checked');
  return Array.from(checkboxes).map(cb => cb.value);
}

function getSelectedLanguages() {
  const checkboxes = document.querySelectorAll('input[name="language"]:checked');
  return Array.from(checkboxes).map(cb => cb.value);
}

// ==================== 测试 API ====================
elements.testApiBtn.addEventListener('click', async () => {
  const baseUrl = elements.apiBaseUrl.value.trim() || 'https://api.x.ai/v1';
  const apiKey = elements.apiKey.value.trim();
  const model = elements.apiModel.value;
  
  if (!apiKey) {
    elements.apiTestResult.innerHTML = '<span style="color: #e0245e;">请输入 API Key</span>';
    return;
  }
  
  elements.testApiBtn.disabled = true;
  elements.testApiBtn.textContent = '测试中...';
  elements.apiTestResult.innerHTML = '<span style="color: #ffad1f;">正在连接...</span>';
  
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'TEST_API',
      baseUrl,
      apiKey,
      model,
    });
    
    if (response.success) {
      elements.apiTestResult.innerHTML = '<span style="color: #17bf63;">连接成功！</span>';
      log('API 连接测试成功', 'success');
      saveConfig();
    } else {
      elements.apiTestResult.innerHTML = `<span style="color: #e0245e;">失败: ${response.error}</span>`;
      log(`API 测试失败: ${response.error}`, 'error');
    }
  } catch (error) {
    elements.apiTestResult.innerHTML = `<span style="color: #e0245e;">错误: ${error.message}</span>`;
  }
  
  elements.testApiBtn.disabled = false;
  elements.testApiBtn.textContent = '测试 API 连接';
});

// ==================== 打开搜索页面 ====================
elements.openSearchBtn.addEventListener('click', async () => {
  const keywords = elements.searchKeywords.value.trim();
  
  if (!keywords) {
    log('请输入搜索关键词', 'error');
    return;
  }
  
  const searchUrl = buildSearchUrl();
  log(`打开搜索: ${keywords}`, 'info');
  
  // 在新标签页打开搜索结果
  chrome.tabs.create({ url: searchUrl });
});

function buildSearchUrl() {
  const keywords = elements.searchKeywords.value.trim();
  const minLikes = parseInt(elements.minLikes.value) || 0;
  const minRetweets = parseInt(elements.minRetweets.value) || 0;
  const lang = elements.searchLang.value;
  const sort = elements.searchSort.value;
  const excludeReplies = elements.excludeReplies.checked;
  
  // 构建搜索查询
  let query = keywords;
  
  if (minLikes > 0) {
    query += ` min_faves:${minLikes}`;
  }
  
  if (minRetweets > 0) {
    query += ` min_retweets:${minRetweets}`;
  }
  
  if (lang) {
    query += ` lang:${lang}`;
  }
  
  if (excludeReplies) {
    query += ' -filter:replies';
  }
  
  // URL 编码
  const encodedQuery = encodeURIComponent(query);
  
  // 排序方式
  const sortParam = sort === 'live' ? '&f=live' : '';
  
  return `https://x.com/search?q=${encodedQuery}${sortParam}`;
}

// ==================== 等待标签页加载完成 ====================
function waitForTabLoad(tabId, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    
    const listener = (id, changeInfo) => {
      if (id === tabId && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    
    chrome.tabs.onUpdated.addListener(listener);
    
    // 超时处理
    setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      if (Date.now() - startTime >= timeout) {
        reject(new Error('页面加载超时'));
      }
    }, timeout);
    
    // 检查是否已经加载完成
    chrome.tabs.get(tabId).then(tab => {
      if (tab.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    });
  });
}

// ==================== 手动 URL 转换 ====================
elements.convertUrlBtn.addEventListener('click', async () => {
  const url = elements.manualUrl.value.trim();
  
  if (!url) {
    elements.convertResult.innerHTML = '<span style="color: #e0245e;">请输入推文 URL</span>';
    return;
  }
  
  // 验证 URL 格式
  const tweetUrlPattern = /(?:twitter\.com|x\.com)\/\w+\/status\/(\d+)/;
  const match = url.match(tweetUrlPattern);
  
  if (!match) {
    elements.convertResult.innerHTML = '<span style="color: #e0245e;">无效的推文 URL</span>';
    return;
  }
  
  const tweetId = match[1];
  
  elements.convertUrlBtn.disabled = true;
  elements.convertUrlBtn.textContent = '转换中...';
  elements.convertResult.innerHTML = '<span style="color: #ffad1f;">正在获取推文内容...</span>';
  log(`手动转换推文: ${tweetId}`, 'info');
  
  try {
    // 规范化 URL（确保使用 x.com）
    const normalizedUrl = url.replace('twitter.com', 'x.com');
    
    // 发送消息到 content script 获取推文内容
    const tab = await chrome.tabs.create({ url: normalizedUrl, active: false });
    
    // 等待页面完全加载
    await waitForTabLoad(tab.id);
    log('页面加载完成，正在提取内容...', 'info');
    
    // 额外等待确保 DOM 渲染完成
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // 从页面获取推文内容
    let tweetData = null;
    let retries = 3;
    
    while (retries > 0 && !tweetData?.text) {
      try {
        tweetData = await chrome.tabs.sendMessage(tab.id, { 
          type: 'EXTRACT_TWEET_DATA' 
        });
      } catch (e) {
        console.log('提取失败，重试...', e);
      }
      
      if (!tweetData?.text && retries > 1) {
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      retries--;
    }
    
    // 关闭临时标签页
    chrome.tabs.remove(tab.id);
    
    if (!tweetData || !tweetData.text) {
      throw new Error('无法获取推文内容，请确保推文存在');
    }
    
    elements.convertResult.innerHTML = '<span style="color: #ffad1f;">正在生成内容...</span>';
    log(`获取到推文: ${tweetData.text.substring(0, 40)}...`, 'info');
    
    // 发送到 background 生成内容
    const response = await chrome.runtime.sendMessage({
      type: 'CONVERT_TWEET',
      tweetData: {
        ...tweetData,
        url: url,
        tweetId: tweetId,
      },
      outputType: state.outputType,
      categories: getSelectedCategories(),
      qualityThreshold: parseInt(elements.qualityThreshold.value),
    });
    
    if (response && response.success) {
      elements.convertResult.innerHTML = '<span style="color: #17bf63;">转换成功！已保存</span>';
      log(`手动转换成功: ${response.content.substring(0, 50)}...`, 'success');
      
      // 添加到保存列表（使用与 POST_GENERATED 相同的格式）
      await addPost({
        generatedText: response.content,
        sourceUrl: url,
        score: response.score || 85,
        type: state.outputType,
        createdAt: Date.now(),
        isManual: true,
      });
      
      // 清空输入框
      elements.manualUrl.value = '';
      showToast('转换成功！');
    } else {
      const errorMsg = response?.error || '未知错误';
      elements.convertResult.innerHTML = `<span style="color: #e0245e;">${errorMsg}</span>`;
      log(`转换失败: ${errorMsg}`, 'error');
    }
  } catch (error) {
    elements.convertResult.innerHTML = `<span style="color: #e0245e;">错误: ${error.message}</span>`;
    log(`手动转换失败: ${error.message}`, 'error');
  }
  
  elements.convertUrlBtn.disabled = false;
  elements.convertUrlBtn.textContent = '✨ 转换并保存';
});

// ==================== 保存/加载配置 ====================
async function saveConfig() {
  const config = {
    apiConfig: {
      baseUrl: elements.apiBaseUrl.value.trim() || 'https://api.x.ai/v1',
      apiKey: elements.apiKey.value.trim(),
      model: elements.apiModel.value,
    },
    categories: getSelectedCategories(),
    languages: getSelectedLanguages(),
    qualityThreshold: parseInt(elements.qualityThreshold.value),
    outputType: state.outputType,
    // 搜索配置
    searchConfig: {
      keywords: elements.searchKeywords.value.trim(),
      minLikes: parseInt(elements.minLikes.value) || 100,
      minRetweets: parseInt(elements.minRetweets.value) || 20,
      lang: elements.searchLang.value,
      sort: elements.searchSort.value,
      excludeReplies: elements.excludeReplies.checked,
    },
  };
  
  await chrome.storage.local.set({ autoPostConfig: config });
}

async function loadConfig() {
  const result = await chrome.storage.local.get(['autoPostConfig', 'savedPosts']);
  const config = result.autoPostConfig || {};
  
  if (config.apiConfig) {
    elements.apiBaseUrl.value = config.apiConfig.baseUrl || 'https://api.x.ai/v1';
    elements.apiKey.value = config.apiConfig.apiKey || '';
    elements.apiModel.value = config.apiConfig.model || 'grok-4.1-fast';
  }
  
  if (config.categories) {
    document.querySelectorAll('input[name="category"]').forEach(cb => {
      cb.checked = config.categories.includes(cb.value);
    });
  }
  
  if (config.languages) {
    document.querySelectorAll('input[name="language"]').forEach(cb => {
      cb.checked = config.languages.includes(cb.value);
    });
  }
  
  if (config.qualityThreshold) {
    elements.qualityThreshold.value = config.qualityThreshold;
    elements.thresholdValue.textContent = config.qualityThreshold;
  }
  
  if (config.outputType) {
    state.outputType = config.outputType;
    document.querySelectorAll('.type-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.type === config.outputType);
    });
  }
  
  // 加载搜索配置
  if (config.searchConfig) {
    elements.searchKeywords.value = config.searchConfig.keywords || '';
    elements.minLikes.value = config.searchConfig.minLikes || 100;
    elements.minRetweets.value = config.searchConfig.minRetweets || 20;
    elements.searchLang.value = config.searchConfig.lang || '';
    elements.searchSort.value = config.searchConfig.sort || 'top';
    elements.excludeReplies.checked = config.searchConfig.excludeReplies !== false;
  }
  
  // 加载已保存帖子
  if (result.savedPosts) {
    state.savedPosts = result.savedPosts;
    updatePostList();
  }
}

// ==================== 启动/停止 ====================
elements.startBtn.addEventListener('click', async () => {
  const apiKey = elements.apiKey.value.trim();
  if (!apiKey) {
    log('请先配置 API Key', 'error');
    return;
  }
  
  const categories = getSelectedCategories();
  if (categories.length === 0) {
    log('请至少选择一个内容分类', 'error');
    return;
  }
  
  const languages = getSelectedLanguages();
  if (languages.length === 0) {
    log('请至少选择一种扫描语言', 'error');
    return;
  }
  
  await saveConfig();
  
  state.isRunning = true;
  state.scannedCount = 0;
  updateUI();
  
  log('开始收集热门帖子...', 'success');
  log(`分类: ${categories.join(', ')}`, 'info');
  log(`语言: ${languages.join(', ')}`, 'info');
  log(`输出类型: ${getTypeName(state.outputType)}`, 'info');
  
  // 通知 content script 开始
  const tabs = await chrome.tabs.query({ url: ['*://twitter.com/*', '*://x.com/*'] });
  if (tabs.length === 0) {
    log('请先打开 Twitter 页面', 'error');
    state.isRunning = false;
    updateUI();
    return;
  }
  
  for (const tab of tabs) {
    chrome.tabs.sendMessage(tab.id, { 
      type: 'START_COLLECT',
      config: {
        categories,
        languages,
        qualityThreshold: parseInt(elements.qualityThreshold.value),
        outputType: state.outputType,
      }
    }).catch(() => {});
  }
});

elements.stopBtn.addEventListener('click', async () => {
  state.isRunning = false;
  updateUI();
  log('已停止收集', 'warning');
  
  const tabs = await chrome.tabs.query({ url: ['*://twitter.com/*', '*://x.com/*'] });
  for (const tab of tabs) {
    chrome.tabs.sendMessage(tab.id, { type: 'STOP_COLLECT' }).catch(() => {});
  }
});

// ==================== 更新 UI ====================
function updateUI() {
  elements.startBtn.style.display = state.isRunning ? 'none' : 'block';
  elements.stopBtn.style.display = state.isRunning ? 'block' : 'none';
  elements.runningStatus.style.display = state.isRunning ? 'flex' : 'none';
  
  elements.statScanned.textContent = state.scannedCount;
  elements.statSaved.textContent = state.savedPosts.length;
  elements.savedCount.textContent = `${state.savedPosts.length}/${MAX_SAVED_POSTS}`;
}

// ==================== 帖子列表管理 ====================
function updatePostList() {
  if (state.savedPosts.length === 0) {
    elements.postList.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">📭</div>
        <div>暂无保存的帖子</div>
        <div style="font-size: 11px; margin-top: 4px;">开始收集后，符合条件的帖子将显示在这里</div>
      </div>
    `;
  } else {
    elements.postList.innerHTML = state.savedPosts.map((post, index) => `
      <div class="post-item" data-index="${index}">
        <div class="post-header" data-action="toggle" data-index="${index}">
          <div class="post-meta">
            <span class="post-type-tag ${post.type}">${getTypeName(post.type)}</span>
            <span class="post-score">⭐ ${post.score}分</span>
          </div>
          <span class="post-toggle" id="toggle-${index}">▼ 展开</span>
        </div>
        <div class="post-content" id="content-${index}">
          <div class="post-text">${escapeHtml(post.generatedText)}</div>
          <div class="post-source">
            原帖: <a href="${post.sourceUrl}" target="_blank">${post.sourceUrl || '未知'}</a>
          </div>
          <div class="post-actions">
            <button class="post-action-btn" data-action="copy" data-index="${index}">📋 复制</button>
            <button class="post-action-btn delete" data-action="delete" data-index="${index}">🗑️ 删除</button>
          </div>
        </div>
      </div>
    `).join('');
  }
  
  updateUI();
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// 使用事件代理处理帖子操作
elements.postList.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  
  const action = target.dataset.action;
  const index = parseInt(target.dataset.index);
  
  if (isNaN(index)) return;
  
  switch (action) {
    case 'toggle':
      togglePost(index);
      break;
    case 'copy':
      await copyPost(index);
      break;
    case 'delete':
      await deletePost(index);
      break;
  }
});

function togglePost(index) {
  const content = document.getElementById(`content-${index}`);
  const toggle = document.getElementById(`toggle-${index}`);
  
  if (!content || !toggle) return;
  
  if (content.classList.contains('expanded')) {
    content.classList.remove('expanded');
    toggle.textContent = '▼ 展开';
  } else {
    content.classList.add('expanded');
    toggle.textContent = '▲ 收起';
  }
}

async function copyPost(index) {
  const post = state.savedPosts[index];
  if (post) {
    await navigator.clipboard.writeText(post.generatedText);
    showToast('已复制到剪贴板');
    log(`复制帖子 #${index + 1}`, 'success');
  }
}

async function deletePost(index) {
  state.savedPosts.splice(index, 1);
  await chrome.storage.local.set({ savedPosts: state.savedPosts });
  updatePostList();
  log(`删除帖子 #${index + 1}`, 'warning');
}

// ==================== 添加新帖子 ====================
async function addPost(post) {
  if (state.savedPosts.length >= MAX_SAVED_POSTS) {
    log(`已达到最大保存数量 (${MAX_SAVED_POSTS})，跳过`, 'warning');
    return false;
  }
  
  state.savedPosts.unshift(post);
  await chrome.storage.local.set({ savedPosts: state.savedPosts });
  updatePostList();
  log(`保存新帖子: ${post.generatedText.substring(0, 30)}...`, 'success');
  return true;
}

// ==================== 消息监听 ====================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'TWEET_SCANNED':
      state.scannedCount++;
      updateUI();
      break;
    
    case 'TWEET_FILTERED':
      log(`跳过: ${message.reason}`, 'warning');
      break;
    
    case 'POST_GENERATED':
      addPost(message.post);
      break;
    
    case 'ERROR':
      log(`错误: ${message.message}`, 'error');
      break;
    
    case 'LOG':
      log(message.message, message.level || 'info');
      break;
  }
  
  sendResponse({ received: true });
  return true;
});

// ==================== 清空日志 ====================
elements.clearLog.addEventListener('click', () => {
  elements.logContainer.innerHTML = '';
  log('日志已清空', 'info');
});

// ==================== 初始化 ====================
async function init() {
  log('Twitter Auto Post 已启动', 'info');
  await loadConfig();
  updateUI();
}

init();
