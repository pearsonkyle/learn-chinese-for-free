import type { PageName } from './toolspec';

/**
 * What is where in the app, for the app_guide tool, so the helper answers
 * "how do I…?" from this list instead of guessing at features. Keep it in
 * step with the routes in src/app/App.tsx (a test checks every page is here).
 */

export interface GuideEntry {
  page: PageName;
  /** What the page is for, in one line. */
  what: string;
  /** How to use it, in one or two short lines. */
  how: string;
  /** Extra words people use for it. */
  keywords: string;
  /** Simplified and Traditional terms used in app labels and help requests. */
  chinese: string;
}

export const GUIDE: readonly GuideEntry[] = [
  {
    page: 'interactive',
    what: 'Word matching and custom interactive lessons with Mo.',
    how: 'Open Explore → Interactive Pages. Try an offline match or set up Mo to draft a quiz. Games with custom code require the interactive pages switch in AI settings.',
    keywords: 'games exercises quiz custom pages playground',
    chinese: '互动页面 互動頁面 词语配对 詞語配對 互动测验 互動測驗',
  },
  {
    page: 'translate',
    what: 'Live translation of speech or typed text between Chinese and English.',
    how: 'Speak or type in English or Chinese. The app detects the direction. Tap any Chinese word to see it in the dictionary.',
    keywords: 'translator microphone listen speech captions conversation',
    chinese: '实时翻译 即時翻譯 语音翻译 語音翻譯 文字翻译 文字翻譯 翻译 翻譯 麦克风 麥克風',
  },
  {
    page: 'learn',
    what: 'The course: units of short lessons, stories and level tests, from pinyin to HSK 3.',
    how: 'Open the next lesson under "Up next". Each lesson teaches a few words and one grammar point.',
    keywords: 'course lesson unit grammar hsk test story placement',
    chinese:
      '下一节课 下一節課 下一节 下一節 学习课程 學習課程 课程 課程 分级测试 分級測驗 语法 語法',
  },
  {
    page: 'review',
    what: 'Spaced-repetition flashcards for the words you are learning.',
    how: 'Do the reviews that are due each day; mark how well you remembered. Decks hold saved and HSK words.',
    keywords: 'flashcards srs cards deck due anki memory',
    chinese: '复习卡片 複習卡片 到期卡片 间隔复习 間隔複習 闪卡 閃卡 复习 複習',
  },
  {
    page: 'feed',
    what: 'A personal feed of short activities picked from what you enjoy and what is due.',
    how: 'Scroll and tap a card to start it; each card says why it was picked.',
    keywords: 'for you home daily suggestions',
    chinese: '为你推荐 為你推薦 推荐理由 推薦理由 推荐活动 推薦活動',
  },
  {
    page: 'dictionary',
    what: 'A Chinese–English dictionary with readings, levels, stroke order and look-alikes.',
    how: 'Search by characters, pinyin or English. Add a word to review from its page.',
    keywords: 'look up word meaning pinyin search characters',
    chinese: '查字典 查词典 查詞典 查词义 查詞義 字典 词典 詞典',
  },
  {
    page: 'reader',
    what: 'Paste any Chinese text to read it with pinyin and tap-to-look-up.',
    how: 'Paste text, then tap words to see them and save them to review.',
    keywords: 'read text article paste graded reading',
    chinese:
      '粘贴文章 貼上文章 粘贴中文 貼上中文 点词查义 點詞查義 撳字查義 撳字查詞 阅读器 閱讀器',
  },
  {
    page: 'tones',
    what: 'Tone practice: hear and say the four tones, with a pitch chart of your voice.',
    how: 'Set your voice range once, then do listening and speaking drills.',
    keywords: 'tone pitch pronunciation listening drill',
    chinese: '声调练习 聲調練習 声调曲线 聲調曲線 音高曲线 音高曲線 音高 声调 聲調',
  },
  {
    page: 'speak',
    what: 'Shadowing: repeat after a voice and see what to fix.',
    how: 'Play a line, record yourself, and compare.',
    keywords: 'speaking shadowing pronunciation repeat record microphone',
    chinese: '跟读练习 跟讀練習 跟读 跟讀 录音对比 錄音對比',
  },
  {
    page: 'write',
    what: 'Handwriting: stroke order of a character, and writing it with your finger or mouse.',
    how: 'Open it for one character (for example 好); watch the strokes, then trace and write.',
    keywords: 'handwriting stroke order draw write character',
    chinese: '手写练习 手寫練習 写字练习 寫字練習 笔顺 筆順 手写 手寫',
  },
  {
    page: 'lookalikes',
    what: 'Characters that look alike (such as 人 and 入), with drills to tell them apart.',
    how: 'Pick a pair and do the quick drill.',
    keywords: 'similar confusing characters look alike',
    chinese: '形近字 易混字 相似汉字 相似漢字',
  },
  {
    page: 'clips',
    what: 'Short animated scenes, your own videos or audio with subtitles, and online videos you choose.',
    how: 'Choose Make study clips for local recordings up to 100 MB and 5 minutes. For YouTube or Bilibili, use subtitles or Listen along.',
    keywords: 'video movie scene listening subtitles youtube media',
    chinese: '学习短片 學習短片 自己的视频 自己的影片 双语字幕 雙語字幕 字幕 视频 影片',
  },
  {
    page: 'talk',
    what: 'Speaking conversations for everyday situations, typed or spoken.',
    how: 'Choose a conversation and answer each line; the waveform shows the voice.',
    keywords: 'conversation dialogue speaking role play',
    chinese: '情景对话 情境對話 日常对话 日常對話 角色扮演',
  },
  {
    page: 'chat',
    what: 'Chat freely: an open conversation in simple Chinese with your own model.',
    how: 'Pick a topic and press Start; tap words for meanings, add new words to review, and see a gentle correction of what you wrote.',
    keywords: 'chat free conversation practice writing talk',
    chinese: '自由聊天 自由对话 自由對話 和小墨聊天',
  },
  {
    page: 'notes',
    what: 'Notes the helper wrote for you, with diagrams.',
    how: 'Read, delete or export a note as Markdown.',
    keywords: 'notes summary diagram saved',
    chinese: '导出笔记 匯出筆記 笔记 筆記',
  },
  {
    page: 'me',
    what: 'Your profile: level, days studied, words known, and links to everything about you.',
    how: 'Open Achievements, Habits, Offline, Backup and Settings from here.',
    keywords: 'profile account progress stats',
    chinese: '个人资料 個人資料 个人主页 個人主頁',
  },
  {
    page: 'plan',
    what: 'The year plan: HSK 1 to HSK 3 in 52 weeks, a short lesson most days, with this week’s lessons and the pace.',
    how: 'See the week you are in, whether you are ahead or behind, and move the start date if you like.',
    keywords: 'year plan schedule week goal pace hsk calendar target',
    chinese: '年度计划 年度計畫 一年计划 一年計畫 学习计划 學習計畫 学习进度表 學習進度表',
  },
  {
    page: 'habits',
    what: 'When and how you study, shown honestly, and how apps try to hold your attention.',
    how: 'Look at your week, your session lengths, and your chance of studying tomorrow.',
    keywords: 'statistics charts streak behaviour time',
    chinese: '学习习惯 學習習慣 学习时长 學習時長 学习统计 學習統計',
  },
  {
    page: 'achievements',
    what: 'Badges for milestones, shown quietly, with how to earn each one.',
    how: 'Locked badges say what to do next.',
    keywords: 'badges rewards milestones',
    chinese: '解锁徽章 解鎖徽章 徽章 成就',
  },
  {
    page: 'settings',
    what: 'Appearance, learning track (Mandarin or Cantonese), script, pinyin display, voice and more.',
    how: 'Choose a theme, text size, Simplified or Traditional, and when pinyin shows.',
    keywords: 'options theme dark light font pinyin traditional simplified cantonese',
    chinese:
      '字体大小 字體大小 显示拼音 顯示拼音 隐藏拼音 隱藏拼音 简繁切换 簡繁切換 主题 主題 设置 設定',
  },
  {
    page: 'ai',
    what: 'Set up the AI helper: your own computer (LM Studio, Ollama, llama.cpp) or a model in this browser.',
    how: 'Pick where the model runs, test the connection, and choose what the helper may do.',
    keywords: 'assistant model llm server lm studio ollama download setup',
    chinese: '连接模型 連接模型 模型服务器 模型伺服器 本地模型 本機模型 模型设置 模型設定',
  },
  {
    page: 'offline',
    what: 'What is saved for use without internet, and how much space it takes.',
    how: 'Everything saves automatically on Wi-Fi; check here that it is ready for airplane mode.',
    keywords: 'download storage airplane internet',
    chinese: '飞行模式 飛航模式 離線用 冇網絡 冇網 离线学习 離線學習 离线资源 離線資源 离线 離線',
  },
  {
    page: 'backup',
    what: 'Back up your progress to a file or move it to another device.',
    how: 'Export a backup file, or import one with a preview of what changes.',
    keywords: 'export import transfer sync device file phone computer move backup restore',
    chinese:
      '导出学习进度 匯出學習進度 搬學習進度 搬進度 备份进度 備份進度 备份 備份 换手机 換手機',
  },
];

