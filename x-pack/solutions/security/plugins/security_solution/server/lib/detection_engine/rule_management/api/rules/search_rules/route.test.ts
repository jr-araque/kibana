/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

jest.mock('../../../../../../usage/constants', () => {
  const actual = jest.requireActual('../../../../../../usage/constants');
  return { ...actual, MAX_RESULTS_WINDOW: 2 };
});

jest.mock('../../../logic/search/get_gap_filtered_rule_ids');

import { loggingSystemMock } from '@kbn/core/server/mocks';

import {
  MAX_RULES_WITH_GAPS_TO_FETCH,
  MAX_RULES_WITH_GAPS_LIMIT_REACHED_WARNING_TYPE,
} from '../../../../../../../common/constants';
import { RULE_MANAGEMENT_RULES_URL_SEARCH } from '../../../../../../../common/api/detection_engine/rule_management/urls';
import { requestContextMock, requestMock, serverMock } from '../../../../routes/__mocks__';
import { getFindResultWithSingleHit } from '../../../../routes/__mocks__/request_responses';
import { searchRulesRoute } from './route';
import type {
  MockClients,
  SecuritySolutionRequestHandlerContextMock,
} from '../../../../routes/__mocks__/request_context';
import { getGapFilteredRuleIds } from '../../../logic/search/get_gap_filtered_rule_ids';

const mockGetGapFilteredRuleIds = getGapFilteredRuleIds as jest.MockedFunction<
  typeof getGapFilteredRuleIds
>;

const defaultInput = {
  per_page: 20,
  page: 1,
  sort_field: 'name',
  sort_order: 'asc',
};

