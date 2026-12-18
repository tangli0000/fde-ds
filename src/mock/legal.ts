import type {
  CaseProfile,
  FirmQuadrant,
  FirmScoringDetail,
  LegalCaliberRule,
  LegalCaseRow,
  LegalCollectionRow,
  LegalContract,
  LegalDecisionAction,
  LegalClauseFix,
  LegalDecisionItem,
  LegalFeeRow,
  LegalFirmPayload,
  LegalFirmRow,
  LegalLedgerRow,
  LegalOverviewPayload,
  LegalRetroCase,
  LegalRetroPayload,
  LegalQueue,
  LegalRiskItem,
  LegalStageBucket,
  LitigationStage,
  WorkflowItem,
  WorkflowStep,
} from '../types/workflow';
import { evaluateLitigationTriage } from './engine';

export const STAGE_ORDER: LitigationStage[] = [
  'intake',
  'filing',
  'trial',
  'appeal',
  'enforcement',
  'terminated',
  'closed',
];

export const STAGE_LABEL: Record<LitigationStage, string> = {
  intake: '诉前准入',
  filing: '立案',
  trial: '一审',
  appeal: '二审',
  enforcement: '执行',
  terminated: '终本',
  closed: '结案',
};

const EVIDENCE_KEYS = ['合同原件', '订单与发货单', '签收单', '发票', '对账单', '催告函'];

function evidence(present: string[]): { name: string; present: boolean }[] {
  return EVIDENCE_KEYS.map((name) => ({ name, present: present.includes(name) }));
}

function gapsOf(items: { name: string; present: boolean }[]): string[] {
  return items.filter((i) => !i.present).map((i) => i.name);
}

/** 金额统一按元存储，展示层再折成万元。 */
export function wan(amount: number): string {
  const value = amount / 10000;
  if (value >= 1000) return Math.round(value).toLocaleString('zh-CN');
  return value.toFixed(1).replace(/\.0$/, '');
}

type ContractSeed = Omit<LegalContract, 'evidenceGaps' | 'evidenceItems'> & {
  present: string[];
};

function makeContract(seed: ContractSeed): LegalContract {
  const items = evidence(seed.present);
  const { present: _present, ...rest } = seed;
  return { ...rest, evidenceItems: items, evidenceGaps: gapsOf(items) };
}

const CONTRACT_SEEDS: LegalContract[] = [
  makeContract({
    id: 'ct-0231',
    code: 'HT-2025-0231',
    customer: '中远建材',
    customerRating: 'C',
    contractName: '华东区钢构件年度供货合同',
    principal: 1280000,
    overdueDays: 763,
    limitationDaysLeft: 62,
    guarantee: '设备抵押（已办理登记）',
    evidenceScore: 88,
    present: ['合同原件', '订单与发货单', '签收单', '发票', '对账单'],
    collectionTrail: [
      { at: '2026-10-28', channel: '律师函', result: '已签收，未回复' },
      { at: '2026-08-14', channel: '电话催收', result: '承诺 9 月还款 30 万，未履行', broken: true },
      { at: '2025-11-03', channel: '对账确认', result: '盖章确认欠款 128 万' },
    ],
    triggers: ['R1', 'R2'],
    advice: 'mandatory',
    score: 96,
    reason: '逾期 763 天、时效仅剩 62 天，对账已盖章，建议本周立案',
    recoveryRate: 58,
    costEstimate: 63000,
    jurisdiction: '杭州拱墅区人民法院',
    owner: '林知远',
    deductedArrears: 1280000,
    triageRouteHint: '减免后欠款 ¥128 万 ≥ ¥6,000 · 通过 002 后直连 003 派所；发函不重算 910 天',
  }),
  makeContract({
    id: 'ct-1108',
    code: 'HT-2024-1108',
    customer: '新元电子',
    customerRating: 'D',
    contractName: '电子元件采购框架合同',
    principal: 860000,
    overdueDays: 812,
    limitationDaysLeft: 148,
    guarantee: '应收账款质押（2025-06 已解除）',
    evidenceScore: 74,
    present: ['合同原件', '订单与发货单', '发票', '对账单'],
    collectionTrail: [
      { at: '2026-09-19', channel: '上门催收', result: '办公场所已退租，法人失联' },
      { at: '2026-03-02', channel: '对账确认', result: '确认欠款 86 万' },
    ],
    triggers: ['R2', 'R3', 'R4'],
    advice: 'mandatory',
    score: 93,
    reason: '担保已解除且法人失联，逾期 812 天（距 910 天强制线 98 天），须立即保全',
    recoveryRate: 31,
    costEstimate: 42000,
    jurisdiction: '宁波鄞州区人民法院',
    owner: '林知远',
    deductedArrears: 860000,
    triageRouteHint: '减免后欠款 ¥86 万 ≥ ¥6,000 · 910 自然日到期强制直连 003 派所',
  }),
  makeContract({
    id: 'ct-0417',
    code: 'HT-2025-0417',
    customer: '天成重工',
    customerRating: 'B',
    contractName: '重型机床设备销售合同',
    principal: 3400000,
    overdueDays: 402,
    limitationDaysLeft: 96,
    guarantee: null,
    evidenceScore: 91,
    present: ['合同原件', '订单与发货单', '签收单', '发票', '对账单', '催告函'],
    collectionTrail: [
      { at: '2026-11-02', channel: '律师函', result: '对方提出分期，未落书面' },
      { at: '2026-05-20', channel: '对账确认', result: '确认欠款 340 万' },
    ],
    triggers: ['R1'],
    advice: 'mandatory',
    score: 89,
    reason: '时效仅剩 96 天、金额 340 万，口头分期不足以免除时效',
    recoveryRate: 64,
    costEstimate: 152000,
    jurisdiction: '杭州市中级人民法院',
    owner: '陈岚',
    deductedArrears: 3400000,
    triageRouteHint: '减免后欠款 ¥340 万 ≥ ¥6,000 · 口头分期不刷新 910 天与诉讼时效',
  }),
  makeContract({
    id: 'ct-0602',
    code: 'HT-2025-0602',
    customer: '恒美家居',
    customerRating: 'B',
    contractName: '门店整装供货合同',
    principal: 740000,
    overdueDays: 188,
    limitationDaysLeft: 620,
    guarantee: null,
    evidenceScore: 95,
    present: ['合同原件', '订单与发货单', '签收单', '发票', '对账单', '催告函'],
    collectionTrail: [
      { at: '2026-10-30', channel: '电话催收', result: '承诺 11 月付 20 万' },
      { at: '2026-09-11', channel: '对账确认', result: '确认欠款 74 万' },
    ],
    triggers: [],
    advice: 'recommend',
    score: 82,
    reason: '逾期 188 天、证据完备 95%、对方仍有可执行账户，建议本月立案',
    recoveryRate: 71,
    costEstimate: 31000,
    jurisdiction: '杭州萧山区人民法院',
    owner: '林知远',
  }),
  makeContract({
    id: 'ct-0725',
    code: 'HT-2025-0725',
    customer: '蓝湾置业',
    customerRating: 'B',
    contractName: '精装房批量供货合同',
    principal: 1560000,
    overdueDays: 142,
    limitationDaysLeft: 812,
    guarantee: '应收账款质押',
    evidenceScore: 81,
    present: ['合同原件', '订单与发货单', '发票', '对账单'],
    collectionTrail: [
      { at: '2026-10-12', channel: '商务谈判', result: '以质保金抵扣为由拖延' },
    ],
    triggers: [],
    advice: 'recommend',
    score: 76,
    reason: '有应收账款质押可优先受偿，证据基本齐备，建议诉前调解并行',
    recoveryRate: 66,
    costEstimate: 68000,
    jurisdiction: '宁波北仑区人民法院',
    owner: '林知远',
  }),
  makeContract({
    id: 'ct-0318',
    code: 'HT-2025-0318',
    customer: '金鼎装饰',
    customerRating: 'C',
    contractName: '工程辅材供货合同',
    principal: 960000,
    overdueDays: 231,
    limitationDaysLeft: 540,
    guarantee: null,
    evidenceScore: 86,
    present: ['合同原件', '订单与发货单', '签收单', '发票', '对账单'],
    collectionTrail: [
      { at: '2026-09-02', channel: '电话催收', result: '仅口头承诺' },
    ],
    triggers: [],
    advice: 'recommend',
    score: 74,
    reason: '逾期 231 天、已连续两次违约，建议起诉并同步申请保全',
    recoveryRate: 62,
    costEstimate: 41000,
    jurisdiction: '杭州余杭区人民法院',
    owner: '林知远',
  }),
  makeContract({
    id: 'ct-0907',
    code: 'HT-2025-0907',
    customer: '北辰机电',
    customerRating: 'B',
    contractName: '机电配件年度供货合同',
    principal: 880000,
    overdueDays: 96,
    limitationDaysLeft: 880,
    guarantee: null,
    evidenceScore: 92,
    present: ['合同原件', '订单与发货单', '签收单', '发票', '对账单', '催告函'],
    collectionTrail: [
      { at: '2026-11-08', channel: '电话催收', result: '财务确认 12 月排款' },
    ],
    triggers: [],
    advice: 'recommend',
    score: 71,
    reason: '逾期 96 天、对方仍在正常经营，可先发律师函观察两周',
    recoveryRate: 74,
    costEstimate: 28000,
    jurisdiction: '嘉兴南湖区人民法院',
    owner: '林知远',
  }),
  makeContract({
    id: 'ct-0512',
    code: 'HT-2025-0512',
    customer: '天工模具',
    customerRating: 'C',
    contractName: '模具加工服务合同',
    principal: 620000,
    overdueDays: 318,
    limitationDaysLeft: 460,
    guarantee: null,
    evidenceScore: 58,
    present: ['合同原件', '发票', '对账单'],
    collectionTrail: [
      { at: '2026-07-21', channel: '电话催收', result: '否认签收，要求重新对账' },
    ],
    triggers: [],
    advice: 'deferred',
    score: 64,
    reason: '缺签收单与订单，已暂缓：补签收凭证后 60 天内复核',
    recoveryRate: 48,
    costEstimate: 29000,
    jurisdiction: '台州黄岩区人民法院',
    owner: '林知远',
    decision: { action: 'defer', by: '陈岚', at: '2026-11-02', note: '证据待补：签收单与发货单' },
  }),
  makeContract({
    id: 'ct-0611',
    code: 'HT-2025-0611',
    customer: '汇通供应链',
    customerRating: 'A',
    contractName: '仓储配送服务合同',
    principal: 1500000,
    overdueDays: 44,
    limitationDaysLeft: 990,
    guarantee: '母公司连带担保',
    evidenceScore: 90,
    present: ['合同原件', '订单与发货单', '签收单', '发票', '对账单', '催告函'],
    collectionTrail: [
      { at: '2026-11-15', channel: '商务谈判', result: '在谈 3 期还款计划' },
    ],
    triggers: [],
    advice: 'deferred',
    score: 69,
    reason: '战略客户，还款计划谈判中，暂缓至 12-15 复核',
    recoveryRate: 82,
    costEstimate: 56000,
    jurisdiction: '杭州滨江区人民法院',
    owner: '陈岚',
    decision: { action: 'defer', by: '陈岚', at: '2026-11-16', note: '还款计划谈判中，12-15 复核' },
  }),
  makeContract({
    id: 'ct-0620',
    code: 'HT-2024-0620',
    customer: '恒昌智能装备',
    customerRating: 'C',
    contractName: '智能产线设备采购合同',
    principal: 5120000,
    overdueDays: 214,
    limitationDaysLeft: 411,
    guarantee: '设备抵押',
    evidenceScore: 92,
    present: ['合同原件', '订单与发货单', '签收单', '发票', '对账单', '催告函'],
    collectionTrail: [
      { at: '2026-09-30', channel: '律师函', result: '已起诉' },
    ],
    triggers: [],
    advice: 'sued',
    score: 88,
    reason: '已立案，随案推进',
    recoveryRate: 60,
    costEstimate: 68000,
    jurisdiction: '杭州市中级人民法院',
    owner: '陈岚',
    caseWorkflowId: 'wf-1201',
    decision: { action: 'sue', by: '陈岚', at: '2026-09-30', note: '批准起诉' },
  }),
  makeContract({
    id: 'ct-0090',
    code: 'HT-2025-0090',
    customer: '瑞成物流',
    customerRating: 'D',
    contractName: '干线运输服务合同',
    principal: 2870000,
    overdueDays: 395,
    limitationDaysLeft: 205,
    guarantee: null,
    evidenceScore: 84,
    present: ['合同原件', '订单与发货单', '签收单', '发票', '对账单'],
    collectionTrail: [
      { at: '2026-03-11', channel: '判决生效', result: '申请强制执行' },
    ],
    triggers: [],
    advice: 'sued',
    score: 85,
    reason: '已进入执行，回款率 34%',
    recoveryRate: 34,
    costEstimate: 52000,
    jurisdiction: '杭州余杭区人民法院',
    owner: '林知远',
    caseWorkflowId: 'wf-1202',
    decision: { action: 'sue', by: '陈岚', at: '2026-03-11', note: '判决生效转执行' },
  }),
];

