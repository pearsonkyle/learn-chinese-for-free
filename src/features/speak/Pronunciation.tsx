import { useEffect, useRef, useState, type JSX } from 'react';
import { spectrogram, BINS } from '../../engines/pitch/spectrum';
import { SAMPLE_RATE, type PitchFrame } from '../../engines/pitch/track';
import { useLocale } from '../../i18n/context';
import type { Player } from '../../tts/player';
import { useVoice } from '../words/voiceContext';
import type { ToneItem } from './toneDrills';

function useText() {
  const locale = useLocale();
  return (en: string, cn: string, hk: string) =>
    locale === 'en' ? en : locale === 'zh-Hans' ? cn : hk;
}

/** Also usable on touch and by keyboard. Hover previews never move the controls. */
export function Hint({ title, body }: { title: string; body: string }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <span
      className="sound-hint"
      onBlur={() => {
        setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {title} <span aria-hidden="true">ⓘ</span>
      </button>
      <span role="tooltip">{body}</span>
    </span>
  );
}

export function SoundGuide({
  items,
  at,
  canto,
  choose,
  busy,
  contrast,
}: {
  contrast: boolean;
  items: ToneItem[];
  at: number;
  canto: boolean;
  choose: (index: number) => void;
  busy: boolean;
}): JSX.Element {
  const t = useText();
  const entry = items[at];
  const mode = canto ? 'Jyutping' : 'Pinyin';
  const tone = entry?.tones[0] ?? 1;
  const hints = canto
    ? [
        t('Hold a high, steady note.', '保持高平。', '保持高平。'),
        t('Rise from mid to high.', '从中音升到高音。', '從中音升到高音。'),
        t('Hold a steady middle pitch.', '保持中平。', '保持中平。'),
        t('Start low and fall gently.', '从低音轻轻下降。', '從低音輕輕下降。'),
        t('Rise from low to mid.', '从低音升到中音。', '從低音升到中音。'),
        t('Hold a low, steady note.', '保持低平。', '保持低平。'),
      ]
    : [
        t(
          'Hold a high, even pitch. Keep the end level.',
          '保持高平，结尾不要下降。',
          '保持高平，結尾不要下降。',
        ),
        t('Start in the middle and glide up.', '从中间平滑上升。', '從中間平滑上升。'),
        t(
          'Dip low. In isolation, let the end rise gently.',
          '先降到低处，单读时再轻轻上升。',
          '先降到低處，單讀時再輕輕上升。',
        ),
        t('Begin high and drop quickly in one motion.', '从高处快速下降。', '從高處快速下降。'),
      ];
  const nasalEnding = t(
    'End n with your tongue tip behind the upper teeth. For ng raise the back of your tongue instead.',
    'n 收尾时舌尖抵上齿后面，ng 收尾时抬起舌根。',
    'n 收尾時舌尖抵上齒後面，ng 收尾時抬起舌根。',
  );
  const pairs = [
    t(
      'Hold a hand by your lips. Feel a puff for p, very little for b.',
      '手放在嘴前。p 送气，b 不送气。',
      '手放在嘴前。p 送氣，b 不送氣。',
    ),
    t(
      'Keep your tongue tip behind your lower teeth. Release more air for q than j.',
      '舌尖抵下齿。q 比 j 送气强。',
      '舌尖抵下齒。q 比 j 送氣強。',
    ),
    t(
      'For x keep the tip down. For sh draw the tip back slightly.',
      'x 舌尖向下，sh 舌尖稍向后卷。',
      'x 舌尖向下，sh 舌尖稍向後捲。',
    ),
    t(
      'For s keep your tongue forward. For sh move it back.',
      's 舌尖靠前，sh 舌尖靠后。',
      's 舌尖靠前，sh 舌尖靠後。',
    ),
    t(
      'For ü say ee with rounded lips. For u keep your lips round and pull the tongue back.',
      'ü 保持 i 的舌位并圆唇。u 圆唇，舌头后缩。',
      'ü 保持 i 的舌位並圓唇。u 圓唇，舌頭後縮。',
    ),
    nasalEnding,
    t(
      'Keep the tongue tip farther back for zh and forward for z. Both use little air.',
      'zh 舌尖靠后，z 舌尖靠前；两者都不送气。',
      'zh 舌尖靠後，z 舌尖靠前；兩者都不送氣。',
    ),
    t(
      'Release a puff of air in both sounds. Move the tongue tip back for ch and forward for c.',
      '两者都送气。ch 舌尖靠后，c 舌尖靠前。',
      '兩者都送氣。ch 舌尖靠後，c 舌尖靠前。',
    ),
    nasalEnding,
    nasalEnding,
    t(
      'Put your tongue tip just behind your upper teeth. Release a stronger puff of air for t than for d.',
      '舌尖抵上齿后方。t 比 d 送气强。',
      '舌尖抵上齒後方。t 比 d 送氣強。',
    ),
    t(
      'Use the back of your tongue for both sounds. Let more air out for k than for g.',
      '两个音都用舌根。k 比 g 送气强。',
      '兩個音都用舌根。k 比 g 送氣強。',
    ),
    t(
      'Start with your tongue tip in the same place. For n let air through your nose. For l let it pass around the sides of your tongue.',
      '舌尖位置相同。发 n 时气流走鼻腔，发 l 时气流从舌头两侧通过。',
      '舌尖位置相同。發 n 時氣流走鼻腔，發 l 時氣流從舌頭兩側通過。',
    ),
    t(
      'Keep your tongue in the same high, forward position. Spread your lips for yī and round them for yū.',
      '舌头位置都靠前、抬高。发 yī 时嘴唇向两边展开，发 yū 时圆唇。',
      '舌頭位置都靠前、抬高。發 yī 時嘴唇向兩邊展開，發 yū 時圓唇。',
    ),
    t(
      'Both start with li. End liàn with the tongue tip and liàng with the back of the tongue. Listen for how the vowel changes too.',
      '两个音都以 li 开头。liàn 用舌尖收尾，liàng 用舌根收尾。也听听元音的变化。',
      '兩個音都以 li 開頭。liàn 用舌尖收尾，liàng 用舌根收尾。也聽聽元音的變化。',
    ),
    t(
      'Keep the vowel and tone the same. Move your tongue tip back slightly for zh.',
      '韵母和声调不变。发 zh 时舌尖稍向后卷。',
      '韻母和聲調不變。發 zh 時舌尖稍向後捲。',
    ),
    t(
      'Keep the consonant and vowel the same. Listen for the low dip in mǎi and the sharp fall in mài.',
      '声母和韵母不变。听 mǎi 的低转折和 mài 的快速下降。',
      '聲母和韻母不變。聽 mǎi 的低轉折和 mài 的快速下降。',
    ),
  ];
  const groups = [
    t(
      'Close your lips and hum m, then open into a.',
      '双唇闭合发 m，再张嘴发 a。',
      '雙唇閉合發 m，再張嘴發 a。',
    ),
    t(
      'Release both lips with very little air for b. Open into a.',
      '双唇轻放，发不送气的 b，再发 a。',
      '雙唇輕放，發不送氣的 b，再發 a。',
    ),
    t(
      'Curl your tongue tip slightly back for sh. Keep it there as you add voice.',
      '舌尖稍向后卷发 sh，保持舌位发声。',
      '舌尖稍向後捲發 sh，保持舌位發聲。',
    ),
  ];
  return (
    <details key={mode + String(contrast)} className="sound-guide" open={contrast}>
      <summary>
        {mode} · {t('Choose a sound', '选择发音', '選擇發音')}
      </summary>
      <div className={canto ? 'sound-grid six' : 'sound-grid'}>
        {items.map((item, i) => (
          <button
            type="button"
            key={item.text}
            disabled={busy}
            aria-pressed={at === i}
            onClick={() => {
              choose(i);
            }}
          >
            {item.readings[0]}
          </button>
        ))}
      </div>
      <p>
        {contrast ? pairs[Math.floor(at / 2)] : !canto && groups[Math.floor(at / 4)]}{' '}
        {hints[tone - 1]}
      </p>
      {contrast && (
        <small>
          {t(
            'Listen for what changes between the two examples. The chart checks pitch only.',
            '听听两个发音哪里不同。图表只检测音高。',
            '聽聽兩個發音哪裡不同。圖表只檢測音高。',
          )}
        </small>
      )}
    </details>
  );
}

export function FrequencyView({
  samples,
  frames,
  player,
}: {
  samples: Float32Array;
  frames: PitchFrame[];
  player: Player;
}): JSX.Element {
  const t = useText();
  const voice = useVoice();

  const [expanded, setExpanded] = useState(false);
  // The recorder waits for silence at the end. Start on a voiced frame
  // instead of dropping the cursor into that trailing pause.
  const [position, setPosition] = useState(() => {
    const voiced = frames.filter((frame) => frame.hz !== null);
    const middle = voiced[Math.floor(voiced.length / 2)];
    return middle && samples.length
      ? Math.round((100 * middle.time * SAMPLE_RATE) / samples.length)
      : 50;
  });
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  const hz = frames.flatMap((f) => (f.hz === null ? [] : [f.hz]));
  const duration = samples.length / SAMPLE_RATE;
  const seconds = (duration * position) / 100;
  const point = frames.reduce<(typeof frames)[number] | null>(
    (best, f) => (!best || Math.abs(f.time - seconds) < Math.abs(best.time - seconds) ? f : best),
    null,
  );
  useEffect(
    () => () => {
      player.stop();
    },
    [player],
  );
  useEffect(() => {
    if (!expanded) return;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const columns = spectrogram(samples);
    const colours = [
      '#172237',
      '#1f3448',
      '#244c5b',
      '#2d686e',
      '#428887',
      '#70a99a',
      '#adc59f',
      '#edd49c',
      '#ffeac0',
      '#fff7dd',
    ];
    columns.forEach((column, x) => {
      column.forEach((value, y) => {
        ctx.fillStyle = colours[Math.floor((value * 9) / 255)] ?? '#172237';
        ctx.fillRect((x * 512) / columns.length, BINS - y - 1, Math.ceil(512 / columns.length), 1);
      });
    });
  }, [samples, expanded]);
  return (
    <section className="sound-analysis stack tight">
      <div className="row wrap">
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            voice.stop();
            void player.play(samples, SAMPLE_RATE).catch(() => {
              setFailed(true);
            });
          }}
        >
          {t('Play my voice', '听我的录音', '聽我的錄音')}
        </button>
        <button
          type="button"
          className="btn ghost"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded(!expanded);
          }}
        >
          {t('Spectrogram', '频谱图', '頻譜圖')}
        </button>
      </div>
      {failed && (
        <p role="alert">
          {t('Could not play this recording.', '无法播放录音。', '無法播放錄音。')}
        </p>
      )}
      {hz.length > 0 && (
        <div>
          {t('Your pitch', '你的音高', '你的音高')} · {Math.round(Math.min(...hz))}–
          {Math.round(Math.max(...hz))} Hz
        </div>
      )}
      {expanded && (
        <>
          <p className="muted small">
            {t(
              'Brighter bands show stronger frequencies. Move the slider to check your pitch at any point in the recording.',
              '横轴是时间，亮带表示该频率的能量更强。练声调时看上方的音高曲线。',
              '橫軸是時間，亮帶表示該頻率的能量更強。練聲調時看上方的音高曲線。',
            )}
          </p>
          <div className="frequency-plot">
            <span>4 kHz</span>
            <span>2 kHz</span>
            <span>0 Hz</span>
            <div>
              <canvas
                width="512"
                height={BINS}
                ref={canvas}
                role="img"
                aria-label={t('Frequency over time', '频率随时间变化', '頻率隨時間變化')}
              />
              <i style={{ left: String(position) + '%' }} />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={position}
              aria-label={t('Inspect recording', '检查录音', '檢查錄音')}
              onChange={(e) => {
                setPosition(Number(e.target.value));
              }}
            />
          </div>
          <output>
            {seconds.toFixed(2)} / {duration.toFixed(2)} s ·{' '}
            {point?.hz
              ? String(Math.round(point.hz)) + ' Hz'
              : t('No clear pitch', '音高不明确', '音高不明確')}
          </output>
        </>
      )}
    </section>
  );
}
