/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import pRetry from 'p-retry';
import { retryableFetch } from './retryable_fetch';

const URL = 'https://new-project.es.example';
const networkError = () =>
  new TypeError('fetch failed', {
    cause: Object.assign(new Error('getaddrinfo ENOTFOUND new-project.es.example'), {
      code: 'ENOTFOUND',
    }),
  });

describe('retryableFetch', () => {
  const fetchSpy = jest.spyOn(global, 'fetch');

  afterEach(() => fetchSpy.mockReset());
  afterAll(() => fetchSpy.mockRestore());

  it('lets p-retry retry a network error, keeping its cause and naming it in the message', async () => {
    fetchSpy.mockRejectedValue(networkError());
    const onFailedAttempt = jest.fn();

    const error = await pRetry(() => retryableFetch(URL), {
      retries: 2,
      minTimeout: 0,
      onFailedAttempt,
    }).catch((e) => e);

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(onFailedAttempt).toHaveBeenCalledTimes(3);
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error.message).toBe('fetch failed: getaddrinfo ENOTFOUND new-project.es.example');
    expect(error.cause.code).toBe('ENOTFOUND');
  });

  it('returns the response once the host becomes reachable', async () => {
    const response = new Response('ok');
    fetchSpy.mockRejectedValueOnce(networkError()).mockResolvedValueOnce(response);

    await expect(pRetry(() => retryableFetch(URL), { retries: 2, minTimeout: 0 })).resolves.toBe(
      response
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('still fails fast on other errors, such as an invalid URL', async () => {
    const invalidUrl = new TypeError('Failed to parse URL from not a url');
    fetchSpy.mockRejectedValue(invalidUrl);

    await expect(pRetry(() => retryableFetch(URL), { retries: 2, minTimeout: 0 })).rejects.toBe(
      invalidUrl
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
