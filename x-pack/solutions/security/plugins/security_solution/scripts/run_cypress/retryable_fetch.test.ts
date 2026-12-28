/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import pRetry from 'p-retry';
import { retryableFetch } from './retryable_fetch';

describe('retryableFetch', () => {
  const fetchSpy = jest.spyOn(global, 'fetch');

  afterEach(() => fetchSpy.mockReset());
  afterAll(() => fetchSpy.mockRestore());

  it('lets p-retry retry a network error such as ENOTFOUND, keeping its cause', async () => {
    fetchSpy.mockRejectedValue(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }));
    const onFailedAttempt = jest.fn();

    const error = await pRetry(() => retryableFetch('https://new-project.es.example'), {
      retries: 2,
      minTimeout: 0,
      onFailedAttempt,
    }).catch((e) => e);

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(onFailedAttempt).toHaveBeenCalledTimes(3);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error.cause).toEqual({ code: 'ENOTFOUND' });
  });

  it('returns the response when fetch succeeds', async () => {
    const response = new Response('ok');
    fetchSpy.mockResolvedValue(response);

    await expect(retryableFetch('https://new-project.es.example')).resolves.toBe(response);
  });
});
