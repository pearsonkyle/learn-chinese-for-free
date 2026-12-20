import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { practiceRecording } from '../../../src/features/words/practiceAudio';
import TranslatorLookup from '../../../src/features/words/TranslatorLookup';
import type { VoiceApi } from '../../../src/features/words/voiceContext';
import { learningFixtures } from './learningSetup';

learningFixtures();

function voice(): VoiceApi {
  return {
    canSpeak: () => true,
    hasRecording: () => false,
    speak: vi.fn(),
    stop: vi.fn(),
    speaking: false,
  };
}

describe('tap-to-learn in the translator', () => {
  it('opens the word under the tap and speaks with the translator voice', async () => {
    const user = userEvent.setup();
    const api = voice();
    render(
      <MemoryRouter>
        <TranslatorLookup request={{ text: '我们在银行工作', offset: 4 }} voice={api} />
      </MemoryRouter>,
    );
    const sheet = await screen.findByRole('dialog', { name: 'Word' });
    expect(await within(sheet).findByText('bank')).toBeInTheDocument();
    const recording = practiceRecording('银行', 'yin2 hang2', 6);
    expect(recording).toBeDefined();
    await user.click(within(sheet).getByRole('button', { name: 'Female 1' }));
    expect(api.speak).toHaveBeenCalledWith(
      '银行',
      'mandarin',
      1,
      undefined,
      undefined,
      'yin2 hang2',
      1,
      6,
      recording,
    );
  });

  it('starts at the first word when the tap position is unknown', async () => {
    render(
      <MemoryRouter>
        <TranslatorLookup request={{ text: '，我们在银行工作', offset: null }} voice={voice()} />
      </MemoryRouter>,
    );
    const sheet = await screen.findByRole('dialog', { name: 'Word' });
    expect(await within(sheet).findByText('we')).toBeInTheDocument();
  });
});