type CaseSeed = CaseProfile & {
  id: string;
  code: string;
  title: string;
  priority: '高优' | '紧急' | '常规';
  currentStep: string;
  owner: string;
  dwellDays: number;
  expectedDays: number;
  workflowId?: string;
  postJudgmentTag?: string;
};

const CASE_SEEDS: CaseSeed[] = [
  {
    id: 'wf-1201',
    code: 'CASE-2026-1201',
    title: '恒昌智能装备 512 万设备款逾期诉讼',
    debtor: '恒昌智能装备',
    contractCode: 'HT-2024-0620',
    claimAmount: 5120000,
    recoveredAmount: 0,
    costAmount: 68000,
    court: '杭州市中级人民法院',
    lawFirm: '之江律师事务所',
    litigationType: '总部诉讼',
    region: '浙江',
    stage: 'filing',
    riskLevel: '中',
    nextMilestone: { label: '009 用印完成→60天立案', date: '12-08' },
    priority: '高优',
    currentStep: '微信群提用印/借阅需求',
    owner: '陈岚',
    dwellDays: 9,
    expectedDays: 12,
    workflowId: 'wf-1201',
    postJudgmentTag: '用印完成起算 60 天立案 SLA · 立案至判决 180 天',
  },
  {
    id: 'wf-1208',
    code: 'CASE-2026-1208',
    title: '广联机械 120 万货款诉前立案',
    debtor: '广联机械',
    claimAmount: 1200000,
    recoveredAmount: 0,
    costAmount: 15000,
    court: '苏州吴中区人民法院',
    lawFirm: '之江律师事务所',
    litigationType: '总部诉讼',
    region: '江苏',
    stage: 'filing',
    riskLevel: '低',
    nextMilestone: { label: '法院受理', date: '12-11' },
    priority: '常规',
    currentStep: '立案审查',
    owner: '林知远',
    dwellDays: 4,
    expectedDays: 7,
    workflowId: 'wf-1208',
  },
  {
    id: 'wf-0918',
    code: 'CASE-2025-0918',
    title: '华东精密 386 万设备款诉讼',
    debtor: '华东精密',
    claimAmount: 3860000,
    recoveredAmount: 0,
    costAmount: 96000,
    court: '上海市第二中级人民法院',
    lawFirm: '沪衡律师事务所',
    litigationType: '总部诉讼',
    region: '上海',
    stage: 'trial',
    riskLevel: '危急',
    nextMilestone: { label: '证据交换', date: '12-02' },
    priority: '紧急',
    currentStep: '补充证据',
    owner: '林知远',
    dwellDays: 62,
    expectedDays: 20,
    workflowId: 'wf-0918',
  },
  {
    id: 'wf-1204',
    code: 'CASE-2026-1204',
    title: '宁波远洋建设 418 万工程款诉讼',
    debtor: '宁波远洋建设',
    claimAmount: 4180000,
    recoveredAmount: 300000,
    costAmount: 118000,
    court: '宁波市中级人民法院',
    lawFirm: '之江律师事务所',
    litigationType: '总部诉讼',
    region: '浙江',
    stage: 'trial',
    riskLevel: '中',
    nextMilestone: { label: '开庭', date: '12-19' },
    priority: '高优',
    currentStep: '开庭准备',
    owner: '陈岚',
    dwellDays: 11,
    expectedDays: 14,
    workflowId: 'wf-1204',
  },
  {
    id: 'wf-1205',
    code: 'CASE-2026-1205',
    title: '嘉禾食品 156 万货款二审',
    debtor: '嘉禾食品',
    claimAmount: 1560000,
    recoveredAmount: 0,
    costAmount: 44000,
    court: '浙江省高级人民法院',
    lawFirm: '京衡律师事务所',
    litigationType: '总部诉讼',
    region: '浙江',
    stage: 'appeal',
    riskLevel: '中',
    nextMilestone: { label: '二审开庭', date: '12-24' },
    priority: '高优',
    currentStep: '上诉答辩',
    owner: '林知远',
    dwellDays: 18,
    expectedDays: 20,
    workflowId: 'wf-1205',
  },
  {
    id: 'wf-1202',
    code: 'CASE-2026-1202',
    title: '瑞成物流 287 万运费欠款强制执行',
    debtor: '瑞成物流',
    contractCode: 'HT-2025-0090',
    claimAmount: 2870000,
    judgmentAmount: 2870000,
    recoveredAmount: 975800,
    costAmount: 52000,
    court: '杭州市余杭区人民法院',
    lawFirm: '之江律师事务所',
    litigationType: '总部诉讼',
    region: '浙江',
    stage: 'enforcement',
    riskLevel: '高',
    nextMilestone: { label: '拍卖尾款分配', date: '01-09' },
    priority: '紧急',
    currentStep: '申请强制执行',
    owner: '林知远',
    dwellDays: 21,
    expectedDays: 10,
    enforcement: '房产二押，轮候查封；另有 2 辆车已查控',
    workflowId: 'wf-1202',
    postJudgmentTag: '判决后 20 天强执线（015 不足额→021）',
  },
  {
    id: 'wf-1206',
    code: 'CASE-2026-1206',
    title: '恒信商贸 220 万货款终本',
    debtor: '恒信商贸',
    claimAmount: 2200000,
    judgmentAmount: 2200000,
    recoveredAmount: 180000,
    costAmount: 61000,
    court: '温州市鹿城区人民法院',
    lawFirm: '瓯越律师事务所',
    litigationType: '总部诉讼',
    region: '浙江',
    stage: 'terminated',
    riskLevel: '高',
    nextMilestone: { label: '新线索恢复评估', date: '12-30' },
    priority: '高优',
    currentStep: '终本核查',
    owner: '林知远',
    dwellDays: 88,
    expectedDays: 45,
    enforcement: '终本转 501 悬赏池（不做周期监控，保留债权余额）',
    workflowId: 'wf-1206',
    postJudgmentTag: '023 终本不灭债权 · 严禁标记经营结清',
  },
  {
    id: 'wf-1207',
    code: 'CASE-2026-1207',
    title: '中科智造 88 万货款调解结案',
    debtor: '中科智造',
    claimAmount: 880000,
    judgmentAmount: 880000,
    recoveredAmount: 880000,
    costAmount: 26000,
    court: '杭州市滨江区人民法院',
    lawFirm: '之江律师事务所',
    litigationType: '总部诉讼',
    region: '浙江',
    stage: 'closed',
    riskLevel: '低',
    priority: '常规',
    currentStep: '更新案件最后状态',
    owner: '林知远',
    dwellDays: 0,
    expectedDays: 3,
    workflowId: 'wf-1207',
    postJudgmentTag: '调解书约定还款+3天缓冲（已清截断）',
  },
  {
    id: 'wf-1203',
    code: 'CASE-2026-1203',
    title: '星驰汽车服务 96 万门店欠款诉讼',
    debtor: '星驰汽车服务',
    claimAmount: 960000,
    recoveredAmount: 0,
    costAmount: 12000,
    court: '杭州市萧山区人民法院',
    lawFirm: '之江律师事务所',
    litigationType: '门店诉讼',
    region: '浙江',
    stage: 'intake',
    riskLevel: '中',
    nextMilestone: { label: '028 门店用印', date: '12-05' },
    priority: '常规',
    currentStep: '整理用印资料 发起用印申请',
    owner: '林知远',
    dwellDays: 6,
    expectedDays: 7,
    workflowId: 'wf-1203',
    postJudgmentTag: '门店快轨不受 6000 限制（030 垫付人待厘清）',
  },
  {
    id: 'arc-2024-0312',
    code: 'CASE-2024-0312',
    title: '杭州锦程物流 64 万运费诉讼',
    debtor: '杭州锦程物流',
    claimAmount: 640000,
    judgmentAmount: 640000,
    recoveredAmount: 512000,
    costAmount: 21000,
    court: '杭州市拱墅区人民法院',
    lawFirm: '之江律师事务所',
    litigationType: '门店诉讼',
    region: '浙江',
    stage: 'closed',
    riskLevel: '低',
    priority: '常规',
    currentStep: '已归档',
    owner: '林知远',
    dwellDays: 0,
    expectedDays: 0,
    archived: true,
  },
  {
    id: 'arc-2024-0788',
    code: 'CASE-2024-0788',
    title: '湖州久盛建材 145 万货款诉讼',
    debtor: '湖州久盛建材',
    claimAmount: 1450000,
    judgmentAmount: 1450000,
    recoveredAmount: 203000,
    costAmount: 47000,
    court: '湖州市中级人民法院',
    lawFirm: '瓯越律师事务所',
    litigationType: '总部诉讼',
    region: '浙江',
    stage: 'terminated',
    riskLevel: '高',
    priority: '常规',
    currentStep: '已归档',
    owner: '林知远',
    dwellDays: 0,
    expectedDays: 0,
    enforcement: '终本，拟核销 124.7 万',
    archived: true,
  },
  {
    id: 'arc-2024-0951',
    code: 'CASE-2024-0951',
    title: '绍兴华纺集团 208 万货款诉讼',
    debtor: '绍兴华纺集团',
    claimAmount: 2080000,
    judgmentAmount: 2080000,
    recoveredAmount: 2080000,
    costAmount: 39000,
    court: '绍兴市中级人民法院',
    lawFirm: '京衡律师事务所',
    litigationType: '总部诉讼',
    region: '浙江',
    stage: 'closed',
    riskLevel: '低',
    priority: '常规',
    currentStep: '已归档',
    owner: '林知远',
    dwellDays: 0,
    expectedDays: 0,
    archived: true,
  },
];

