import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useSettings } from '../../../src/app/settings';
import { renderApp } from '../../app/renderApp';
import { learningFixtures } from './learningSetup';

const fixtures = learningFixtures();

async function openDialog(name: string): Promise<HTMLElement> {
  return screen.findByRole('dialog', { name });
}

describe('dictionary', () => {
  it('finds a word by toneless pinyin, opens it and saves it for review', async () => {
    const user = userEvent.setup();
    renderApp('/dictionary?q=gongzuo');
    const result = await screen.findByRole('button', { name: /^工作/ });
    await user.click(result);

    const sheet = await openDialog('Word');
    expect(within(sheet).getByText('to work')).toBeInTheDocument();
    expect(within(sheet).getByText('HSK 1')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: /工\s*gōng/ })).toBeInTheDocument();

    await user.click(within(sheet).getByRole('button', { name: 'Save word' }));
    await waitFor(async () => {
      expect(await fixtures.database.words.get('工作')).toMatchObject({
        status: 'inbox',
        source: 'dictionary',
        romanisation: 'gōng zuò',
      });
    });
    expect(await within(sheet).findByRole('button', { name: 'Saved' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(result).toHaveFocus();
  });

  it('searches by meaning and by toned pinyin', async () => {
    const user = userEvent.setup();
    renderApp('/dictionary');
    const box = await screen.findByRole('searchbox', { name: 'Search the dictionary' });
    await user.type(box, 'coffee');
    expect(await screen.findByRole('button', { name: /^咖啡/ })).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, 'hang2');
    expect(await screen.findByRole('button', { name: /^行.*row/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^行.*walk/ })).toBeNull();
  });

  it('gives each word a page with longer words that contain it', async () => {
    renderApp(`/dictionary/${encodeURIComponent('工作')}`);
    expect(await screen.findByRole('heading', { level: 1, name: '工作' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /工作日/ })).toHaveAttribute(
      'href',
      `/dictionary/${encodeURIComponent('工作日')}`,
    );
  });

  it('enlarges a character from the sheet, with its parts', async () => {
    const user = userEvent.setup();
    renderApp('/dictionary?q=%E5%A5%BD');
    await user.click(await screen.findByRole('button', { name: /^好/ }));
    const sheet = await openDialog('Word');
    await user.click(within(sheet).getByRole('button', { name: /好/ }));
    const big = await openDialog('Character');
    expect(within(big).getByText('good, excellent')).toBeInTheDocument();
    expect(within(big).getByRole('button', { name: /女/ })).toBeInTheDocument();
    expect(within(big).getByRole('link', { name: 'Character page' })).toHaveAttribute(
      'href',
      `/char/${encodeURIComponent('好')}`,
    );
  });
});