describe('search rules route', () => {
  let server: ReturnType<typeof serverMock.create>;
  let clients: MockClients;
  let context: SecuritySolutionRequestHandlerContextMock;
  let logger: ReturnType<typeof loggingSystemMock.createLogger>;

  beforeEach(async () => {
    server = serverMock.create();
    logger = loggingSystemMock.createLogger();
    ({ clients, context } = requestContextMock.createTools());

    clients.rulesClient.find.mockResolvedValue({
      ...getFindResultWithSingleHit(),
      searchAfter: [1234567890, 'abc'],
    });

    searchRulesRoute(server.router, logger);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  describe('search_after pagination', () => {
    it('passes search_after from the request body to rulesClient.find', async () => {
      const searchAfter = [1234567890, '123123'] as const;

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          ...defaultInput,
          search_after: [...searchAfter],
        },
      });

      await server.inject(request, requestContextMock.convertContext(context));

      expect(clients.rulesClient.find).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({
            searchAfter: [...searchAfter],
            page: undefined,
            perPage: 20,
            sortField: 'name',
            sortOrder: 'asc',
          }),
        })
      );
    });

    it('passes request page to rulesClient.find when search_after is absent', async () => {
      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: { ...defaultInput, page: 1, per_page: 1 },
      });

      await server.inject(request, requestContextMock.convertContext(context));

      expect(clients.rulesClient.find).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({ page: 1, perPage: 1 }),
        })
      );
    });

    it('omits page for rulesClient.find when search_after is present', async () => {
      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          ...defaultInput,
          page: 7,
          search_after: ['x'],
        },
      });

      await server.inject(request, requestContextMock.convertContext(context));

      expect(clients.rulesClient.find).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({ page: undefined }),
        })
      );
    });

    it('returns 400 when only sort_field is set without sort_order', async () => {
      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          per_page: 20,
          page: 1,
          sort_field: 'name',
        },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(400);
      expect(response.body.message).toEqual(
        expect.arrayContaining([
          'when "sort_order" and "sort_field" must exist together or not at all',
        ])
      );
    });

    it('returns search_after when page * per_page reaches the max result window', async () => {
      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        // page(1) * per_page(2) == MAX_RESULTS_WINDOW(2)
        body: { ...defaultInput, page: 1, per_page: 2 },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.search_after).toEqual([1234567890, 'abc']);
    });

    it('returns search_after when the request includes search_after (continuation)', async () => {
      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          ...defaultInput,
          search_after: [1234567890, 'prev-cursor'],
        },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.search_after).toEqual([1234567890, 'abc']);
    });

    it('does not return search_after when sort_field and sort_order are missing even at max window', async () => {
      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        // page(1) * per_page(2) == MAX_RESULTS_WINDOW(2) but no sort
        body: { page: 1, per_page: 2 },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.search_after).toBeUndefined();
    });

    it('does not return search_after when the underlying client returns no cursor', async () => {
      clients.rulesClient.find.mockResolvedValue(getFindResultWithSingleHit());

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: { ...defaultInput, page: 1, per_page: 2 },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.search_after).toBeUndefined();
    });
  });

  it('counts tags without their own filter while retaining enabled on results and counts', async () => {
    clients.rulesClient.find
      .mockResolvedValueOnce(getFindResultWithSingleHit())
      .mockResolvedValueOnce({
        ...getFindResultWithSingleHit(),
        aggregations: { facet_tags: { buckets: [{ key: 'other', doc_count: 2 }] } },
      });
    const request = requestMock.create({
      method: 'post',
      path: RULE_MANAGEMENT_RULES_URL_SEARCH,
      body: {
        per_page: 1,
        filter: {
          mode: 'filters',
          filters: {
            state: { include: ['disabled'] },
            tags: { include: ['one', 'two'], exclude: ['old'], match: 'any' },
          },
        },
        aggregations: { counts: ['tags'] },
      },
    });

    const response = await server.inject(request, requestContextMock.convertContext(context));

    expect(response.status).toBe(200);
    expect(response.body.counts).toEqual({ tags: { other: 2 } });
    const [results, counts] = clients.rulesClient.find.mock.calls;
    expect(results[0]?.options?.filter).toContain('alert.attributes.tags: ("one" OR "two")');
    expect(results[0]?.options?.filter).toContain('NOT alert.attributes.tags: ("old")');
    expect(counts[0]?.options?.filter).toContain('alert.attributes.enabled: (false)');
    expect(counts[0]?.options?.filter).not.toContain('alert.attributes.tags');
  });

  it('counts enabled and tags each without their own selection', async () => {
    clients.rulesClient.find.mockResolvedValue(getFindResultWithSingleHit());
    const request = requestMock.create({
      method: 'post',
      path: RULE_MANAGEMENT_RULES_URL_SEARCH,
      body: {
        per_page: 1,
        filter: {
          mode: 'filters',
          filters: { state: { include: ['enabled'] }, tags: { include: ['one'] } },
        },
        aggregations: { counts: ['tags', 'state'] },
      },
    });

    const response = await server.inject(request, requestContextMock.convertContext(context));

    expect(response.status).toBe(200);
    const filters = clients.rulesClient.find.mock.calls.map(([args]) => args?.options?.filter);
    expect(filters).toHaveLength(3);
    const tagsCount = filters.find((f) => !String(f).includes('alert.attributes.tags'));
    const enabledCount = filters.find((f) => !String(f).includes('alert.attributes.enabled'));
    expect(tagsCount).toContain('alert.attributes.enabled: (true)');
    expect(enabledCount).toContain('alert.attributes.tags: ("one")');
  });

  it('counts tags with their own selection when they must all match', async () => {
    clients.rulesClient.find.mockResolvedValue(getFindResultWithSingleHit());
    const request = requestMock.create({
      method: 'post',
      path: RULE_MANAGEMENT_RULES_URL_SEARCH,
      body: {
        per_page: 1,
        filter: { mode: 'filters', filters: { tags: { include: ['one', 'two'], match: 'all' } } },
        aggregations: { counts: ['tags'] },
      },
    });

    const response = await server.inject(request, requestContextMock.convertContext(context));

    expect(response.status).toBe(200);
    expect(clients.rulesClient.find).toHaveBeenCalledTimes(1);
    expect(clients.rulesClient.find.mock.calls[0][0]?.options?.aggs).toHaveProperty('facet_tags');
  });

  it('reports categories whose counts reached the bucket limit', async () => {
    const buckets = (size: number) =>
      Array.from({ length: size }, (_, i) => ({ key: `v${i}`, doc_count: 1 }));
    clients.rulesClient.find.mockResolvedValue({
      ...getFindResultWithSingleHit(),
      aggregations: {
        facet_tags: { buckets: buckets(10000) },
        facet_type: { buckets: buckets(3) },
      },
    });
    const request = requestMock.create({
      method: 'post',
      path: RULE_MANAGEMENT_RULES_URL_SEARCH,
      body: { per_page: 1, aggregations: { counts: ['tags', 'type'] } },
    });

    const response = await server.inject(request, requestContextMock.convertContext(context));

    expect(response.status).toBe(200);
    expect(response.body.truncated_counts).toEqual(['tags']);
  });

  it.each([
    ['severity', { severity: { include: ['high'] } }, 'alert.attributes.params.severity'],
    ['type', { type: { include: ['eql'] } }, 'alert.attributes.params.type'],
    ['rule_source', { rule_source: { include: ['custom'] } }, 'alert.attributes.params.immutable'],
  ])('counts %s without its own selection', async (category, filters, field) => {
    clients.rulesClient.find.mockResolvedValue(getFindResultWithSingleHit());
    const request = requestMock.create({
      method: 'post',
      path: RULE_MANAGEMENT_RULES_URL_SEARCH,
      body: {
        per_page: 1,
        filter: { mode: 'filters', filters: { ...filters, state: { include: ['enabled'] } } },
        aggregations: { counts: [category] },
      },
    });

    const response = await server.inject(request, requestContextMock.convertContext(context));

    expect(response.status).toBe(200);
    const [results, counts] = clients.rulesClient.find.mock.calls;
    expect(results[0]?.options?.filter).toContain(field);
    expect(counts[0]?.options?.filter).toContain('alert.attributes.enabled: (true)');
    expect(counts[0]?.options?.filter).not.toContain(field);
  });

  it.each([
    { filter: { mode: 'filters', filters: {} } },
    { filter: { mode: 'filters', filters: { tags: { match: 'any' } } } },
    { filter: { mode: 'filters', filters: { rule_source: {} } } },
  ])('rejects named filter request %j before searching', async (body) => {
    const request = requestMock.create({
      method: 'post',
      path: RULE_MANAGEMENT_RULES_URL_SEARCH,
      body: { per_page: 1, ...body },
    });

    const response = await server.inject(request, requestContextMock.convertContext(context));

    expect(response.status).toBe(400);
    expect(clients.rulesClient.find).not.toHaveBeenCalled();
  });

  describe('facet aggregations', () => {
    it('returns counts from rulesClient.find and maps friendly facet keys to ES fields', async () => {
      clients.rulesClient.find.mockResolvedValue({
        ...getFindResultWithSingleHit(),
        aggregations: {
          facet_tags: {
            buckets: [
              { key: 'tag1', doc_count: 3 },
              { key: 'tag2', doc_count: 1 },
            ],
          },
        },
      });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          ...defaultInput,
          aggregations: { counts: ['tags'] },
        },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.counts).toEqual({
        tags: { tag1: 3, tag2: 1 },
      });
      expect(clients.rulesClient.find).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({
            aggs: expect.objectContaining({
              facet_tags: {
                terms: expect.objectContaining({ field: 'alert.attributes.tags' }),
              },
            }),
          }),
        })
      );
    });

    it('returns counts with the named filter values and keeps zero counts', async () => {
      clients.rulesClient.find.mockResolvedValue({
        ...getFindResultWithSingleHit(),
        aggregations: {
          facet_state: {
            buckets: [
              { key: 1, key_as_string: 'true', doc_count: 5 },
              { key: 0, key_as_string: 'false', doc_count: 0 },
            ],
          },
          facet_rule_source: { buckets: [{ key: 'true', doc_count: 4 }] },
          facet_last_execution_status: { buckets: [{ key: 'warning', doc_count: 2 }] },
        },
      });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          ...defaultInput,
          aggregations: { counts: ['state', 'rule_source', 'last_execution_status'] },
        },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.counts).toEqual({
        state: { enabled: 5, disabled: 0 },
        rule_source: { elastic: 4 },
        last_execution_status: { warning: 2 },
      });
    });
  });

  describe('gap filtering', () => {
    const gapBody = {
      ...defaultInput,
      gap_fill_statuses: ['unfilled'],
      gaps_range_start: '2024-01-01T00:00:00.000Z',
      gaps_range_end: '2024-01-08T00:00:00.000Z',
    };

    it('calls getGapFilteredRuleIds and passes ruleIds to rulesClient.find when gap params are set', async () => {
      mockGetGapFilteredRuleIds.mockResolvedValue({ ruleIds: ['id-1', 'id-2'], truncated: false });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: gapBody,
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(mockGetGapFilteredRuleIds).toHaveBeenCalledWith(
        expect.objectContaining({
          gapFillStatuses: ['unfilled'],
          gapRange: {
            start: '2024-01-01T00:00:00.000Z',
            end: '2024-01-08T00:00:00.000Z',
          },
          maxRuleIds: MAX_RULES_WITH_GAPS_TO_FETCH,
          schedulerId: undefined,
        })
      );
      expect(clients.rulesClient.find).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({
            filter: expect.stringContaining('id-1'),
          }),
        })
      );
    });

    it('limits counts that ignore their own selection to rules with gaps', async () => {
      mockGetGapFilteredRuleIds.mockResolvedValue({ ruleIds: ['id-1'], truncated: false });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          ...gapBody,
          filter: { mode: 'filters', filters: { tags: { include: ['one'] } } },
          aggregations: { counts: ['tags'] },
        },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      const filters = clients.rulesClient.find.mock.calls.map(([args]) => args?.options?.filter);
      expect(filters).toHaveLength(2);
      for (const filter of filters) {
        expect(filter).toEqual(expect.stringContaining('id-1'));
      }
    });

    it('passes gap_auto_fill_scheduler_id to getGapFilteredRuleIds', async () => {
      mockGetGapFilteredRuleIds.mockResolvedValue({ ruleIds: ['id-1'], truncated: false });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: { ...gapBody, gap_auto_fill_scheduler_id: 'scheduler-abc' },
      });

      await server.inject(request, requestContextMock.convertContext(context));

      expect(mockGetGapFilteredRuleIds).toHaveBeenCalledWith(
        expect.objectContaining({ schedulerId: 'scheduler-abc' })
      );
    });

    it('returns empty result without calling rulesClient.find when no rules have gaps', async () => {
      mockGetGapFilteredRuleIds.mockResolvedValue({ ruleIds: [], truncated: false });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: gapBody,
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.total).toEqual(0);
      expect(response.body.data).toEqual([]);
      expect(clients.rulesClient.find).not.toHaveBeenCalled();
    });

    it('includes a warning when the gap results are truncated', async () => {
      mockGetGapFilteredRuleIds.mockResolvedValue({ ruleIds: ['id-1'], truncated: true });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: gapBody,
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: MAX_RULES_WITH_GAPS_LIMIT_REACHED_WARNING_TYPE }),
        ])
      );
    });

    it('returns 400 when gap_fill_statuses is provided without range', async () => {
      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          ...defaultInput,
          gap_fill_statuses: ['unfilled'],
        },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(400);
      expect(mockGetGapFilteredRuleIds).not.toHaveBeenCalled();
    });

    it('does not call getGapFilteredRuleIds when no gap params are set', async () => {
      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: defaultInput,
      });

      await server.inject(request, requestContextMock.convertContext(context));

      expect(mockGetGapFilteredRuleIds).not.toHaveBeenCalled();
    });

    it('rejects search_after when gap filters are active', async () => {
      mockGetGapFilteredRuleIds.mockResolvedValue({ ruleIds: ['id-1'], truncated: false });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: {
          ...gapBody,
          search_after: [12345, 'cursor'],
        },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(400);
      expect(response.body.message).toEqual(
        expect.arrayContaining([
          expect.stringContaining('"search_after" is not supported when gap filtering is active'),
        ])
      );
    });

    it('does not return search_after in response when gap filters are active', async () => {
      mockGetGapFilteredRuleIds.mockResolvedValue({ ruleIds: ['id-1'], truncated: false });

      const request = requestMock.create({
        method: 'post',
        path: RULE_MANAGEMENT_RULES_URL_SEARCH,
        body: { ...gapBody, page: 1, per_page: 2 },
      });

      const response = await server.inject(request, requestContextMock.convertContext(context));

      expect(response.status).toEqual(200);
      expect(response.body.search_after).toBeUndefined();
    });
  });
});