// ---------------------------------------------------------------------------
// 决策状态：只持久化「谁在什么时候做了什么决定」，不复制案件数据。
// ---------------------------------------------------------------------------

const LEGAL_STATE_KEY = 'flowpulse_legal_v1';

type ContractDecision = {
  action: LegalDecisionAction;
  by: string;
  at: string;
  note?: string;
  workflowId?: string;
};

type CaseDecision = { action: 'approve' | 'reject'; by: string; at: string; note?: string };

type LegalState = {
  contracts: Record<string, ContractDecision>;
  cases: Record<string, CaseDecision>;
  clauseFixes?: Record<string, LegalClauseFix['status']>;
};

function readState(): LegalState {
  if (typeof window === 'undefined') return { contracts: {}, cases: {}, clauseFixes: {} };
  try {
    const raw = window.localStorage.getItem(LEGAL_STATE_KEY);
    if (!raw) return { contracts: {}, cases: {}, clauseFixes: {} };
    const parsed = JSON.parse(raw) as Partial<LegalState>;
    return {
      contracts: parsed.contracts ?? {},
      cases: parsed.cases ?? {},
      clauseFixes: parsed.clauseFixes ?? {},
    };
  } catch {
    return { contracts: {}, cases: {}, clauseFixes: {} };
  }
}

let legalState: LegalState = readState();

function writeState() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LEGAL_STATE_KEY, JSON.stringify(legalState));
  } catch {
    // 演示环境下 localStorage 可能被禁用，决策仍在内存中生效。
  }
}

function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const contractsStore: LegalContract[] = CONTRACT_SEEDS.map((c) => ({
  ...c,
  evidenceItems: c.evidenceItems.map((e) => ({ ...e })),
  evidenceGaps: [...c.evidenceGaps],
  collectionTrail: c.collectionTrail.map((t) => ({ ...t })),
  triggers: [...c.triggers],
}));

for (const contract of contractsStore) {
  const saved = legalState.contracts[contract.id];
  if (!saved) continue;
  contract.decision = { action: saved.action, by: saved.by, at: saved.at, note: saved.note };
  contract.caseWorkflowId = saved.workflowId ?? contract.caseWorkflowId;
  if (saved.action === 'sue') contract.advice = 'sued';
}

// 重置演示数据时一并清掉法务决策，避免「重置后已批准起诉仍生效」。
export function resetLegalState(): void {
  legalState = { contracts: {}, cases: {}, clauseFixes: {} };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(LEGAL_STATE_KEY);
    } catch {
      // localStorage 不可用时无需处理。
    }
  }
  for (const contract of contractsStore) {
    const seed = CONTRACT_SEEDS.find((c) => c.id === contract.id);
    if (!seed) continue;
    if (seed.decision) contract.decision = { ...seed.decision };
    else delete contract.decision;
    contract.advice = seed.advice;
    contract.caseWorkflowId = seed.caseWorkflowId;
  }
}

export function getContract(id: string): LegalContract | undefined {
  return contractsStore.find((c) => c.id === id);
}

export function listContracts(queue: LegalQueue | 'all' = 'all'): LegalContract[] {
  switch (queue) {
    case 'mandatory':
      return contractsStore.filter((c) => c.advice === 'mandatory' && !c.decision);
    case 'recommend':
      return contractsStore.filter((c) => c.advice === 'recommend' && !c.decision);
    case 'pending':
      return contractsStore.filter((c) => c.advice === 'deferred');
    case 'decided':
      return contractsStore.filter((c) => Boolean(c.decision) && c.decision?.action !== 'defer');
    default:
      return contractsStore.slice();
  }
}

export function decideContract(
  id: string,
  action: LegalDecisionAction,
  note?: string,
  by = '陈岚',
): LegalContract {
  const contract = getContract(id);
  if (!contract) throw new Error('合同不存在');
  if (contract.decision && contract.decision.action !== 'defer') {
    throw new Error('该合同已决策，不能重复提交');
  }
  if (contract.advice === 'mandatory' && action !== 'sue') {
    throw new Error('强制起诉队列不支持暂缓，请批准起诉或申请特批');
  }
  if (contract.advice !== 'mandatory' && action === 'defer' && !note) {
    throw new Error('暂缓必须填写原因与复核安排');
  }
  contract.decision = { action, by, at: today(), note };
  if (action === 'sue') contract.advice = 'sued';
  legalState.contracts[id] = { action, by, at: contract.decision.at, note };
  writeState();
  return contract;
}

export function attachCase(contractId: string, workflowId: string): void {
  const contract = getContract(contractId);
  if (!contract) return;
  contract.caseWorkflowId = workflowId;
  const saved = legalState.contracts[contractId];
  if (saved) {
    saved.workflowId = workflowId;
    writeState();
  }
}

// ---------------------------------------------------------------------------
// 待我决策：强制起诉由合同准入直接生成，和解/费用/核销来自在办案件。
// ---------------------------------------------------------------------------

const DECISION_SEEDS: LegalDecisionItem[] = [
  {
    id: 'dc-01',
    kind: 'suit',
    refCode: 'HT-2025-0231',
    subject: '中远建材 · 128 万钢构件货款',
    amount: 1280000,
    reason: '时效仅剩 62 天，逾期 763 天',
    waitingDays: 5,
    contractId: 'ct-0231',
  },
  {
    id: 'dc-02',
    kind: 'suit',
    refCode: 'HT-2024-1108',
    subject: '新元电子 · 86 万元件货款',
    amount: 860000,
    reason: '担保已解除、法人失联',
    waitingDays: 3,
    contractId: 'ct-1108',
  },
  {
    id: 'dc-03',
    kind: 'suit',
    refCode: 'HT-2025-0417',
    subject: '天成重工 · 340 万设备款',
    amount: 3400000,
    reason: '时效仅剩 96 天，口头分期未落书面',
    waitingDays: 8,
    contractId: 'ct-0417',
  },
  {
    id: 'dc-04',
    kind: 'settlement',
    refCode: 'CASE-2026-1202',
    subject: '瑞成物流 · 180 万一次性和解',
    amount: 1800000,
    reason: '较判决缺口 107 万，但可当期回款',
    waitingDays: 6,
    workflowId: 'wf-1202',
  },
  {
    id: 'dc-05',
    kind: 'settlement',
    refCode: 'CASE-2026-1206',
    subject: '恒信商贸 · 120 万分 6 期和解',
    amount: 1200000,
    reason: '已终本，对方提出恢复经营后分期',
    waitingDays: 12,
    workflowId: 'wf-1206',
  },
  {
    id: 'dc-06',
    kind: 'fee',
    refCode: 'CASE-2026-1204',
    subject: '宁波远洋建设 · 律师费超预算 18%',
    amount: 74000,
    reason: '追加鉴定与异地开庭，申请追加 7.4 万',
    waitingDays: 4,
    workflowId: 'wf-1204',
  },
  {
    id: 'dc-07',
    kind: 'write_off',
    refCode: 'CASE-2024-0788',
    subject: '湖州久盛建材 · 核销 124.7 万',
    amount: 1247000,
    reason: '终本满 2 年、无财产线索',
    waitingDays: 21,
  },
];

export function listDecisions(): LegalDecisionItem[] {
  return DECISION_SEEDS.filter((item) => !legalState.cases[item.id]);
}

export function decideCaseItem(
  id: string,
  approve: boolean,
  note?: string,
  by = '陈岚',
): void {
  if (!DECISION_SEEDS.some((item) => item.id === id)) throw new Error('决策项不存在');
  legalState.cases[id] = { action: approve ? 'approve' : 'reject', by, at: today(), note };
  writeState();
}

