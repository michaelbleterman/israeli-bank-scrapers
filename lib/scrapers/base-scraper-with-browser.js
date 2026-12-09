"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.LoginResults = exports.BaseScraperWithBrowser = void 0;
var _puppeteer = _interopRequireDefault(require("puppeteer"));
var _definitions = require("../definitions");
var _debug = require("../helpers/debug");
var _elementsInteractions = require("../helpers/elements-interactions");
var _navigation = require("../helpers/navigation");
var _baseScraper = require("./base-scraper");
var _errors = require("./errors");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
const debug = (0, _debug.getDebug)('base-scraper-with-browser');
var LoginBaseResults = /*#__PURE__*/function (LoginBaseResults) {
  LoginBaseResults["Success"] = "SUCCESS";
  LoginBaseResults["UnknownError"] = "UNKNOWN_ERROR";
  return LoginBaseResults;
}(LoginBaseResults || {});
const {
  Timeout,
  Generic,
  General,
  ...rest
} = _errors.ScraperErrorTypes;
const LoginResults = exports.LoginResults = {
  ...rest,
  ...LoginBaseResults
};
async function getKeyByValue(object, value, page) {
  const keys = Object.keys(object);
  for (const key of keys) {
    // @ts-ignore
    const conditions = object[key];
    for (const condition of conditions) {
      let result = false;
      if (condition instanceof RegExp) {
        result = condition.test(value);
      } else if (typeof condition === 'function') {
        result = await condition({
          page,
          value
        });
      } else {
        result = value.toLowerCase() === condition.toLowerCase();
      }
      if (result) {
        // @ts-ignore
        return Promise.resolve(key);
      }
    }
  }
  return Promise.resolve(LoginResults.UnknownError);
}
function createGeneralError() {
  return {
    success: false,
    errorType: _errors.ScraperErrorTypes.General
  };
}
async function safeCleanup(cleanup) {
  try {
    await cleanup();
  } catch (e) {
    debug(`Cleanup function failed: ${e.message}`);
  }
}
class BaseScraperWithBrowser extends _baseScraper.BaseScraper {
  cleanups = [];
  defaultViewportSize = {
    width: 1024,
    height: 768
  };

  // NOTICE - it is discouraged to use bang (!) in general. It is used here because
  // all the classes that inherit from this base assume is it mandatory.

