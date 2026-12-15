import { describe, expect, it } from 'vitest';
import { listWorkflows } from './store';
import {
  buildIntakeBlueprint,
  getLegalCases,
  getLegalCollections,
  getLegalOverview,
  getLegalRisks,
  decideContract,
  getDecisionLedger,
  getLegalFirms,
  getLegalRetro,
  listContracts,
  listDecisions,
  resetLegalState,
  updateClauseFixStatus,
} from './legal';

describe('legal cockpit data', () => {
  const wfs = listWorkflows();
  it('keeps exposure and recovery numbers coherent', () => {
    const o = getLegalOverview(wfs);
    expect(o.exposure.preLitigation + o.exposure.inFlight + o.exposure.terminated).toBe(o.exposure.total);
    expect(o.exposure.preLitigation).toBe(11800000);
    expect(o.exposure.inFlight).toBe(18474200);
    expect(o.exposure.terminated).toBe(3267000);
    expect(o.recovery.judged).toBe(10120000);
    expect(o.recovery.recovered).toBe(4830800);
    expect(Math.round((o.recovery.recovered / o.recovery.judged) * 1000) / 10).toBe(o.recovery.rate);
    expect(o.recovery.rate).toBe(47.7);
    expect(o.recovery.gap).toBe(o.recovery.plan - o.recovery.recovered);
    expect(o.limitation.count).toBe(3);
    expect(o.avgCloseDays).toBe(148);
    expect(o.trend).toHaveLength(12);
    expect(o.decisions.length + o.stages.length).toBeGreaterThan(0);
  });
  it('splits the contract queues', () => {
    expect(listContracts('mandatory')).toHaveLength(3);
    expect(listContracts('recommend')).toHaveLength(4);
    expect(listContracts('pending')).toHaveLength(2);
    expect(listContracts('decided')).toHaveLength(2);
    expect(listContracts('all')).toHaveLength(11);
  });
  it('projects cases, collections and risks', () => {
    const cases = getLegalCases(wfs);
    expect(cases).toHaveLength(12);
    expect(cases[0].riskLevel).toBeDefined();
    expect(getLegalCollections(wfs).length).toBeGreaterThan(0);
    expect(getLegalRisks(wfs).length).toBeGreaterThan(0);
    expect(listDecisions().length).toBe(7);
  });
  it('builds a seven-stop intake blueprint', () => {
    const contract = listContracts('mandatory')[0];
    const wf = buildIntakeBlueprint({ contract, id: 'wf-9901', code: 'CASE-2026-9901' });
    expect(wf.steps).toHaveLength(7);
    expect(wf.code).toBe('CASE-2026-9901');
    expect(wf.steps[0].status).toBe('completed');
  });
  it('projects firm fees and retrospective clauses', () => {
    const firms = getLegalFirms(wfs);
    expect(firms.firms).toHaveLength(4);
    expect(firms.totals.openCount).toBe(8);
    expect(firms.fees.filter((row) => row.status === '超支')).toHaveLength(3);
    const retro = getLegalRetro();
    expect(retro.closedCount).toBe(8);
    expect(retro.winRate).toBe(62.5);
    expect(retro.avgRecoveryRate).toBe(66.3);
    expect(retro.clauseFixes).toHaveLength(5);
    expect(retro.failReasons.length).toBeGreaterThanOrEqual(3);
    expect(getDecisionLedger().length).toBeGreaterThanOrEqual(4);
  });
  it('clears legal decisions and clause fix statuses when the demo data is reset', () => {
    const target = listContracts('mandatory')[0];
    decideContract(target.id, 'sue');
    expect(listContracts('mandatory')).toHaveLength(2);

    const firstClause = getLegalRetro().clauseFixes[0].clause;
    updateClauseFixStatus(firstClause, '已修订');
    expect(getLegalRetro().clauseFixes.find((c) => c.clause === firstClause)?.status).toBe('已修订');

    resetLegalState();
    expect(listContracts('mandatory')).toHaveLength(3);
    expect(listContracts('decided')).toHaveLength(2);
    expect(getLegalRetro().clauseFixes.find((c) => c.clause === firstClause)?.status).toBe('待修订');
  });
});