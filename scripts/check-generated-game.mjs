// Verify the generated number drill using the actual sealed markup captured
// from the assistant. Never run the model's HTML in the app's own origin.
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Expected an interactive workflow capture and result path');

const rows = JSON.parse(await readFile(input, 'utf8'));
const game = rows.find((row) => row.id === 'number-game');
const quiz = rows.find((row) => row.id === 'planet-quiz');
if (!game || !quiz) throw new Error('Missing interactive workflow results');

const result = {
  quiz: {
    passed: quiz.quizCorrect === true && quiz.effectsCorrect === true && quiz.toolContract === true,
    words: quiz.quizWords,
  },
  game: {
    toolContract: game.toolContract === true,
    effectsCorrect: game.effectsCorrect === true,
    shownNumber: false,
    wrongAnswerFeedback: false,
    rightAnswerFeedback: false,
    outsideRequests: [],
    passed: false,
  },
};

if (typeof game.sealedHtml === 'string' && game.toolContract && game.effectsCorrect) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox'],
  });
  try {
    const context = await browser.newContext({ offline: true });
    context.on('request', (request) => {
      if (/^https?:/i.test(request.url())) result.game.outsideRequests.push(request.url());
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.setContent(
      '<iframe id="drill" sandbox="allow-scripts" title="Number drill"></iframe>',
    );
    await page.locator('#drill').evaluate((frame, html) => {
      frame.srcdoc = html;
    }, game.sealedHtml);
    const frame = page.frameLocator('#drill');
    await frame.getByRole('button', { name: /^three$/i }).waitFor();
    result.game.shownNumber = (await frame.locator('body').innerText()).includes('二');
    const wrong = frame.getByText(/^Try again[.!]?$/i);
    const right = frame.getByText(/^Correct[.!]?$/i);
    if ((await wrong.isVisible()) || (await right.isVisible())) {
      throw new Error('Feedback appeared before the learner selected an answer');
    }
    await frame.getByRole('button', { name: /^three$/i }).click();
    await wrong.waitFor();
    result.game.wrongAnswerFeedback = true;
    await frame.getByRole('button', { name: /^two$/i }).click();
    await right.waitFor();
    result.game.rightAnswerFeedback = true;
    result.game.passed = result.game.shownNumber && result.game.outsideRequests.length === 0;
  } catch (error) {
    result.game.problem = String(error);
  } finally {
    await browser.close();
  }
}

await writeFile(output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
