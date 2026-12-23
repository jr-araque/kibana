/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { useQuery } from '@kbn/react-query';
import type {
  FacetCounts,
  SearchGranularRulesFacetCategory,
} from '../../../../../../common/api/detection_engine/rule_management';
import { fetchSearchRules } from '../../../../rule_management/api/api';
import { RULES_FACET_COUNTS_QUERY_KEY } from '../../../../rule_management/api/hooks/use_find_rules_query';
import type { FilterOptions } from '../../../../rule_management/logic';
import { toNamedRulesQuery } from '../../../../rule_management/logic/to_named_rules_query';

const CATEGORIES: SearchGranularRulesFacetCategory[] = [
  'tags',
  'state',
  'rule_source',
  'last_execution_status',
  'type',
  'severity',
];

const NO_COUNTS: FacetCounts = {};

/** One request: with named filters, the server counts each category without its own selection. */
export const useInstalledRulesFacetCounts = (filterOptions: FilterOptions) => {
  const { filter, search } = toNamedRulesQuery(filterOptions);
  const { data, isError } = useQuery({
    queryKey: [...RULES_FACET_COUNTS_QUERY_KEY, filter, search],
    queryFn: async ({ signal }) => {
      const response = await fetchSearchRules({
        signal,
        fields: ['name'],
        pagination: { page: 1, perPage: 1 },
        filter,
        search,
        aggregations: { counts: CATEGORIES },
      });
      return response.counts;
    },
  });

  return { counts: data ?? NO_COUNTS, hasError: isError };
};
