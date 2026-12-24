import { useLocale } from '../i18n/context';
import type { Locale } from '../i18n/locale';
import type { WebGpuStatus } from './browser/adapter';
import type { BrowserModel } from './browser/catalog';
import type { ModelState } from './browser/library';
import type { AiProviderKind } from './config';
import type { AiErrorKind } from './types';

export type ToolName =
  | 'navigate'
  | 'lookup_word'
  | 'explain_text'
  | 'check_sentence'
  | 'add_to_review'
  | 'progress_summary'
  | 'next_step'
  | 'open_lesson'
  | 'quiz_me'
  | 'start_talk'
  | 'make_note'
  | 'export_deck'
  | 'app_guide'
  | 'make_practice'
  | 'make_playground';

/** Text for Settings → AI. */
export interface AiMessages {
  title: string;
  lead: string;
  where: string;
  providers: Record<AiProviderKind, string>;
  providerDetails: Record<AiProviderKind, string>;
  status: {
    off: string;
    server: (host: string) => string;
    browser: (name: string) => string;
  };
  server: string;
  other: string;
  address: string;
  pilots: string;
  pilotHelp: string;
  addressDetail: string;
  apiKey: string;
  rememberKey: string;
  rememberKeyDetail: string;
  test: string;
  testing: string;
  found: (count: number) => string;
  model: string;
  firstModel: string;
  tryIt: string;
  trying: string;
  tryPrompt: string;
  tryResult: (seconds: string, rate: string) => string;
  readingPrompt: (percent: number) => string;
  errors: Record<AiErrorKind, string>;
  help: string;
  helpItems: { name: string; text: string }[];
  httpsHelp: string;
  device: string;
  webgpu: Record<WebGpuStatus, string>;
  memory: (gb: number | null) => string;
  manageStorage: string;
  fastTab: string;
  fastHelp: string;
  fastReady: string;
  fastUnavailable: string;
  storage: (free: string | null) => string;
  models: string;
  strengths: Record<BrowserModel['strength'], string>;
  media: Record<'image' | 'audio', string>;
  size: (size: string) => string;
  needs: (memory: string) => string;
  licence: string;
  states: Record<ModelState, string>;
  download: string;
  resume: string;
  use: string;
  inUse: string;
  remove: string;
  cancel: string;
  stop: string;
  confirm: (size: string) => string;
  downloading: (share: string) => string;
  checking: (share: string) => string;
  tooBig: { memory: string; storage: string };
  downloadAnyway: string;
  context: string;
  contextDetail: string;
  thinking: string;
  thinkingDetail: string;
  serverMedia: Record<'image' | 'audio', string>;
  serverMediaDetail: Record<'image' | 'audio', string>;
  tools: string;
  toolsDetail: string;
  toolNames: Record<ToolName, string>;
  playground: string;
  playgroundDetail: string;
  privacy: string;
}

