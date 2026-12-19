/** Common document headings in English, Simplified and Traditional Chinese.
 * Match entire labels only. Near matches can have very different values,
 * e.g. the date of a reservation and the date of departure.
 */
const groups = [
  ['title', '标题', '標題'],
  ['subject', '主题', '主題'],
  ['name', '姓名', '名称', '名稱'],
  ['author', '作者'],
  ['source', '来源', '來源'],
  ['date', '日期'],
  ['time', '时间', '時間'],
  ['duration', '时长', '時長'],
  ['start time', '开始时间', '開始時間'],
  ['end time', '结束时间', '結束時間'],
  ['departure', 'departure time', '出发时间', '出發時間'],
  ['arrival', 'arrival time', '到达时间', '到達時間'],
  ['destination', '目的地'],
  ['location', '地点', '地點'],
  ['address', '地址'],
  ['weather', '天气', '天氣'],
  ['forecast', '预报', '預報'],
  ['notes', '备注', '備註'],
  ['summary', '摘要'],
  ['description', '描述'],
  ['bulletin', 'announcement', '公告'],
  ['message', '消息', '訊息'],
  ['status', '状态', '狀態'],
  ['inventory', '清单', '清單'],
  ['quantity', '数量', '數量'],
  ['weight', '重量'],
  ['price', '价格', '價格'],
  ['unit price', '单价', '單價'],
  ['total', '总计', '總計'],
  ['color', 'colour', '颜色', '顏色'],
  ['size', '尺寸'],
  ['materials', '材料'],
  ['instructions', '说明', '說明'],
  ['ingredients', '配料'],
  ['lesson', '课程', '課程'],
  ['teacher', '老师', '老師'],
  ['vocabulary', '生词', '生詞', '词汇', '詞彙'],
  ['translation', '译文', '譯文'],
  ['pronunciation', '发音', '發音'],
  ['pinyin', '拼音'],
  ['example', '示例'],
  ['example sentence', '例句'],
  ['question', '问题', '問題'],
  ['answer', '答案'],
  ['explanation', '解释', '解釋'],
  ['dialogue', '对话', '對話'],
  ['speaker', '说话人', '說話人'],
  ['caption', '图注', '圖註'],
  ['subtitle', '字幕'],
  ['chapter', '章节', '章節'],
  ['objective', '目标', '目標'],
  ['method', '方法'],
  ['observation', '观测', '觀測'],
  ['temperature', '温度', '溫度'],
  ['distance', '距离', '距離'],
  ['radius', '半径', '半徑'],
  ['orbital period', '公转周期', '公轉週期'],
  ['result', 'results', '结果', '結果'],
  ['conclusion', '结论', '結論'],
];

export function fieldIndex(requested: string, names: string[]): number {
  const key = requested.toLowerCase();
  const normalized = names.map((name) => name.toLowerCase());
  const literal = normalized.indexOf(key);
  if (literal !== -1) return normalized.lastIndexOf(key) === literal ? literal : -1;
  const aliases = groups.find((group) => group.includes(key));
  if (!aliases) return -1;
  const matches = normalized.flatMap((name, i) => (aliases.includes(name) ? [i] : []));
  return matches.length === 1 ? (matches[0] ?? -1) : -1;
}
