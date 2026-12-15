import { SCRAPERS } from '../definitions';
import { exportTransactions, extendAsyncTimeout, getTestsConfig, maybeTestCompanyAPI } from '../tests/tests-utils';
import { LoginResults } from './base-scraper-with-browser';
import VisaCalScraper, { raceNavigationWithInvalidPassword } from './visa-cal';

const COMPANY_ID = 'visaCal'; // TODO this property should be hard-coded in the provider
const testsConfig = getTestsConfig();

describe('VisaCal legacy scraper', () => {
  beforeAll(() => {
    extendAsyncTimeout(); // The default timeout is 5 seconds per async test, this function extends the timeout value
  });

  test('should expose login fields in scrapers constant', () => {
    expect(SCRAPERS.visaCal).toBeDefined();
    expect(SCRAPERS.visaCal.loginFields).toContain('username');
    expect(SCRAPERS.visaCal.loginFields).toContain('password');
  });

  maybeTestCompanyAPI(COMPANY_ID, config => config.companyAPI.invalidPassword)(
    'should fail on invalid user/password"',
    async () => {
      const options = {
        ...testsConfig.options,
        companyId: COMPANY_ID,
      };

      const scraper = new VisaCalScraper(options);

      const result = await scraper.scrape({ username: '971sddksmsl', password: '3f3ssdkSD3d' });

      expect(result).toBeDefined();
      expect(result.success).toBeFalsy();
      expect(result.errorType).toBe(LoginResults.InvalidPassword);
    },
  );

  maybeTestCompanyAPI(COMPANY_ID)('should scrape transactions"', async () => {
    const options = {
      ...testsConfig.options,
      companyId: COMPANY_ID,
    };

    const scraper = new VisaCalScraper(options);
    const result = await scraper.scrape(testsConfig.credentials.visaCal);
    expect(result).toBeDefined();
    const error = `${result.errorType || ''} ${result.errorMessage || ''}`.trim();
    expect(error).toBe('');
    expect(result.success).toBeTruthy();
    // uncomment to test multiple accounts
    // expect(result?.accounts?.length).toEqual(2)
    exportTransactions(COMPANY_ID, result.accounts || []);
  });
});

describe('raceNavigationWithInvalidPassword', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  test('resolves invalid-password on the 2nd poll while navigation never resolves', async () => {
    const detector = jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const result = raceNavigationWithInvalidPassword(new Promise(() => {}), detector, 1000);
    await jest.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toBe('invalid-password');
    expect(detector).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(10000);
    expect(detector).toHaveBeenCalledTimes(2);
  });

  test('resolves navigated when navigation wins and stops polling', async () => {
    const detector = jest.fn().mockResolvedValue(false);
    let resolveNav: (v?: unknown) => void = () => {};
    const navigation = new Promise(resolve => {
      resolveNav = resolve;
    });
    const result = raceNavigationWithInvalidPassword(navigation, detector, 1000);
    await jest.advanceTimersByTimeAsync(3000);
    expect(detector).toHaveBeenCalledTimes(3);
    resolveNav();
    await expect(result).resolves.toBe('navigated');
    await jest.advanceTimersByTimeAsync(10000);
    expect(detector).toHaveBeenCalledTimes(3);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('treats a throwing detector as false', async () => {
    const detector = jest
      .fn()
      .mockRejectedValueOnce(new Error('failed to extract login iframe'))
      .mockResolvedValue(true);
    const result = raceNavigationWithInvalidPassword(new Promise(() => {}), detector, 1000);
    await jest.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toBe('invalid-password');
    expect(detector).toHaveBeenCalledTimes(2);
  });

  test('propagates navigation rejection when there is no invalid password', async () => {
    const detector = jest.fn().mockResolvedValue(false);
    const navigation = Promise.reject(new Error('Navigation timeout of 120000 ms exceeded'));
    const result = raceNavigationWithInvalidPassword(navigation, detector, 1000);
    await expect(result).rejects.toThrow('Navigation timeout of 120000 ms exceeded');
    await jest.advanceTimersByTimeAsync(5000);
    expect(detector).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});