const en: AiMessages = {
  title: 'AI helper',
  lead: 'Connect a language model so the helper can explain things, quiz you and move around the app for you. It is optional: everything else works without it.',
  where: 'Where the model runs',
  providers: { off: 'Off', server: 'Your computer', browser: 'In this browser' },
  providerDetails: {
    off: 'No model. The helper stays hidden.',
    server:
      'LM Studio, Ollama or llama.cpp on this computer, your home network or your VPN. Fast and private; best with a 4B model or larger.',
    browser:
      'Download once for offline study. The first answer can take minutes. For live conversation, use Translate.',
  },
  status: {
    off: 'Off',
    server: (host) => `Your computer · ${host}`,
    browser: (name) => `${name} in this browser`,
  },
  server: 'Server',
  other: 'Other',
  address: 'Address',
  pilots: 'Try Mo’s experimental models',
  pilotHelp:
    'Open the setup guide for your model. Run it on this computer, then test the connection below. The optional draft model may slow replies.',
  addressDetail: 'For example http://localhost:1234/v1 or https://my-pc.example.ts.net/v1',
  apiKey: 'API key, if the server needs one',
  rememberKey: 'Remember the key on this device',
  rememberKeyDetail: 'Off: it is forgotten when you close the tab. Keys are never put in backups.',
  test: 'Test connection',
  testing: 'Testing…',
  found: (count) => (count === 1 ? 'Connected: 1 model.' : `Connected: ${String(count)} models.`),
  model: 'Model',
  firstModel: 'The server’s first model',
  tryIt: 'Send a test message',
  trying: 'Waiting for the reply…',
  tryPrompt: 'Say hello to a beginner learning Chinese, in one short sentence.',
  tryResult: (seconds, rate) => `Replied in ${seconds} s (${rate} tokens a second).`,
  errors: {
    'mixed-content':
      'This page is https, so the browser blocks a plain http address unless it is this computer (localhost). See the fixes below.',
    unreachable:
      'No answer. Is the server running, and does it allow other sites (CORS)? See the fixes below.',
    auth: 'The server wants an API key, or the key is wrong.',
    'not-found': 'Nothing at that address. Check that it ends in /v1.',
    server: 'The server had a problem.',
    'bad-response': 'The server answered in a way this app does not understand.',
    aborted: 'Stopped.',
    'no-model': 'No model is ready yet.',
  },
  help: 'Can’t connect?',
  helpItems: [
    {
      name: 'LM Studio',
      text: 'Developer → Server settings: turn on “Enable CORS”, and “Serve on local network” to use it from your phone.',
    },
    {
      name: 'Ollama',
      text: 'Start it with OLLAMA_ORIGINS set to this site’s address (or *), and OLLAMA_HOST=0.0.0.0 to use it from your phone.',
    },
    {
      name: 'llama.cpp',
      text: 'llama-server --jinja allows other sites already; add --host 0.0.0.0 to use it from your phone.',
    },
  ],
  httpsHelp:
    'From this https site, a computer on your network needs an https address: for example “tailscale serve 1234” gives one. Chrome may instead ask to allow local network access; choose Allow. Or run the app on your computer with “npm run dev” and use http.',
  device: 'This device',
  readingPrompt: (percent) => `Reading the conversation · ${String(percent)}%`,
  webgpu: {
    checking: 'Checking WebGPU…',
    available: 'WebGPU adapter available',
    fallback: 'WebGPU is using a fallback adapter',
    unavailable: 'No WebGPU adapter available',
  },
  memory: (gb) => (gb === null ? 'Memory: not reported' : `Memory: at least ${String(gb)} GB`),
  manageStorage: 'Manage offline downloads',
  fastTab: 'Open faster AI in a new tab',
  fastHelp:
    'Use multiple CPU cores for local replies. Start a new chat in that tab. Your current chat stays here.',
  fastReady: 'Shared memory is available for local AI in this tab.',
  fastUnavailable:
    'This browser could not enable shared memory. Local AI still works in standard mode.',
  storage: (free) =>
    free === null
      ? 'Browser storage estimate unavailable'
      : `Estimated space available to this site: ${free}`,
  models: 'Models',
  strengths: {
    desktop:
      'Experimental · best on desktop. Good at choosing tools. Mandarin transcripts often contain errors.',
    pilot: 'Experimental · text, pictures and audio. See the model card for test results.',
  },
  media: { image: 'pictures', audio: 'sound' },
  size: (size) => `${size} download`,
  needs: (memory) => `about ${memory} of memory at 8K`,
  licence: 'Licence',
  states: { missing: 'Not downloaded', partial: 'Not finished', ready: 'Downloaded' },
  download: 'Download',
  resume: 'Resume',
  use: 'Use this model',
  inUse: 'In use',
  remove: 'Delete',
  cancel: 'Cancel',
  stop: 'Stop',
  confirm: (size) =>
    `Download ${size} from Hugging Face (huggingface.co and its download servers)? Only the model files are requested; nothing about you is sent. Afterwards it works offline.`,
  downloading: (share) => `Downloading · ${share}`,
  checking: (share) => `Checking the files · ${share}`,
  tooBig: {
    memory: 'This device may not have enough memory for this model.',
    storage: 'Space may be tight. Resume a partial download or delete unused downloads below.',
  },
  downloadAnyway: 'Download anyway',
  context: 'Conversation memory',
  contextDetail:
    'Use 4K to save memory or 8K for most chats. In 32K mode, older turns are shortened around 16K for browser LFM and 24K for other models, leaving room for long messages and tool results.',
  thinking: 'Think before answering',
  thinkingDetail: 'Slower; sometimes better for grammar questions.',
  serverMedia: { image: 'The model can see pictures', audio: 'The model can hear sound' },
  serverMediaDetail: {
    image:
      'Adds a button to attach a photo, such as a sign or a menu. Only for a vision model (in llama.cpp, one started with --mmproj).',
    audio:
      'Adds a button to attach a sound clip. Only for a model that takes audio, such as LFM3 Omni in llama.cpp with --mmproj.',
  },
  tools: 'What the helper may do',
  toolsDetail: 'Switch off anything you would rather do yourself.',
  toolNames: {
    navigate: 'Open pages',
    lookup_word: 'Look up words',
    explain_text: 'Explain sentences',
    check_sentence: 'Check your sentences',
    add_to_review: 'Add words to your reviews',
    progress_summary: 'Read your progress',
    next_step: 'Suggest what to do next',
    open_lesson: 'Open lessons',
    quiz_me: 'Quiz you',
    start_talk: 'Start conversations',
    make_note: 'Write notes and diagrams',
    export_deck: 'Export review decks',
    app_guide: 'Explain how the app works',
    make_practice: 'Make exercises to try here',
    make_playground: 'Write interactive pages',
  },
  playground: 'Let it write interactive pages',
  playgroundDetail:
    'Off by default. The model writes a small page with code (a drill, a chart, a game) and it runs in a sealed frame that cannot see your data or this app. Its code is shown so you can read it.',
  privacy:
    'Your messages go only to the model chosen here: your own computer, or this browser. Nothing is sent anywhere else.',
};