describe('character page', () => {
  it('shows origin, parts and the characters built from it', async () => {
    renderApp(`/char/${encodeURIComponent('妈')}`);
    expect(await screen.findByText('A meaning part and a sound part')).toBeInTheDocument();
    const origin = screen.getByRole('region', { name: 'Origin' });
    expect(within(origin).getByRole('link', { name: /Meaning part\s*女/ })).toBeInTheDocument();
    expect(within(origin).getByRole('link', { name: /Sound part\s*马/ })).toBeInTheDocument();
    expect(
      screen.getByText(/Stroke order for this character is in the Stroke order download/),
    ).toBeInTheDocument();
  });

  it('gives each reading its own meanings, Mandarin and Cantonese bubbles and a word', async () => {
    renderApp(`/char/${encodeURIComponent('行')}`);
    const readings = await screen.findByRole('list', { name: 'Readings' });
    const [walk, row, ...rest] = within(readings).getAllByRole('listitem');
    expect(rest).toEqual([]);
    if (!walk || !row) {
      throw new Error('two readings expected');
    }
    expect(within(walk).getByText('to walk; to go; capable')).toBeInTheDocument();
    expect(within(walk).getByRole('button', { name: /^Mandarin · Play xíng$/ })).toHaveClass(
      'reading-chip',
      'mandarin',
    );
    expect(within(walk).getByRole('button', { name: /^Cantonese · Play haang4$/ })).toHaveClass(
      'reading-chip',
      'cantonese',
    );
    expect(within(row).getByText('row; line; commercial firm')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /^Mandarin · Play háng$/ })).toBeInTheDocument();
    expect(
      within(row).getByRole('button', { name: /^Cantonese · Play hong4, said in 银行$/ }),
    ).toBeInTheDocument();
    expect(within(row).getByText('Compare Mandarin voices · háng')).toBeInTheDocument();
    // The example word can still be opened for the reading in context.
    const user = userEvent.setup();
    await user.click(within(row).getByRole('button', { name: /^银行/ }));
    expect(within(await openDialog('Word')).getByText('bank')).toBeInTheDocument();
  });

  it('puts the Cantonese bubble first on the Cantonese track', async () => {
    useSettings.getState().update({ track: 'cantonese' });
    renderApp(`/char/${encodeURIComponent('行')}`);
    const readings = await screen.findByRole('list', { name: 'Readings' });
    const first = within(readings).getAllByRole('listitem')[0];
    if (!first) {
      throw new Error('a reading expected');
    }
    expect(
      within(first)
        .getAllByRole('button')
        .filter((button) => button.classList.contains('reading-chip'))
        .map((button) => button.classList.contains('cantonese')),
    ).toEqual([true, false]);
  });

  it('practises the strokes in the same square after watching them', async () => {
    const user = userEvent.setup();
    renderApp(`/char/${encodeURIComponent('好')}`);
    const square = await screen.findByRole('group', { name: 'Watch or practise' });
    expect(within(square).getByRole('button', { name: 'Watch' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    await user.click(within(square).getByRole('button', { name: 'Trace' }));
    expect(await screen.findByRole('button', { name: 'Clear' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    await user.click(within(square).getByRole('button', { name: 'Watch' }));
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('lists characters that contain a part', async () => {
    renderApp(`/char/${encodeURIComponent('女')}`);
    const containing = await screen.findByRole('region', { name: 'Characters that contain it' });
    const links = within(containing)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(links).toEqual(expect.arrayContaining(['好', '她', '妈']));
  });
});

describe('reader', () => {
  it('splits shared text into words, suggests unsaved ones and underlines saved ones', async () => {
    const user = userEvent.setup();
    renderApp(`/read?text=${encodeURIComponent('我们在银行工作。我们喝咖啡。')}`);
    const article = await screen.findByRole('article', { name: 'Chinese text' });
    const bank = await within(article).findByRole('button', { name: '银行 yín háng' });

    const suggestions = screen.getByRole('complementary', { name: 'Words to learn here' });
    expect(within(suggestions).getByText('×2')).toBeInTheDocument();

    await user.click(bank);
    const sheet = await openDialog('Word');
    // 行 is read háng ("row, firm") in 银行, not xíng ("to walk").
    expect(
      await within(sheet).findByRole('button', { name: /^行\s*háng\s*row/ }),
    ).toBeInTheDocument();
    const line = within(sheet).getByRole('region', { name: 'Words in this line' });
    expect(within(line).getByRole('button', { name: '银行' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(line).getByRole('button', { name: '工作' }));
    expect(within(sheet).getByText('to work')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Save word' }));
    await waitFor(async () => {
      expect(await fixtures.database.words.get('工作')).toMatchObject({
        sentence: '我们在银行工作。',
        source: 'reader',
      });
    });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(within(article).getByRole('button', { name: '工作 gōng zuò' })).toHaveClass(
        's-learning',
      );
    });
    expect(within(suggestions).queryByText('to work')).toBeNull();
  });

  it('enlarges a character on a long press or right click', async () => {
    renderApp(`/read?text=${encodeURIComponent('你好')}`);
    const word = await screen.findByRole('button', { name: '你好 nǐ hǎo' });
    const good = within(word).getByText('好');
    fireEvent.contextMenu(good);
    expect(await openDialog('Character')).toBeInTheDocument();
  });

  it('reads pasted text and keeps it for next time', async () => {
    const user = userEvent.setup();
    renderApp('/read');
    await user.type(await screen.findByRole('textbox', { name: 'Chinese text' }), '你好');
    await user.click(screen.getByRole('button', { name: 'Read' }));
    expect(await screen.findByRole('button', { name: '你好 nǐ hǎo' })).toBeInTheDocument();
    expect(localStorage.getItem('reader-text')).toBe('你好');
  });

  it('opens subtitle files as plain lines', async () => {
    const user = userEvent.setup();
    const { container } = renderApp('/read');
    await screen.findByRole('textbox', { name: 'Chinese text' });
    const input = container.querySelector<HTMLInputElement>('input[type=file]');
    if (!input) {
      throw new Error('no file input');
    }
    const srt = '1\n00:00:01,000 --> 00:00:02,000\n喝茶\n';
    await user.upload(input, new File([srt], 'clip.srt', { type: 'application/x-subrip' }));
    expect(await screen.findByRole('button', { name: '喝 hē' })).toBeInTheDocument();
    expect(screen.queryByText(/-->/)).toBeNull();
  });
});

describe('learn page', () => {
  it('links to the tools that are ready', async () => {
    useSettings.getState().update({ onboarded: true });
    renderApp('/learn');
    expect(await screen.findByRole('link', { name: /Dictionary/ })).toHaveAttribute(
      'href',
      '/dictionary',
    );
    expect(screen.getByRole('link', { name: /Reader/ })).toHaveAttribute('href', '/read');
  });
});
