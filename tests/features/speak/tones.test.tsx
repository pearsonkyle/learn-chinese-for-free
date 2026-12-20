import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { JSX } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useSettings } from '../../../src/app/settings';
import { db, type MetaRow } from '../../../src/data/db';
import { saveToneAttempt, TONE_PREFIX, toneConfusion } from '../../../src/data/tones';
import { TONE_SHAPES } from '../../../src/engines/pitch/tones';
import { XP } from '../../../src/engines/progress/streak';
import { SpeakDepsContext, type SpeakDeps } from '../../../src/features/speak/speakDeps';
import { ToneConfusion } from '../../../src/features/speak/ToneConfusion';
import TonesPage from '../../../src/features/speak/TonesPage';
import { renderApp } from '../../app/renderApp';
import { join, MALE, silence, syllable, toneSyllable } from '../../engines/synthVoice';
import { learningFixtures } from '../words/learningSetup';
import { fakeMic, speakDeps } from './fakeSpeech';

const fixtures = learningFixtures();

function TonesWith({ deps }: { deps: SpeakDeps }): JSX.Element {
  return (
    <MemoryRouter>
      <SpeakDepsContext value={deps}>
        <TonesPage />
      </SpeakDepsContext>
    </MemoryRouter>
  );
}

/** Starts recording and waits until the microphone is on. */
async function record(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Say it' }));
  await screen.findByText('Listening… say it now.');
}

const said = (shape: readonly number[]): Float32Array =>
  join(silence(0.2), toneSyllable(shape, MALE), silence(1));

describe('saving tone practice', () => {
  it('adds attempts up into a grid of the tone asked for × how it sounded', async () => {
    const database = fixtures.database;
    const base = { xp: 0, seconds: 5, goal: 0 };
    await saveToneAttempt(database, {
      ...base,
      lang: 'zh-Hans',
      pairs: [
        [1, 1],
        [3, 2],
      ],
      now: 1000,
    });
    await saveToneAttempt(database, {
      ...base,
      lang: 'zh-Hans',
      pairs: [
        [3, 2],
        [4, 4],
      ],
      now: 1000,
    });
    await saveToneAttempt(database, { ...base, lang: 'zh-HK', pairs: [[6, 3]], now: 2000 });
    const rows = await database.meta.where('key').startsWith(TONE_PREFIX).toArray();
    // Two attempts at the same moment still keep separate rows.
    expect(rows).toHaveLength(3);

    const mandarin = toneConfusion(rows, 'zh-Hans');
    expect(mandarin.tones).toEqual([1, 2, 3, 4]);
    expect(mandarin.counts[2]).toEqual([0, 2, 0, 0]);
    expect(mandarin).toMatchObject({ right: 2, total: 4 });

    const cantonese = toneConfusion(rows, 'zh-HK');
    expect(cantonese.tones).toEqual([1, 2, 3, 4, 5, 6]);
    expect(cantonese.counts[5]?.[2]).toBe(1);
    expect(cantonese).toMatchObject({ right: 0, total: 1 });
  });

  it('skips rows it cannot read', () => {
    const rows: MetaRow[] = [
      { key: 'tones:zh-Hans:1:a', value: { pairs: [[1, 9], 'x', [2, 2]] }, updatedAt: 1 },
      { key: 'tones:zh-Hans:2:b', value: null, updatedAt: 1 },
      { key: 'tones:zh-Hans:3:c', value: { pairs: 'no' }, updatedAt: 1 },
      { key: 'settings', value: { pairs: [[1, 1]] }, updatedAt: 1 },
    ];
    expect(toneConfusion(rows, 'zh-Hans')).toMatchObject({ right: 1, total: 1 });
  });

  it('counts the time and XP towards the day', async () => {
    await saveToneAttempt(fixtures.database, {
      lang: 'zh-Hans',
      pairs: [],
      xp: XP.toneDrill,
      seconds: 30,
      goal: 20,
      now: Date.UTC(2026, 5, 1, 12),
      timeZone: 'UTC',
    });
    const days = await fixtures.database.stats.toArray();
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ xp: XP.toneDrill, seconds: 30 });
    expect(await fixtures.database.meta.count()).toBe(0);
  });
});