/** "transfers" and "transfer" are the same word here. */
function stem(word: string): string {
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

function wordSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z一-鿿]+/)
      .filter(Boolean)
      .map(stem),
  );
}

/** Guide entries for a question, best matches first; all of them when nothing matches. */
export function guideFor(topic: string | undefined): GuideEntry[] {
  const query = (topic ?? '').normalize('NFKC').trim().toLowerCase();
  const words = query.split(/[^a-z0-9]+/).filter((word) => word.length > 2);
  const chinese = query.match(/\p{Script=Han}+/gu) ?? [];
  if (/^[a-z]{1,2}$/.test(query)) {
    const exact = GUIDE.find((entry) => entry.page === query);
    if (exact) return [exact];
  }
  if (!words.length && !chinese.length) {
    return [...GUIDE];
  }
  // Whole words only ("phone" is not "microphone"). The page's name and keywords
  // count more than a passing mention in its description.
  const asked = words.map(stem);
  const scored = GUIDE.map((entry) => {
    const what = wordSet(entry.what);
    const keys = wordSet(`${entry.page} ${entry.keywords}`);
    const englishScore = asked.reduce(
      (sum, word) => sum + (keys.has(word) ? 2 : 0) + (what.has(word) ? 1 : 0),
      0,
    );
    // Use the strongest Chinese phrase to avoid counting overlapping aliases.
    const chineseScore = entry.chinese.split(' ').reduce((best, phrase) => {
      return chinese.some((text) => text.includes(phrase)) ? Math.max(best, phrase.length) : best;
    }, 0);
    const score = englishScore + chineseScore;
    return { entry, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.length > 0 ? scored.slice(0, 4).map((item) => item.entry) : [...GUIDE];
}
