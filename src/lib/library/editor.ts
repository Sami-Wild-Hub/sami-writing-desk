// The opened block of a read book: finishing date, cover link, half-star rating, review and sub-scores, above the original recommendation.
import { esc } from '../archive/ui.ts';
import { hasPanel, langOf, paragraphs, renderPanelInner, starFill, starWidth } from './render.ts';
import type { ReadFields, SaveState } from './readStore.ts';
import { createScoreChart } from './scoreChart.ts';
import type { Scores, ScoreSheet } from './scores.ts';
import { safeHttps, shortTitle, type LibraryBook, type ReadRecord } from './schema.ts';

const TYPING_PAUSE = 800;
const SCORES = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const STATE_TEXT: Record<SaveState, string> = { saving: '正在保存…', saved: '已保存', failed: '没存上' };

export interface EditorOptions {
  record: ReadRecord;
  /** The book's card, shown below the review. */
  book?: LibraryBook;
  sheet: ScoreSheet;
  saveScores(mine: Scores): void;
  save(fields: ReadFields, delay?: number): void;
  /** Sends what is still waiting for a typing pause. */
  flush(): void;
}

export interface Editor { element: HTMLElement; showState(state: SaveState): void }

const recommendation = (book: LibraryBook, rec: string | undefined) =>
  `<div class="old"><h4>${rec ? '当初的推荐' : '适配度'}${book.recommend ? `<small>${rec ? '推荐度 ' : ''}${book.recommend} 星</small>` : ''}</h4>` +
  `<div class="why">${paragraphs(book.reason ?? [])}</div></div>`;

// A score of 1 takes the whole first star, since nothing below 1 can be given.
const scoreInput = (score: number, current: number | undefined) =>
  `<input type="radio" name="mine" value="${score}" aria-label="${score} 星"${score === current ? ' checked' : ''} ` +
  `style="left:${score === 1 ? 0 : score * 20 - 10}%${score === 1 ? ';width:20%' : ''}">`;

function markup(record: ReadRecord, book: LibraryBook | undefined): string {
  return `<div class="who"><h3${langOf(record.title)}>${esc(record.title)}</h3><p>${esc(record.author)}</p>` +
    `${record.series ? `<p class="ser"${langOf(record.series)}>${esc(record.series)}</p>` : ''}` +
    `<label>读完日期<input type="date" value="${esc(record.date)}"></label>` +
    `<label>封面链接<input type="url" value="${esc(record.cover)}" placeholder="https://"></label></div>` +
    `<div class="my"><fieldset class="give"><legend class="lab">我的评分</legend><div>` +
    `<div class="big">${starFill(record.rating)}${SCORES.map((score) => scoreInput(score, record.rating)).join('')}</div>` +
    `<output></output><button type="button" class="txt clr">清除</button></div></fieldset>` +
    `<label class="lab" for="rv">我的评价</label><textarea id="rv" maxlength="50000" placeholder="想写就写几句">${esc(record.review)}</textarea></div>` +
    `<div class="end"><button type="button" class="fin">收起</button><span class="save" role="status"></span>` +
    `<button type="button" class="txt back">${record.rec ? '还没读完，放回推书' : '没读过，从已读删掉'}</button></div>` +
    `${book ? `<div class="all">${recommendation(book, record.rec)}${hasPanel(book) ? renderPanelInner(book, null) : ''}<button type="button" class="shut">收起</button></div>` : ''}`;
}

export function createEditor({ record, book, sheet, save, saveScores, flush }: EditorOptions): Editor {
  const element = document.createElement('section');
  element.className = 'panel ed';
  element.setAttribute('aria-label', record.title);
  element.innerHTML = markup(record, book);
  element.querySelector('.my')!.after(createScoreChart(shortTitle(record.title), sheet, saveScores));
  const part = <T extends HTMLElement>(selector: string) => element.querySelector<T>(selector)!;
  const big = part('.big');
  const output = part('output');
  const clear = part<HTMLButtonElement>('.clr');
  let rating = record.rating;

  const showScore = (score: number | undefined) => {
    part('.big > i').style.width = `${starWidth(score)}%`;
    output.textContent = score ? String(score) : '没打分';
    output.className = score ? '' : 'no';
    clear.hidden = !rating;
  };
  const rate = (score: number | undefined) => {
    rating = score;
    showScore(score);
    save({ rating: score ?? null });
  };
  showScore(rating);

  big.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse' && event.target instanceof HTMLInputElement) showScore(Number(event.target.value));
  });
  big.addEventListener('pointerleave', () => showScore(rating));
  clear.addEventListener('click', () => {
    big.querySelectorAll('input').forEach((input) => { input.checked = false; });
    rate(undefined);
  });
  element.addEventListener('input', (event) => {
    event.stopPropagation();
    const field = event.target as HTMLInputElement | HTMLTextAreaElement;
    if (field.type === 'radio') rate(Number(field.value));
    else if (field.type === 'url') {
      const cover = safeHttps(field.value);
      if (cover || !field.value.trim()) save({ cover }, TYPING_PAUSE);
      else part('.save').textContent = '封面链接要以 https:// 开头';
    } else if (field.type !== 'date') save({ review: field.value.trim() ? field.value : null }, TYPING_PAUSE);
    // A half-typed date reads as empty or as year 0002; neither is what she means.
    else if (!field.validity.badInput && /^((19|20)\d\d-.*)?$/.test(field.value)) save({ date: field.value || null });
  });
  element.querySelectorAll('textarea, input[type=url]').forEach((field) => field.addEventListener('blur', flush));

  return {
    element,
    showState(state) {
      const status = part('.save');
      status.textContent = STATE_TEXT[state];
      status.dataset.state = state;
    },
  };
}
