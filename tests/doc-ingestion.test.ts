import { describe, expect, it } from 'vitest';
import {
  cleanAndChunkDocument,
  extractMatterMetadata,
} from '../server/modules/ingestion/index.js';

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

  it('auto-extracts atomic matterId, matterTitle, isGeneralContext, quickFacts, and senior domain keywords for multi-matter notices', () => {
    const rawContent = [
      '总则 办理地点、联系人与固定审批/盖章时间',
      '办理地点：杨浦校区致远楼 908；联系人：文文老师（15821102966）；固定审批/盖章时间：每周二、周四下午（次日后领取材料）。',
      '',
      '一、成绩单',
      '纸质版成绩单前往杨浦图书馆 8 楼自助打印，无需找辅导员；电子版成绩单可在教务系统自行查看。【注】所有升学、就业申报填报的绩点务必与成绩单保持完全一致。',
      '',
      '三、政审表',
      '政审表模板一般由对方单位提供。学生先草拟完善电子版发给文文老师审核，确认后携纸质版至致远楼 908 盖章。',
      '',
      '六、在读证明',
      '登录一网通办平台选择【在读证明通用模板】发起申请并告知辅导员审核，纸质版前往学生事务中心（行政楼 802）获取。',
      '',
      '八、本科录取新生名册',
      '需要含本人详细录取信息的《本科录取新生名册》（加盖学校公章），请拨打 021-35303781 电话咨询办理。',
    ].join('\n');

    const result = cleanAndChunkDocument({
      docId: 'doc-senior-import-test',
      title: '大四学年材料办理须知',
      docCode: '上电学工须知〔2026〕02号',
      department: '学院学生工作办公室',
      academicYear: '2026-2027',
      targetCohorts: ['2023级大四'],
      rawContent,
    });

    expect(result.chunks).toHaveLength(5);

    const [general, transcript, polReview, enrollCert, roster] = result.chunks;

    // General office context flag & phone quick fact
    expect(general.isGeneralContext).toBe(true);
    expect(general.matterId).toContain('general-office');
    expect(general.quickFacts?.some((f) => f.kind === 'location' && f.value.includes('致远楼 908'))).toBe(true);
    expect(general.quickFacts?.some((f) => f.actionType === 'tel' && f.actionValue === '15821102966')).toBe(true);

    // Distinct non-general matters with expanded domain keywords and quick facts
    expect(transcript.isGeneralContext).toBe(false);
    expect(transcript.matterId).toContain('transcript');
    expect(transcript.matterTitle).toBe('成绩单');
    expect(transcript.keywords).toEqual(expect.arrayContaining(['成绩单', '自助打印', '教务系统']));
    expect(transcript.directConclusion).toContain('杨浦图书馆 8 楼');
    expect(transcript.quickFacts?.some((f) => f.kind === 'warning')).toBe(true);

    expect(polReview.matterId).toContain('political-review');
    expect(polReview.keywords).toContain('政审表');

    expect(enrollCert.matterId).toContain('enrollment-cert');
    expect(enrollCert.keywords).toEqual(expect.arrayContaining(['在读证明', '一网通办', '学生事务中心']));
    expect(enrollCert.followUpQuestion).toContain('在读证明');

    expect(roster.matterId).toContain('admission-roster');
    expect(roster.keywords).toContain('本科录取新生名册');
    expect(roster.quickFacts?.some((f) => f.actionType === 'tel' && f.actionValue === '021-35303781')).toBe(true);

    // All matterIds within the document are unique
    const uniqueIds = new Set(result.chunks.map((c) => c.matterId));
    expect(uniqueIds.size).toBe(result.chunks.length);
  });

  it('extractMatterMetadata cleanly distinguishes student ID stamp vs replacement and filters generic noise from exclusiveKeywords', () => {
    const stampMeta = extractMatterMetadata({
      docId: 'doc-suet-test',
      index: 0,
      clauseNumber: '七（2）',
      heading: '学生证常规注册章',
      content: '学生证常规注册章直接前往杨浦校区致远楼 908 桌台自助盖章，无需预约。',
      keywords: ['学生证', '注册章', '盖章', '办理', '致远楼908'],
    });
    expect(stampMeta.isGeneralContext).toBe(false);
    expect(stampMeta.matterId).toBe('suet-test-student-id-stamp');
    expect(stampMeta.exclusiveKeywords).toContain('学生证常规注册章');
    expect(stampMeta.exclusiveKeywords).not.toContain('盖章');
    expect(stampMeta.exclusiveKeywords).not.toContain('办理');
    expect(stampMeta.quickFacts.some((f) => f.kind === 'location')).toBe(true);

    const replaceMeta = extractMatterMetadata({
      docId: 'doc-suet-test',
      index: 1,
      clauseNumber: '七（1）',
      heading: '学生证补办与火车票优惠卡',
      content: '携带一卡通、一寸照片至行政中心 802 室办理，约 30 个工作日返还学院写卡。',
      keywords: ['学生证补办', '火车票优惠卡', '行政中心802'],
    });
    expect(replaceMeta.matterId).toBe('suet-test-student-id-replace');
    expect(replaceMeta.quickFacts.some((f) => f.kind === 'deadline' && f.value.includes('30 个工作日'))).toBe(true);
    expect(replaceMeta.quickFacts.some((f) => f.kind === 'material')).toBe(true);
  });
});
