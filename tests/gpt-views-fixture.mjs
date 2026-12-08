// A small synthetic v7 book (two storylines, two Beats, a foreshadow table) for GPT view tests.
const unit = (unit_id, storyline_group_id, category, content, extra = {}) => ({ unit_id, storyline_group_id, category, content, ...extra });

export function gptBook() {
  return {
    plot: {
      schema_version: '7.0',
      beats: [{ beat_id: 'A1-B1', act: 1, beat: 1, title: '归家' }, { beat_id: 'A2-B1', act: 2, beat: 1 }],
      participants: [{ name: '甲', type: 'person' }, { name: '乙', type: 'person' }],
      participant_order: ['乙', '甲'],
      storyline_groups: [
        { id: 'G01', title: '重逢', participants: ['甲', '乙'], lead_participant: '甲', time_order: { past: ['E002'], current: ['E001', 'E003'], combined: [] } },
        { id: 'G02', title: '旧债', participants: ['乙'], lead_participant: '乙', time_order: { past: [], current: ['E004'], combined: [] } },
      ],
      plot_units: [
        unit('E001', 'G01', 'current', '甲回家。', { status: 'WRITTEN', details: ['看见乙（C1）'], source_refs: 'C1', source_unit_ids: ['U001'] }),
        unit('E002', 'G01', 'past', '两人旧识。', { status: 'WRITTEN' }),
        unit('E003', 'G01', 'current', '甲离开。', { status: 'PLANNED' }),
        unit('E004', 'G02', 'current', '乙还债。'),
        unit('U001', 'G01', 'current', '原纲：归家。'),
      ],
    },
    plan: {
      schema_version: '7.0',
      placements: [{ unit_id: 'E002', beat_id: 'A1-B1', order: 20 }, { unit_id: 'E001', beat_id: 'A1-B1', order: 10 }, { unit_id: 'E004', beat_id: 'A2-B1', order: 10 }],
      beat_notes: { 'A1-B1': 'Part 1 备注' },
    },
    foreshadow: {
      schema_version: 1,
      sheets: [{ name: '伏笔追踪', header_row: 1, data_rows: 3 }],
      columns: ['伏笔ID', '埋设章节', '伏笔／线索内容', '重要程度', '是否已收', '回收方式／揭示内容', '备注'].map((header, i) => ({ header, source_column: String.fromCharCode(65 + i) })),
      rows: [
        { sheet: '伏笔追踪', source_row: 2, author: { 伏笔ID: '11', 埋设章节: 'C3', '伏笔／线索内容': '后埋的', 重要程度: '', 是否已收: '', '回收方式／揭示内容': '', 备注: '' }, derived: { recovery_chapters: [] } },
        { sheet: '伏笔追踪', source_row: 3, author: { 伏笔ID: '9', 埋设章节: 'C1P2', '伏笔／线索内容': '怀表\n第二行', 重要程度: '高', 是否已收: '已收', '回收方式／揭示内容': '藏起的信', 备注: '' }, derived: { recovery_chapters: [] } },
      ],
    },
  };
}

export const json = value => JSON.stringify(value, null, 2) + '\n';
export const bookTexts = (book = gptBook()) => ({ plot: json(book.plot), plan: json(book.plan), foreshadow: json(book.foreshadow) });
