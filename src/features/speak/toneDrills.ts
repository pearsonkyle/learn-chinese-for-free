import { spokenTones, type ToneSystem } from '../../engines/pitch/tones';

/**
 * What the tone trainer asks for: single syllables in every tone, the
 * twenty Mandarin tone pairs in common words, the tone changes of 你好, 不
 * and 一, and the six Cantonese tones.
 */

export interface ToneItem {
  /** Characters, Simplified for Mandarin and Hong Kong for Cantonese. */
  text: string;
  /** One reading per syllable: marked pinyin, or Jyutping. */
  readings: string[];
  /** Tones as written (5 neutral). */
  tones: number[];
  /** Tones as said, when they change (不是 bú shì); else worked out from `tones`. */
  spoken?: number[];
  gloss: string;
}

export interface ToneSet {
  id: string;
  system: ToneSystem;
  items: ToneItem[];
}

const item = (
  text: string,
  readings: string,
  tones: number[],
  gloss: string,
  spoken?: number[],
): ToneItem => ({
  text,
  readings: readings.split(' '),
  tones,
  gloss,
  ...(spoken ? { spoken } : {}),
});

export const TONE_SETS: readonly ToneSet[] = [
  {
    id: 'single',
    system: 'mandarin',
    items: [
      item('妈', 'mā', [1], 'mum'),
      item('麻', 'má', [2], 'numb; hemp'),
      item('马', 'mǎ', [3], 'horse'),
      item('骂', 'mà', [4], 'to scold'),
      item('八', 'bā', [1], 'eight'),
      item('拔', 'bá', [2], 'to pull out'),
      item('把', 'bǎ', [3], 'to hold'),
      item('爸', 'bà', [4], 'dad'),
      item('诗', 'shī', [1], 'poem'),
      item('十', 'shí', [2], 'ten'),
      item('使', 'shǐ', [3], 'to make, to use'),
      item('是', 'shì', [4], 'to be'),
    ],
  },
  {
    id: 'sounds',
    system: 'mandarin',
    items: [
      item('八', 'bā', [1], 'eight'),
      item('趴', 'pā', [1], 'lie face down'),
      item('鸡', 'jī', [1], 'chicken'),
      item('七', 'qī', [1], 'seven'),
      item('西', 'xī', [1], 'west'),
      item('诗', 'shī', [1], 'poem'),
      item('四', 'sì', [4], 'four'),
      item('是', 'shì', [4], 'to be'),
      item('路', 'lù', [4], 'road'),
      item('绿', 'lǜ', [4], 'green'),
      item('心', 'xīn', [1], 'heart'),
      item('星', 'xīng', [1], 'star'),
      item('扎', 'zhā', [1], 'to prick'),
      item('匝', 'zā', [1], 'a circuit or lap'),
      item('叉', 'chā', [1], 'fork'),
      item('擦', 'cā', [1], 'to wipe'),
      item('班', 'bān', [1], 'class'),
      item('帮', 'bāng', [1], 'to help'),
      item('真', 'zhēn', [1], 'real'),
      item('蒸', 'zhēng', [1], 'to steam'),
      item('低', 'dī', [1], 'low'),
      item('梯', 'tī', [1], 'ladder'),
      item('哥', 'gē', [1], 'older brother'),
      item('科', 'kē', [1], 'branch of study'),
      item('脑', 'nǎo', [3], 'brain'),
      item('老', 'lǎo', [3], 'old'),
      item('衣', 'yī', [1], 'clothing'),
      item('迂', 'yū', [1], 'roundabout'),
      item('练', 'liàn', [4], 'to practise'),
      item('亮', 'liàng', [4], 'bright'),
      item('早', 'zǎo', [3], 'early'),
      item('找', 'zhǎo', [3], 'to look for'),
      item('买', 'mǎi', [3], 'to buy'),
      item('卖', 'mài', [4], 'to sell'),
    ],
  },
  {
    id: 'pairs',
    system: 'mandarin',
    items: [
      item('飞机', 'fēi jī', [1, 1], 'plane'),
      item('中国', 'zhōng guó', [1, 2], 'China'),
      item('铅笔', 'qiān bǐ', [1, 3], 'pencil'),
      item('生日', 'shēng rì', [1, 4], 'birthday'),
      item('昨天', 'zuó tiān', [2, 1], 'yesterday'),
      item('学习', 'xué xí', [2, 2], 'to study'),
      item('苹果', 'píng guǒ', [2, 3], 'apple'),
      item('学校', 'xué xiào', [2, 4], 'school'),
      item('老师', 'lǎo shī', [3, 1], 'teacher'),
      item('美国', 'měi guó', [3, 2], 'USA'),
      item('考试', 'kǎo shì', [3, 4], 'exam'),
      item('汽车', 'qì chē', [4, 1], 'car'),
      item('大学', 'dà xué', [4, 2], 'university'),
      item('电脑', 'diàn nǎo', [4, 3], 'computer'),
      item('再见', 'zài jiàn', [4, 4], 'goodbye'),
      item('妈妈', 'mā ma', [1, 5], 'mum'),
      item('朋友', 'péng you', [2, 5], 'friend'),
      item('姐姐', 'jiě jie', [3, 5], 'older sister'),
      item('谢谢', 'xiè xie', [4, 5], 'thank you'),
      item('工作', 'gōng zuò', [1, 4], 'work'),
    ],
  },
  {
    id: 'sandhi',
    system: 'mandarin',
    items: [
      item('你好', 'nǐ hǎo', [3, 3], 'hello'),
      item('很好', 'hěn hǎo', [3, 3], 'very good'),
      item('可以', 'kě yǐ', [3, 3], 'can, may'),
      item('不是', 'bù shì', [4, 4], 'is not', [2, 4]),
      item('不要', 'bù yào', [4, 4], 'do not want', [2, 4]),
      item('不好', 'bù hǎo', [4, 3], 'not good'),
      item('一个', 'yī gè', [1, 4], 'one (of something)', [2, 4]),
      item('一起', 'yī qǐ', [1, 3], 'together', [4, 3]),
    ],
  },
  {
    id: 'six',
    system: 'cantonese',
    items: [
      item('詩', 'si1', [1], 'poem'),
      item('史', 'si2', [2], 'history'),
      item('試', 'si3', [3], 'to try'),
      item('時', 'si4', [4], 'time'),
      item('市', 'si5', [5], 'market; city'),
      item('事', 'si6', [6], 'matter, thing'),
      item('夫', 'fu1', [1], 'husband'),
      item('苦', 'fu2', [2], 'bitter'),
      item('富', 'fu3', [3], 'rich'),
      item('扶', 'fu4', [4], 'to support'),
      item('婦', 'fu5', [5], 'woman'),
      item('父', 'fu6', [6], 'father'),
    ],
  },
  {
    id: 'cantonesePairs',
    system: 'cantonese',
    items: [
      item('飲茶', 'jam2 caa4', [2, 4], 'yum cha'),
      item('唔該', 'm4 goi1', [4, 1], 'please; thanks for help or a service'),
      item('多謝', 'do1 ze6', [1, 6], 'thank you for a gift or compliment'),
      item('早晨', 'zou2 san4', [2, 4], 'good morning'),
      item('香港', 'hoeng1 gong2', [1, 2], 'Hong Kong'),
      item('食飯', 'sik6 faan6', [6, 6], 'to eat a meal'),
      item('朋友', 'pang4 jau5', [4, 5], 'friend'),
      item('返工', 'faan1 gung1', [1, 1], 'to go to work'),
    ],
  },
];

/** The tones a learner should say for an item: as given, or after Mandarin third-tone sandhi. */
export function tonesToSay(entry: ToneItem, system: ToneSystem): number[] {
  if (entry.spoken) {
    return entry.spoken;
  }
  return system === 'mandarin' ? spokenTones(entry.tones) : entry.tones;
}

export function setsFor(system: ToneSystem): ToneSet[] {
  return TONE_SETS.filter((set) => set.system === system);
}
