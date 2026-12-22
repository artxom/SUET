import { describe, expect, it } from 'vitest';
import { cleanAndChunkDocument } from '../server/modules/ingestion/index.js';

describe('Document Ingestion: PDF Cleaning & Clause Chunking', () => {
  it('removes PDF page numbers, dividers, and merges broken OCR lines while keeping clauses intact', () => {
    const rawContent = [
      '====================',
      '第 1 页 共 2 页',
      '第一条 奖学金参评条件',
      '全日制本科生参评当学年奖学金须满足全部必修课首次考核无不及格',
      '记录且综合素质测评排名位列专业前百分之三十。',
      '- 2 -',
      '--------',
      '第二条 申报与公示流程',
      '学生须在每年九月十五日至九月二十五日期间登录校内系统提交材料，',
      '学院评审委员会审核后公示不少于五个工作日。',
    ].join('\n');

    const result = cleanAndChunkDocument({
      docId: 'doc-test-clean',
      title: '本科生奖学金评定实施细则',
      docCode: '院学字〔2026〕99号',
      department: '学院评审委员会',
      academicYear: '2026-2027',
      targetCohorts: ['2026级新生'],
      rawContent,
    });

    expect(result.cleanedText).not.toContain('第 1 页 共 2 页');
    expect(result.cleanedText).not.toContain('- 2 -');
    expect(result.cleanedText).not.toContain('====================');
    expect(result.cleanedText).not.toContain('--------');
    expect(result.cleanedText).toContain(
      '全日制本科生参评当学年奖学金须满足全部必修课首次考核无不及格记录且综合素质测评排名位列专业前百分之三十。'
    );

    expect(result.removedArtifacts.some((s) => s.includes('页码'))).toBe(true);
    expect(result.removedArtifacts.some((s) => s.includes('分隔线'))).toBe(true);
    expect(result.removedArtifacts.some((s) => s.includes('异常断行'))).toBe(true);

    expect(result.chunks).toHaveLength(2);
    expect(result.chunks[0].clauseNumber).toBe('第一条');
    expect(result.chunks[0].heading).toBe('奖学金参评条件');
    expect(result.chunks[0].docId).toBe('doc-test-clean');
    expect(result.chunks[0].targetCohorts).toEqual(['2026级新生']);
    expect(result.chunks[0].keywords).toContain('奖学金');
    expect(result.chunks[0].keywords).toContain('不及格');

    expect(result.chunks[1].clauseNumber).toBe('第二条');
    expect(result.chunks[1].heading).toBe('申报与公示流程');
  });

  it('preserves markdown table rows without merging them into narrative lines', () => {
    const rawContent = [
      '第一条 宿舍安全用电与违章电器清单',
      '宿舍内严禁使用大功率发热电器，具体限额见下表：',
      '| 类别 | 功率上限 | 处理方式 |',
      '| 违章发热电器 | 800W及以上 | 暂扣并通报批评 |',
    ].join('\n');

    const result = cleanAndChunkDocument({
      title: '宿舍管理细则',
      docCode: '校后字〔2026〕12号',
      department: '后勤保障处',
      academicYear: '2026-2027',
      targetCohorts: ['全年级'],
      rawContent,
    });

    expect(result.cleanedText).toContain('| 类别 | 功率上限 | 处理方式 |\n| 违章发热电器 | 800W及以上 | 暂扣并通报批评 |');
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0].keywords).toContain('违章电器');
  });

  it('chunks by Chinese numeral headings (一、二、) when formal 第X条 is absent', () => {
    const rawContent = [
      '一、军训免训申请条件',
      '新生因严重疾病或身体损伤确实无法参加军训的，须持二级甲等及以上医院诊断证明提出申请。',
      '',
      '二、体测免测办理流程',
      '每学年十月底前提交免测申请表及校医院复核意见，经体育部审批通过后备案。',
    ].join('\n');

    const result = cleanAndChunkDocument({
      title: '新生军训与体测管理办法',
      docCode: '校体字〔2026〕03号',
      department: '武装部 / 体育部',
      academicYear: '2026-2027',
      targetCohorts: ['2026级新生'],
      rawContent,
    });

    expect(result.chunks).toHaveLength(2);
    expect(result.chunks[0].clauseNumber).toBe('一');
    expect(result.chunks[0].heading).toBe('军训免训申请条件');
    expect(result.chunks[0].keywords).toContain('军训');
    expect(result.chunks[1].clauseNumber).toBe('二');
    expect(result.chunks[1].heading).toBe('体测免测办理流程');
    expect(result.chunks[1].keywords).toContain('体测');
  });

  it('falls back to double-newline paragraph chunking for long unstructured texts (> 420 chars)', () => {
    const para1 =
      '关于新生户口迁移与学籍档案转递说明：新生入学报到后三十日内可自愿办理户口迁入手续，须携带录取通知书原件、户口迁移证及居民身份证复印件前往校保卫处户籍科登记核验，逾期未提交材料者视为保留原籍户口。'.repeat(
        3
      );
    const para2 =
      '关于校园一卡通补办与图书馆门禁开通说明：学生遗失校园卡后应立即通过校内自助终端挂失并申请补办，补办新卡后图书馆借阅权限与宿舍门禁权限将在两个工作日内自动同步恢复正常使用。'.repeat(
        3
      );

    const result = cleanAndChunkDocument({
      title: '新生入学综合须知',
      docCode: '校办〔2026〕01号',
      department: '综合办公室',
      academicYear: '2026-2027',
      targetCohorts: ['2026级新生'],
      rawContent: `${para1}\n\n${para2}`,
    });

    expect(result.chunks).toHaveLength(2);
    expect(result.chunks[0].clauseNumber).toBe('第1段');
    expect(result.chunks[1].clauseNumber).toBe('第2段');
    expect(result.chunks[0].keywords).toContain('学籍');
    expect(result.chunks[1].keywords).toContain('校园卡');
  });

  it('remains stateless across repeated calls on identical PDF artifacts', () => {
    const input = {
      docId: 'doc-repeat',
      title: '测试制度',
      docCode: '测试〔2026〕1号',
      department: '教务处',
      academicYear: '2026-2027',
      targetCohorts: ['全年级'],
      rawContent: '------\n- 1 -\n第一条 选课规则\n本科生应在规定时间内完成网上选课和退课操作。',
    };

    const first = cleanAndChunkDocument(input);
    const second = cleanAndChunkDocument(input);
    expect(second.cleanedText).toBe(first.cleanedText);
    expect(second.removedArtifacts).toEqual(first.removedArtifacts);
    expect(second.chunks).toEqual(first.chunks);
  });
});