const zhHans: AiMessages = {
  title: 'AI 助手',
  lead: '连接一个语言模型，助手就能为你讲解、出题，并帮你在应用里跳转。这是可选的：没有它，其他功能照常使用。',
  where: '模型在哪里运行',
  providers: { off: '关闭', server: '你的电脑', browser: '在此浏览器中' },
  providerDetails: {
    off: '不使用模型，助手按钮会隐藏。',
    server:
      '在这台电脑、家庭网络或 VPN 上运行的 LM Studio、Ollama 或 llama.cpp。速度快且私密；最好使用 4B 或更大的模型。',
    browser: '下载一次即可离线学习。首次回答可能需要几分钟。实时对话请用翻译。',
  },
  status: {
    off: '关闭',
    server: (host) => `你的电脑 · ${host}`,
    browser: (name) => `${name}（在此浏览器中）`,
  },
  server: '服务器',
  other: '其他',
  address: '地址',
  pilots: '试用小墨的实验模型',
  pilotHelp:
    '打开模型的设置指南，在这台电脑上运行模型，然后在下方测试连接。可选的草稿模型可能会让回复变慢。',
  addressDetail: '例如 http://localhost:1234/v1 或 https://my-pc.example.ts.net/v1',
  apiKey: 'API 密钥（如服务器需要）',
  rememberKey: '在本设备上记住密钥',
  rememberKeyDetail: '关闭时，关闭标签页后就会忘记密钥。密钥绝不会放进备份。',
  test: '测试连接',
  testing: '正在测试…',
  found: (count) => `已连接：${String(count)} 个模型。`,
  model: '模型',
  firstModel: '服务器的第一个模型',
  tryIt: '发送测试消息',
  trying: '正在等待回复…',
  tryPrompt: '用一句简短的话，向一位学中文的初学者问好。',
  tryResult: (seconds, rate) => `用时 ${seconds} 秒（每秒 ${rate} 个词元）。`,
  errors: {
    'mixed-content':
      '此页面使用 https，浏览器会阻止普通 http 地址，除非是这台电脑（localhost）。请看下面的解决办法。',
    unreachable: '没有回应。服务器在运行吗？它允许其他网站访问（CORS）吗？请看下面的解决办法。',
    auth: '服务器需要 API 密钥，或者密钥不正确。',
    'not-found': '该地址没有内容。请确认地址以 /v1 结尾。',
    server: '服务器出了问题。',
    'bad-response': '服务器的回复格式无法识别。',
    aborted: '已停止。',
    'no-model': '还没有可用的模型。',
  },
  help: '连接不上？',
  helpItems: [
    {
      name: 'LM Studio',
      text: 'Developer → 服务器设置：打开“Enable CORS”；要从手机使用，再打开“Serve on local network”。',
    },
    {
      name: 'Ollama',
      text: '启动时把 OLLAMA_ORIGINS 设为本网站地址（或 *）；要从手机使用，设置 OLLAMA_HOST=0.0.0.0。',
    },
    {
      name: 'llama.cpp',
      text: 'llama-server --jinja 默认允许其他网站；要从手机使用，加上 --host 0.0.0.0。',
    },
  ],
  httpsHelp:
    '从这个 https 网站访问你网络中的电脑，需要 https 地址：例如“tailscale serve 1234”可以提供。Chrome 也可能询问是否允许访问本地网络，请选择允许。或者用“npm run dev”在你的电脑上运行本应用，并使用 http。',
  device: '本设备',
  webgpu: {
    checking: '正在检查 WebGPU…',
    available: '有可用的 WebGPU 适配器',
    fallback: 'WebGPU 正在使用备用适配器',
    unavailable: '没有可用的 WebGPU 适配器',
  },
  readingPrompt: (percent) => `正在读取对话 · ${String(percent)}%`,
  memory: (gb) => (gb === null ? '内存：未提供' : `内存：至少 ${String(gb)} GB`),
  manageStorage: '管理离线下载',
  fastTab: '在新标签页中启动 AI 加速',
  fastHelp: '使用多个处理器核心加快本地回复。请在新标签页开始新对话，当前对话会留在这里。',
  fastReady: '此标签页可使用共享内存运行本地 AI。',
  fastUnavailable: '浏览器未能启用共享内存，仍可使用标准模式。',
  storage: (free) => (free === null ? '无法估算浏览器存储空间' : `本站预计可用空间：${free}`),
  models: '模型',
  strengths: {
    desktop: '实验版 · 建议在电脑上使用。擅长选择工具，普通话转写常有错误。',
    pilot: '实验版 · 支持文字、图片和声音。查看模型卡了解测试结果。',
  },
  media: { image: '图片', audio: '声音' },
  size: (size) => `下载 ${size}`,
  needs: (memory) => `8K 时约需 ${memory} 内存`,
  licence: '许可协议',
  states: { missing: '未下载', partial: '未完成', ready: '已下载' },
  download: '下载',
  resume: '继续下载',
  use: '使用此模型',
  inUse: '使用中',
  remove: '删除',
  cancel: '取消',
  stop: '停止',
  confirm: (size) =>
    `从 Hugging Face（huggingface.co 及其下载服务器）下载 ${size}？只请求模型文件，不会发送任何关于你的信息。下载后可离线使用。`,
  downloading: (share) => `正在下载 · ${share}`,
  checking: (share) => `正在检查文件 · ${share}`,
  tooBig: {
    memory: '本设备的内存可能不够运行这个模型。',
    storage: '空间可能不足。请续传或删除不用的下载。',
  },
  downloadAnyway: '仍然下载',
  context: '对话记忆',
  contextDetail:
    '4K 节省内存，8K 适合日常对话。使用 32K 时，浏览器 LFM 模型在提示接近 16K 时压缩旧对话，其他模型在接近 24K 时压缩，为长消息和工具结果留出空间。',
  thinking: '先思考再回答',
  thinkingDetail: '较慢；有时对语法问题更好。',
  serverMedia: { image: '模型能看图片', audio: '模型能听声音' },
  serverMediaDetail: {
    image:
      '加一个附上照片（如招牌、菜单）的按钮。只适用于视觉模型（llama.cpp 要用 --mmproj 启动）。',
    audio:
      '加一个附上录音的按钮。只适用于能听声音的模型，比如 llama.cpp 里用 --mmproj 启动的 LFM3 Omni。',
  },
  tools: '助手可以做什么',
  toolsDetail: '你想自己做的，可以关掉。',
  toolNames: {
    navigate: '打开页面',
    lookup_word: '查词',
    explain_text: '讲解句子',
    check_sentence: '检查你的句子',
    add_to_review: '把词加入复习',
    progress_summary: '查看你的进度',
    next_step: '建议下一步',
    open_lesson: '打开课程',
    quiz_me: '给你出题',
    start_talk: '开始对话',
    make_note: '写笔记和图解',
    app_guide: '讲解应用怎么用',
    make_practice: '在这里出练习',
    make_playground: '编写互动页面',
    export_deck: '导出复习卡组',
  },
  playground: '允许它编写互动页面',
  playgroundDetail:
    '默认关闭。模型会写一个带代码的小页面（练习、图表、游戏），它在一个封闭的框架里运行，看不到你的数据，也碰不到这个应用。你可以查看它的代码。',
  privacy: '你的消息只会发送给这里选择的模型：你自己的电脑，或这个浏览器。不会发送到其他任何地方。',
};