// ---------------------------------------------------------------------------
// 投影：把案件画像、合同准入、回款、风险汇成驾驶舱需要的形状。
// ---------------------------------------------------------------------------

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const TREND_RECOVERED = [18, 26, 31, 22, 45, 38, 52, 41, 63, 58, 49, 40].map((v) => v * 10000);
const TREND_PLAN = [30, 35, 40, 35, 55, 50, 60, 55, 70, 60, 70, 60].map((v) => v * 10000);
const AVG_CLOSE_DAYS = 148;

const COURT_REGION: Record<string, string> = {
  杭州: '浙江',
  宁波: '浙江',
  绍兴: '浙江',
  湖州: '浙江',
  台州: '浙江',
  嘉兴: '浙江',
  温州: '浙江',
  金华: '浙江',
  南京: '江苏',
  苏州: '江苏',
  无锡: '江苏',
  常州: '江苏',
  上海: '上海',
};

function regionOfCourt(court: string): string {
  for (const city of Object.keys(COURT_REGION)) {
    if (court.startsWith(city)) return COURT_REGION[city];
  }
  return '浙江';
}

const COLLECTION_PLAN: Record<
  string,
  { measure: string; lastPaymentAt: string | null; nextPlanAt: string | null; nextPlanAmount: number }
> = {
  'wf-1202': {
    measure: '拍卖尾款分配（轮候查封）',
    lastPaymentAt: '11-06',
    nextPlanAt: '01-09',
    nextPlanAmount: 1800000,
  },
  'wf-1206': {
    measure: '终本转 501 悬赏池（不设周期监控·保留债权）',
    lastPaymentAt: '2025-12-18',
    nextPlanAt: null,
    nextPlanAmount: 0,
  },
  'wf-1207': { measure: '调解结案，约定还款+3天内全额清偿（025 核对无负值）', lastPaymentAt: '11-21', nextPlanAt: null, nextPlanAmount: 0 },
  'arc-2024-0312': { measure: '已归档', lastPaymentAt: '2024-09-30', nextPlanAt: null, nextPlanAmount: 0 },
  'arc-2024-0788': { measure: '拟核销 124.7 万', lastPaymentAt: '2024-11-08', nextPlanAt: null, nextPlanAmount: 0 },
  'arc-2024-0951': { measure: '已归档', lastPaymentAt: '2024-12-19', nextPlanAt: null, nextPlanAmount: 0 },
};

export function getLegalCases(workflows: WorkflowItem[] = []): LegalCaseRow[] {
  const byId = new Map(workflows.map((wf) => [wf.id, wf]));
  const ledger = new Map<string, { count: number; amount: number }>();
  const bump = (debtor: string, amount: number) => {
    const entry = ledger.get(debtor) ?? { count: 0, amount: 0 };
    ledger.set(debtor, { count: entry.count + 1, amount: entry.amount + amount });
  };
  CASE_SEEDS.forEach((c) => bump(c.debtor, c.claimAmount));
  contractsStore.forEach((c) => bump(c.customer, c.principal));

  const rows: LegalCaseRow[] = CASE_SEEDS.map((seed) => {
    const workflow = seed.workflowId ? byId.get(seed.workflowId) : undefined;
    const activeStep = workflow?.steps.find((step) => step.status !== 'completed');
    const related = ledger.get(seed.debtor) ?? { count: 1, amount: seed.claimAmount };
    const confirmedPoolAmount = (workflow?.courtReceipts ?? [])
      .filter((r) => r.financeConfirmed)
      .reduce((sum, r) => sum + r.amount, 0);
    const liveStage: LitigationStage =
      workflow?.closureLabel === 'terminated_reward_pool'
        ? 'terminated'
        : workflow?.closureLabel === 'closed_settled' ||
          workflow?.closureLabel === 'closed_unsettled'
        ? 'closed'
        : seed.stage;
    const tagParts: string[] = [];
    if (seed.postJudgmentTag) tagParts.push(seed.postJudgmentTag);
    if (workflow?.judgmentOutcome?.unsupportedTag) {
      tagParts.push(`部分胜诉保留「${workflow.judgmentOutcome.unsupportedTag}」`);
    }
    if (workflow?.globalExceptions && workflow.globalExceptions.length > 0) {
      const latestEx = workflow.globalExceptions[0];
      tagParts.push(`${latestEx.actorName}提交：${latestEx.summary}`);
    }
    return {
      ...seed,
      stage: liveStage,
      recoveredAmount: seed.recoveredAmount + confirmedPoolAmount,
      enforcement:
        workflow?.closureLabel === 'terminated_reward_pool'
          ? '终本转 501 悬赏池（不做周期监控·保留债权余额）'
          : seed.enforcement,
      postJudgmentTag: tagParts.length > 0 ? tagParts.join(' · ') : undefined,
      currentStep: activeStep?.title ?? seed.currentStep,
      priority: workflow?.priority ?? seed.priority,
      riskLevel: workflow?.anomaly?.active ? '高' : seed.riskLevel,
      relatedCount: Math.max(0, related.count - 1),
      relatedAmount: Math.max(0, related.amount - seed.claimAmount),
    };
  });

  // 准入批准的合同会即时成案，这类案件没有 CaseSeed，按合同 + 在办流程合成一行。
  const seeded = new Set(
    CASE_SEEDS.map((seed) => seed.workflowId).filter((id): id is string => Boolean(id)),
  );
  contractsStore
    .filter((contract) => contract.caseWorkflowId && !seeded.has(contract.caseWorkflowId))
    .forEach((contract) => {
      const workflowId = contract.caseWorkflowId as string;
      const workflow = byId.get(workflowId);
      const activeStep = workflow?.steps.find((step) => step.status === 'active');
      const related = ledger.get(contract.customer) ?? { count: 1, amount: contract.principal };
      rows.push({
        id: `case-${workflowId}`,
        code: workflow?.code ?? workflowId,
        title: `${contract.customer} ${wan(contract.principal)} 万${contract.contractName}纠纷`,
        debtor: contract.customer,
        contractCode: contract.code,
        claimAmount: contract.principal,
        recoveredAmount: 0,
        costAmount: contract.costEstimate,
        court: contract.jurisdiction,
        lawFirm: '待指派 · 准入评审中',
        litigationType: '总部诉讼',
        region: regionOfCourt(contract.jurisdiction),
        stage: 'filing',
        riskLevel: workflow?.anomaly?.active ? '高' : '低',
        priority: workflow?.priority ?? '高优',
        currentStep: activeStep?.title ?? '立案申请与用印',
        owner: activeStep?.assigneeName ?? contract.owner,
        dwellDays: 0,
        expectedDays: 20,
        workflowId,
        relatedCount: Math.max(0, related.count - 1),
        relatedAmount: Math.max(0, related.amount - contract.principal),
      });
    });

  return rows.sort((a, b) => {
    if (Boolean(a.archived) !== Boolean(b.archived)) return a.archived ? 1 : -1;
    if (a.stage !== b.stage) return STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage);
    return b.dwellDays - a.dwellDays;
  });
}

export function getLegalCollections(workflows: WorkflowItem[] = []): LegalCollectionRow[] {
  const byId = new Map(workflows.map((wf) => [wf.id, wf]));
  return getLegalCases(workflows)
    .filter((row) => row.judgmentAmount && row.judgmentAmount > 0)
    .map((row) => {
      const plan = COLLECTION_PLAN[row.id] ?? {
        measure: '按判决履行',
        lastPaymentAt: null,
        nextPlanAt: null,
        nextPlanAmount: 0,
      };
      const live = row.workflowId ? byId.get(row.workflowId) : undefined;
      const confirmedPlans = (live?.paymentAllocations ?? []).filter((p) => p.financeConfirmed);
      const unclaimedTotal = confirmedPlans.reduce((sum, p) => sum + p.suspenseUnclaimedAmount, 0);
      const active025 = (live?.revenueAdjustments ?? []).find((r) => !r.rolledBack);
      const measureParts = [plan.measure];
      if (confirmedPlans.length > 0) {
        measureParts.push(
          unclaimedTotal > 0
            ? `020 老合同优先已入账（待认领 ¥${unclaimedTotal.toLocaleString()}）`
            : '020 老合同优先已入账'
        );
      }
      if (active025) {
        measureParts.push(`025 负欠款已自动转违约金 ¥${active025.transferredPenalty.toLocaleString()}`);
      }
      if (live?.anomaly?.active) {
        measureParts.push('待处置预警');
      }
      return {
        workflowId: row.workflowId,
        code: row.code,
        debtor: row.debtor,
        judgmentAmount: row.judgmentAmount ?? 0,
        recoveredAmount: row.recoveredAmount,
        lastPaymentAt: plan.lastPaymentAt,
        nextPlanAt: plan.nextPlanAt,
        nextPlanAmount: plan.nextPlanAmount,
        measure: measureParts.join(' · '),
        stage: row.stage,
      };
    })
    .sort((a, b) => b.judgmentAmount - b.recoveredAmount - (a.judgmentAmount - a.recoveredAmount));
}

const RISK_WEIGHT: Record<LegalRiskItem['level'], number> = { 高: 0, 中: 1, 低: 2 };

