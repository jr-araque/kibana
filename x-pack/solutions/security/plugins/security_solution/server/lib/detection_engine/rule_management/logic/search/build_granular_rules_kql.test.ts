/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { fromKueryExpression } from '@kbn/es-query';
import { GranularRulesFilter } from '../../../../../../common/api/detection_engine/rule_management';
import { convertRuleSearchTermToKQL } from '../../../../../../common/detection_engine/rule_management/rule_filtering';
import { buildGranularRulesKql } from './build_granular_rules_kql';

describe('buildGranularRulesKql', () => {
  it('returns undefined when filter and search are empty', () => {
    expect(buildGranularRulesKql({ filter: undefined, search: undefined })).toBeUndefined();
    expect(
      buildGranularRulesKql({ filter: { term: '  ', mode: 'KQL' }, search: undefined })
    ).toBeUndefined();
    expect(buildGranularRulesKql({ filter: undefined, search: { term: '' } })).toBeUndefined();
    expect(
      buildGranularRulesKql({ filter: { term: '  ' }, search: { term: '  ' } })
    ).toBeUndefined();
  });

  it('returns only filter when search is absent', () => {
    expect(
      buildGranularRulesKql({
        filter: { term: 'alert.attributes.enabled: true', mode: 'KQL' },
        search: undefined,
      })
    ).toBe('(alert.attributes.enabled: true)');
  });

  it('treats filter.mode as KQL when omitted', () => {
    expect(
      buildGranularRulesKql({
        filter: { term: 'alert.attributes.enabled: true' },
        search: undefined,
      })
    ).toBe('(alert.attributes.enabled: true)');
  });

  it('ANDs filter with legacy search term', () => {
    const kql = buildGranularRulesKql({
      filter: { term: 'alert.attributes.enabled: true', mode: 'KQL' },
      search: { term: 'sql', mode: 'legacy' },
    });
    expect(kql).toBe(`(alert.attributes.enabled: true) AND (${convertRuleSearchTermToKQL('sql')})`);
  });

  it('matches any included tag by default', () => {
    const kql = buildGranularRulesKql({
      filter: GranularRulesFilter.parse({
        mode: 'filters',
        filters: { tags: { include: ['Endpoint', 'Network'] } },
      }),
      search: undefined,
    });

    expect(kql).toBe('alert.attributes.tags: ("Endpoint" OR "Network")');
  });

  it('requires all included tags with match all and treats punctuation as literal', () => {
    const tag = 'Endpoint: "Windows"*';
    const kql = buildGranularRulesKql({
      filter: GranularRulesFilter.parse({
        mode: 'filters',
        filters: { tags: { include: [tag, 'Network'], match: 'all' } },
      }),
      search: undefined,
    });

    expect(fromKueryExpression(kql ?? '')).toMatchObject({
      function: 'and',
      arguments: [
        {
          function: 'is',
          arguments: [
            { value: 'alert.attributes.tags' },
            { type: 'literal', value: tag, isQuoted: true },
          ],
        },
        {
          function: 'is',
          arguments: [{ value: 'alert.attributes.tags' }, { type: 'literal', value: 'Network' }],
        },
      ],
    });
  });

  it('excludes literal tags, including quotes and backslashes', () => {
    expect(
      buildGranularRulesKql({
        filter: GranularRulesFilter.parse({
          mode: 'filters',
          filters: { tags: { exclude: ['a"b', 'c\\d'] } },
        }),
        search: undefined,
      })
    ).toBe('NOT alert.attributes.tags: ("a\\"b" OR "c\\\\d")');
  });

  it.each([
    [{ include: ['enabled'] }, 'alert.attributes.enabled: (true)'],
    [{ include: ['disabled'] }, 'alert.attributes.enabled: (false)'],
    [{ include: ['enabled', 'disabled'] }, 'alert.attributes.enabled: (true OR false)'],
    [{ exclude: ['disabled'] }, 'NOT alert.attributes.enabled: (false)'],
    [{}, undefined],
  ])('translates state %j', (state, expected) => {
    expect(
      buildGranularRulesKql({
        filter: GranularRulesFilter.parse({ mode: 'filters', filters: { state } }),
        search: undefined,
      })
    ).toBe(expected);
  });

  it.each([
    [{ rule_source: { include: ['elastic'] } }, 'alert.attributes.params.immutable: (true)'],
    [{ rule_source: { exclude: ['elastic'] } }, 'NOT alert.attributes.params.immutable: (true)'],
    [
      { last_execution_status: { include: ['failed', 'warning'] } },
      'alert.attributes.lastRun.outcome: ("failed" OR "warning")',
    ],
    [
      { state: { include: ['enabled'] }, rule_source: { include: ['custom'] } },
      'alert.attributes.enabled: (true) AND alert.attributes.params.immutable: (false)',
    ],
  ])('translates option filters %j', (filters, expected) => {
    expect(
      buildGranularRulesKql({
        filter: GranularRulesFilter.parse({ mode: 'filters', filters }),
        search: undefined,
      })
    ).toBe(expected);
  });

  it.each([
    [
      { severity: { include: ['high', 'critical'] } },
      // Alerting rewrites only the first value of `field: (a OR b)` to mapped_params, so each value gets its own field.
      '(alert.attributes.params.severity: "high" OR alert.attributes.params.severity: "critical")',
    ],
    [
      { type: { exclude: ['machine_learning'] } },
      'NOT alert.attributes.params.type: ("machine_learning")',
    ],
    [
      { mitre_tactic: { include: ['TA0005', 'AML.TA0007'] } },
      'alert.attributes.params.threat.tactic.id: ("TA0005" OR "AML.TA0007")',
    ],
    [
      { mitre_technique: { include: ['T1059'] } },
      'alert.attributes.params.threat.technique.id: ("T1059")',
    ],
    [
      { mitre_technique: { include: ['T1059', 'T1059.001'] } },
      '(alert.attributes.params.threat.technique.id: ("T1059") OR alert.attributes.params.threat.technique.subtechnique.id: ("T1059.001"))',
    ],
    [
      { mitre_technique: { exclude: ['AML.T0024.002'] } },
      'NOT alert.attributes.params.threat.technique.subtechnique.id: ("AML.T0024.002")',
    ],
    [{ rule_id: { include: ['a"b'] } }, 'alert.attributes.params.ruleId: ("a\\"b")'],
  ])('translates value filters %j', (filters, expected) => {
    expect(
      buildGranularRulesKql({
        filter: GranularRulesFilter.parse({ mode: 'filters', filters }),
        search: undefined,
      })
    ).toBe(expected);
  });

  it.each([
    { mitre_tactic: { include: ['Initial Access'] } },
    { mitre_tactic: { include: ['T1059'] } },
    { mitre_technique: { include: ['TA0001'] } },
    { mitre_technique: { include: ['t1059'] } },
    { type: { include: ['siem.queryRule'] } },
  ])('rejects %j', (filters) => {
    expect(GranularRulesFilter.safeParse({ mode: 'filters', filters }).success).toBe(false);
  });

  it('rejects match on state because a rule has one state', () => {
    expect(
      GranularRulesFilter.safeParse({
        mode: 'filters',
        filters: { state: { include: ['enabled'], match: 'all' } },
      }).success
    ).toBe(false);
  });

  it('uses legacy search when mode is omitted', () => {
    const expected = `(${convertRuleSearchTermToKQL('abc')})`;
    expect(
      buildGranularRulesKql({
        filter: undefined,
        search: { term: 'abc' },
      })
    ).toBe(expected);
  });
});