const zhHant: AiMessages = {
  title: 'AI 助手',
  lead: '連接一個語言模型，助手就能為你講解、出題，並幫你在應用程式裡跳轉。這是可選的：沒有它，其他功能照常使用。',
  where: '模型在哪裡運行',
  providers: { off: '關閉', server: '你的電腦', browser: '在此瀏覽器中' },
  providerDetails: {
    off: '不使用模型，助手按鈕會隱藏。',
    server:
      '在這台電腦、家用網絡或 VPN 上運行的 LM Studio、Ollama 或 llama.cpp。速度快且私密；最好使用 4B 或更大的模型。',
    browser: '下載一次即可離線學習。首次回答可能需要幾分鐘。即時對話請用翻譯。',
  },
  status: {
    off: '關閉',
    server: (host) => `你的電腦 · ${host}`,
    browser: (name) => `${name}（在此瀏覽器中）`,
  },
  server: '伺服器',
  other: '其他',
  address: '地址',
  pilots: '試用小墨的實驗模型',
  pilotHelp:
    '開啟模型的設定指南，在這台電腦上執行模型，然後在下方測試連線。選用草稿模型可能會讓回覆變慢。',
  addressDetail: '例如 http://localhost:1234/v1 或 https://my-pc.example.ts.net/v1',
  apiKey: 'API 金鑰（如伺服器需要）',
  rememberKey: '在本裝置上記住金鑰',
  rememberKeyDetail: '關閉時，關閉分頁後就會忘記金鑰。金鑰絕不會放進備份。',
  test: '測試連接',
  testing: '正在測試…',
  found: (count) => `已連接：${String(count)} 個模型。`,
  model: '模型',
  firstModel: '伺服器的第一個模型',
  tryIt: '發送測試訊息',
  trying: '正在等待回覆…',
  tryPrompt: '用一句簡短的話，向一位學中文的初學者問好。',
  tryResult: (seconds, rate) => `用時 ${seconds} 秒（每秒 ${rate} 個詞元）。`,
  errors: {
    'mixed-content':
      '此頁面使用 https，瀏覽器會阻止普通 http 地址，除非是這台電腦（localhost）。請看下面的解決辦法。',
    unreachable: '沒有回應。伺服器在運行嗎？它允許其他網站存取（CORS）嗎？請看下面的解決辦法。',
    auth: '伺服器需要 API 金鑰，或者金鑰不正確。',
    'not-found': '該地址沒有內容。請確認地址以 /v1 結尾。',
    server: '伺服器出了問題。',
    'bad-response': '伺服器的回覆格式無法識別。',
    aborted: '已停止。',
    'no-model': '還沒有可用的模型。',
  },
  help: '連接不上？',
  helpItems: [
    {
      name: 'LM Studio',
      text: 'Developer → 伺服器設定：打開「Enable CORS」；要從手機使用，再打開「Serve on local network」。',
    },
    {
      name: 'Ollama',
      text: '啟動時把 OLLAMA_ORIGINS 設為本網站地址（或 *）；要從手機使用，設定 OLLAMA_HOST=0.0.0.0。',
    },
    {
      name: 'llama.cpp',
      text: 'llama-server --jinja 預設允許其他網站；要從手機使用，加上 --host 0.0.0.0。',
    },
  ],
  httpsHelp:
    '從這個 https 網站存取你網絡中的電腦，需要 https 地址：例如「tailscale serve 1234」可以提供。Chrome 也可能詢問是否允許存取本地網絡，請選擇允許。或者用「npm run dev」在你的電腦上運行本應用程式，並使用 http。',
  device: '本裝置',
  webgpu: {
    checking: '正在檢查 WebGPU…',
    available: '有可用的 WebGPU 轉接器',
    fallback: 'WebGPU 正在使用備用轉接器',
    unavailable: '沒有可用的 WebGPU 轉接器',
  },
  readingPrompt: (percent) => `正在讀取對話 · ${String(percent)}%`,
  memory: (gb) => (gb === null ? '記憶體：未提供' : `記憶體：至少 ${String(gb)} GB`),
  manageStorage: '管理離線下載',
  fastTab: '在新分頁啟動 AI 加速',
  fastHelp: '使用多個處理器核心加快本機回覆。請在新分頁開始新對話，目前的對話會留在這裡。',
  fastReady: '此分頁可使用共享記憶體執行本機 AI。',
  fastUnavailable: '瀏覽器未能啟用共享記憶體，仍可使用標準模式。',
  storage: (free) => (free === null ? '無法估算瀏覽器儲存空間' : `本站預計可用空間：${free}`),
  models: '模型',
  strengths: {
    desktop: '實驗版 · 建議在電腦上使用。擅長選擇工具，普通話轉寫常有錯誤。',
    pilot: '實驗版 · 支援文字、圖片和聲音。查看模型卡了解測試結果。',
  },
  media: { image: '圖片', audio: '聲音' },
  size: (size) => `下載 ${size}`,
  needs: (memory) => `8K 時約需 ${memory} 記憶體`,
  licence: '授權條款',
  states: { missing: '未下載', partial: '未完成', ready: '已下載' },
  download: '下載',
  resume: '繼續下載',
  use: '使用此模型',
  inUse: '使用中',
  remove: '刪除',
  cancel: '取消',
  stop: '停止',
  confirm: (size) =>
    `從 Hugging Face（huggingface.co 及其下載伺服器）下載 ${size}？只請求模型檔案，不會發送任何關於你的資訊。下載後可離線使用。`,
  downloading: (share) => `正在下載 · ${share}`,
  checking: (share) => `正在檢查檔案 · ${share}`,
  tooBig: {
    memory: '本裝置的記憶體可能不夠運行這個模型。',
    storage: '空間可能不足。請續傳或刪除不用的下載。',
  },
  downloadAnyway: '仍然下載',
  context: '對話記憶',
  contextDetail:
    '4K 節省記憶體，8K 適合日常對話。使用 32K 時，瀏覽器 LFM 模型在提示接近 16K 時壓縮舊對話，其他模型在接近 24K 時壓縮，為長訊息和工具結果留出空間。',
  thinking: '先思考再回答',
  thinkingDetail: '較慢；有時對語法問題更好。',
  serverMedia: { image: '模型能看圖片', audio: '模型能聽聲音' },
  serverMediaDetail: {
    image:
      '加一個附上照片（如招牌、菜單）的按鈕。只適用於視覺模型（llama.cpp 要用 --mmproj 啟動）。',
    audio:
      '加一個附上錄音的按鈕。只適用於能聽聲音的模型，比如 llama.cpp 裡用 --mmproj 啟動的 LFM3 Omni。',
  },
  tools: '助手可以做甚麼',
  toolsDetail: '你想自己做的，可以關掉。',
  toolNames: {
    navigate: '打開頁面',
    lookup_word: '查詞',
    explain_text: '講解句子',
    check_sentence: '檢查你的句子',
    add_to_review: '把詞加入複習',
    progress_summary: '查看你的進度',
    next_step: '建議下一步',
    open_lesson: '打開課程',
    quiz_me: '給你出題',
    start_talk: '開始對話',
    make_note: '寫筆記和圖解',
    app_guide: '講解應用程式怎麼用',
    make_practice: '在這裡出練習',
    make_playground: '編寫互動頁面',
    export_deck: '匯出複習卡組',
  },
  playground: '允許它編寫互動頁面',
  playgroundDetail:
    '預設關閉。模型會寫一個帶程式碼的小頁面（練習、圖表、遊戲），它在一個封閉的框架裡執行，看不到你的資料，也碰不到這個應用程式。你可以查看它的程式碼。',
  privacy: '你的訊息只會發送給這裡選擇的模型：你自己的電腦，或這個瀏覽器。不會發送到其他任何地方。',
};

export const AI_MESSAGES: Record<Locale, AiMessages> = {
  en,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
};

export function useAiMessages(): AiMessages {
  return AI_MESSAGES[useLocale()];
}
