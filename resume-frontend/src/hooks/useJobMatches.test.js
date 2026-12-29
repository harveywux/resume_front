import { act, renderHook } from '@testing-library/react';
import { computeJobMatches, getJobMatches } from '../api';
import { useJobMatches } from './useJobMatches';

jest.mock('../api', () => ({ computeJobMatches: jest.fn(), getJobMatches: jest.fn() }));

const profile = { account: 7, saveRevision: 0, remoteOnly: false, usOnly: false, excludeKeywords: [] };
const saved = { keywordOnly: true, resumeHash: 'saved', matches: [{ job_title: 'Analyst' }] };
const advance = async ms => {
  await act(async () => { jest.advanceTimersByTime(ms); });
};

describe('Job Matches', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    getJobMatches.mockReset().mockResolvedValue(saved);
    computeJobMatches.mockReset();
  });

  afterEach(() => { jest.useRealTimers(); });

  it('reads only when open and signed in, without recomputing empty results', async () => {
    getJobMatches.mockResolvedValueOnce({ matches: [], resumeHash: '' });
    const { result, rerender } = renderHook(useJobMatches, { initialProps: { ...profile, account: null } });
    await advance(1000);
    expect(getJobMatches).not.toHaveBeenCalled();
    rerender(profile);
    await advance(0);
    rerender({ ...profile, excludeKeywords: [] });
    await advance(60000);
    expect(result.current.matches).toEqual([]);
    expect(getJobMatches).toHaveBeenCalledTimes(1);
    expect(computeJobMatches).not.toHaveBeenCalled();
  });

  it('refreshes once with the current resume and active filters, then reads latest again on entry', async () => {
    const filters = { ...profile, excludeKeywords: ['sales'], usOnly: true, remoteOnly: true };
    const { result, rerender } = renderHook(useJobMatches, { initialProps: filters });
    await advance(350);
    expect(result.current.keywordOnly).toBe(true);
    computeJobMatches.mockResolvedValueOnce({ keywordOnly: true, resumeHash: 'new', matches: [] });
    await act(async () => { result.current.refresh({ skills: ['React'] }); });
    expect(computeJobMatches).toHaveBeenCalledTimes(1);
    expect(computeJobMatches.mock.calls[0][0]).toEqual({
      skills: ['React'], maxResults: 100, exclude_keywords: ['sales'], us_only: true, remote_only: true,
    });
    expect(result.current.matches).toEqual([]);
    expect(result.current.resumeHash).toBe('new');
    rerender({ ...filters, account: null });
    rerender(filters);
    await advance(350);
    expect(getJobMatches).toHaveBeenCalledTimes(2);
    expect(computeJobMatches).toHaveBeenCalledTimes(1);
  });

  it('hides stale matches after save and only retries while the server reports pending work', async () => {
    const { result, rerender } = renderHook(useJobMatches, { initialProps: profile });
    await advance(0);
    expect(result.current.matches).toEqual(saved.matches);
    getJobMatches.mockResolvedValueOnce({ ...saved, matchingPending: true })
      .mockResolvedValueOnce({ keywordOnly: true, resumeHash: 'updated', matches: [] });
    rerender({ ...profile, saveRevision: 1 });
    expect(result.current.matches).toEqual([]);
    await advance(0);
    expect(result.current.pending).toBe(true);
    expect(result.current.matches).toEqual([]);
    await advance(2000);
    expect(result.current.resumeHash).toBe('updated');
    expect(result.current.matches).toEqual([]);
    await advance(60000);
    expect(getJobMatches).toHaveBeenCalledTimes(3);
    expect(getJobMatches.mock.calls[2][0]).not.toHaveProperty('resumeHash');
    expect(computeJobMatches).not.toHaveBeenCalled();
  });

  it('limits retries and lets the user check pending work without a second computation', async () => {
    getJobMatches.mockResolvedValue({ ...saved, matchingPending: true });
    const { result } = renderHook(useJobMatches, { initialProps: profile });
    for (const delay of [0, 2000, 4000, 8000, 60000]) await advance(delay);
    expect(getJobMatches).toHaveBeenCalledTimes(4);
    expect(result.current).toMatchObject({ loading: false, pending: true, matches: [] });
    getJobMatches.mockResolvedValueOnce(saved);
    await act(async () => { result.current.refresh({ skills: ['JS'] }); });
    expect(result.current.matches).toEqual(saved.matches);
    expect(computeJobMatches).not.toHaveBeenCalled();
  });

  it('discards late responses and debounces filter edits', async () => {
    let finish;
    getJobMatches.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { result, rerender } = renderHook(useJobMatches, { initialProps: profile });
    await advance(0);
    rerender({ ...profile, excludeKeywords: ['sa'] });
    rerender({ ...profile, excludeKeywords: ['sales'] });
    expect(getJobMatches.mock.calls[0][1].signal.aborted).toBe(true);
    await advance(350);
    await act(async () => { finish({ matches: [{ job_title: 'Old role' }] }); });
    expect(getJobMatches).toHaveBeenCalledTimes(2);
    expect(getJobMatches.mock.calls[1][0].excludeKeywords).toEqual(['sales']);
    expect(result.current.matches).toEqual(saved.matches);
    rerender({ ...profile, account: 8 });
    expect(result.current.matches).toEqual([]);
  });
});
