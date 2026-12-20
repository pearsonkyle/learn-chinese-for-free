import { VoicePair } from '../words/VoicePair';
import { useMemo, useState, type JSX } from 'react';
import { Link, useParams } from 'react-router';
import { useSettings } from '../../app/settings';
import { PageHeader, Pills, Section } from '../../design/controls';
import { parseIds, type CharTable, type IdsNode } from '../../engines/chars/chars';
import { readingGroups } from '../../engines/dictionary/readings';
import { wordsContaining } from '../../engines/dictionary/search';
import { useWordsMessages } from '../words/messages';
import { chineseLang, displayPinyin, writtenForm } from '../words/reading';
import { LookAlikes } from '../lookalikes/LookAlikes';
import { NoStrokesNote } from '../words/CharSummary';
import { StrokePlayer } from '../words/StrokePlayer';
import { useChars, useContent, useDictionary, valueOf } from '../words/useContent';
import { useWords } from '../words/wordsContext';
import { useWriteMessages } from '../write/messages';
import { charModel, PAD_MODES, type PadMode } from '../write/model';
import { WritingPad } from '../write/WritingPad';
import { CharReadings } from './CharReadings';

const MAX_DEPTH = 2;

/** The parts of a character as a tree: 好 → 女 + 子; 想 → 相 (木 + 目) + 心. */
function PartTree({
  node,
  table,
  lang,
  depth,
  seen,
}: {
  node: IdsNode;
  table: CharTable;
  lang: string;
  depth: number;
  seen: ReadonlySet<string>;
}): JSX.Element | null {
  if ('op' in node) {
    return (
      <>
        {node.parts.map((part, i) => (
          <PartTree key={i} node={part} table={table} lang={lang} depth={depth} seen={seen} />
        ))}
      </>
    );
  }
  if (node.char === '？') {
    return null;
  }
  const info = table.get(node.char);
  const sub =
    info && depth < MAX_DEPTH && !seen.has(node.char) ? parseIds(info.decomposition) : null;
  const children = sub && 'op' in sub ? sub : null;
  return (
    <li>
      <Link className="part-link" to={`/char/${encodeURIComponent(node.char)}`}>
        <span className="hz part-glyph" lang={lang}>
          {node.char}
        </span>
        {info && (
          <span className="small muted">
            {info.pinyin[0] ?? ''} · {info.definition.split(/[;,]/)[0]}
          </span>
        )}
      </Link>
      {children && (
        <ul className="part-tree">
          <PartTree
            node={children}
            table={table}
            lang={lang}
            depth={depth + 1}
            seen={new Set([...seen, node.char])}
          />
        </ul>
      )}
    </li>
  );
}

