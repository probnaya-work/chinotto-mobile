import { makeEnvironmentResolver } from '../aiEnvironment';

it.each(['sandbox', 'production'])('keeps %s access stable across concurrent requests', async value => {
  const read = jest.fn(async () => value);
  const resolve = makeEnvironmentResolver(read);
  expect(await Promise.all([resolve(), resolve()])).toEqual([value, value]);
  expect(await resolve()).toBe(value);
  expect(read).toHaveBeenCalledTimes(1);
});

it('does not silently switch accounts if StoreKit cannot identify the environment', async () => {
  const read = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('unknown')
    .mockResolvedValueOnce('production');
  const resolve = makeEnvironmentResolver(read);
  await expect(resolve()).rejects.toThrow('App Store');
  await expect(resolve()).rejects.toThrow('App Store');
  await expect(resolve()).resolves.toEqual('production');
});
