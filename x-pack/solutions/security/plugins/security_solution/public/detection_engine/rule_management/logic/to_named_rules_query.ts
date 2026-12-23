/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import type { RuleExecutionStatus } from '../../../../common/api/detection_engine';
import type {
  GranularRulesSearch,
  NamedRulesFilter,
  RuleLastExecutionStatusOption,
  RuleTypeOption,
} from '../../../../common/api/detection_engine/rule_management';
import { RuleTypeOptionEnum } from '../../../../common/api/detection_engine/rule_management';
import type { FilterOptions } from './types';

type NamedFilters = NamedRulesFilter['filters'];

export interface NamedRulesQuery {
  filter?: NamedRulesFilter;
  search?: GranularRulesSearch;
}

const LAST_EXECUTION_STATUS: Partial<Record<RuleExecutionStatus, RuleLastExecutionStatusOption>> = {
  succeeded: 'succeeded',
  'partial failure': 'warning',
  failed: 'failed',
};

const ALL_RULE_TYPES = Object.values(RuleTypeOptionEnum);

/** Combines the type facet with the bulk dry run retries, which narrow it further. */
const typeSelection = ({
  ruleTypes,
  includeRuleTypes,
  excludeRuleTypes = [],
}: FilterOptions): NamedFilters['type'] => {
  if (!ruleTypes?.length && !includeRuleTypes?.length) {
    return excludeRuleTypes.length ? { exclude: excludeRuleTypes } : undefined;
  }
  const allowed = ALL_RULE_TYPES.filter(
    (type: RuleTypeOption) =>
      (!ruleTypes?.length || ruleTypes.includes(type)) &&
      (!includeRuleTypes?.length || includeRuleTypes.includes(type)) &&
      !excludeRuleTypes.includes(type)
  );
  // Excluding every type is how a named filter says "no rule".
  return allowed.length ? { include: allowed } : { exclude: ALL_RULE_TYPES };
};

/** Translates the rules table options into the named filter and search of the rules API. */
export const toNamedRulesQuery = (options: FilterOptions): NamedRulesQuery => {
  const { filter: searchTerm, tags, tagsMatch, excludedTags, enabled, severities } = options;
  const { showElasticRules, showCustomRules, ruleExecutionStatus } = options;
  const lastExecutionStatus = ruleExecutionStatus && LAST_EXECUTION_STATUS[ruleExecutionStatus];
  const ruleSources = [
    ...(showElasticRules ? (['elastic'] as const) : []),
    ...(showCustomRules ? (['custom'] as const) : []),
  ];
  const type = typeSelection(options);

  const filters: NamedFilters = {
    ...((tags.length > 0 || Boolean(excludedTags?.length)) && {
      tags: {
        ...(tags.length > 0 && { include: tags, match: tagsMatch ?? 'any' }),
        ...(Boolean(excludedTags?.length) && { exclude: excludedTags }),
      },
    }),
    ...(enabled !== undefined && { state: { include: [enabled ? 'enabled' : 'disabled'] } }),
    ...(ruleSources.length > 0 && { rule_source: { include: ruleSources } }),
    ...(lastExecutionStatus && { last_execution_status: { include: [lastExecutionStatus] } }),
    ...(type && { type }),
    ...(Boolean(severities?.length) && { severity: { include: severities } }),
  };
  const term = searchTerm.trim();

  return {
    ...(Object.keys(filters).length > 0 && { filter: { mode: 'filters', filters } }),
    ...(term !== '' && { search: { term, mode: 'legacy' } }),
  };
};
