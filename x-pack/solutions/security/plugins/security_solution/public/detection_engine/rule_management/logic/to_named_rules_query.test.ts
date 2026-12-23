/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { NamedRulesFilter } from '../../../../common/api/detection_engine/rule_management';
import type { FilterOptions } from './types';
import { toNamedRulesQuery } from './to_named_rules_query';

const NO_FILTERS: FilterOptions = {
  filter: '',
  tags: [],
  showCustomRules: false,
  showElasticRules: false,
};

describe('toNamedRulesQuery', () => {
  it('returns nothing when no option is set', () => {
    expect(toNamedRulesQuery(NO_FILTERS)).toEqual({});
    expect(toNamedRulesQuery({ ...NO_FILTERS, filter: '  ' })).toEqual({});
  });

  it('maps every Installed Rules option to a named filter', () => {
    const query = toNamedRulesQuery({
      filter: ' process ',
      tags: ['OS: Linux', 'OS: macOS'],
      tagsMatch: 'all',
      excludedTags: ['Deprecated'],
      enabled: false,
      showElasticRules: true,
      showCustomRules: false,
      ruleExecutionStatus: 'partial failure',
      ruleTypes: ['eql', 'query'],
      severities: ['high', 'critical'],
    });

    expect(query).toEqual({
      filter: {
        mode: 'filters',
        filters: {
          tags: { include: ['OS: Linux', 'OS: macOS'], exclude: ['Deprecated'], match: 'all' },
          state: { include: ['disabled'] },
          rule_source: { include: ['elastic'] },
          last_execution_status: { include: ['warning'] },
          type: { include: ['eql', 'query'] },
          severity: { include: ['high', 'critical'] },
        },
      },
      search: { term: 'process', mode: 'legacy' },
    });
    expect(NamedRulesFilter.safeParse(query.filter).success).toBe(true);
  });

  it('matches any tag by default', () => {
    expect(toNamedRulesQuery({ ...NO_FILTERS, tags: ['a'] }).filter?.filters.tags).toEqual({
      include: ['a'],
      match: 'any',
    });
  });

  it('maps the bulk dry run type retries', () => {
    expect(
      toNamedRulesQuery({ ...NO_FILTERS, excludeRuleTypes: ['machine_learning', 'esql'] }).filter
        ?.filters.type
    ).toEqual({ exclude: ['machine_learning', 'esql'] });

    expect(
      toNamedRulesQuery({
        ...NO_FILTERS,
        ruleTypes: ['eql', 'threshold'],
        includeRuleTypes: ['threshold'],
        excludeRuleTypes: ['esql'],
      }).filter?.filters.type
    ).toEqual({ include: ['threshold'] });
  });

  it('matches no rule when the type selections do not overlap', () => {
    const type = toNamedRulesQuery({
      ...NO_FILTERS,
      ruleTypes: ['eql'],
      includeRuleTypes: ['threshold'],
    }).filter?.filters.type;

    expect(type?.include).toBeUndefined();
    expect(type?.exclude).toHaveLength(8);
  });

  it('selects both sources when both are set, like the KQL filter', () => {
    expect(
      toNamedRulesQuery({ ...NO_FILTERS, showElasticRules: true, showCustomRules: true }).filter
        ?.filters.rule_source
    ).toEqual({ include: ['elastic', 'custom'] });
  });
});