export function getLegalRisks(workflows: WorkflowItem[] = []): LegalRiskItem[] {
  const cases = getLegalCases(workflows);
  const risks: LegalRiskItem[] = [];

  for (const contract of contractsStore) {
    if (contract.decision || contract.advice === 'sued' || contract.limitationDaysLeft > 180) continue;
    risks.push({
      id: `rk-lim-${contract.id}`,
      type: 'limitation',
      level: contract.limitationDaysLeft <= 90 ? '高' : '中',
      subject: contract.customer,
      detail: `诉讼时效剩余 ${contract.limitationDaysLeft} 天，标的 ${wan(contract.principal)} 万`,
      owner: contract.owner,
      days: contract.limitationDaysLeft,
      action: '起诉并同步申请财产保全',
    });
  }

  for (const contract of contractsStore) {
    if (contract.decision || contract.evidenceGaps.length < 2) continue;
    risks.push({
      id: `rk-evd-${contract.id}`,
      type: 'evidence',
      level: contract.evidenceGaps.length >= 3 ? '高' : '中',
      subject: contract.customer,
      detail: `缺 ${contract.evidenceGaps.join('、')}，证据分 ${contract.evidenceScore}`,
      owner: contract.owner,
      days: contract.overdueDays,
      action: '补签收凭证并重新对账',
    });
  }

  for (const row of cases) {
    if (row.archived || row.stage === 'closed') continue;
    if (row.dwellDays > row.expectedDays * 2) {
      risks.push({
        id: `rk-dwell-${row.id}`,
        type: 'dwell',
        level: row.dwellDays > row.expectedDays * 3 ? '高' : '中',
        subject: row.debtor,
        detail: `「${row.currentStep}」已停 ${row.dwellDays} 天，超期 ${row.dwellDays - row.expectedDays} 天`,
        owner: row.owner,
        days: row.dwellDays,
        action: '催办责任人或回退补正',
        workflowId: row.workflowId,
      });
    }
  }

  for (const row of cases) {
    if (row.stage !== 'enforcement' && row.stage !== 'terminated') continue;
    if (!row.judgmentAmount) continue;
    const rate = Math.round((row.recoveredAmount / row.judgmentAmount) * 100);
    if (row.stage === 'terminated' || rate < 40) {
      risks.push({
        id: `rk-enf-${row.id}`,
        type: 'enforcement',
        level: row.stage === 'terminated' ? '高' : '中',
        subject: row.debtor,
        detail: `回收率 ${rate}%，未回 ${wan(row.judgmentAmount - row.recoveredAmount)} 万`,
        owner: row.owner,
        days: row.dwellDays,
        action: row.enforcement ?? '排查财产线索并申请恢复执行',
        workflowId: row.workflowId,
      });
    }
  }

  for (const row of cases) {
    if (row.archived || row.claimAmount === 0) continue;
    const ratio = row.costAmount / row.claimAmount;
    if (ratio < 0.02) continue;
    risks.push({
      id: `rk-cost-${row.id}`,
      type: 'cost',
      level: ratio >= 0.03 ? '中' : '低',
      subject: row.debtor,
      detail: `已发生费用 ${wan(row.costAmount)} 万，占标的 ${(ratio * 100).toFixed(1)}%`,
      owner: row.owner,
      days: row.dwellDays,
      action: '复核费用预算与律所计费口径',
      workflowId: row.workflowId,
    });
  }

  const counsel = new Map<string, number>();
  for (const row of cases) {
    if (row.archived) continue;
    counsel.set(row.lawFirm, (counsel.get(row.lawFirm) ?? 0) + 1);
  }
  for (const [firm, count] of counsel) {
    if (count < 4) continue;
    risks.push({
      id: `rk-counsel-${firm}`,
      type: 'counsel',
      level: '中',
      subject: firm,
      detail: `承接在办 ${count} 件，占在办案件 ${Math.round((count / cases.filter((r) => !r.archived).length) * 100)}%`,
      owner: '陈岚',
      days: 0,
      action: '启动第二家律所比价，分散代理风险',
    });
  }

  for (const wf of workflows) {
    const postHearingWithdraw = (wf.globalExceptions ?? []).find(
      (ex) => ex.kind === 'withdraw_suit' && ex.lawyerConsentRequired
    );
    if (postHearingWithdraw) {
      risks.push({
        id: `rk-ex-withdraw-${wf.id}`,
        type: 'counsel',
        level: '高',
        subject: wf.title,
        detail: `${postHearingWithdraw.actorName} 提交已开庭撤诉，须取得代理律师同意且涉律师费`,
        owner: postHearingWithdraw.actorName,
        days: 0,
        action: '核实律师书面同意与律师费结算口径（T04）',
        workflowId: wf.id,
      });
    }
    if (wf.anomaly?.active && wf.anomaly.title.includes('012 缴费前校验')) {
      risks.push({
        id: `rk-fee012-${wf.id}`,
        type: 'cost',
        level: '高',
        subject: wf.title,
        detail: wf.anomaly.detail || '012 缴费前校验拦截：系统欠款已归零，已停缴提醒审批人与律师',
        owner: '诉讼专员',
        days: 0,
        action: '请审批人决定是否停止缴费并同步负责律师',
        workflowId: wf.id,
      });
    }
  }

  return risks.sort((a, b) => RISK_WEIGHT[a.level] - RISK_WEIGHT[b.level] || a.days - b.days);
}

export const LEGAL_CALIBER_RULES: LegalCaliberRule[] = [
  {
    id: 'cal-6000',
    scope: '分诊 + 加签',
    rule: '6000 阈值按同案减免后欠款合计判定',
    status: '已定',
    detail: '入口一法务 <6,000 转总部法务加签（不通过直接作废，不自动转门店）；入口二 <6,000 转门店自诉+002店长审批，≥6,000 直连 003 派所。',
  },
  {
    id: 'cal-910',
    scope: '279 / 280 到期',
    rule: '910 自然日只看合同时间不重算',
    status: '已定',
    detail: '按同一案件最后一笔退场单签署日起算 910 自然日强制发起；发律师函、催收动作均不刷新两年半倒计时。',
  },
  {
    id: 'cal-firm',
    scope: '003 律所派单',
    rule: '区域内四维评分 + 第一志愿轮转',
    status: '已定',
    detail: '效果 = 产出×0.5 + 效率×0.3 + 风险×0.2；回款无法计算用积压反向替代标「口径降级」，效率样本 <30 条权重归一不填 0。',
  },
  {
    id: 'cal-judgment',
    scope: '014 / 判决链',
    rule: '判决后 20 天强执 · 调解书另立时间轴',
    status: '已定',
    detail: '判决书从载明日期起算 20 天提醒强执；调解书不走 20 天，按约定还款日+3天缓冲，提前还款即截断。',
  },
  {
    id: 'cal-terminated',
    scope: '023 终本口径',
    rule: '终本不灭债权 · 直接流入 501 悬赏池',
    status: '已定',
    detail: '终本不做周期监控，有新线索再介入；余额、法律状态与费用全部保留，严禁标记经营结清。',
  },
  {
    id: 'cal-revenue',
    scope: '016 / 025 业财',
    rule: '欠款为负（<0）转违约金 · 多余诉讼费记退费',
    status: '已定',
    detail: '025 仅在监测到系统欠款 <0 时由 Agent 后台直接调账（免事前审批、支持按案回滚）；多余诉讼费退回记「退费」，不是合同回款。',
  },
  {
    id: 'cal-024',
    scope: '024 结案红线',
    rule: '律师先说系统再动 · 直接写回',
    status: '已定',
    detail: '严禁因系统欠款归零自动结案；结案状态直接写回（不走阶段更新申请单），状态标签与账务分支严格解耦。',
  },
  {
    id: 'cal-wechat',
    scope: '微信群边界',
    rule: '群只做提醒不存资料 · 口头不算事实',
    status: '已定',
    detail: '微信群仅作提醒与轻量跳转，不存正式资料，群内口头确认不算事实；正式凭证与操作须回擎天智流/法务系统留痕。',
  },
  {
    id: 'cal-500',
    scope: '121 败诉减免',
    rule: '500/502 减免与分摊暂无规则',
    status: '待确认',
    detail: '只推送单据与金额、一律人工审批；门店责任分摊比例待销管制度明确。',
  },
  {
    id: 'cal-030',
    scope: '030 门店垫付',
    rule: '门店轨诉讼费垫付归属待厘清',
    status: '待确认',
    detail: '法务主轨（012）由律所垫付；门店快轨（030）无律所，暂按门店/业务经理垫付记录。',
  },
  {
    id: 'cal-t04',
    scope: '全局例外 / T04',
    rule: '撤诉由人发起 · 回款撤诉合并结清待确认',
    status: '待确认',
    detail: '撤诉/随时回款/退费/用印均由人随时发起、Agent 校验留痕；已开庭撤诉须律师同意；T04 合并结清口径待确认。',
  },
];

export function getLegalOverview(workflows: WorkflowItem[] = []): LegalOverviewPayload {
  const cases = getLegalCases(workflows);
  const live = cases.filter((row) => !row.archived);
  const inFlight = live
    .filter((row) => row.stage !== 'terminated' && row.stage !== 'closed')
    .reduce((sum, row) => sum + Math.max(0, row.claimAmount - row.recoveredAmount), 0);
  const terminated = cases
    .filter((row) => row.stage === 'terminated')
    .reduce((sum, row) => sum + Math.max(0, row.claimAmount - row.recoveredAmount), 0);
  const preLitigation = contractsStore
    .filter((contract) => contract.advice !== 'sued')
    .reduce((sum, contract) => sum + contract.principal, 0);
  const judged = cases.reduce((sum, row) => sum + (row.judgmentAmount ?? 0), 0);
  // 回款率只对已判决案件成立：未判决的零星到账不计入判决回款口径。
  const recovered = cases
    .filter((row) => (row.judgmentAmount ?? 0) > 0)
    .reduce((sum, row) => sum + row.recoveredAmount, 0);
  const plan = TREND_PLAN.reduce((sum, value) => sum + value, 0);

  const stages: LegalStageBucket[] = STAGE_ORDER.map((stage) => {
    const rows = live.filter((row) => row.stage === stage);
    return {
      stage,
      label: STAGE_LABEL[stage],
      count: rows.length,
      amount: rows.reduce((sum, row) => sum + row.claimAmount, 0),
      overdue: rows.filter((row) => row.dwellDays > row.expectedDays && row.stage !== 'closed').length,
      avgDwellDays: rows.length ? Math.round(rows.reduce((sum, row) => sum + row.dwellDays, 0) / rows.length) : 0,
    };
  });

  const limitationRows = contractsStore.filter(
    (contract) =>
      !contract.decision && contract.advice !== 'sued' && contract.limitationDaysLeft <= 180,
  );
  const limitation = {
    count: limitationRows.length,
    amount: limitationRows.reduce((sum, contract) => sum + contract.principal, 0),
    minDays: limitationRows.reduce((min, contract) => Math.min(min, contract.limitationDaysLeft), 9999),
  };

  const mandatory = contractsStore.filter((c) => c.advice === 'mandatory' && !c.decision);
  const decisions = listDecisions();

  return {
    exposure: {
      total: inFlight + preLitigation + terminated,
      inFlight,
      preLitigation,
      terminated,
    },
    recovery: {
      recovered,
      judged,
      rate: judged ? Math.round((recovered / judged) * 1000) / 10 : 0,
      plan,
      gap: Math.max(0, plan - recovered),
    },
    pendingDecisions: decisions.length,
    avgCloseDays: AVG_CLOSE_DAYS,
    limitation,
    stages,
    decisions,
    risks: getLegalRisks(workflows),
    trend: MONTHS.map((month, index) => ({
      month,
      recovered: TREND_RECOVERED[index],
      plan: TREND_PLAN[index],
    })),
    digest:
      mandatory.length > 0
        ? `${mandatory.length} 件强制起诉待批（合计 ${wan(
            mandatory.reduce((sum, contract) => sum + contract.principal, 0),
          )} 万），最早时效仅剩 ${limitation.minDays} 天；瑞成物流和解缺口 107 万待决。`
        : `本季度无强制起诉积压，回款缺口 ${wan(plan - recovered)} 万，时效临界 ${limitation.count} 件。`,
    caliberRules: LEGAL_CALIBER_RULES,
  };
}