export default function CharPage(): JSX.Element {
  const { char = '' } = useParams();
  const t = useWordsMessages();
  const settings = useSettings();
  const lang = chineseLang(settings);
  const charsLoaded = useChars();
  const dictionaryLoaded = useDictionary();
  const table = valueOf(charsLoaded);
  const words = useWords();
  const info = table?.get(char) ?? null;
  const tree = info ? parseIds(info.decomposition) : null;
  const containing = useMemo(
    () => valueOf(charsLoaded)?.containing(char, 30) ?? [],
    [charsLoaded, char],
  );
  const common = useMemo(() => {
    const dictionary = valueOf(dictionaryLoaded);
    return dictionary ? wordsContaining(dictionary, char, 12) : [];
  }, [dictionaryLoaded, char]);
  const groups = useMemo(() => {
    const dictionary = valueOf(dictionaryLoaded);
    return dictionary ? readingGroups(char, dictionary) : [];
  }, [dictionaryLoaded, char]);
  const origins = t.char.origins;
  const w = useWriteMessages();
  // The square shows the stroke order, or takes practice over it.
  const [square, setSquare] = useState<'watch' | PadMode>('watch');
  const model = valueOf(
    useContent(async (store) => {
      const data = await store.strokes(char);
      return data ? charModel(char, data) : null;
    }, `strokes:${char}`),
  );

  return (
    <main className="page split">
      <PageHeader title={<span lang={lang}>{char}</span>} tabTitle={`${char} · ${t.char.title}`}>
        <Link className="btn" to={`/write/${encodeURIComponent(char)}`}>
          {w.writeIt}
        </Link>
        <Link className="btn ghost" to="/dictionary">
          {t.dictionary.title}
        </Link>
      </PageHeader>

      <div className="split-main">
        <div className="char-hero panel">
          <div className="char-square stack tight">
            {model && (
              <Pills
                label={t.char.practise}
                options={[
                  { value: 'watch' as const, label: t.char.watch },
                  ...PAD_MODES.map((value) => ({ value, label: w.modes[value] })),
                ]}
                value={square}
                onChange={setSquare}
              />
            )}
            {square === 'watch' || !model ? (
              <StrokePlayer
                key={char}
                char={char}
                size={220}
                lang={lang}
                onPractice={() => {
                  setSquare('free');
                }}
                playLabel={t.play}
                noStrokesNote={<NoStrokesNote />}
              />
            ) : (
              <WritingPad key={`${char}|${square}`} model={model} mode={square} />
            )}
          </div>
          <div className="stack tight">
            {charsLoaded.status === 'loading' && <p className="muted">{t.loading}</p>}
            {charsLoaded.status !== 'loading' && !info && (
              <p className="muted">{t.char.unknown(char)}</p>
            )}
            <VoicePair text={char} reading={groups[0]?.pinyin} />
            {settings.track !== 'mandarin' && <VoicePair text={char} language="cantonese" />}
            {groups.length > 0 && <CharReadings char={char} groups={groups} lang={lang} />}
            {info && (
              <>
                {groups.length === 0 && (
                  <>
                    <div className="row tight wrap">
                      {info.pinyin.map((reading) => (
                        <span key={reading} className="chip reading mandarin">
                          {reading}
                        </span>
                      ))}
                      {info.jyutping.map((reading) => (
                        <span key={reading} className="chip reading cantonese" lang="yue-Latn">
                          {reading}
                        </span>
                      ))}
                    </div>
                    <p className="lead">{info.definition}</p>
                  </>
                )}
                <div className="row tight wrap">
                  {info.hsk > 0 && <span className="chip accent">{t.hsk(info.hsk)}</span>}
                  {info.hskWriting > 0 && (
                    <span className="chip">{t.char.writeAt(info.hskWriting)}</span>
                  )}
                  {info.radical !== '' && (
                    <span className="chip">
                      {t.char.radical}{' '}
                      <span className="hz" lang={lang}>
                        {info.radical}
                      </span>
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {info && info.etymology.type !== '' && (
          <Section title={t.char.origin}>
            <p>
              <strong>{origins[info.etymology.type]}</strong>
              {info.etymology.hint !== '' ? ` — ${info.etymology.hint}` : ''}
            </p>
            {(info.etymology.semantic !== '' || info.etymology.phonetic !== '') && (
              <div className="row wrap">
                {info.etymology.semantic !== '' && (
                  <Link
                    className="word-chip"
                    to={`/char/${encodeURIComponent(info.etymology.semantic)}`}
                  >
                    <span className="mono-label">{t.char.meaningPart}</span>{' '}
                    <span className="hz" lang={lang}>
                      {info.etymology.semantic}
                    </span>
                  </Link>
                )}
                {info.etymology.phonetic !== '' && (
                  <Link
                    className="word-chip"
                    to={`/char/${encodeURIComponent(info.etymology.phonetic)}`}
                  >
                    <span className="mono-label">{t.char.soundPart}</span>{' '}
                    <span className="hz" lang={lang}>
                      {info.etymology.phonetic}
                    </span>
                  </Link>
                )}
              </div>
            )}
          </Section>
        )}

        {info && table && (
          <Section title={t.char.builtFrom}>
            {tree && 'op' in tree ? (
              <ul className="part-tree root">
                <PartTree node={tree} table={table} lang={lang} depth={1} seen={new Set([char])} />
              </ul>
            ) : (
              <p className="muted">{t.char.noParts}</p>
            )}
          </Section>
        )}
      </div>

      <div className="split-side">
        <LookAlikes key={char} char={char} lang={lang} />

        {common.length > 0 && (
          <Section title={t.char.commonWords}>
            <div className="row tight wrap">
              {common.map((entry) => (
                <button
                  key={entry.simplified}
                  type="button"
                  className="word-chip"
                  onClick={() => {
                    words.open({ word: entry.simplified, source: 'dictionary' });
                  }}
                >
                  <span className="hz" lang={lang}>
                    {writtenForm(entry, settings.script)}
                  </span>{' '}
                  <span className="small muted">{displayPinyin(entry.pinyin)}</span>
                </button>
              ))}
            </div>
          </Section>
        )}

        {containing.length > 0 && (
          <Section title={t.char.containing}>
            <div className="char-grid">
              {containing.map((other) => (
                <Link
                  key={other}
                  className="char-cell hz"
                  lang={lang}
                  to={`/char/${encodeURIComponent(other)}`}
                >
                  {other}
                </Link>
              ))}
            </div>
          </Section>
        )}
      </div>
    </main>
  );
}