  getViewPort() {
    return this.options.viewportSize ?? this.defaultViewportSize;
  }
  async initialize() {
    await super.initialize();
    debug('initialize scraper');
    this.emitProgress(_definitions.ScraperProgressTypes.Initializing);
    const page = await this.initializePage();
    await page.setCacheEnabled(false); // Clear cache and avoid 300's response status

    if (!page) {
      debug('failed to initiate a browser page, exit');
      return;
    }
    this.page = page;
    if ('page' in this.options) {
      debug('page was provided in options, its lifecycle is owned by the caller');
    } else {
      this.cleanups.push(() => page.close());
    }
    if (this.options.defaultTimeout) {
      this.page.setDefaultTimeout(this.options.defaultTimeout);
    }
    if (this.options.preparePage) {
      debug("execute 'preparePage' interceptor provided in options");
      await this.options.preparePage(this.page);
    }
    const viewport = this.getViewPort();
    debug(`set viewport to width ${viewport.width}, height ${viewport.height}`);
    await this.page.setViewport({
      width: viewport.width,
      height: viewport.height
    });
    this.page.on('requestfailed', request => {
      debug('Request failed: %s %s', request.failure()?.errorText, request.url());
    });
    if (this.options.deviceTrustData) {
      try {
        await this.injectDeviceTrustData(this.options.deviceTrustData);
      } catch (e) {
        debug(`failed to inject device trust data, continuing without it: ${e.message}`);
      }
    }
  }
  async initializePage() {
    debug('initialize browser page');
    if ('page' in this.options) {
      debug('Using the page instance provided in options');
      return this.options.page;
    }
    if ('browserContext' in this.options) {
      debug('Using the browser context provided in options');
      return this.options.browserContext.newPage();
    }
    if ('browser' in this.options) {
      debug('Using the browser instance provided in options');
      const {
        browser
      } = this.options;

      /**
       * For backward compatibility, we will close the browser even if we didn't create it
       */
      if (!this.options.skipCloseBrowser) {
        this.cleanups.push(async () => {
          debug('closing the browser');
          await browser.close();
        });
      }
      return browser.newPage();
    }
    const {
      timeout,
      args,
      executablePath,
      showBrowser
    } = this.options;
    const headless = !showBrowser;
    debug(`launch a browser with headless mode = ${headless}`);
    const browser = await _puppeteer.default.launch({
      env: this.options.verbose ? {
        DEBUG: '*',
        ...process.env
      } : undefined,
      headless,
      executablePath,
      args,
      timeout
    });
    this.cleanups.push(async () => {
      debug('closing the browser');
      await browser.close();
    });
    if (this.options.prepareBrowser) {
      debug("execute 'prepareBrowser' interceptor provided in options");
      await this.options.prepareBrowser(browser);
    }
    debug('create a new browser page');
    return browser.newPage();
  }
  async navigateTo(url, waitUntil = 'load', retries = this.options.navigationRetryCount ?? 0) {
    // A caller-provided page is already on the target url, loaded outside of automation
    // control. Navigating it here is exactly what some providers' anti-bot checks look
    // for, so keep the page as it was handed to us.
    if ('page' in this.options && this.page?.url().startsWith(url)) {
      debug(`already on ${url} in the page provided in options, skipping navigation`);
      return;
    }
    const response = await this.page?.goto(url, {
      waitUntil
    });
    if (response === null) {
      // note: response will be null when navigating to same url while changing the hash part.
      // the condition below will always accept null as valid result.
      return;
    }
    if (!response) {
      throw new Error(`Error while trying to navigate to url ${url}, response is undefined`);
    }
    if (!response.ok()) {
      const status = response.status();
      if (retries > 0) {
        debug(`Failed to navigate to url ${url}, status code: ${status}, retrying ${retries} more times`);
        await this.navigateTo(url, waitUntil, retries - 1);
      } else {
        throw new Error(`Failed to navigate to url ${url}, status code: ${status}`);
      }
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  getLoginOptions(_credentials) {
    throw new Error(`getLoginOptions() is not created in ${this.options.companyId}`);
  }
  async fillInputs(pageOrFrame, fields) {
    const modified = [...fields];
    const input = modified.shift();
    if (!input) {
      return;
    }
    await (0, _elementsInteractions.fillInput)(pageOrFrame, input.selector, input.value);
    if (modified.length) {
      await this.fillInputs(pageOrFrame, modified);
    }
  }
  async login(credentials) {
    if (!credentials || !this.page) {
      return createGeneralError();
    }
    debug('execute login process');
    const loginOptions = this.getLoginOptions(credentials);
    if (loginOptions.userAgent) {
      debug('set custom user agent provided in options');
      await this.page.setUserAgent(loginOptions.userAgent);
    }
    debug('navigate to login url');
    await this.navigateTo(loginOptions.loginUrl, loginOptions.waitUntil);
    if (loginOptions.checkReadiness) {
      debug("execute 'checkReadiness' interceptor provided in login options");
      await loginOptions.checkReadiness();
    } else if (typeof loginOptions.submitButtonSelector === 'string') {
      debug('wait until submit button is available');
      await (0, _elementsInteractions.waitUntilElementFound)(this.page, loginOptions.submitButtonSelector);
    }
    let loginFrameOrPage = this.page;
    if (loginOptions.preAction) {
      debug("execute 'preAction' interceptor provided in login options");
      loginFrameOrPage = (await loginOptions.preAction()) || this.page;
    }
    debug('fill login components input with relevant values');
    await this.fillInputs(loginFrameOrPage, loginOptions.fields);
    debug('click on login submit button');
    if (typeof loginOptions.submitButtonSelector === 'string') {
      await (0, _elementsInteractions.clickButton)(loginFrameOrPage, loginOptions.submitButtonSelector);
    } else {
      await loginOptions.submitButtonSelector();
    }
    this.emitProgress(_definitions.ScraperProgressTypes.LoggingIn);
    if (loginOptions.postAction) {
      debug("execute 'postAction' interceptor provided in login options");
      await loginOptions.postAction();
    } else {
      debug('wait for page navigation');
      await (0, _navigation.waitForNavigation)(this.page);
    }
    debug('check login result');
    const current = await (0, _navigation.getCurrentUrl)(this.page, true);
    const loginResult = await getKeyByValue(loginOptions.possibleResults, current, this.page);
    debug(`handle login results ${loginResult}`);
    return this.handleLoginResult(loginResult);
  }
  async scrape(credentials) {
    this.extractedDeviceTrustData = undefined;
    const result = await super.scrape(credentials);
    if (result.success && this.extractedDeviceTrustData) {
      result.deviceTrustData = this.extractedDeviceTrustData;
    }
    return result;
  }
  async terminate(_success) {
    debug(`terminating browser with success = ${_success}`);
    this.emitProgress(_definitions.ScraperProgressTypes.Terminating);
    if (!_success && !!this.options.storeFailureScreenShotPath) {
      debug(`create a snapshot before terminated in ${this.options.storeFailureScreenShotPath}`);
      await this.page.screenshot({
        path: this.options.storeFailureScreenShotPath,
        fullPage: true
      });
    }
    if (_success && this.page) {
      try {
        this.extractedDeviceTrustData = await this.extractDeviceTrustData();
        debug('extracted device trust data: %d cookies, %d localStorage entries', this.extractedDeviceTrustData.cookies.length, Object.keys(this.extractedDeviceTrustData.localStorage).length);
      } catch (e) {
        debug(`failed to extract device trust data: ${e.message}`);
      }
    }
    await Promise.all(this.cleanups.reverse().map(safeCleanup));
    this.cleanups = [];
  }
  async injectDeviceTrustData(data) {
    debug('injecting device trust data');
    if (data.cookies?.length) {
      await this.page.setCookie(...data.cookies);
      debug(`injected ${data.cookies.length} cookies`);
    }
    if (data.localStorage && Object.keys(data.localStorage).length) {
      // localStorage is origin-scoped — it MUST be restored on the same origin it was captured
      // from, otherwise the bank's login JS reads an empty device-trust id and re-challenges 2FA.
      // Prefer the recorded origin; fall back (for older trust data) to the most specific
      // host-only cookie domain rather than the first cookie's (often a wildcard parent) domain.
      const fallbackDomain = (data.cookies ?? []).map(c => c.domain).filter(d => !!d && !d.startsWith('.')).sort((a, b) => b.length - a.length)[0];
      const origin = data.origin ?? (fallbackDomain ? `https://${fallbackDomain}` : undefined);
      if (origin) {
        await this.page.goto(origin, {
          waitUntil: 'domcontentloaded'
        });
        await this.page.evaluate(items => {
          for (const [key, value] of Object.entries(items)) {
            window.localStorage.setItem(key, value);
          }
        }, data.localStorage);
        debug(`injected ${Object.keys(data.localStorage).length} localStorage entries at ${origin}`);
      }
    }
  }
  async extractDeviceTrustData() {
    const rawCookies = await this.page.cookies();
    const cookies = rawCookies.map(({
      name,
      value,
      domain,
      path,
      expires,
      httpOnly,
      secure,
      sameSite
    }) => ({
      name,
      value,
      domain,
      path,
      expires,
      httpOnly,
      secure,
      sameSite
    }));
    const localStorage = await this.page.evaluate(() => {
      const items = {};
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        items[key] = window.localStorage.getItem(key);
      }
      return items;
    });
    const origin = await this.page.evaluate(() => window.location.origin);
    return {
      cookies,
      localStorage,
      origin
    };
  }
  handleLoginResult(loginResult) {
    switch (loginResult) {
      case LoginResults.Success:
        this.emitProgress(_definitions.ScraperProgressTypes.LoginSuccess);
        return {
          success: true
        };
      case LoginResults.InvalidPassword:
      case LoginResults.UnknownError:
        this.emitProgress(_definitions.ScraperProgressTypes.LoginFailed);
        return {
          success: false,
          errorType: loginResult === LoginResults.InvalidPassword ? _errors.ScraperErrorTypes.InvalidPassword : _errors.ScraperErrorTypes.General,
          errorMessage: `Login failed with ${loginResult} error`
        };
      case LoginResults.ChangePassword:
        this.emitProgress(_definitions.ScraperProgressTypes.ChangePassword);
        return {
          success: false,
          errorType: _errors.ScraperErrorTypes.ChangePassword
        };
      case LoginResults.TwoFactorRetrieverMissing:
        this.emitProgress(_definitions.ScraperProgressTypes.LoginFailed);
        return {
          success: false,
          errorType: _errors.ScraperErrorTypes.TwoFactorRetrieverMissing
        };
      default:
        throw new Error(`unexpected login result "${loginResult}"`);
    }
  }
}
exports.BaseScraperWithBrowser = BaseScraperWithBrowser;
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfcHVwcGV0ZWVyIiwiX2ludGVyb3BSZXF1aXJlRGVmYXVsdCIsInJlcXVpcmUiLCJfZGVmaW5pdGlvbnMiLCJfZGVidWciLCJfZWxlbWVudHNJbnRlcmFjdGlvbnMiLCJfbmF2aWdhdGlvbiIsIl9iYXNlU2NyYXBlciIsIl9lcnJvcnMiLCJlIiwiX19lc01vZHVsZSIsImRlZmF1bHQiLCJkZWJ1ZyIsImdldERlYnVnIiwiTG9naW5CYXNlUmVzdWx0cyIsIlRpbWVvdXQiLCJHZW5lcmljIiwiR2VuZXJhbCIsInJlc3QiLCJTY3JhcGVyRXJyb3JUeXBlcyIsIkxvZ2luUmVzdWx0cyIsImV4cG9ydHMiLCJnZXRLZXlCeVZhbHVlIiwib2JqZWN0IiwidmFsdWUiLCJwYWdlIiwia2V5cyIsIk9iamVjdCIsImtleSIsImNvbmRpdGlvbnMiLCJjb25kaXRpb24iLCJyZXN1bHQiLCJSZWdFeHAiLCJ0ZXN0IiwidG9Mb3dlckNhc2UiLCJQcm9taXNlIiwicmVzb2x2ZSIsIlVua25vd25FcnJvciIsImNyZWF0ZUdlbmVyYWxFcnJvciIsInN1Y2Nlc3MiLCJlcnJvclR5cGUiLCJzYWZlQ2xlYW51cCIsImNsZWFudXAiLCJtZXNzYWdlIiwiQmFzZVNjcmFwZXJXaXRoQnJvd3NlciIsIkJhc2VTY3JhcGVyIiwiY2xlYW51cHMiLCJkZWZhdWx0Vmlld3BvcnRTaXplIiwid2lkdGgiLCJoZWlnaHQiLCJnZXRWaWV3UG9ydCIsIm9wdGlvbnMiLCJ2aWV3cG9ydFNpemUiLCJpbml0aWFsaXplIiwiZW1pdFByb2dyZXNzIiwiU2NyYXBlclByb2dyZXNzVHlwZXMiLCJJbml0aWFsaXppbmciLCJpbml0aWFsaXplUGFnZSIsInNldENhY2hlRW5hYmxlZCIsInB1c2giLCJjbG9zZSIsImRlZmF1bHRUaW1lb3V0Iiwic2V0RGVmYXVsdFRpbWVvdXQiLCJwcmVwYXJlUGFnZSIsInZpZXdwb3J0Iiwic2V0Vmlld3BvcnQiLCJvbiIsInJlcXVlc3QiLCJmYWlsdXJlIiwiZXJyb3JUZXh0IiwidXJsIiwiZGV2aWNlVHJ1c3REYXRhIiwiaW5qZWN0RGV2aWNlVHJ1c3REYXRhIiwiYnJvd3NlckNvbnRleHQiLCJuZXdQYWdlIiwiYnJvd3NlciIsInNraXBDbG9zZUJyb3dzZXIiLCJ0aW1lb3V0IiwiYXJncyIsImV4ZWN1dGFibGVQYXRoIiwic2hvd0Jyb3dzZXIiLCJoZWFkbGVzcyIsInB1cHBldGVlciIsImxhdW5jaCIsImVudiIsInZlcmJvc2UiLCJERUJVRyIsInByb2Nlc3MiLCJ1bmRlZmluZWQiLCJwcmVwYXJlQnJvd3NlciIsIm5hdmlnYXRlVG8iLCJ3YWl0VW50aWwiLCJyZXRyaWVzIiwibmF2aWdhdGlvblJldHJ5Q291bnQiLCJzdGFydHNXaXRoIiwicmVzcG9uc2UiLCJnb3RvIiwiRXJyb3IiLCJvayIsInN0YXR1cyIsImdldExvZ2luT3B0aW9ucyIsIl9jcmVkZW50aWFscyIsImNvbXBhbnlJZCIsImZpbGxJbnB1dHMiLCJwYWdlT3JGcmFtZSIsImZpZWxkcyIsIm1vZGlmaWVkIiwiaW5wdXQiLCJzaGlmdCIsImZpbGxJbnB1dCIsInNlbGVjdG9yIiwibGVuZ3RoIiwibG9naW4iLCJjcmVkZW50aWFscyIsImxvZ2luT3B0aW9ucyIsInVzZXJBZ2VudCIsInNldFVzZXJBZ2VudCIsImxvZ2luVXJsIiwiY2hlY2tSZWFkaW5lc3MiLCJzdWJtaXRCdXR0b25TZWxlY3RvciIsIndhaXRVbnRpbEVsZW1lbnRGb3VuZCIsImxvZ2luRnJhbWVPclBhZ2UiLCJwcmVBY3Rpb24iLCJjbGlja0J1dHRvbiIsIkxvZ2dpbmdJbiIsInBvc3RBY3Rpb24iLCJ3YWl0Rm9yTmF2aWdhdGlvbiIsImN1cnJlbnQiLCJnZXRDdXJyZW50VXJsIiwibG9naW5SZXN1bHQiLCJwb3NzaWJsZVJlc3VsdHMiLCJoYW5kbGVMb2dpblJlc3VsdCIsInNjcmFwZSIsImV4dHJhY3RlZERldmljZVRydXN0RGF0YSIsInRlcm1pbmF0ZSIsIl9zdWNjZXNzIiwiVGVybWluYXRpbmciLCJzdG9yZUZhaWx1cmVTY3JlZW5TaG90UGF0aCIsInNjcmVlbnNob3QiLCJwYXRoIiwiZnVsbFBhZ2UiLCJleHRyYWN0RGV2aWNlVHJ1c3REYXRhIiwiY29va2llcyIsImxvY2FsU3RvcmFnZSIsImFsbCIsInJldmVyc2UiLCJtYXAiLCJkYXRhIiwic2V0Q29va2llIiwiZmFsbGJhY2tEb21haW4iLCJjIiwiZG9tYWluIiwiZmlsdGVyIiwiZCIsInNvcnQiLCJhIiwiYiIsIm9yaWdpbiIsImV2YWx1YXRlIiwiaXRlbXMiLCJlbnRyaWVzIiwid2luZG93Iiwic2V0SXRlbSIsInJhd0Nvb2tpZXMiLCJuYW1lIiwiZXhwaXJlcyIsImh0dHBPbmx5Iiwic2VjdXJlIiwic2FtZVNpdGUiLCJpIiwiZ2V0SXRlbSIsImxvY2F0aW9uIiwiU3VjY2VzcyIsIkxvZ2luU3VjY2VzcyIsIkludmFsaWRQYXNzd29yZCIsIkxvZ2luRmFpbGVkIiwiZXJyb3JNZXNzYWdlIiwiQ2hhbmdlUGFzc3dvcmQiLCJUd29GYWN0b3JSZXRyaWV2ZXJNaXNzaW5nIl0sInNvdXJjZXMiOlsiLi4vLi4vc3JjL3NjcmFwZXJzL2Jhc2Utc2NyYXBlci13aXRoLWJyb3dzZXIudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHB1cHBldGVlciwgeyB0eXBlIEZyYW1lLCB0eXBlIFBhZ2UsIHR5cGUgUHVwcGV0ZWVyTGlmZUN5Y2xlRXZlbnQgfSBmcm9tICdwdXBwZXRlZXInO1xyXG5pbXBvcnQgeyBTY3JhcGVyUHJvZ3Jlc3NUeXBlcyB9IGZyb20gJy4uL2RlZmluaXRpb25zJztcclxuaW1wb3J0IHsgZ2V0RGVidWcgfSBmcm9tICcuLi9oZWxwZXJzL2RlYnVnJztcclxuaW1wb3J0IHsgY2xpY2tCdXR0b24sIGZpbGxJbnB1dCwgd2FpdFVudGlsRWxlbWVudEZvdW5kIH0gZnJvbSAnLi4vaGVscGVycy9lbGVtZW50cy1pbnRlcmFjdGlvbnMnO1xyXG5pbXBvcnQgeyBnZXRDdXJyZW50VXJsLCB3YWl0Rm9yTmF2aWdhdGlvbiB9IGZyb20gJy4uL2hlbHBlcnMvbmF2aWdhdGlvbic7XHJcbmltcG9ydCB7IEJhc2VTY3JhcGVyIH0gZnJvbSAnLi9iYXNlLXNjcmFwZXInO1xyXG5pbXBvcnQgeyBTY3JhcGVyRXJyb3JUeXBlcyB9IGZyb20gJy4vZXJyb3JzJztcclxuaW1wb3J0IHsgdHlwZSBEZXZpY2VUcnVzdERhdGEsIHR5cGUgU2NyYXBlckNyZWRlbnRpYWxzLCB0eXBlIFNjcmFwZXJTY3JhcGluZ1Jlc3VsdCB9IGZyb20gJy4vaW50ZXJmYWNlJztcclxuXHJcbmNvbnN0IGRlYnVnID0gZ2V0RGVidWcoJ2Jhc2Utc2NyYXBlci13aXRoLWJyb3dzZXInKTtcclxuXHJcbmVudW0gTG9naW5CYXNlUmVzdWx0cyB7XHJcbiAgU3VjY2VzcyA9ICdTVUNDRVNTJyxcclxuICBVbmtub3duRXJyb3IgPSAnVU5LTk9XTl9FUlJPUicsXHJcbn1cclxuXHJcbmNvbnN0IHsgVGltZW91dCwgR2VuZXJpYywgR2VuZXJhbCwgLi4ucmVzdCB9ID0gU2NyYXBlckVycm9yVHlwZXM7XHJcbmV4cG9ydCBjb25zdCBMb2dpblJlc3VsdHMgPSB7XHJcbiAgLi4ucmVzdCxcclxuICAuLi5Mb2dpbkJhc2VSZXN1bHRzLFxyXG59O1xyXG5cclxuZXhwb3J0IHR5cGUgTG9naW5SZXN1bHRzID1cclxuICB8IEV4Y2x1ZGU8U2NyYXBlckVycm9yVHlwZXMsIFNjcmFwZXJFcnJvclR5cGVzLlRpbWVvdXQgfCBTY3JhcGVyRXJyb3JUeXBlcy5HZW5lcmljIHwgU2NyYXBlckVycm9yVHlwZXMuR2VuZXJhbD5cclxuICB8IExvZ2luQmFzZVJlc3VsdHM7XHJcblxyXG5leHBvcnQgdHlwZSBQb3NzaWJsZUxvZ2luUmVzdWx0cyA9IHtcclxuICBba2V5IGluIExvZ2luUmVzdWx0c10/OiAoc3RyaW5nIHwgUmVnRXhwIHwgKChvcHRpb25zPzogeyBwYWdlPzogUGFnZSB9KSA9PiBQcm9taXNlPGJvb2xlYW4+KSlbXTtcclxufTtcclxuXHJcbmV4cG9ydCBpbnRlcmZhY2UgTG9naW5PcHRpb25zIHtcclxuICBsb2dpblVybDogc3RyaW5nO1xyXG4gIGNoZWNrUmVhZGluZXNzPzogKCkgPT4gUHJvbWlzZTx2b2lkPjtcclxuICBmaWVsZHM6IHsgc2VsZWN0b3I6IHN0cmluZzsgdmFsdWU6IHN0cmluZyB9W107XHJcbiAgc3VibWl0QnV0dG9uU2VsZWN0b3I6IHN0cmluZyB8ICgoKSA9PiBQcm9taXNlPHZvaWQ+KTtcclxuICBwcmVBY3Rpb24/OiAoKSA9PiBQcm9taXNlPEZyYW1lIHwgdm9pZD47XHJcbiAgcG9zdEFjdGlvbj86ICgpID0+IFByb21pc2U8dm9pZD47XHJcbiAgcG9zc2libGVSZXN1bHRzOiBQb3NzaWJsZUxvZ2luUmVzdWx0cztcclxuICB1c2VyQWdlbnQ/OiBzdHJpbmc7XHJcbiAgd2FpdFVudGlsPzogUHVwcGV0ZWVyTGlmZUN5Y2xlRXZlbnQ7XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGdldEtleUJ5VmFsdWUob2JqZWN0OiBQb3NzaWJsZUxvZ2luUmVzdWx0cywgdmFsdWU6IHN0cmluZywgcGFnZTogUGFnZSk6IFByb21pc2U8TG9naW5SZXN1bHRzPiB7XHJcbiAgY29uc3Qga2V5cyA9IE9iamVjdC5rZXlzKG9iamVjdCk7XHJcbiAgZm9yIChjb25zdCBrZXkgb2Yga2V5cykge1xyXG4gICAgLy8gQHRzLWlnbm9yZVxyXG4gICAgY29uc3QgY29uZGl0aW9ucyA9IG9iamVjdFtrZXldO1xyXG5cclxuICAgIGZvciAoY29uc3QgY29uZGl0aW9uIG9mIGNvbmRpdGlvbnMpIHtcclxuICAgICAgbGV0IHJlc3VsdCA9IGZhbHNlO1xyXG5cclxuICAgICAgaWYgKGNvbmRpdGlvbiBpbnN0YW5jZW9mIFJlZ0V4cCkge1xyXG4gICAgICAgIHJlc3VsdCA9IGNvbmRpdGlvbi50ZXN0KHZhbHVlKTtcclxuICAgICAgfSBlbHNlIGlmICh0eXBlb2YgY29uZGl0aW9uID09PSAnZnVuY3Rpb24nKSB7XHJcbiAgICAgICAgcmVzdWx0ID0gYXdhaXQgY29uZGl0aW9uKHsgcGFnZSwgdmFsdWUgfSk7XHJcbiAgICAgIH0gZWxzZSB7XHJcbiAgICAgICAgcmVzdWx0ID0gdmFsdWUudG9Mb3dlckNhc2UoKSA9PT0gY29uZGl0aW9uLnRvTG93ZXJDYXNlKCk7XHJcbiAgICAgIH1cclxuXHJcbiAgICAgIGlmIChyZXN1bHQpIHtcclxuICAgICAgICAvLyBAdHMtaWdub3JlXHJcbiAgICAgICAgcmV0dXJuIFByb21pc2UucmVzb2x2ZShrZXkpO1xyXG4gICAgICB9XHJcbiAgICB9XHJcbiAgfVxyXG5cclxuICByZXR1cm4gUHJvbWlzZS5yZXNvbHZlKExvZ2luUmVzdWx0cy5Vbmtub3duRXJyb3IpO1xyXG59XHJcblxyXG5mdW5jdGlvbiBjcmVhdGVHZW5lcmFsRXJyb3IoKTogU2NyYXBlclNjcmFwaW5nUmVzdWx0IHtcclxuICByZXR1cm4ge1xyXG4gICAgc3VjY2VzczogZmFsc2UsXHJcbiAgICBlcnJvclR5cGU6IFNjcmFwZXJFcnJvclR5cGVzLkdlbmVyYWwsXHJcbiAgfTtcclxufVxyXG5cclxuYXN5bmMgZnVuY3Rpb24gc2FmZUNsZWFudXAoY2xlYW51cDogKCkgPT4gUHJvbWlzZTx2b2lkPikge1xyXG4gIHRyeSB7XHJcbiAgICBhd2FpdCBjbGVhbnVwKCk7XHJcbiAgfSBjYXRjaCAoZSkge1xyXG4gICAgZGVidWcoYENsZWFudXAgZnVuY3Rpb24gZmFpbGVkOiAkeyhlIGFzIEVycm9yKS5tZXNzYWdlfWApO1xyXG4gIH1cclxufVxyXG5cclxuY2xhc3MgQmFzZVNjcmFwZXJXaXRoQnJvd3NlcjxUQ3JlZGVudGlhbHMgZXh0ZW5kcyBTY3JhcGVyQ3JlZGVudGlhbHM+IGV4dGVuZHMgQmFzZVNjcmFwZXI8VENyZWRlbnRpYWxzPiB7XHJcbiAgcHJpdmF0ZSBjbGVhbnVwczogQXJyYXk8KCkgPT4gUHJvbWlzZTx2b2lkPj4gPSBbXTtcclxuXHJcbiAgcHJpdmF0ZSBleHRyYWN0ZWREZXZpY2VUcnVzdERhdGE/OiBEZXZpY2VUcnVzdERhdGE7XHJcblxyXG4gIHByaXZhdGUgZGVmYXVsdFZpZXdwb3J0U2l6ZSA9IHtcclxuICAgIHdpZHRoOiAxMDI0LFxyXG4gICAgaGVpZ2h0OiA3NjgsXHJcbiAgfTtcclxuXHJcbiAgLy8gTk9USUNFIC0gaXQgaXMgZGlzY291cmFnZWQgdG8gdXNlIGJhbmcgKCEpIGluIGdlbmVyYWwuIEl0IGlzIHVzZWQgaGVyZSBiZWNhdXNlXHJcbiAgLy8gYWxsIHRoZSBjbGFzc2VzIHRoYXQgaW5oZXJpdCBmcm9tIHRoaXMgYmFzZSBhc3N1bWUgaXMgaXQgbWFuZGF0b3J5LlxyXG4gIHByb3RlY3RlZCBwYWdlITogUGFnZTtcclxuXHJcbiAgcHJvdGVjdGVkIGdldFZpZXdQb3J0KCkge1xyXG4gICAgcmV0dXJuIHRoaXMub3B0aW9ucy52aWV3cG9ydFNpemUgPz8gdGhpcy5kZWZhdWx0Vmlld3BvcnRTaXplO1xyXG4gIH1cclxuXHJcbiAgYXN5bmMgaW5pdGlhbGl6ZSgpIHtcclxuICAgIGF3YWl0IHN1cGVyLmluaXRpYWxpemUoKTtcclxuICAgIGRlYnVnKCdpbml0aWFsaXplIHNjcmFwZXInKTtcclxuICAgIHRoaXMuZW1pdFByb2dyZXNzKFNjcmFwZXJQcm9ncmVzc1R5cGVzLkluaXRpYWxpemluZyk7XHJcblxyXG4gICAgY29uc3QgcGFnZSA9IGF3YWl0IHRoaXMuaW5pdGlhbGl6ZVBhZ2UoKTtcclxuICAgIGF3YWl0IHBhZ2Uuc2V0Q2FjaGVFbmFibGVkKGZhbHNlKTsgLy8gQ2xlYXIgY2FjaGUgYW5kIGF2b2lkIDMwMCdzIHJlc3BvbnNlIHN0YXR1c1xyXG5cclxuICAgIGlmICghcGFnZSkge1xyXG4gICAgICBkZWJ1ZygnZmFpbGVkIHRvIGluaXRpYXRlIGEgYnJvd3NlciBwYWdlLCBleGl0Jyk7XHJcbiAgICAgIHJldHVybjtcclxuICAgIH1cclxuXHJcbiAgICB0aGlzLnBhZ2UgPSBwYWdlO1xyXG5cclxuICAgIGlmICgncGFnZScgaW4gdGhpcy5vcHRpb25zKSB7XHJcbiAgICAgIGRlYnVnKCdwYWdlIHdhcyBwcm92aWRlZCBpbiBvcHRpb25zLCBpdHMgbGlmZWN5Y2xlIGlzIG93bmVkIGJ5IHRoZSBjYWxsZXInKTtcclxuICAgIH0gZWxzZSB7XHJcbiAgICAgIHRoaXMuY2xlYW51cHMucHVzaCgoKSA9PiBwYWdlLmNsb3NlKCkpO1xyXG4gICAgfVxyXG5cclxuICAgIGlmICh0aGlzLm9wdGlvbnMuZGVmYXVsdFRpbWVvdXQpIHtcclxuICAgICAgdGhpcy5wYWdlLnNldERlZmF1bHRUaW1lb3V0KHRoaXMub3B0aW9ucy5kZWZhdWx0VGltZW91dCk7XHJcbiAgICB9XHJcblxyXG4gICAgaWYgKHRoaXMub3B0aW9ucy5wcmVwYXJlUGFnZSkge1xyXG4gICAgICBkZWJ1ZyhcImV4ZWN1dGUgJ3ByZXBhcmVQYWdlJyBpbnRlcmNlcHRvciBwcm92aWRlZCBpbiBvcHRpb25zXCIpO1xyXG4gICAgICBhd2FpdCB0aGlzLm9wdGlvbnMucHJlcGFyZVBhZ2UodGhpcy5wYWdlKTtcclxuICAgIH1cclxuXHJcbiAgICBjb25zdCB2aWV3cG9ydCA9IHRoaXMuZ2V0Vmlld1BvcnQoKTtcclxuICAgIGRlYnVnKGBzZXQgdmlld3BvcnQgdG8gd2lkdGggJHt2aWV3cG9ydC53aWR0aH0sIGhlaWdodCAke3ZpZXdwb3J0LmhlaWdodH1gKTtcclxuICAgIGF3YWl0IHRoaXMucGFnZS5zZXRWaWV3cG9ydCh7XHJcbiAgICAgIHdpZHRoOiB2aWV3cG9ydC53aWR0aCxcclxuICAgICAgaGVpZ2h0OiB2aWV3cG9ydC5oZWlnaHQsXHJcbiAgICB9KTtcclxuXHJcbiAgICB0aGlzLnBhZ2Uub24oJ3JlcXVlc3RmYWlsZWQnLCByZXF1ZXN0ID0+IHtcclxuICAgICAgZGVidWcoJ1JlcXVlc3QgZmFpbGVkOiAlcyAlcycsIHJlcXVlc3QuZmFpbHVyZSgpPy5lcnJvclRleHQsIHJlcXVlc3QudXJsKCkpO1xyXG4gICAgfSk7XHJcblxyXG4gICAgaWYgKHRoaXMub3B0aW9ucy5kZXZpY2VUcnVzdERhdGEpIHtcclxuICAgICAgdHJ5IHtcclxuICAgICAgICBhd2FpdCB0aGlzLmluamVjdERldmljZVRydXN0RGF0YSh0aGlzLm9wdGlvbnMuZGV2aWNlVHJ1c3REYXRhKTtcclxuICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgIGRlYnVnKGBmYWlsZWQgdG8gaW5qZWN0IGRldmljZSB0cnVzdCBkYXRhLCBjb250aW51aW5nIHdpdGhvdXQgaXQ6ICR7KGUgYXMgRXJyb3IpLm1lc3NhZ2V9YCk7XHJcbiAgICAgIH1cclxuICAgIH1cclxuICB9XHJcblxyXG4gIHByaXZhdGUgYXN5bmMgaW5pdGlhbGl6ZVBhZ2UoKSB7XHJcbiAgICBkZWJ1ZygnaW5pdGlhbGl6ZSBicm93c2VyIHBhZ2UnKTtcclxuICAgIGlmICgncGFnZScgaW4gdGhpcy5vcHRpb25zKSB7XHJcbiAgICAgIGRlYnVnKCdVc2luZyB0aGUgcGFnZSBpbnN0YW5jZSBwcm92aWRlZCBpbiBvcHRpb25zJyk7XHJcbiAgICAgIHJldHVybiB0aGlzLm9wdGlvbnMucGFnZTtcclxuICAgIH1cclxuXHJcbiAgICBpZiAoJ2Jyb3dzZXJDb250ZXh0JyBpbiB0aGlzLm9wdGlvbnMpIHtcclxuICAgICAgZGVidWcoJ1VzaW5nIHRoZSBicm93c2VyIGNvbnRleHQgcHJvdmlkZWQgaW4gb3B0aW9ucycpO1xyXG4gICAgICByZXR1cm4gdGhpcy5vcHRpb25zLmJyb3dzZXJDb250ZXh0Lm5ld1BhZ2UoKTtcclxuICAgIH1cclxuXHJcbiAgICBpZiAoJ2Jyb3dzZXInIGluIHRoaXMub3B0aW9ucykge1xyXG4gICAgICBkZWJ1ZygnVXNpbmcgdGhlIGJyb3dzZXIgaW5zdGFuY2UgcHJvdmlkZWQgaW4gb3B0aW9ucycpO1xyXG4gICAgICBjb25zdCB7IGJyb3dzZXIgfSA9IHRoaXMub3B0aW9ucztcclxuXHJcbiAgICAgIC8qKlxyXG4gICAgICAgKiBGb3IgYmFja3dhcmQgY29tcGF0aWJpbGl0eSwgd2Ugd2lsbCBjbG9zZSB0aGUgYnJvd3NlciBldmVuIGlmIHdlIGRpZG4ndCBjcmVhdGUgaXRcclxuICAgICAgICovXHJcbiAgICAgIGlmICghdGhpcy5vcHRpb25zLnNraXBDbG9zZUJyb3dzZXIpIHtcclxuICAgICAgICB0aGlzLmNsZWFudXBzLnB1c2goYXN5bmMgKCkgPT4ge1xyXG4gICAgICAgICAgZGVidWcoJ2Nsb3NpbmcgdGhlIGJyb3dzZXInKTtcclxuICAgICAgICAgIGF3YWl0IGJyb3dzZXIuY2xvc2UoKTtcclxuICAgICAgICB9KTtcclxuICAgICAgfVxyXG5cclxuICAgICAgcmV0dXJuIGJyb3dzZXIubmV3UGFnZSgpO1xyXG4gICAgfVxyXG5cclxuICAgIGNvbnN0IHsgdGltZW91dCwgYXJncywgZXhlY3V0YWJsZVBhdGgsIHNob3dCcm93c2VyIH0gPSB0aGlzLm9wdGlvbnM7XHJcblxyXG4gICAgY29uc3QgaGVhZGxlc3MgPSAhc2hvd0Jyb3dzZXI7XHJcbiAgICBkZWJ1ZyhgbGF1bmNoIGEgYnJvd3NlciB3aXRoIGhlYWRsZXNzIG1vZGUgPSAke2hlYWRsZXNzfWApO1xyXG5cclxuICAgIGNvbnN0IGJyb3dzZXIgPSBhd2FpdCBwdXBwZXRlZXIubGF1bmNoKHtcclxuICAgICAgZW52OiB0aGlzLm9wdGlvbnMudmVyYm9zZSA/IHsgREVCVUc6ICcqJywgLi4ucHJvY2Vzcy5lbnYgfSA6IHVuZGVmaW5lZCxcclxuICAgICAgaGVhZGxlc3MsXHJcbiAgICAgIGV4ZWN1dGFibGVQYXRoLFxyXG4gICAgICBhcmdzLFxyXG4gICAgICB0aW1lb3V0LFxyXG4gICAgfSk7XHJcblxyXG4gICAgdGhpcy5jbGVhbnVwcy5wdXNoKGFzeW5jICgpID0+IHtcclxuICAgICAgZGVidWcoJ2Nsb3NpbmcgdGhlIGJyb3dzZXInKTtcclxuICAgICAgYXdhaXQgYnJvd3Nlci5jbG9zZSgpO1xyXG4gICAgfSk7XHJcblxyXG4gICAgaWYgKHRoaXMub3B0aW9ucy5wcmVwYXJlQnJvd3Nlcikge1xyXG4gICAgICBkZWJ1ZyhcImV4ZWN1dGUgJ3ByZXBhcmVCcm93c2VyJyBpbnRlcmNlcHRvciBwcm92aWRlZCBpbiBvcHRpb25zXCIpO1xyXG4gICAgICBhd2FpdCB0aGlzLm9wdGlvbnMucHJlcGFyZUJyb3dzZXIoYnJvd3Nlcik7XHJcbiAgICB9XHJcblxyXG4gICAgZGVidWcoJ2NyZWF0ZSBhIG5ldyBicm93c2VyIHBhZ2UnKTtcclxuICAgIHJldHVybiBicm93c2VyLm5ld1BhZ2UoKTtcclxuICB9XHJcblxyXG4gIGFzeW5jIG5hdmlnYXRlVG8oXHJcbiAgICB1cmw6IHN0cmluZyxcclxuICAgIHdhaXRVbnRpbDogUHVwcGV0ZWVyTGlmZUN5Y2xlRXZlbnQgfCB1bmRlZmluZWQgPSAnbG9hZCcsXHJcbiAgICByZXRyaWVzID0gdGhpcy5vcHRpb25zLm5hdmlnYXRpb25SZXRyeUNvdW50ID8/IDAsXHJcbiAgKTogUHJvbWlzZTx2b2lkPiB7XHJcbiAgICAvLyBBIGNhbGxlci1wcm92aWRlZCBwYWdlIGlzIGFscmVhZHkgb24gdGhlIHRhcmdldCB1cmwsIGxvYWRlZCBvdXRzaWRlIG9mIGF1dG9tYXRpb25cclxuICAgIC8vIGNvbnRyb2wuIE5hdmlnYXRpbmcgaXQgaGVyZSBpcyBleGFjdGx5IHdoYXQgc29tZSBwcm92aWRlcnMnIGFudGktYm90IGNoZWNrcyBsb29rXHJcbiAgICAvLyBmb3IsIHNvIGtlZXAgdGhlIHBhZ2UgYXMgaXQgd2FzIGhhbmRlZCB0byB1cy5cclxuICAgIGlmICgncGFnZScgaW4gdGhpcy5vcHRpb25zICYmIHRoaXMucGFnZT8udXJsKCkuc3RhcnRzV2l0aCh1cmwpKSB7XHJcbiAgICAgIGRlYnVnKGBhbHJlYWR5IG9uICR7dXJsfSBpbiB0aGUgcGFnZSBwcm92aWRlZCBpbiBvcHRpb25zLCBza2lwcGluZyBuYXZpZ2F0aW9uYCk7XHJcbiAgICAgIHJldHVybjtcclxuICAgIH1cclxuXHJcbiAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IHRoaXMucGFnZT8uZ290byh1cmwsIHsgd2FpdFVudGlsIH0pO1xyXG4gICAgaWYgKHJlc3BvbnNlID09PSBudWxsKSB7XHJcbiAgICAgIC8vIG5vdGU6IHJlc3BvbnNlIHdpbGwgYmUgbnVsbCB3aGVuIG5hdmlnYXRpbmcgdG8gc2FtZSB1cmwgd2hpbGUgY2hhbmdpbmcgdGhlIGhhc2ggcGFydC5cclxuICAgICAgLy8gdGhlIGNvbmRpdGlvbiBiZWxvdyB3aWxsIGFsd2F5cyBhY2NlcHQgbnVsbCBhcyB2YWxpZCByZXN1bHQuXHJcbiAgICAgIHJldHVybjtcclxuICAgIH1cclxuXHJcbiAgICBpZiAoIXJlc3BvbnNlKSB7XHJcbiAgICAgIHRocm93IG5ldyBFcnJvcihgRXJyb3Igd2hpbGUgdHJ5aW5nIHRvIG5hdmlnYXRlIHRvIHVybCAke3VybH0sIHJlc3BvbnNlIGlzIHVuZGVmaW5lZGApO1xyXG4gICAgfVxyXG5cclxuICAgIGlmICghcmVzcG9uc2Uub2soKSkge1xyXG4gICAgICBjb25zdCBzdGF0dXMgPSByZXNwb25zZS5zdGF0dXMoKTtcclxuICAgICAgaWYgKHJldHJpZXMgPiAwKSB7XHJcbiAgICAgICAgZGVidWcoYEZhaWxlZCB0byBuYXZpZ2F0ZSB0byB1cmwgJHt1cmx9LCBzdGF0dXMgY29kZTogJHtzdGF0dXN9LCByZXRyeWluZyAke3JldHJpZXN9IG1vcmUgdGltZXNgKTtcclxuICAgICAgICBhd2FpdCB0aGlzLm5hdmlnYXRlVG8odXJsLCB3YWl0VW50aWwsIHJldHJpZXMgLSAxKTtcclxuICAgICAgfSBlbHNlIHtcclxuICAgICAgICB0aHJvdyBuZXcgRXJyb3IoYEZhaWxlZCB0byBuYXZpZ2F0ZSB0byB1cmwgJHt1cmx9LCBzdGF0dXMgY29kZTogJHtzdGF0dXN9YCk7XHJcbiAgICAgIH1cclxuICAgIH1cclxuICB9XHJcblxyXG4gIC8vIGVzbGludC1kaXNhYmxlLW5leHQtbGluZSBAdHlwZXNjcmlwdC1lc2xpbnQvbm8tdW51c2VkLXZhcnNcclxuICBnZXRMb2dpbk9wdGlvbnMoX2NyZWRlbnRpYWxzOiBTY3JhcGVyQ3JlZGVudGlhbHMpOiBMb2dpbk9wdGlvbnMge1xyXG4gICAgdGhyb3cgbmV3IEVycm9yKGBnZXRMb2dpbk9wdGlvbnMoKSBpcyBub3QgY3JlYXRlZCBpbiAke3RoaXMub3B0aW9ucy5jb21wYW55SWR9YCk7XHJcbiAgfVxyXG5cclxuICBhc3luYyBmaWxsSW5wdXRzKHBhZ2VPckZyYW1lOiBQYWdlIHwgRnJhbWUsIGZpZWxkczogeyBzZWxlY3Rvcjogc3RyaW5nOyB2YWx1ZTogc3RyaW5nIH1bXSk6IFByb21pc2U8dm9pZD4ge1xyXG4gICAgY29uc3QgbW9kaWZpZWQgPSBbLi4uZmllbGRzXTtcclxuICAgIGNvbnN0IGlucHV0ID0gbW9kaWZpZWQuc2hpZnQoKTtcclxuXHJcbiAgICBpZiAoIWlucHV0KSB7XHJcbiAgICAgIHJldHVybjtcclxuICAgIH1cclxuICAgIGF3YWl0IGZpbGxJbnB1dChwYWdlT3JGcmFtZSwgaW5wdXQuc2VsZWN0b3IsIGlucHV0LnZhbHVlKTtcclxuICAgIGlmIChtb2RpZmllZC5sZW5ndGgpIHtcclxuICAgICAgYXdhaXQgdGhpcy5maWxsSW5wdXRzKHBhZ2VPckZyYW1lLCBtb2RpZmllZCk7XHJcbiAgICB9XHJcbiAgfVxyXG5cclxuICBhc3luYyBsb2dpbihjcmVkZW50aWFsczogU2NyYXBlckNyZWRlbnRpYWxzKTogUHJvbWlzZTxTY3JhcGVyU2NyYXBpbmdSZXN1bHQ+IHtcclxuICAgIGlmICghY3JlZGVudGlhbHMgfHwgIXRoaXMucGFnZSkge1xyXG4gICAgICByZXR1cm4gY3JlYXRlR2VuZXJhbEVycm9yKCk7XHJcbiAgICB9XHJcblxyXG4gICAgZGVidWcoJ2V4ZWN1dGUgbG9naW4gcHJvY2VzcycpO1xyXG4gICAgY29uc3QgbG9naW5PcHRpb25zID0gdGhpcy5nZXRMb2dpbk9wdGlvbnMoY3JlZGVudGlhbHMpO1xyXG5cclxuICAgIGlmIChsb2dpbk9wdGlvbnMudXNlckFnZW50KSB7XHJcbiAgICAgIGRlYnVnKCdzZXQgY3VzdG9tIHVzZXIgYWdlbnQgcHJvdmlkZWQgaW4gb3B0aW9ucycpO1xyXG4gICAgICBhd2FpdCB0aGlzLnBhZ2Uuc2V0VXNlckFnZW50KGxvZ2luT3B0aW9ucy51c2VyQWdlbnQpO1xyXG4gICAgfVxyXG5cclxuICAgIGRlYnVnKCduYXZpZ2F0ZSB0byBsb2dpbiB1cmwnKTtcclxuICAgIGF3YWl0IHRoaXMubmF2aWdhdGVUbyhsb2dpbk9wdGlvbnMubG9naW5VcmwsIGxvZ2luT3B0aW9ucy53YWl0VW50aWwpO1xyXG4gICAgaWYgKGxvZ2luT3B0aW9ucy5jaGVja1JlYWRpbmVzcykge1xyXG4gICAgICBkZWJ1ZyhcImV4ZWN1dGUgJ2NoZWNrUmVhZGluZXNzJyBpbnRlcmNlcHRvciBwcm92aWRlZCBpbiBsb2dpbiBvcHRpb25zXCIpO1xyXG4gICAgICBhd2FpdCBsb2dpbk9wdGlvbnMuY2hlY2tSZWFkaW5lc3MoKTtcclxuICAgIH0gZWxzZSBpZiAodHlwZW9mIGxvZ2luT3B0aW9ucy5zdWJtaXRCdXR0b25TZWxlY3RvciA9PT0gJ3N0cmluZycpIHtcclxuICAgICAgZGVidWcoJ3dhaXQgdW50aWwgc3VibWl0IGJ1dHRvbiBpcyBhdmFpbGFibGUnKTtcclxuICAgICAgYXdhaXQgd2FpdFVudGlsRWxlbWVudEZvdW5kKHRoaXMucGFnZSwgbG9naW5PcHRpb25zLnN1Ym1pdEJ1dHRvblNlbGVjdG9yKTtcclxuICAgIH1cclxuXHJcbiAgICBsZXQgbG9naW5GcmFtZU9yUGFnZTogUGFnZSB8IEZyYW1lIHwgbnVsbCA9IHRoaXMucGFnZTtcclxuICAgIGlmIChsb2dpbk9wdGlvbnMucHJlQWN0aW9uKSB7XHJcbiAgICAgIGRlYnVnKFwiZXhlY3V0ZSAncHJlQWN0aW9uJyBpbnRlcmNlcHRvciBwcm92aWRlZCBpbiBsb2dpbiBvcHRpb25zXCIpO1xyXG4gICAgICBsb2dpbkZyYW1lT3JQYWdlID0gKGF3YWl0IGxvZ2luT3B0aW9ucy5wcmVBY3Rpb24oKSkgfHwgdGhpcy5wYWdlO1xyXG4gICAgfVxyXG5cclxuICAgIGRlYnVnKCdmaWxsIGxvZ2luIGNvbXBvbmVudHMgaW5wdXQgd2l0aCByZWxldmFudCB2YWx1ZXMnKTtcclxuICAgIGF3YWl0IHRoaXMuZmlsbElucHV0cyhsb2dpbkZyYW1lT3JQYWdlLCBsb2dpbk9wdGlvbnMuZmllbGRzKTtcclxuICAgIGRlYnVnKCdjbGljayBvbiBsb2dpbiBzdWJtaXQgYnV0dG9uJyk7XHJcbiAgICBpZiAodHlwZW9mIGxvZ2luT3B0aW9ucy5zdWJtaXRCdXR0b25TZWxlY3RvciA9PT0gJ3N0cmluZycpIHtcclxuICAgICAgYXdhaXQgY2xpY2tCdXR0b24obG9naW5GcmFtZU9yUGFnZSwgbG9naW5PcHRpb25zLnN1Ym1pdEJ1dHRvblNlbGVjdG9yKTtcclxuICAgIH0gZWxzZSB7XHJcbiAgICAgIGF3YWl0IGxvZ2luT3B0aW9ucy5zdWJtaXRCdXR0b25TZWxlY3RvcigpO1xyXG4gICAgfVxyXG4gICAgdGhpcy5lbWl0UHJvZ3Jlc3MoU2NyYXBlclByb2dyZXNzVHlwZXMuTG9nZ2luZ0luKTtcclxuXHJcbiAgICBpZiAobG9naW5PcHRpb25zLnBvc3RBY3Rpb24pIHtcclxuICAgICAgZGVidWcoXCJleGVjdXRlICdwb3N0QWN0aW9uJyBpbnRlcmNlcHRvciBwcm92aWRlZCBpbiBsb2dpbiBvcHRpb25zXCIpO1xyXG4gICAgICBhd2FpdCBsb2dpbk9wdGlvbnMucG9zdEFjdGlvbigpO1xyXG4gICAgfSBlbHNlIHtcclxuICAgICAgZGVidWcoJ3dhaXQgZm9yIHBhZ2UgbmF2aWdhdGlvbicpO1xyXG4gICAgICBhd2FpdCB3YWl0Rm9yTmF2aWdhdGlvbih0aGlzLnBhZ2UpO1xyXG4gICAgfVxyXG5cclxuICAgIGRlYnVnKCdjaGVjayBsb2dpbiByZXN1bHQnKTtcclxuICAgIGNvbnN0IGN1cnJlbnQgPSBhd2FpdCBnZXRDdXJyZW50VXJsKHRoaXMucGFnZSwgdHJ1ZSk7XHJcbiAgICBjb25zdCBsb2dpblJlc3VsdCA9IGF3YWl0IGdldEtleUJ5VmFsdWUobG9naW5PcHRpb25zLnBvc3NpYmxlUmVzdWx0cywgY3VycmVudCwgdGhpcy5wYWdlKTtcclxuICAgIGRlYnVnKGBoYW5kbGUgbG9naW4gcmVzdWx0cyAke2xvZ2luUmVzdWx0fWApO1xyXG4gICAgcmV0dXJuIHRoaXMuaGFuZGxlTG9naW5SZXN1bHQobG9naW5SZXN1bHQpO1xyXG4gIH1cclxuXHJcbiAgYXN5bmMgc2NyYXBlKGNyZWRlbnRpYWxzOiBUQ3JlZGVudGlhbHMpOiBQcm9taXNlPFNjcmFwZXJTY3JhcGluZ1Jlc3VsdD4ge1xyXG4gICAgdGhpcy5leHRyYWN0ZWREZXZpY2VUcnVzdERhdGEgPSB1bmRlZmluZWQ7XHJcbiAgICBjb25zdCByZXN1bHQgPSBhd2FpdCBzdXBlci5zY3JhcGUoY3JlZGVudGlhbHMpO1xyXG4gICAgaWYgKHJlc3VsdC5zdWNjZXNzICYmIHRoaXMuZXh0cmFjdGVkRGV2aWNlVHJ1c3REYXRhKSB7XHJcbiAgICAgIHJlc3VsdC5kZXZpY2VUcnVzdERhdGEgPSB0aGlzLmV4dHJhY3RlZERldmljZVRydXN0RGF0YTtcclxuICAgIH1cclxuICAgIHJldHVybiByZXN1bHQ7XHJcbiAgfVxyXG5cclxuICBhc3luYyB0ZXJtaW5hdGUoX3N1Y2Nlc3M6IGJvb2xlYW4pIHtcclxuICAgIGRlYnVnKGB0ZXJtaW5hdGluZyBicm93c2VyIHdpdGggc3VjY2VzcyA9ICR7X3N1Y2Nlc3N9YCk7XHJcbiAgICB0aGlzLmVtaXRQcm9ncmVzcyhTY3JhcGVyUHJvZ3Jlc3NUeXBlcy5UZXJtaW5hdGluZyk7XHJcblxyXG4gICAgaWYgKCFfc3VjY2VzcyAmJiAhIXRoaXMub3B0aW9ucy5zdG9yZUZhaWx1cmVTY3JlZW5TaG90UGF0aCkge1xyXG4gICAgICBkZWJ1ZyhgY3JlYXRlIGEgc25hcHNob3QgYmVmb3JlIHRlcm1pbmF0ZWQgaW4gJHt0aGlzLm9wdGlvbnMuc3RvcmVGYWlsdXJlU2NyZWVuU2hvdFBhdGh9YCk7XHJcbiAgICAgIGF3YWl0IHRoaXMucGFnZS5zY3JlZW5zaG90KHtcclxuICAgICAgICBwYXRoOiB0aGlzLm9wdGlvbnMuc3RvcmVGYWlsdXJlU2NyZWVuU2hvdFBhdGgsXHJcbiAgICAgICAgZnVsbFBhZ2U6IHRydWUsXHJcbiAgICAgIH0pO1xyXG4gICAgfVxyXG5cclxuICAgIGlmIChfc3VjY2VzcyAmJiB0aGlzLnBhZ2UpIHtcclxuICAgICAgdHJ5IHtcclxuICAgICAgICB0aGlzLmV4dHJhY3RlZERldmljZVRydXN0RGF0YSA9IGF3YWl0IHRoaXMuZXh0cmFjdERldmljZVRydXN0RGF0YSgpO1xyXG4gICAgICAgIGRlYnVnKFxyXG4gICAgICAgICAgJ2V4dHJhY3RlZCBkZXZpY2UgdHJ1c3QgZGF0YTogJWQgY29va2llcywgJWQgbG9jYWxTdG9yYWdlIGVudHJpZXMnLFxyXG4gICAgICAgICAgdGhpcy5leHRyYWN0ZWREZXZpY2VUcnVzdERhdGEuY29va2llcy5sZW5ndGgsXHJcbiAgICAgICAgICBPYmplY3Qua2V5cyh0aGlzLmV4dHJhY3RlZERldmljZVRydXN0RGF0YS5sb2NhbFN0b3JhZ2UpLmxlbmd0aCxcclxuICAgICAgICApO1xyXG4gICAgICB9IGNhdGNoIChlKSB7XHJcbiAgICAgICAgZGVidWcoYGZhaWxlZCB0byBleHRyYWN0IGRldmljZSB0cnVzdCBkYXRhOiAkeyhlIGFzIEVycm9yKS5tZXNzYWdlfWApO1xyXG4gICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgYXdhaXQgUHJvbWlzZS5hbGwodGhpcy5jbGVhbnVwcy5yZXZlcnNlKCkubWFwKHNhZmVDbGVhbnVwKSk7XHJcbiAgICB0aGlzLmNsZWFudXBzID0gW107XHJcbiAgfVxyXG5cclxuICBwcml2YXRlIGFzeW5jIGluamVjdERldmljZVRydXN0RGF0YShkYXRhOiBEZXZpY2VUcnVzdERhdGEpIHtcclxuICAgIGRlYnVnKCdpbmplY3RpbmcgZGV2aWNlIHRydXN0IGRhdGEnKTtcclxuICAgIGlmIChkYXRhLmNvb2tpZXM/Lmxlbmd0aCkge1xyXG4gICAgICBhd2FpdCB0aGlzLnBhZ2Uuc2V0Q29va2llKC4uLmRhdGEuY29va2llcyk7XHJcbiAgICAgIGRlYnVnKGBpbmplY3RlZCAke2RhdGEuY29va2llcy5sZW5ndGh9IGNvb2tpZXNgKTtcclxuICAgIH1cclxuICAgIGlmIChkYXRhLmxvY2FsU3RvcmFnZSAmJiBPYmplY3Qua2V5cyhkYXRhLmxvY2FsU3RvcmFnZSkubGVuZ3RoKSB7XHJcbiAgICAgIC8vIGxvY2FsU3RvcmFnZSBpcyBvcmlnaW4tc2NvcGVkIOKAlCBpdCBNVVNUIGJlIHJlc3RvcmVkIG9uIHRoZSBzYW1lIG9yaWdpbiBpdCB3YXMgY2FwdHVyZWRcclxuICAgICAgLy8gZnJvbSwgb3RoZXJ3aXNlIHRoZSBiYW5rJ3MgbG9naW4gSlMgcmVhZHMgYW4gZW1wdHkgZGV2aWNlLXRydXN0IGlkIGFuZCByZS1jaGFsbGVuZ2VzIDJGQS5cclxuICAgICAgLy8gUHJlZmVyIHRoZSByZWNvcmRlZCBvcmlnaW47IGZhbGwgYmFjayAoZm9yIG9sZGVyIHRydXN0IGRhdGEpIHRvIHRoZSBtb3N0IHNwZWNpZmljXHJcbiAgICAgIC8vIGhvc3Qtb25seSBjb29raWUgZG9tYWluIHJhdGhlciB0aGFuIHRoZSBmaXJzdCBjb29raWUncyAob2Z0ZW4gYSB3aWxkY2FyZCBwYXJlbnQpIGRvbWFpbi5cclxuICAgICAgY29uc3QgZmFsbGJhY2tEb21haW4gPSAoZGF0YS5jb29raWVzID8/IFtdKVxyXG4gICAgICAgIC5tYXAoYyA9PiBjLmRvbWFpbilcclxuICAgICAgICAuZmlsdGVyKChkKTogZCBpcyBzdHJpbmcgPT4gISFkICYmICFkLnN0YXJ0c1dpdGgoJy4nKSlcclxuICAgICAgICAuc29ydCgoYSwgYikgPT4gYi5sZW5ndGggLSBhLmxlbmd0aClbMF07XHJcbiAgICAgIGNvbnN0IG9yaWdpbiA9IGRhdGEub3JpZ2luID8/IChmYWxsYmFja0RvbWFpbiA/IGBodHRwczovLyR7ZmFsbGJhY2tEb21haW59YCA6IHVuZGVmaW5lZCk7XHJcbiAgICAgIGlmIChvcmlnaW4pIHtcclxuICAgICAgICBhd2FpdCB0aGlzLnBhZ2UuZ290byhvcmlnaW4sIHsgd2FpdFVudGlsOiAnZG9tY29udGVudGxvYWRlZCcgfSk7XHJcbiAgICAgICAgYXdhaXQgdGhpcy5wYWdlLmV2YWx1YXRlKChpdGVtczogUmVjb3JkPHN0cmluZywgc3RyaW5nPikgPT4ge1xyXG4gICAgICAgICAgZm9yIChjb25zdCBba2V5LCB2YWx1ZV0gb2YgT2JqZWN0LmVudHJpZXMoaXRlbXMpKSB7XHJcbiAgICAgICAgICAgIHdpbmRvdy5sb2NhbFN0b3JhZ2Uuc2V0SXRlbShrZXksIHZhbHVlKTtcclxuICAgICAgICAgIH1cclxuICAgICAgICB9LCBkYXRhLmxvY2FsU3RvcmFnZSk7XHJcbiAgICAgICAgZGVidWcoYGluamVjdGVkICR7T2JqZWN0LmtleXMoZGF0YS5sb2NhbFN0b3JhZ2UpLmxlbmd0aH0gbG9jYWxTdG9yYWdlIGVudHJpZXMgYXQgJHtvcmlnaW59YCk7XHJcbiAgICAgIH1cclxuICAgIH1cclxuICB9XHJcblxyXG4gIHByaXZhdGUgYXN5bmMgZXh0cmFjdERldmljZVRydXN0RGF0YSgpOiBQcm9taXNlPERldmljZVRydXN0RGF0YT4ge1xyXG4gICAgY29uc3QgcmF3Q29va2llcyA9IGF3YWl0IHRoaXMucGFnZS5jb29raWVzKCk7XHJcbiAgICBjb25zdCBjb29raWVzID0gcmF3Q29va2llcy5tYXAoKHsgbmFtZSwgdmFsdWUsIGRvbWFpbiwgcGF0aCwgZXhwaXJlcywgaHR0cE9ubHksIHNlY3VyZSwgc2FtZVNpdGUgfSkgPT4gKHtcclxuICAgICAgbmFtZSxcclxuICAgICAgdmFsdWUsXHJcbiAgICAgIGRvbWFpbixcclxuICAgICAgcGF0aCxcclxuICAgICAgZXhwaXJlcyxcclxuICAgICAgaHR0cE9ubHksXHJcbiAgICAgIHNlY3VyZSxcclxuICAgICAgc2FtZVNpdGUsXHJcbiAgICB9KSk7XHJcblxyXG4gICAgY29uc3QgbG9jYWxTdG9yYWdlID0gYXdhaXQgdGhpcy5wYWdlLmV2YWx1YXRlKCgpID0+IHtcclxuICAgICAgY29uc3QgaXRlbXM6IFJlY29yZDxzdHJpbmcsIHN0cmluZz4gPSB7fTtcclxuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCB3aW5kb3cubG9jYWxTdG9yYWdlLmxlbmd0aDsgaSsrKSB7XHJcbiAgICAgICAgY29uc3Qga2V5ID0gd2luZG93LmxvY2FsU3RvcmFnZS5rZXkoaSkhO1xyXG4gICAgICAgIGl0ZW1zW2tleV0gPSB3aW5kb3cubG9jYWxTdG9yYWdlLmdldEl0ZW0oa2V5KSE7XHJcbiAgICAgIH1cclxuICAgICAgcmV0dXJuIGl0ZW1zO1xyXG4gICAgfSk7XHJcblxyXG4gICAgY29uc3Qgb3JpZ2luID0gYXdhaXQgdGhpcy5wYWdlLmV2YWx1YXRlKCgpID0+IHdpbmRvdy5sb2NhdGlvbi5vcmlnaW4pO1xyXG5cclxuICAgIHJldHVybiB7IGNvb2tpZXMsIGxvY2FsU3RvcmFnZSwgb3JpZ2luIH07XHJcbiAgfVxyXG5cclxuICBwcml2YXRlIGhhbmRsZUxvZ2luUmVzdWx0KGxvZ2luUmVzdWx0OiBMb2dpblJlc3VsdHMpIHtcclxuICAgIHN3aXRjaCAobG9naW5SZXN1bHQpIHtcclxuICAgICAgY2FzZSBMb2dpblJlc3VsdHMuU3VjY2VzczpcclxuICAgICAgICB0aGlzLmVtaXRQcm9ncmVzcyhTY3JhcGVyUHJvZ3Jlc3NUeXBlcy5Mb2dpblN1Y2Nlc3MpO1xyXG4gICAgICAgIHJldHVybiB7IHN1Y2Nlc3M6IHRydWUgfTtcclxuICAgICAgY2FzZSBMb2dpblJlc3VsdHMuSW52YWxpZFBhc3N3b3JkOlxyXG4gICAgICBjYXNlIExvZ2luUmVzdWx0cy5Vbmtub3duRXJyb3I6XHJcbiAgICAgICAgdGhpcy5lbWl0UHJvZ3Jlc3MoU2NyYXBlclByb2dyZXNzVHlwZXMuTG9naW5GYWlsZWQpO1xyXG4gICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICBzdWNjZXNzOiBmYWxzZSxcclxuICAgICAgICAgIGVycm9yVHlwZTpcclxuICAgICAgICAgICAgbG9naW5SZXN1bHQgPT09IExvZ2luUmVzdWx0cy5JbnZhbGlkUGFzc3dvcmRcclxuICAgICAgICAgICAgICA/IFNjcmFwZXJFcnJvclR5cGVzLkludmFsaWRQYXNzd29yZFxyXG4gICAgICAgICAgICAgIDogU2NyYXBlckVycm9yVHlwZXMuR2VuZXJhbCxcclxuICAgICAgICAgIGVycm9yTWVzc2FnZTogYExvZ2luIGZhaWxlZCB3aXRoICR7bG9naW5SZXN1bHR9IGVycm9yYCxcclxuICAgICAgICB9O1xyXG4gICAgICBjYXNlIExvZ2luUmVzdWx0cy5DaGFuZ2VQYXNzd29yZDpcclxuICAgICAgICB0aGlzLmVtaXRQcm9ncmVzcyhTY3JhcGVyUHJvZ3Jlc3NUeXBlcy5DaGFuZ2VQYXNzd29yZCk7XHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgIHN1Y2Nlc3M6IGZhbHNlLFxyXG4gICAgICAgICAgZXJyb3JUeXBlOiBTY3JhcGVyRXJyb3JUeXBlcy5DaGFuZ2VQYXNzd29yZCxcclxuICAgICAgICB9O1xyXG4gICAgICBjYXNlIExvZ2luUmVzdWx0cy5Ud29GYWN0b3JSZXRyaWV2ZXJNaXNzaW5nOlxyXG4gICAgICAgIHRoaXMuZW1pdFByb2dyZXNzKFNjcmFwZXJQcm9ncmVzc1R5cGVzLkxvZ2luRmFpbGVkKTtcclxuICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgc3VjY2VzczogZmFsc2UsXHJcbiAgICAgICAgICBlcnJvclR5cGU6IFNjcmFwZXJFcnJvclR5cGVzLlR3b0ZhY3RvclJldHJpZXZlck1pc3NpbmcsXHJcbiAgICAgICAgfTtcclxuICAgICAgZGVmYXVsdDpcclxuICAgICAgICB0aHJvdyBuZXcgRXJyb3IoYHVuZXhwZWN0ZWQgbG9naW4gcmVzdWx0IFwiJHtsb2dpblJlc3VsdH1cImApO1xyXG4gICAgfVxyXG4gIH1cclxufVxyXG5cclxuZXhwb3J0IHsgQmFzZVNjcmFwZXJXaXRoQnJvd3NlciB9O1xyXG4iXSwibWFwcGluZ3MiOiI7Ozs7OztBQUFBLElBQUFBLFVBQUEsR0FBQUMsc0JBQUEsQ0FBQUMsT0FBQTtBQUNBLElBQUFDLFlBQUEsR0FBQUQsT0FBQTtBQUNBLElBQUFFLE1BQUEsR0FBQUYsT0FBQTtBQUNBLElBQUFHLHFCQUFBLEdBQUFILE9BQUE7QUFDQSxJQUFBSSxXQUFBLEdBQUFKLE9BQUE7QUFDQSxJQUFBSyxZQUFBLEdBQUFMLE9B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QUM7SUFFRixNQUFNRixNQUFNLEdBQUcsTUFBTSxJQUFJLENBQUNwSSxJQUFJLENBQUNxSSxRQUFRLENBQUMsTUFBTUcsTUFBTSxDQUFDVSxRQUFRLENBQUNkLE1BQU0sQ0FBQztJQUVyRSxPQUFPO01BQUVmLE9BQU87TUFBRUMsWUFBWTtNQUFFYztJQUFPLENBQUM7RUFDMUM7RUFFUTFCLGlCQUFpQkEsQ0FBQ0YsV0FBeUIsRUFBRTtJQUNuRCxRQUFRQSxXQUFXO01BQ2pCLEtBQUs3RyxZQUFZLENBQUN3SixPQUFPO1FBQ3ZCLElBQUksQ0FBQ3RILFlBQVksQ0FBQ0MsaUNBQW9CLENBQUNzSCxZQUFZLENBQUM7UUFDcEQsT0FBTztVQUFFdEksT0FBTyxFQUFFO1FBQUssQ0FBQztNQUMxQixLQUFLbkIsWUFBWSxDQUFDMEosZUFBZTtNQUNqQyxLQUFLMUosWUFBWSxDQUFDaUIsWUFBWTtRQUM1QixJQUFJLENBQUNpQixZQUFZLENBQUNDLGlDQUFvQixDQUFDd0gsV0FBVyxDQUFDO1FBQ25ELE9BQU87VUFDTHhJLE9BQU8sRUFBRSxLQUFLO1VBQ2RDLFNBQVMsRUFDUHlGLFdBQVcsS0FBSzdHLFlBQVksQ0FBQzBKLGVBQWUsR0FDeEMzSix5QkFBaUIsQ0FBQzJKLGVBQWUsR0FDakMzSix5QkFBaUIsQ0FBQ0YsT0FBTztVQUMvQitKLFlBQVksRUFBRSxxQkFBcUIvQyxXQUFXO1FBQ2hELENBQUM7TUFDSCxLQUFLN0csWUFBWSxDQUFDNkosY0FBYztRQUM5QixJQUFJLENBQUMzSCxZQUFZLENBQUNDLGlDQUFvQixDQUFDMEgsY0FBYyxDQUFDO1FBQ3RELE9BQU87VUFDTDFJLE9BQU8sRUFBRSxLQUFLO1VBQ2RDLFNBQVMsRUFBRXJCLHlCQUFpQixDQUFDOEo7UUFDL0IsQ0FBQztNQUNILEtBQUs3SixZQUFZLENBQUM4Six5QkFBeUI7UUFDekMsSUFBSSxDQUFDNUgsWUFBWSxDQUFDQyxpQ0FBb0IsQ0FBQ3dILFdBQVcsQ0FBQztRQUNuRCxPQUFPO1VBQ0x4SSxPQUFPLEVBQUUsS0FBSztVQUNkQyxTQUFTLEVBQUVyQix5QkFBaUIsQ0FBQytKO1FBQy9CLENBQUM7TUFDSDtRQUNFLE1BQU0sSUFBSWpGLEtBQUssQ0FBQyw0QkFBNEJnQyxXQUFXLEdBQUcsQ0FBQztJQUMvRDtFQUNGO0FBQ0Y7QUFBQzVHLE9BQUEsQ0FBQXVCLHNCQUFBLEdBQUFBLHNCQUFBIiwiaWdub3JlTGlzdCI6W119