// ---------------------------------------------------------------------------
// 成案：总监批准起诉后，用同一套流程引擎开一条新案件实例，而不是另起一套列表。
// ---------------------------------------------------------------------------

const LEGAL_AGENT_META = {
  agentId: 'agent-counsel',
  name: '小律',
  title: '律所筛选与派单 SuperAgent',
  processType: '商事诉讼追偿流程',
  persona: '在合同准入通过后接管律所筛选派单、立案举证、用印归档与执行回款，逐站留痕并对停滞自动预警。',
  quickPrompts: ['本案当前卡在哪一站？', '证据还缺哪些材料？', '下一步该谁做什么？'],
};

export function buildIntakeBlueprint(args: {
  contract: LegalContract;
  id: string;
  code: string;
}): WorkflowItem {
  const { contract, id, code } = args;
  const deductedArrearsAmount = contract.deductedArrears ?? contract.principal;
  const isAuto910 = contract.advice === 'mandatory' || contract.overdueDays >= 730;
  const litigationEntry = isAuto910 ? 'entry_2_auto_910d' : 'entry_1_manual';
  const triageDecision = evaluateLitigationTriage({
    entry: litigationEntry,
    track: 'legal',
    deductedArrearsAmount,
  });
  const isStoreTrack = triageDecision.track === 'store';
  const needsAddSign = triageDecision.requiresLegalAddSign;

  const steps: WorkflowStep[] = [
    {
      id: `${id}-s1`,
      index: 1,
      stageTag: isAuto910 ? '279 · 入口二到期建案' : '001 · 入口一发起',
      title: isAuto910 ? '系统自动建案与 6000 分诊' : '发起诉讼申请与 002 店长审批',
      nodeType: 'AI',
      assigneeName: '小律 AI 引擎',
      assigneeRole: 'SuperAgent',
      ownerUserId: 'emp-lin',
      isMyStep: false,
      status: 'completed',
      completedAt: '刚刚',
      durationLabel: '12 分钟',
      expectedHours: 24,
      slaHint: 'AI 自动完成',
      onRejectBehavior: 'void_application',
      triageGate: '6000_threshold',
      outputSummary: `${triageDecision.reason}（减免后欠款 ¥${deductedArrearsAmount.toLocaleString()}，逾期 ${contract.overdueDays} 天，命中 ${contract.triggers.join('/') || '规则分诊'}）。`,
    },
    {
      id: `${id}-s2`,
      index: 2,
      stageTag: needsAddSign
        ? '6000 分诊 · 法务加签'
        : isStoreTrack
          ? '026–028 · 门店快轨用印'
          : '003–009 · 派所取证与用印',
      title: needsAddSign
        ? '法务专员加签复核'
        : isStoreTrack
          ? '门店起诉助手与用印申请'
          : '派所取证、用印与立案准备',
      nodeType: 'HUMAN',
      assigneeName: needsAddSign ? '陈岚' : '林知远',
      assigneeRole: needsAddSign ? '总部法务专员（<6000 把关）' : '总部诉讼专员',
      ownerUserId: needsAddSign ? 'emp-chen' : 'emp-lin',
      isMyStep: !needsAddSign,
      status: needsAddSign ? 'awaiting_approval' : 'active',
      dwellHours: 0,
      expectedHours: 48,
      slaHint: needsAddSign ? '待法务加签把关' : '用印完成寄出起算 60 天立案',
      onRejectBehavior: needsAddSign ? 'void_application' : undefined,
      isAddedSign: needsAddSign ? 'pre' : undefined,
      humanTask: needsAddSign
        ? '案件减免后系统欠款合计 < ¥6,000，评估是否投入律师费走法务主轨（不通过直接作废，不自动转门店）'
        : '按 003 区域四维评分派所并微信告知合同编号+被告名；009 用印须附待盖章文件与份数，寄出起算 60 天立案 SLA',
    },
    {
      id: `${id}-s3`,
      index: 3,
      stageTag: '010–011 · 立案门禁与法院审查',
      title: '法院立案申请与审核受理',
      nodeType: 'HUMAN',
      assigneeName: '林知远',
      assigneeRole: '总部诉讼专员协同律所',
      ownerUserId: 'emp-lin',
      isMyStep: true,
      status: 'pending',
      expectedHours: 120,
      slaHint: 'G03 齐备 + G04 金额一致门禁',
      humanTask: `向${contract.jurisdiction}提交 5 项必交材料；网审截图先更「已建案待受理」，资料不符原案重提，管辖不符关案重建`,
    },
    {
      id: `${id}-s4`,
      index: 4,
      stageTag: '012–013 · 缴费校验与传票归档',
      title: '诉讼费校验缴纳与传票接收',
      nodeType: 'AI_HUMAN',
      assigneeName: '小印 AI + 林知远',
      assigneeRole: 'SuperAgent + 总部诉讼专员',
      ownerUserId: 'emp-lin',
      isMyStep: true,
      status: 'pending',
      expectedHours: 168,
      slaHint: '缴费前核验欠款 · 传票仅附件',
      aiRoleTask: '012 缴费前校验系统欠款（已回款停缴提醒审批人），律师费与诉讼费分审走 111；013 只传传票附件不设手填开庭时间',
    },
    {
      id: `${id}-s5`,
      index: 5,
      stageTag: '014 · 审理判决（180天跟进）',
      title: '法院审理判决与分流',
      nodeType: 'HUMAN',
      assigneeName: '林知远',
      assigneeRole: '总部诉讼专员协同律所',
      ownerUserId: 'emp-lin',
      isMyStep: true,
      status: 'pending',
      expectedHours: 480,
      slaHint: '立案→判决 180 天',
      humanTask: '判决/调解统一记 014 并取文书载明日期；败诉 121 推 500/502 人工审批，部分胜诉未支持债权标「裁判未支持」',
    },
    {
      id: `${id}-s6`,
      index: 6,
      stageTag: '015–022 · 回款与强制执行',
      title: '回款监测与强制执行处置',
      nodeType: 'AI_HUMAN',
      assigneeName: '小程 AI + 陈岚',
      assigneeRole: 'SuperAgent + 总部法务',
      ownerUserId: 'emp-chen',
      isMyStep: false,
      status: 'pending',
      expectedHours: 336,
      slaHint: '判决 20 天 / 调解约定+3 天',
      aiRoleTask: '监测到账即推律师；判决 20 天（调解约定还款日+3 天缓冲）提醒律所在法院小程序提交 021 强执，终本 023 入 501 悬赏池不灭债权',
    },
    {
      id: `${id}-s7`,
      index: 7,
      stageTag: '020–025 · 领款核销与结案调账',
      title: '老合同优先领款、结案与营收调账',
      nodeType: 'HUMAN',
      assigneeName: '顾明远',
      assigneeRole: '财务专员',
      ownerUserId: 'emp-gu',
      isMyStep: false,
      status: 'pending',
      expectedHours: 720,
      slaHint: '唯一键防重 · 律师反馈触发 024',
      humanTask: '020 按老合同优先拆分且金额守恒；024 必须由律师反馈触发并直接写回（严禁欠款归零自动结案）；025 负欠款自动转违约金可回滚',
    },
  ];

  return {
    id,
    code,
    title: `${contract.customer} ${wan(contract.principal)} 万货款诉讼追偿案`,
    category: '诉讼追偿',
    stage: needsAddSign ? 'awaiting_approval' : 'pending_action',
    priority: contract.score >= 90 ? '紧急' : '高优',
    slaRemainingText: needsAddSign ? '6000 分诊拦截 · 待法务加签' : '用印寄出起算 60 天立案',
    slaState: 'normal',
    currentStageDwellHours: 0,
    avgExpectedStageHours: 48,
    updatedAt: '刚刚',
    litigationEntry,
    litigationTrack: triageDecision.track,
    triggerSource: isAuto910 ? '280_910d_expiry' : undefined,
    deductedArrearsAmount,
    triageDecision,
    linkedContracts: [
      {
        contractCode: contract.code,
        contractName: contract.contractName,
        signedDate: '2024-06-01',
        salesAmount: contract.principal,
        preDeductionArrears: contract.principal,
        deductedArrears: deductedArrearsAmount,
        jurisdiction: contract.jurisdiction,
      },
    ],
    supplementCount: 0,
    instanceSummary: `由合同 ${contract.code} 按真实诉讼规则成案：${triageDecision.reason} 管辖 ${contract.jurisdiction}。`,
    superAgent: LEGAL_AGENT_META,
    steps,
    metrics: [
      { label: '减免后欠款合计', value: `¥${deductedArrearsAmount.toLocaleString()}` },
      { label: '6000 分诊', value: triageDecision.outcome === 'legal_add_sign' ? '<6000 法务加签' : '≥6000 直连 003' },
      { label: '预计回收率', value: `${contract.recoveryRate}%` },
      { label: '诉讼成本', value: `${wan(contract.costEstimate)} 万` },
    ],
    anomaly: null,
    h5Fields: [],
    autoReminderLog: [`${contract.code} 经总监批准起诉并按 6000 分诊规则成案（${triageDecision.outcome}）。`],
  };
}

