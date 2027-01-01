// The sub-score chart of a read book. 改分 turns its bars into sliders, so a stray tap cannot change a score.
import { esc } from '../archive/ui.ts';
import { langOf } from './render.ts';
import { DIMENSIONS, FULL_SCORE, type Scores, type ScoreSheet } from './scores.ts';

const STEP = 0.5;
const percent = (score: number) => (score / FULL_SCORE) * 100;

function rowHtml(name: string, sheet: ScoreSheet): string {
  const ref = sheet.compare?.scores[name];
  return `<div class="row" data-name="${esc(name)}"><dt${langOf(name)}>${esc(name)}</dt>` +
    `<dd class="track"><i></i>${ref === undefined ? '' : `<u style="left:${percent(ref)}%"></u>`}` +
    `<input type="range" min="1" max="${FULL_SCORE}" step="${STEP}" aria-label="${esc(name)}" hidden></dd>` +
    `<dd class="val"><s></s><b></b></dd>${sheet.compare ? `<dd class="ref">${ref ?? ''}</dd>` : ''}` +
    '<dd class="undo"><button type="button" class="txt" hidden>还原</button></dd></div>';
}

/** `save` gets all of her scores that differ from the given ones. */
export function createScoreChart(title: string, sheet: ScoreSheet, save: (mine: Scores) => void): HTMLElement {
  const { base, compare } = sheet;
  const mine = { ...sheet.mine };
  const element = document.createElement('section');
  element.className = `rate scores${compare ? ' compared' : ''}`;
  const names = [...DIMENSIONS, ...Object.keys({ ...base, ...mine }).filter((name) => !DIMENSIONS.includes(name))];
  const key = compare
    ? `<div class="key"><span><i></i>${esc(title)}</span><span><u></u>${esc(compare.title)}（读过）</span></div>`
    : '';
  element.innerHTML = `<div class="top"><h4>分项评分<small></small></h4><button type="button" class="change" aria-pressed="false">改分</button></div>` +
    `${key}<p class="none">这本还没有分项评分，点「改分」自己打。</p><dl>${names.map((name) => rowHtml(name, sheet)).join('')}</dl>`;
  const change = element.querySelector<HTMLButtonElement>('.change')!;
  const rows = [...element.querySelectorAll<HTMLElement>('.row')];
  const sliderOf = (row: HTMLElement) => row.querySelector('input')!;

  const draw = (row: HTMLElement, score: number | undefined) => {
    const given = base[row.dataset.name!];
    const changed = score !== given;
    row.querySelector<HTMLElement>('.track i')!.style.width = `${percent(score ?? 0)}%`;
    row.querySelector('b')!.textContent = score === undefined ? '–' : String(score);
    const old = row.querySelector('s')!;
    old.textContent = changed && given !== undefined ? String(given) : '';
    old.title = `${sheet.by} 给的分`;
    const undo = row.querySelector<HTMLButtonElement>('.undo button')!;
    undo.hidden = !changed;
    undo.textContent = given === undefined ? '清除' : '还原';
    undo.setAttribute('aria-label', given === undefined ? `清除 ${row.dataset.name}` : `${row.dataset.name} 还原成 ${given}`);
    sliderOf(row).setAttribute('aria-valuetext', score === undefined ? '没打分' : `${score} 分`);
  };

  const refresh = () => {
    const editing = change.getAttribute('aria-pressed') === 'true';
    const scored = rows.filter((row) => (mine[row.dataset.name!] ?? base[row.dataset.name!]) !== undefined);
    element.classList.toggle('editing', editing);
    change.textContent = editing ? '改好了' : '改分';
    for (const row of rows) {
      const score = mine[row.dataset.name!] ?? base[row.dataset.name!];
      row.hidden = !editing && !scored.includes(row);
      sliderOf(row).hidden = !editing;
      sliderOf(row).value = String(score ?? 1);
      draw(row, score);
    }
    element.querySelector<HTMLElement>('.none')!.hidden = editing || scored.length > 0;
    const source = Object.keys(base).length ? `，${sheet.by} 估计` : '';
    element.querySelector('small')!.textContent = `满分 ${FULL_SCORE}${source}${source && Object.keys(mine).length ? '，你改过' : ''}`;
  };

  const set = (row: HTMLElement, score: number | undefined) => {
    const name = row.dataset.name!;
    if (score === undefined || score === base[name]) delete mine[name];
    else mine[name] = score;
    refresh();
    save({ ...mine });
  };

  // The block around the chart and the page around that both listen for typing.
  element.addEventListener('input', (event) => {
    event.stopPropagation();
    const slider = event.target as HTMLInputElement;
    draw(slider.closest<HTMLElement>('.row')!, Number(slider.value));
  });
  element.addEventListener('change', (event) => {
    const slider = event.target as HTMLInputElement;
    set(slider.closest<HTMLElement>('.row')!, Number(slider.value));
  });
  element.addEventListener('click', (event) => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    if (button === change) {
      change.setAttribute('aria-pressed', String(change.getAttribute('aria-pressed') !== 'true'));
      refresh();
      return;
    }
    const row = button.closest<HTMLElement>('.row')!;
    set(row, undefined);
    sliderOf(row).focus();
  });
  refresh();
  return element;
}