describe('the tone trainer', () => {
  it('lets a learner switch from u to ü with a mouth-position hint', () => {
    render(<TonesWith deps={speakDeps({ mic: fakeMic() })} />);
    fireEvent.click(screen.getByText('Pinyin sounds'));
    fireEvent.click(screen.getByRole('button', { name: 'lǜ' }));
    expect(screen.getByText('绿')).toBeInTheDocument();
    expect(screen.getByText(/rounded lips/)).toBeInTheDocument();
    expect(screen.getByText(/chart checks pitch only/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'cā' }));
    expect(screen.getByText('擦')).toBeInTheDocument();
    expect(screen.getByText(/a puff of air in both sounds/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'zhēng' }));
    expect(screen.getByText('蒸')).toBeInTheDocument();
    expect(screen.getByText(/raise the back of your tongue/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'tī' }));
    expect(screen.getByText('梯')).toBeInTheDocument();
    expect(screen.getByText(/stronger puff of air for t/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'nǎo' }));
    expect(screen.getByText('脑')).toBeInTheDocument();
    expect(screen.getByText(/air through your nose/)).toBeInTheDocument();
  });
  it('draws the pitch and says when every tone is right', async () => {
    useSettings.getState().update({ voiceRange: MALE });
    const mic = fakeMic();
    render(<TonesWith deps={speakDeps({ mic })} />);
    expect(screen.getByRole('heading', { name: 'Tones' })).toBeInTheDocument();
    expect(screen.getByText('1 of 12')).toBeInTheDocument();
    expect(screen.getByText('妈')).toBeInTheDocument();

    await record();
    mic.say(said(TONE_SHAPES.mandarin[1] ?? []));

    expect(await screen.findByText('All tones right.')).toBeInTheDocument();
    expect(mic.stop).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Spectrogram' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play my voice' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /pitch chart for 1 syllable/i })).toBeInTheDocument();
    expect(document.querySelector('.pitch-voice')).not.toBeNull();
    await waitFor(async () => {
      const rows = await db().meta.where('key').startsWith(TONE_PREFIX).toArray();
      expect(toneConfusion(rows, 'zh-Hans')).toMatchObject({ right: 1, total: 1 });
    });
    expect(await screen.findByText(`+${String(XP.toneDrill)} XP`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('2 of 12')).toBeInTheDocument();
    expect(screen.getByText('麻')).toBeInTheDocument();
  });

  it('names the tone it heard instead', async () => {
    useSettings.getState().update({ voiceRange: MALE });
    const mic = fakeMic();
    render(<TonesWith deps={speakDeps({ mic })} />);
    await record();
    mic.say(said(TONE_SHAPES.mandarin[4] ?? []));
    expect(await screen.findByText('0 of 1 tones right.')).toBeInTheDocument();
    expect(screen.getByText(/Asked for tone 1, sounded like tone 4/)).toBeInTheDocument();
    expect(screen.queryByText(/XP/)).toBeNull();
    await waitFor(async () => {
      const rows = await db().meta.where('key').startsWith(TONE_PREFIX).toArray();
      expect(toneConfusion(rows, 'zh-Hans').counts[0]).toEqual([0, 0, 0, 1]);
    });
  });

  it('works without a measured range, and says the range was guessed', async () => {
    const mic = fakeMic();
    render(<TonesWith deps={speakDeps({ mic })} />);
    expect(screen.getByText(/Not measured yet/)).toBeInTheDocument();
    await record();
    mic.say(said(TONE_SHAPES.mandarin[1] ?? []));
    expect(await screen.findByText('All tones right.')).toBeInTheDocument();
    expect(screen.getByText(/range is guessed/)).toBeInTheDocument();
  });

  it('says so when it hears no voice', async () => {
    const mic = fakeMic();
    render(<TonesWith deps={speakDeps({ mic })} />);
    await record();
    // Silence until the time limit.
    mic.say(silence(4));
    expect(await screen.findByText(/No voice heard/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(await db().meta.count()).toBe(0);
  });

  it('explains a blocked microphone', async () => {
    const mic = fakeMic(new DOMException('no', 'NotAllowedError'));
    render(<TonesWith deps={speakDeps({ mic })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Say it' }));
    expect(await screen.findByText(/microphone is blocked/)).toBeInTheDocument();
  });

  it('stops by the Stop button', async () => {
    useSettings.getState().update({ voiceRange: MALE });
    const mic = fakeMic();
    render(<TonesWith deps={speakDeps({ mic })} />);
    await record();
    mic.say(join(silence(0.2), toneSyllable(TONE_SHAPES.mandarin[1] ?? [], MALE)));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(await screen.findByText('All tones right.')).toBeInTheDocument();
  });

  it('measures the voice range and keeps it in settings', async () => {
    const mic = fakeMic();
    render(<TonesWith deps={speakDeps({ mic })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Measure my range' }));
    await screen.findByText(/say mā má mǎ mà/);
    // A slow glide from high to low and back.
    mic.say(
      join(
        syllable((t) => 200 * (100 / 200) ** t, 1.5, 3),
        syllable((t) => 100 * 2 ** t, 1.5, 4),
        silence(1.5),
      ),
    );
    await waitFor(() => {
      expect(useSettings.getState().voiceRange).not.toBeNull();
    });
    const range = useSettings.getState().voiceRange;
    expect(range?.low).toBeGreaterThan(95);
    expect(range?.low).toBeLessThan(115);
    expect(range?.high).toBeGreaterThan(180);
    expect(range?.high).toBeLessThan(205);
    expect(screen.getByRole('button', { name: 'Measure again' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Forget it' }));
    expect(useSettings.getState().voiceRange).toBeNull();
  });

  it('offers Cantonese tones on the Cantonese track', () => {
    useSettings.getState().update({ track: 'cantonese' });
    render(<TonesWith deps={speakDeps()} />);
    expect(screen.getByText('詩')).toBeInTheDocument();
    expect(screen.getByText(/measure your range first for the six tones/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cantonese' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('lets learners of both switch language', () => {
    useSettings.getState().update({ track: 'both' });
    render(<TonesWith deps={speakDeps()} />);
    expect(screen.getByText('妈')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cantonese' }));
    expect(screen.getByText('詩')).toBeInTheDocument();
  });

  it('shows the tone change in tone-sandhi words', () => {
    render(<TonesWith deps={speakDeps()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tone changes' }));
    expect(screen.getByText('你好')).toBeInTheDocument();
    expect(screen.getByText('→ ní hǎo')).toBeInTheDocument();
  });

  it('is on the /tones page', async () => {
    renderApp('/tones');
    expect(await screen.findByRole('heading', { name: 'Tones' })).toBeInTheDocument();
  });
});

describe('the tone confusion grid', () => {
  it('asks for practice when there is none', async () => {
    render(
      <MemoryRouter>
        <ToneConfusion showMandarin showCantonese={false} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('link', { name: /Practise on the Tones page/ })).toHaveAttribute(
      'href',
      '/tones',
    );
  });

  it('shades each tone by how it sounded', async () => {
    await saveToneAttempt(fixtures.database, {
      lang: 'zh-Hans',
      pairs: [
        [3, 2],
        [3, 2],
        [3, 3],
        [1, 1],
      ],
      xp: 0,
      seconds: 0,
      goal: 0,
      now: 1,
    });
    render(
      <MemoryRouter>
        <ToneConfusion showMandarin showCantonese />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('table', { name: 'Mandarin' })).toBeInTheDocument();
    // Cantonese has no practice yet, so it has no grid.
    expect(screen.queryByRole('table', { name: 'Cantonese' })).toBeNull();
    expect(screen.getByText('2 of 4 syllables had the right tone.')).toBeInTheDocument();
    const mixed = screen.getByText('2 times tone 3 sounded like tone 2').closest('td');
    expect(mixed).toHaveClass('l3');
    expect(mixed).not.toHaveClass('right');
    expect(screen.getByText('1 times tone 3 sounded like tone 3').closest('td')).toHaveClass(
      'right',
      'l2',
    );
  });
});