// ---------------------------------------------------------------------------
// 律所与费用：003 律所四维评分（区域内百分位）+ 第一志愿派单 + 费用口径，不做律所管理。
// ---------------------------------------------------------------------------

export interface FirmScoreInput {
  region: string;
  firstChoiceOrder: number;
  /** 积压率区域百分位（0–100，待起诉/诉讼中/已判决滞留占比） */
  backlogRate: number;
  /** 区域内案件份额百分位（0–100） */
  caseShareRate: number;
  /** 回款率百分位（0–100） */
  recoveryRatePct: number;
  /** 结清率百分位（0–100） */
  closureRatePct: number;
  /** 回款率是否可计算；不可计算时用积压占比反向替代并标「口径降级」 */
  recoveryCalculable: boolean;
  /** 分配→立案天数中位数反向百分位（0–100，越快越高） */
  assignToFileDaysPct: number;
  /** 立案→结案天数中位数反向百分位（0–100，越快越高） */
  fileToCloseDaysPct: number;
  /** 效率分样本量；< 30 条时不计入效率分，剩余权重归一，不填 0 分 */
  efficiencySampleCount: number;
  /** 剩余时效为负的超期率反向百分位（0–100，越低得分越高） */
  overdueRateReversePct: number;
  /** 已终本占比反向百分位（0–100，越低得分越高） */
  terminatedRateReversePct: number;
  dispatchNotes?: string[];
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

const QUADRANT_META: Record<FirmQuadrant, { label: string; action: string }> = {
  core_main: { label: '核心主力', action: '保持现有分配' },
  high_load_low_eff: { label: '高负荷低效', action: '优先干预·暂停新增' },
  efficient_idle: { label: '高效空闲', action: '可加派案件' },
  low_eff_watch: { label: '低效待观察', action: '季度复核' },
};

/**
 * 003 自动分配律所四维评分算法（已定口径）：
 * - 负荷 = 积压率 60% + 案件份额 40%
 * - 产出 = 回款率 70% + 结清率 30%（回款率不可算时用积压占比反向替代并标「口径降级」）
 * - 效率 = (分配→立案反向百分位 50% + 立案→结案反向百分位 50%)，样本 <30 条不计入（null）
 * - 风险 = 超期率反向 50% + 终本率反向 50%
 * - 效果 = 产出×0.5 + 效率×0.3 + 风险×0.2（效率缺失时剩余权重归一：产出 5/7、风险 2/7）
 */
export function evaluateFirmFourDimScore(input: FirmScoreInput): FirmScoringDetail {
  const loadScore = clampScore(input.backlogRate * 0.6 + input.caseShareRate * 0.4);
  const outputDegraded = !input.recoveryCalculable;
  const outputScore = outputDegraded
    ? clampScore(100 - input.backlogRate)
    : clampScore(input.recoveryRatePct * 0.7 + input.closureRatePct * 0.3);

  const hasEfficiency = input.efficiencySampleCount >= 30;
  const efficiencyScore = hasEfficiency
    ? clampScore(input.assignToFileDaysPct * 0.5 + input.fileToCloseDaysPct * 0.5)
    : null;
  const riskScore = clampScore(
    input.overdueRateReversePct * 0.5 + input.terminatedRateReversePct * 0.5,
  );

  const normalizedWeights = hasEfficiency
    ? { output: 0.5, efficiency: 0.3, risk: 0.2 }
    : {
        output: Math.round((0.5 / 0.7) * 1000) / 1000,
        efficiency: 0,
        risk: Math.round((0.2 / 0.7) * 1000) / 1000,
      };

  const effectScore = clampScore(
    outputScore * normalizedWeights.output +
      (efficiencyScore ?? 0) * normalizedWeights.efficiency +
      riskScore * normalizedWeights.risk,
  );

  const quadrant: FirmQuadrant =
    loadScore >= 50
      ? effectScore >= 50
        ? 'core_main'
        : 'high_load_low_eff'
      : effectScore >= 50
        ? 'efficient_idle'
        : 'low_eff_watch';

  const notes = [...(input.dispatchNotes ?? [])];
  if (outputDegraded) {
    notes.unshift('口径降级：回款率暂无有效已判样本，已用积压占比反向替代产出分');
  }
  if (!hasEfficiency) {
    notes.unshift(
      `效率样本 ${input.efficiencySampleCount} 条（<30 条阈值），不计入效率分并已将产出/风险权重归一，不填 0 分`,
    );
  }

  return {
    region: input.region,
    firstChoiceOrder: input.firstChoiceOrder,
    loadScore,
    backlogRate: input.backlogRate,
    caseShareRate: input.caseShareRate,
    outputScore,
    outputDegraded,
    efficiencyScore,
    efficiencySampleCount: input.efficiencySampleCount,
    riskScore,
    effectScore,
    normalizedWeights,
    quadrant,
    quadrantLabel: QUADRANT_META[quadrant].label,
    quadrantAction: QUADRANT_META[quadrant].action,
    dispatchNotes: notes,
  };
}

const FIRM_META: Record<
  string,
  {
    partner: string;
    feeModel: string;
    rating: 'A' | 'B' | 'C';
    onTimeRate: number;
    feeBudget: number;
    scoreInput: FirmScoreInput;
  }
> = {
  之江律师事务所: {
    partner: '王启明',
    feeModel: '固定费 + 风险提成',
    rating: 'A',
    onTimeRate: 92,
    feeBudget: 420000,
    scoreInput: {
      region: '浙江',
      firstChoiceOrder: 1,
      backlogRate: 68,
      caseShareRate: 62,
      recoveryRatePct: 78,
      closureRatePct: 76,
      recoveryCalculable: true,
      assignToFileDaysPct: 84,
      fileToCloseDaysPct: 80,
      efficiencySampleCount: 64,
      overdueRateReversePct: 78,
      terminatedRateReversePct: 82,
      dispatchNotes: ['浙江区域第一志愿主责律所 · 履行地与门店不一致时按履行地选所并交专员确认'],
    },
  },
  沪衡律师事务所: {
    partner: '周令仪',
    feeModel: '计时收费',
    rating: 'B',
    onTimeRate: 74,
    feeBudget: 180000,
    scoreInput: {
      region: '上海',
      firstChoiceOrder: 1,
      backlogRate: 82,
      caseShareRate: 55,
      recoveryRatePct: 0,
      closureRatePct: 0,
      recoveryCalculable: false,
      assignToFileDaysPct: 38,
      fileToCloseDaysPct: 40,
      efficiencySampleCount: 34,
      overdueRateReversePct: 32,
      terminatedRateReversePct: 50,
      dispatchNotes: ['上海区域仅此主责律所、无备选：新案按规则在主责律所排队等待，不另找备选'],
    },
  },
  京衡律师事务所: {
    partner: '许敬川',
    feeModel: '固定费 + 胜诉奖励',
    rating: 'B',
    onTimeRate: 81,
    feeBudget: 120000,
    scoreInput: {
      region: '浙江',
      firstChoiceOrder: 2,
      backlogRate: 28,
      caseShareRate: 24,
      recoveryRatePct: 88,
      closureRatePct: 84,
      recoveryCalculable: true,
      assignToFileDaysPct: 75,
      fileToCloseDaysPct: 72,
      efficiencySampleCount: 22,
      overdueRateReversePct: 82,
      terminatedRateReversePct: 86,
      dispatchNotes: ['浙江第二志愿顺延承接所 · 一轮派不下去或主力分流时自动顺延'],
    },
  },
  瓯越律师事务所: {
    partner: '林慕之',
    feeModel: '风险代理',
    rating: 'C',
    onTimeRate: 63,
    feeBudget: 90000,
    scoreInput: {
      region: '浙江',
      firstChoiceOrder: 3,
      backlogRate: 44,
      caseShareRate: 18,
      recoveryRatePct: 26,
      closureRatePct: 34,
      recoveryCalculable: true,
      assignToFileDaysPct: 48,
      fileToCloseDaysPct: 42,
      efficiencySampleCount: 38,
      overdueRateReversePct: 46,
      terminatedRateReversePct: 22,
      dispatchNotes: ['终本占比偏高 · 进入季度复核队列'],
    },
  },
};

// 个别案件的预算封顶已经谈定，其余按实际费用上浮 15% 作为预算参考。
const FEE_BUDGET: Record<string, number> = {
  'CASE-2025-0918': 88000,
  'CASE-2026-1204': 105000,
  'CASE-2026-1201': 66000,
};

export function getLegalFirms(workflows: WorkflowItem[] = []): LegalFirmPayload {
  const cases = getLegalCases(workflows).filter((row) => !row.archived && row.stage !== 'closed');
  const totalAmount = cases.reduce((sum, row) => sum + row.claimAmount, 0);
  const names = Array.from(new Set(cases.map((row) => row.lawFirm)));
  const firms: LegalFirmRow[] = names
    .map((name) => {
      const meta = FIRM_META[name] ?? {
        partner: '待指派',
        feeModel: '待定',
        rating: 'C' as const,
        onTimeRate: 0,
        feeBudget: 0,
        scoreInput: {
          region: '浙江',
          firstChoiceOrder: 99,
          backlogRate: 50,
          caseShareRate: 0,
          recoveryRatePct: 0,
          closureRatePct: 0,
          recoveryCalculable: false,
          assignToFileDaysPct: 50,
          fileToCloseDaysPct: 50,
          efficiencySampleCount: 0,
          overdueRateReversePct: 50,
          terminatedRateReversePct: 50,
        },
      };
      const own = cases.filter((row) => row.lawFirm === name);
      const amount = own.reduce((sum, row) => sum + row.claimAmount, 0);
      const recovered = own.reduce((sum, row) => sum + row.recoveredAmount, 0);
      const feeSpent = own.reduce((sum, row) => sum + row.costAmount, 0);
      return {
        name,
        partner: meta.partner,
        feeModel: meta.feeModel,
        rating: meta.rating,
        openCount: own.length,
        amount,
        recovered,
        feeSpent,
        feeBudget: meta.feeBudget,
        feeRate: amount > 0 ? Math.round((feeSpent / amount) * 1000) / 10 : 0,
        onTimeRate: meta.onTimeRate,
        avgDays: Math.round(own.reduce((sum, row) => sum + row.dwellDays, 0) / own.length),
        sharePct: totalAmount > 0 ? Math.round((amount / totalAmount) * 1000) / 10 : 0,
        scoring: evaluateFirmFourDimScore(meta.scoreInput),
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const fees: LegalFeeRow[] = cases
    .map((row) => {
      const budget = FEE_BUDGET[row.code] ?? Math.round((row.costAmount * 1.15) / 1000) * 1000;
      const status: LegalFeeRow['status'] = row.costAmount > budget ? '超支' : row.costAmount > budget * 0.9 ? '临界' : '正常';
      return {
        code: row.code,
        debtor: row.debtor,
        firm: row.lawFirm,
        feeModel: FIRM_META[row.lawFirm]?.feeModel ?? '待定',
        claim: row.claimAmount,
        spent: row.costAmount,
        budget,
        status,
        workflowId: row.workflowId,
      };
    })
    .sort((a, b) => b.spent - a.spent);

  const feeSpent = cases.reduce((sum, row) => sum + row.costAmount, 0);
  const feeBudget = firms.reduce((sum, row) => sum + row.feeBudget, 0);
  const weighted = firms.reduce((sum, row) => sum + row.onTimeRate * row.openCount, 0);
  return {
    firms,
    fees,
    dispatchPolicyNotes: [
      '百分位均按区域内 0–100 计算，不跨区域比较；效果 = 产出×0.5 + 效率×0.3 + 风险×0.2（负荷高仅代表忙碌度，不计入效果好坏）。',
      '003 派单按「四维评分 + 第一志愿」轮转：一轮未接或冲突（R7）顺延下一志愿；仅主责无备选时在主责律所排队等待。',
      '合同履行地与门店不一致时，按合同履行地匹配律所，并移交总部诉讼专员确认后发出。',
    ],
    totals: {
      openCount: cases.length,
      amount: totalAmount,
      feeSpent,
      feeBudget,
      feeRate: totalAmount > 0 ? Math.round((feeSpent / totalAmount) * 1000) / 10 : 0,
      topShare: firms[0]?.sharePct ?? 0,
      onTimeRate: cases.length > 0 ? Math.round(weighted / cases.length) : 0,
    },
  };
}

// ---------------------------------------------------------------------------
// 复盘：结案结果与条款缺陷回流，形成风控闭环。
// ---------------------------------------------------------------------------

const RETRO_SEEDS: LegalRetroCase[] = [
  { code: 'CASE-2025-0612', debtor: '瑞和食品', claim: 960000, recovered: 240000, durationDays: 241, outcome: '调解结案', failReason: '无财产线索，执行难', clauseIssues: ['未约定加速到期'], closedAt: '2026-10-18' },
  { code: 'CASE-2025-0451', debtor: '安宁物业', claim: 380000, recovered: 380000, durationDays: 96, outcome: '全额胜诉', clauseIssues: [], closedAt: '2026-08-30' },
  { code: 'CASE-2025-0368', debtor: '维新科技', claim: 720000, recovered: 610000, durationDays: 176, outcome: '部分胜诉', failReason: '证据缺签收单', clauseIssues: ['逾期违约金过低'], closedAt: '2026-07-22' },
  { code: 'CASE-2024-0977', debtor: '中州物流', claim: 1150000, recovered: 0, durationDays: 268, outcome: '败诉', failReason: '印章与授权争议', clauseIssues: ['授权代表约定不明', '管辖约定不利'], closedAt: '2026-05-14' },
  { code: 'CASE-2025-0233', debtor: '恒信商贸', claim: 540000, recovered: 470000, durationDays: 121, outcome: '调解结案', clauseIssues: [], closedAt: '2026-04-02' },
  { code: 'CASE-2025-0142', debtor: '明州建材', claim: 2400000, recovered: 1680000, durationDays: 302, outcome: '部分胜诉', failReason: '证据缺签收单', clauseIssues: ['未约定送达地址', '逾期违约金过低'], closedAt: '2026-02-26' },
  { code: 'CASE-2024-0508', debtor: '东泰电子', claim: 860000, recovered: 860000, durationDays: 158, outcome: '全额胜诉', clauseIssues: [], closedAt: '2025-12-11' },
  { code: 'CASE-2024-0311', debtor: '华远机械', claim: 1420000, recovered: 1350000, durationDays: 214, outcome: '部分胜诉', failReason: '证据缺签收单', clauseIssues: ['逾期违约金过低'], closedAt: '2025-10-09' },
];

const CLAUSE_FIXES: LegalClauseFix[] = [
  { clause: '逾期违约金按日 0.02%（上限 8%）', hitCount: 4, impactAmount: 960000, suggestion: '提到 0.05%/日，上限 24%，并对分期违约设加速到期', status: '待修订' },
  { clause: '担保未约定登记时限', hitCount: 2, impactAmount: 1180000, suggestion: '签约后 5 个工作日内完成抵押登记，未办视为根本违约', status: '待修订' },
  { clause: '未约定送达地址确认条款', hitCount: 3, impactAmount: 620000, suggestion: '附送达地址确认书，约定拒收/退回视为送达', status: '修订中' },
  { clause: '管辖约定为对方所在地法院', hitCount: 3, impactAmount: 280000, suggestion: '改为合同签订地或我方所在地法院', status: '已修订' },
  { clause: '未约定加速到期', hitCount: 2, impactAmount: 540000, suggestion: '加「任一期逾期即全部到期」，并保留单方解除权', status: '已修订' },
];

export function updateClauseFixStatus(
  clause: string,
  status: LegalClauseFix['status'],
): LegalClauseFix {
  const target = CLAUSE_FIXES.find((item) => item.clause === clause);
  if (!target) throw new Error('条款不存在');
  if (!legalState.clauseFixes) legalState.clauseFixes = {};
  legalState.clauseFixes[clause] = status;
  writeState();
  return { ...target, status };
}

export function getLegalRetro(workflows: WorkflowItem[] = []): LegalRetroPayload {
  const cases = [...RETRO_SEEDS].sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1));
  const claimTotal = cases.reduce((sum, row) => sum + row.claim, 0);
  const recoveredTotal = cases.reduce((sum, row) => sum + row.recovered, 0);
  const winCount = cases.filter((row) => row.outcome === '全额胜诉' || row.outcome === '部分胜诉').length;
  const outcomes = ['全额胜诉', '部分胜诉', '调解结案', '败诉'].map((label) => ({
    label,
    count: cases.filter((row) => row.outcome === label).length,
  }));
  const failMap = new Map<string, number>();
  for (const row of cases) {
    if (!row.failReason) continue;
    failMap.set(row.failReason, (failMap.get(row.failReason) ?? 0) + 1);
  }
  const liveSupplementTotal = workflows.reduce(
    (sum, wf) => sum + (wf.supplementCount ?? wf.supplementItems?.length ?? 0),
    0
  );
  if (liveSupplementTotal > 0) {
    failMap.set('007-008 立案前补件往返（计入复盘）', liveSupplementTotal);
  }
  const overrides = legalState.clauseFixes ?? {};
  return {
    closedCount: cases.length,
    winCount,
    winRate: Math.round((winCount / cases.length) * 1000) / 10,
    avgRecoveryRate: Math.round((recoveredTotal / claimTotal) * 1000) / 10,
    avgDurationDays: Math.round(cases.reduce((sum, row) => sum + row.durationDays, 0) / cases.length),
    claimTotal,
    recoveredTotal,
    outcomes,
    failReasons: [...failMap.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    cases,
    clauseFixes: CLAUSE_FIXES.map((item) => ({
      ...item,
      status: overrides[item.clause] ?? item.status,
    })).sort((a, b) => b.impactAmount - a.impactAmount),
  };
}

// ---------------------------------------------------------------------------
// 决策台账：审计与导出，只记录已经发生的动作。
// ---------------------------------------------------------------------------

const LEDGER_ACTION: Record<LegalDecisionAction, string> = {
  sue: '批准起诉',
  defer: '暂缓起诉',
  settle: '转调解',
  write_off: '核销',
};

export function getDecisionLedger(workflows: WorkflowItem[] = []): LegalLedgerRow[] {
  const rows: LegalLedgerRow[] = [];
  for (const contract of contractsStore) {
    if (!contract.decision) continue;
    rows.push({
      at: contract.decision.at,
      kind: '合同准入',
      target: contract.customer + ' · ' + contract.code,
      action: LEDGER_ACTION[contract.decision.action],
      by: contract.decision.by,
      amount: contract.principal,
      note: contract.decision.note ?? '',
      caseCode: contract.caseWorkflowId ?? '',
    });
  }
  for (const [id, entry] of Object.entries(legalState.cases)) {
    const seed = DECISION_SEEDS.find((item) => item.id === id);
    rows.push({
      at: entry.at,
      kind: '待决策审批',
      target: seed?.subject ?? id,
      action: entry.action === 'approve' ? '批准' : '驳回',
      by: entry.by,
      amount: seed?.amount ?? 0,
      note: entry.note ?? '',
      caseCode: seed?.refCode ?? '',
    });
  }
  for (const wf of workflows) {
    for (const ex of wf.globalExceptions ?? []) {
      rows.push({
        at: ex.at,
        kind: '全局例外',
        target: wf.title,
        action: ex.summary,
        by: `${ex.actorName}（本人发起）`,
        amount: wf.deductedArrearsAmount ?? 0,
        note: ex.detail,
        caseCode: wf.code,
      });
    }
    for (const rev of wf.revenueAdjustments ?? []) {
      rows.push({
        at: rev.rolledBack && rev.rolledBackAt ? rev.rolledBackAt : rev.adjustedAt,
        kind: '025 营收调账',
        target: wf.title,
        action: rev.rolledBack ? '按案回滚' : 'Agent 自动转违约金',
        by: rev.agentVersion,
        amount: rev.transferredPenalty,
        note: `原欠款 ¥${rev.originalArrears.toLocaleString()} → 调平 ¥${rev.adjustedArrears}`,
        caseCode: rev.caseCode,
      });
    }
  }
  return rows.sort((a, b) => (a.at < b.at ? 1 : -1));
}


