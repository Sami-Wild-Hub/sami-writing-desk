// GPT views ride on sync commits through real local Git; RTDB is a CAS double.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitRepo, runGit } from '../sync/outline/git.mjs';
import { reconcileBook, refreshViews } from '../sync/outline/reconcile.mjs';
import { gptViews } from '../sync/outline/gpt-views.mjs';
import { pack } from '../src/lib/views/outline/codec.js';
import { gptBook, bookTexts, json } from './gpt-views-fixture.mjs';

async function repository(run) {
  const root = await mkdtemp(join(tmpdir(), 'swd-gpt-views-'));
  try {
    const dir = join(root, 'outline', 'book'); await mkdir(dir, { recursive: true });
    const texts = bookTexts();
    await writeFile(join(dir, 'plot-data.json'), texts.plot); await writeFile(join(dir, 'placements.json'), texts.plan);
    await writeFile(join(dir, 'foreshadow.json'), texts.foreshadow);
    await runGit(root, ['init', '-q', '-b', 'main']);
    await runGit(root, ['config', 'user.name', 'Test']); await runGit(root, ['config', 'user.email', 'test@example.invalid']);
    await runGit(root, ['add', 'outline']); await runGit(root, ['commit', '-qm', 'initial']);
    const bare = join(root, 'data.git');
    await runGit(root, ['clone', '--quiet', '--bare', '.', bare]);
    await runGit(bare, ['config', 'user.name', 'Test']); await runGit(bare, ['config', 'user.email', 'test@example.invalid']);
    const git = new GitRepo(bare);
    git.tip = async () => (await runGit(bare, ['rev-parse', 'main'])).trim();
    git.push = async commit => { await runGit(bare, ['update-ref', 'refs/heads/main', commit]); };
    const db = { value: null, async read() { return structuredClone(this.value); }, async cas(_slug, _expected, values) { this.value = { ...this.value, ...values }; return true; } };
    await run({ git, db, show: path => runGit(bare, ['show', `main:${path}`]), changed: () => runGit(bare, ['diff', '--name-only', 'main~1', 'main']) });
  } finally { await rm(root, { recursive: true, force: true }); }
}
const bookTree = git => runGit(git.root, ['rev-parse', 'main:outline/book']);

test('first round adds views in a views-only commit, then makes no further commit', async () => {
  await repository(async ({ git, db, show, changed }) => {
    assert.equal((await reconcileBook({ git, rtdb: db, slug: 'book' })).status, 'initialized');
    const tree = await bookTree(git);
    assert.ok(await refreshViews({ git, slug: 'book' }));
    assert.deepEqual((await changed()).trim().split('\n').sort(), ['INDEX.md', 'foreshadow.md', 'lines/G01.md', 'lines/G02.md'].map(n => `outline-gpt/book/${n}`).sort());
    assert.equal(await bookTree(git), tree, 'the compared outline tree is untouched');
    assert.equal(await show('outline-gpt/book/INDEX.md'), gptViews('book', bookTexts())['INDEX.md']);
    const tip = await git.tip();
    assert.equal((await reconcileBook({ git, rtdb: db, slug: 'book' })).status, 'unchanged');
    assert.equal(await refreshViews({ git, slug: 'book' }), null);
    assert.equal(await git.tip(), tip);
  });
});

test('a web publish carries its views in the same Outline-Sync commit', async () => {
  await repository(async ({ git, db, show, changed }) => {
    await reconcileBook({ git, rtdb: db, slug: 'book' }); await refreshViews({ git, slug: 'book' });
    const edited = gptBook(); edited.plot.plot_units[0].content = 'web 改动';
    db.value.live = { ...db.value.live, rev: 'web000000001', at: 0, plot: await pack(json(edited.plot)) };
    assert.equal((await reconcileBook({ git, rtdb: db, slug: 'book', now: Date.now() })).status, 'published');
    assert.match(await runGit(git.root, ['log', '-1', '--format=%B', 'main']), /Outline-Sync: web000000001/);
    assert.deepEqual((await changed()).trim().split('\n').sort(), ['outline-gpt/book/lines/G01.md', 'outline/book/plot-data.json']);
    assert.match(await show('outline-gpt/book/lines/G01.md'), /web 改动/);
    assert.equal(await refreshViews({ git, slug: 'book' }), null);
  });
});

test('a direct JSON edit gets one views-only commit; stale view files are removed; invalid data gets none', async () => {
  await repository(async ({ git, db, show, changed }) => {
    await reconcileBook({ git, rtdb: db, slug: 'book' }); await refreshViews({ git, slug: 'book' });
    const edited = gptBook(); edited.plot.storyline_groups[0].title = '仓库直改';
    await git.push(await git.commitFiles(await git.tip(), 'book', { 'plot-data.json': json(edited.plot) }, 'Direct edit'));
    assert.equal((await reconcileBook({ git, rtdb: db, slug: 'book' })).status, 'repo-to-live');
    assert.ok(await refreshViews({ git, slug: 'book' }));
    assert.match(await runGit(git.root, ['log', '-1', '--format=%B', 'main']), /^Update GPT views book/);
    assert.deepEqual((await changed()).trim().split('\n').sort(), ['outline-gpt/book/INDEX.md', 'outline-gpt/book/lines/G01.md']);
    assert.match(await show('outline-gpt/book/lines/G01.md'), /^# G01 仓库直改/);
    assert.equal(await refreshViews({ git, slug: 'book' }), null);

    const current = gptViews('book', { ...bookTexts(), plot: json(edited.plot) });
    await git.push(await git.commitFiles(await git.tip(), 'book', {}, 'Stray view', { views: { ...current, 'lines/G99.md': 'old\n' } }));
    assert.ok(await refreshViews({ git, slug: 'book' }));
    assert.equal((await changed()).trim(), 'outline-gpt/book/lines/G99.md');

    await git.push(await git.commitFiles(await git.tip(), 'book', { 'plot-data.json': '{' }, 'Invalid'));
    const tip = await git.tip();
    assert.equal(await refreshViews({ git, slug: 'book' }), null);
    assert.equal(await git.tip(), tip);
  });
});
