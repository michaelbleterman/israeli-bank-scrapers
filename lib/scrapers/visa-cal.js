"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
exports.raceNavigationWithInvalidPassword = raceNavigationWithInvalidPassword;
var _moment = _interopRequireDefault(require("moment"));
var _debug = require("../helpers/debug");
var _elementsInteractions = require("../helpers/elements-interactions");
var _fetch = require("../helpers/fetch");
var _navigation = require("../helpers/navigation");
var _storage = require("../helpers/storage");
var _transactions = require("../helpers/transactions");
var _waiting = require("../helpers/waiting");
var _transactions2 = require("../transactions");
var _baseScraperWithBrowser = require("./base-scraper-with-browser");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
const apiHeaders = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  Origin: 'https://digital-web.cal-online.co.il',
  Referer: 'https://digital-web.cal-online.co.il',
  'Accept-Language': 'he-IL,he;q=0.9,en-US;q=0.8,en;q=0.7',
  'Sec-Fetch-Site': 'same-site',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Dest': 'empty'
};
const LOGIN_URL = 'https://www.cal-online.co.il/';
const TRANSACTIONS_REQUEST_ENDPOINT = 'https://api.cal-online.co.il/Transactions/api/transactionsDetails/getCardTransactionsDetails';
const FRAMES_REQUEST_ENDPOINT = 'https://api.cal-online.co.il/Frames/api/Frames/GetFrameStatus';
const PENDING_TRANSACTIONS_REQUEST_ENDPOINT = 'https://api.cal-online.co.il/Transactions/api/approvals/getClearanceRequests';
const SSO_AUTHORIZATION_REQUEST_ENDPOINT = 'https://connect.cal-online.co.il/col-rest/calconnect/authentication/SSO';
const InvalidPasswordMessage = 'שם המשתמש או הסיסמה שהוזנו שגויים';
const ChangePasswordMessage = 'להחליף סיסמה';
const ChangePasswordSubtitle = 'הגיע הזמן לסיסמה חדשה';
const ChangePasswordUrl = '/change-password';
const debug = (0, _debug.getDebug)('visa-cal');

/**
 * Budget for waiting on data the Cal SPA writes to sessionStorage after login
 * ("init", "auth-module"). Both waits depend on the same page hydration, so they
 * share a single budget. Note this must stay well below any outer/hard timeout of
 * the caller, so a slow Cal surfaces as a typed TIMEOUT error rather than an
 * opaque abort. Do not set this to 0 expecting "no timeout" - waitUntil rejects
 * immediately in that case.
 */
const SESSION_DATA_TIMEOUT_MS = 60_000;
var TrnTypeCode = /*#__PURE__*/function (TrnTypeCode) {
  TrnTypeCode["regular"] = "5";
  TrnTypeCode["credit"] = "6";
  TrnTypeCode["installments"] = "8";
  TrnTypeCode["standingOrder"] = "9";
  return TrnTypeCode;
}(TrnTypeCode || {});
function isAuthModule(result) {
  return Boolean(result?.auth?.calConnectToken && String(result.auth.calConnectToken).trim());
}
function authModuleOrUndefined(result) {
  return isAuthModule(result) ? result : undefined;
}
function isPending(transaction) {
  return transaction.debCrdDate === undefined; // an arbitrary field that only appears in a completed transaction
}
function isCardTransactionDetails(result) {
  return result.result !== undefined;
}
function isCardPendingTransactionDetails(result) {
  return result.result !== undefined;
}
function getBalanceAmount(frame, accountGroup) {
  if (frame?.nextTotalDebit != null) {
    return frame.nextTotalDebit;
  }
  if (accountGroup?.nextTotalDebitForAccount != null) {
    return accountGroup.nextTotalDebitForAccount;
  }
  if (accountGroup?.frameLimitForCardAmount == null || accountGroup.fictiveMaxAccAmt == null) {
    return undefined;
  }
  return accountGroup.frameLimitForCardAmount - accountGroup.fictiveMaxAccAmt;
}
async function getLoginFrame(page) {
  let frame = null;
  debug('wait until login frame found');
  await (0, _waiting.waitUntil)(() => {
    frame = page.frames().find(f => f.url().includes('connect')) || null;
    return Promise.resolve(!!frame);
  }, 'wait for iframe with login form', 10000, 1000);
  if (!frame) {
    debug('failed to find login frame for 10 seconds');
    throw new Error('failed to extract login iframe');
  }
  return frame;
}
async function hasInvalidPasswordError(page) {
  const frame = await getLoginFrame(page);
  const errorFound = await (0, _elementsInteractions.elementPresentOnPage)(frame, 'div.general-error > div');
  const errorMessage = errorFound ? await (0, _elementsInteractions.pageEval)(frame, 'div.general-error > div', '', item => {
    return item.innerText;
  }) : '';
  return errorMessage === InvalidPasswordMessage;
}
/**
 * Cal reports a wrong password with an inline error inside the login iframe, without any navigation, so waiting only
 * for a navigation burns the whole navigation timeout. This races the navigation against a poll of the invalid
 * password error. Errors thrown by the detector (e.g. the login iframe is not present yet) count as "no error".
 * The poll is always stopped once the race settles. A navigation rejection propagates to the caller.
 */
async function raceNavigationWithInvalidPassword(navigation, isInvalidPassword, pollIntervalMs = 1000) {
  let stopped = false;
  let timer;
  const invalidPasswordPoll = new Promise(resolve => {
    const tick = async () => {
      if (stopped) return;
      let invalid = false;
      try {
        invalid = await isInvalidPassword();
      } catch (e) {
        debug('invalid password check failed while polling, ignoring', e);
      }
      if (stopped) return;
      if (invalid) {
        resolve('invalid-password');
        return;
      }
      timer = setTimeout(() => void tick(), pollIntervalMs);
    };
    timer = setTimeout(() => void tick(), pollIntervalMs);
  });
  try {
    return await Promise.race([navigation.then(() => 'navigated'), invalidPasswordPoll]);
  } finally {
    stopped = true;
    if (timer) clearTimeout(timer);
  }
}
async function hasChangePasswordForm(page) {
  // Check if any frame navigated to the change-password route
  const changePasswordFrame = page.frames().find(f => {
    const url = f.url();
    return url.includes('connect.cal-online.co.il') && url.includes(ChangePasswordUrl);
  });
  if (changePasswordFrame) {
    return true;
  }
  try {
    const frame = await getLoginFrame(page);

    // Check for the change-password Angular component
    if (await (0, _elementsInteractions.elementPresentOnPage)(frame, 'change-password')) {
      return true;
    }

    // Check for the change password title element
    if (await (0, _elementsInteractions.elementPresentOnPage)(frame, '.change-password-title')) {
      return true;
    }

    // Check for the change password subtitle text
    if (await (0, _elementsInteractions.elementPresentOnPage)(frame, '.change-password-subtitle')) {
      const subtitleText = await (0, _elementsInteractions.pageEval)(frame, '.change-password-subtitle', '', item => {
        return item.innerText.trim();
      });
      if (subtitleText.includes(ChangePasswordSubtitle)) {
        return true;
      }
    }

    // Legacy: check for the old .err-desc based change password message
    const errorFound = await (0, _elementsInteractions.elementPresentOnPage)(frame, '.err-desc');
    if (errorFound) {
      const errText = await (0, _elementsInteractions.pageEval)(frame, '.err-desc', '', item => {
        return item.innerText.trim();
      });
      return errText.includes(ChangePasswordMessage);
    }
  } catch (e) {
    debug('failed to check change password form in login frame: %s', e.message);
  }
  return false;
}
function getPossibleLoginResults() {
  debug('return possible login results');
  const urls = {
    [_baseScraperWithBrowser.LoginResults.Success]: [/dashboard/i],
    [_baseScraperWithBrowser.LoginResults.InvalidPassword]: [async options => {
      const page = options?.page;
      if (!page) {
        return false;
      }
      return hasInvalidPasswordError(page);
    }],
    // [LoginResults.AccountBlocked]: [], // TODO add when reaching this scenario
    [_baseScraperWithBrowser.LoginResults.ChangePassword]: [async options => {
      const page = options?.page;
      if (!page) {
        return false;
      }
      return hasChangePasswordForm(page);
    }]
  };
  return urls;
}
function createLoginFields(credentials) {
  debug('create login fields for username and password');
  return [{
    selector: '[formcontrolname="userName"]',
    value: credentials.username
  }, {
    selector: '[formcontrolname="password"]',
    value: credentials.password
  }];
}
function convertParsedDataToTransactions(data, pendingData, options) {
  const pendingTransactions = pendingData?.result ? pendingData.result.cardsList.flatMap(card => card.authDetalisList) : [];
  const bankAccounts = data.flatMap(monthData => monthData.result.bankAccounts);
  const regularDebitDays = bankAccounts.flatMap(accounts => accounts.debitDates);
  const immediateDebitDays = bankAccounts.flatMap(accounts => accounts.immidiateDebits.debitDays);
  const completedTransactions = [...regularDebitDays, ...immediateDebitDays].flatMap(debitDate => debitDate.transactions);
  const all = [...pendingTransactions, ...completedTransactions];
  return all.map(transaction => {
    const numOfPayments = isPending(transaction) ? transaction.numberOfPayments : transaction.numOfPayments;
    const installments = numOfPayments ? {
      number: isPending(transaction) ? 1 : transaction.curPaymentNum,
      total: numOfPayments
    } : undefined;
    const date = (0, _moment.default)(transaction.trnPurchaseDate);
    const chargedAmount = (isPending(transaction) ? transaction.trnAmt : transaction.amtBeforeConvAndIndex) * -1;
    const originalAmount = transaction.trnAmt * (transaction.trnTypeCode === TrnTypeCode.credit ? 1 : -1);
    const result = {
      identifier: !isPending(transaction) ? transaction.trnIntId : undefined,
      type: [TrnTypeCode.regular, TrnTypeCode.standingOrder].includes(transaction.trnTypeCode) ? _transactions2.TransactionTypes.Normal : _transactions2.TransactionTypes.Installments,
      status: isPending(transaction) ? _transactions2.TransactionStatuses.Pending : _transactions2.TransactionStatuses.Completed,
      date: installments ? date.add(installments.number - 1, 'month').toISOString() : date.toISOString(),
      processedDate: isPending(transaction) ? date.toISOString() : new Date(transaction.debCrdDate).toISOString(),
      originalAmount,
      originalCurrency: transaction.trnCurrencySymbol,
      chargedAmount,
      chargedCurrency: !isPending(transaction) ? transaction.debCrdCurrencySymbol : undefined,
      description: transaction.merchantName,
      memo: transaction.transTypeCommentDetails.toString(),
      category: transaction.branchCodeDesc
    };
    if (installments) {
      result.installments = installments;
    }
    if (options?.includeRawTransaction) {
      result.rawTransaction = (0, _transactions.getRawTransaction)(transaction);
    }
    return result;
  });
}
class VisaCalScraper extends _baseScraperWithBrowser.BaseScraperWithBrowser {
  authorization = undefined;
  openLoginPopup = async () => {
    debug('open login popup, wait until login button available');
    await (0, _elementsInteractions.waitUntilElementFound)(this.page, '#ccLoginDesktopBtn', true);
    debug('click on the login button');
    await (0, _elementsInteractions.clickButton)(this.page, '#ccLoginDesktopBtn');
    debug('get the frame that holds the login');
    const frame = await getLoginFrame(this.page);
    debug('wait until the password login tab header is available');
    await (0, _elementsInteractions.waitUntilElementFound)(frame, '#regular-login');
    debug('navigate to the password login tab');
    await (0, _elementsInteractions.clickButton)(frame, '#regular-login');
    debug('wait until the password login tab is active');
    await (0, _elementsInteractions.waitUntilElementFound)(frame, 'regular-login');
    return frame;
  };
  async getCards() {
    const initData = await (0, _waiting.waitUntil)(() => (0, _storage.getFromSessionStorage)(this.page, 'init'), 'get init data in session storage', SESSION_DATA_TIMEOUT_MS, 250);
    if (!initData) {
      throw new Error('could not find "init" data in session storage');
    }
    return initData?.result.cards.map(({
      cardUniqueId,
      last4Digits
    }) => ({
      cardUniqueId,
      last4Digits
    }));
  }
  async getAuthorizationHeader() {
    if (!this.authorization) {
      debug('fetching authorization header');
      const authModule = await (0, _waiting.waitUntil)(async () => authModuleOrUndefined(await (0, _storage.getFromSessionStorage)(this.page, 'auth-module')), 'get authorization header with valid token in session storage', SESSION_DATA_TIMEOUT_MS, 50);
      return `CALAuthScheme ${authModule.auth.calConnectToken}`;
    }
    return this.authorization;
  }
  async getXSiteId() {
    /*
      I don't know if the constant below will change in the feature.
      If so, use the next code:
       return this.page.evaluate(() => new Ut().xSiteId);
       To get the classname search for 'xSiteId' in the page source
      class Ut {
        constructor(_e, on, yn) {
            this.store = _e,
            this.config = on,
            this.eventBusService = yn,
            this.xSiteId = "09031987-273E-2311-906C-8AF85B17C8D9",
    */
    return Promise.resolve('09031987-273E-2311-906C-8AF85B17C8D9');
  }
  getLoginOptions(credentials) {
    this.authRequestPromise = this.page.waitForRequest(SSO_AUTHORIZATION_REQUEST_ENDPOINT, {
      timeout: 10_000
    }).catch(e => {
      debug('error while waiting for the token request', e);
      return undefined;
    });
    return {
      loginUrl: `${LOGIN_URL}`,
      fields: createLoginFields(credentials),
      submitButtonSelector: 'button[type="submit"]',
      possibleResults: getPossibleLoginResults(),
      checkReadiness: async () => (0, _elementsInteractions.waitUntilElementFound)(this.page, '#ccLoginDesktopBtn'),
      preAction: this.openLoginPopup,
      postAction: async () => {
        try {
          const raceResult = await raceNavigationWithInvalidPassword((0, _navigation.waitForNavigation)(this.page), () => hasInvalidPasswordError(this.page));
          if (raceResult === 'invalid-password') return;
          const currentUrl = await (0, _navigation.getCurrentUrl)(this.page);
          if (currentUrl.endsWith('site-tutorial')) {
            await (0, _elementsInteractions.clickButton)(this.page, 'button.btn-close');
          }
          const request = await this.authRequestPromise;
          this.authorization = String(request?.headers().authorization || '').trim();
        } catch (e) {
          const currentUrl = await (0, _navigation.getCurrentUrl)(this.page);
          if (currentUrl.endsWith('dashboard')) return;
          const requiresChangePassword = await hasChangePasswordForm(this.page);
          if (requiresChangePassword) return;
          const invalidPassword = await hasInvalidPasswordError(this.page).catch(() => false);
          if (invalidPassword) return;
          throw e;
        }
      },
      userAgent: apiHeaders['User-Agent']
    };
  }
  async fetchCardData(card, startMoment, startDate, futureMonthsToScrape, Authorization, xSiteId) {
    debug('fetch frames (misgarot) for card %s', card.cardUniqueId);
    const frames = await (0, _fetch.fetchPost)(FRAMES_REQUEST_ENDPOINT, {
      cardsForFrameData: [{
        cardUniqueId: card.cardUniqueId
      }]
    }, {
      Authorization,
      'X-Site-Id': xSiteId,
      'Content-Type': 'application/json',
      ...apiHeaders
    });
    debug('frames response for card %s: %O', card.cardUniqueId, frames);

    // Look for card-level frame in both calIssuedCards and bankIssuedCards
    const bankIssuedFrame = frames.result?.bankIssuedCards?.cardLevelFrames?.find(f => f.cardUniqueId === card.cardUniqueId);
    const calIssuedFrame = frames.result?.calIssuedCards?.cardLevelFrames?.find(f => f.cardUniqueId === card.cardUniqueId);
    let frame;
    let cardType = _transactions2.CardType.CompanyIssued;
    let accountGroup;
    if (bankIssuedFrame) {
      frame = bankIssuedFrame;
      cardType = _transactions2.CardType.BankIssued;
      accountGroup = frames.result?.bankIssuedCards;
    } else if (calIssuedFrame) {
      frame = calIssuedFrame;
      cardType = _transactions2.CardType.CompanyIssued;
      accountGroup = frames.result?.calIssuedCards;
    } else if (frames.result?.bankIssuedCards) {
      // No card-level frame found, but account has bankIssuedCards data
      cardType = _transactions2.CardType.BankIssued;
      accountGroup = frames.result.bankIssuedCards;
    } else if (frames.result?.calIssuedCards) {
      // No card-level frame found, but account has calIssuedCards data
      cardType = _transactions2.CardType.CompanyIssued;
      accountGroup = frames.result.calIssuedCards;
    }
    debug('searching for frame for card %s, found: %O', card.cardUniqueId, frame);
    debug('card type for card %s: %s', card.cardUniqueId, cardType);
    const balanceDate = frame?.nextDebitDate ?? accountGroup?.nextTotalDebitDateForAccount;
    const finalMonthToFetchMoment = (0, _moment.default)().add(futureMonthsToScrape, 'month');
    const months = finalMonthToFetchMoment.diff(startMoment, 'months');
    const allMonthsData = [];
    debug(`fetch pending transactions for card ${card.cardUniqueId}`);
    let pendingData = await (0, _fetch.fetchPost)(PENDING_TRANSACTIONS_REQUEST_ENDPOINT, {
      cardUniqueIDArray: [card.cardUniqueId]
    }, {
      Authorization,
      'X-Site-Id': xSiteId,
      'Content-Type': 'application/json',
      ...apiHeaders
    });
    debug(`fetch completed transactions for card ${card.cardUniqueId}`);
    for (let i = 0; i <= months; i++) {
      const month = finalMonthToFetchMoment.clone().subtract(i, 'months');
      const monthData = await (0, _fetch.fetchPost)(TRANSACTIONS_REQUEST_ENDPOINT, {
        cardUniqueId: card.cardUniqueId,
        month: month.format('M'),
        year: month.format('YYYY')
      }, {
        Authorization,
        'X-Site-Id': xSiteId,
        'Content-Type': 'application/json',
        ...apiHeaders
      });
      if (monthData?.statusCode !== 1) throw new Error(`failed to fetch transactions for card ${card.last4Digits}. Message: ${monthData?.title || ''}`);
      if (!isCardTransactionDetails(monthData)) {
        throw new Error('monthData is not of type CardTransactionDetails');
      }
      allMonthsData.push(monthData);
    }
    if (pendingData?.statusCode !== 1 && pendingData?.statusCode !== 96) {
      debug(`failed to fetch pending transactions for card ${card.last4Digits}. Message: ${pendingData?.title || ''}`);
      pendingData = null;
    } else if (!isCardPendingTransactionDetails(pendingData)) {
      debug('pendingData is not of type CardTransactionDetails');
      pendingData = null;
    }
    const transactions = convertParsedDataToTransactions(allMonthsData, pendingData, this.options);
    debug('filter out old transactions');
    const txns = this.options.outputData?.enableTransactionsFilterByDate ?? true ? (0, _transactions.filterOldTransactions)(transactions, (0, _moment.default)(startDate), this.options.combineInstallments || false) : transactions;
    const balanceAmount = getBalanceAmount(frame, accountGroup);
    const result = {
      txns,
      balance: balanceAmount != null ? -balanceAmount : undefined,
      balanceDate: balanceDate != null ? balanceDate : undefined,
      accountNumber: card.last4Digits,
      cardType,
      cardFrame: accountGroup?.frameLimitForCardAmount
    };
    return result;
  }
  async fetchData() {
    const defaultStartMoment = (0, _moment.default)().subtract(1, 'years').subtract(6, 'months').add(1, 'day');
    const startDate = this.options.startDate || defaultStartMoment.toDate();
    const startMoment = _moment.default.max(defaultStartMoment, (0, _moment.default)(startDate));
    debug(`fetch transactions starting ${startMoment.format()}`);
    const [cards, xSiteId, Authorization] = await Promise.all([this.getCards(), this.getXSiteId(), this.getAuthorizationHeader()]);
    const futureMonthsToScrape = this.options.futureMonthsToScrape ?? 1;
    const accounts = await Promise.all(cards.map(card => this.fetchCardData(card, startMoment, startDate, futureMonthsToScrape, Authorization, xSiteId)));
    debug('return the scraped accounts');
    debug(JSON.stringify(accounts, null, 2));
    return {
      success: true,
      accounts
    };
  }
}
var _default = exports.default = VisaCalScraper;
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfbW9tZW50IiwiX2ludGVyb3BSZXF1aXJlRGVmYXVsdCIsInJlcXVpcmUiLCJfZGVidWciLCJfZWxlbWVudHNJbnRlcmFjdGlvbnMiLCJfZmV0Y2giLCJfbmF2aWdhdGlvbiIsIl9zdG9yYWdlIiwiX3RyYW5zYWN0aW9ucyIsIl93YWl0aW5nIiwiX3RyYW5zYWN0aW9uczIiLCJfYmFzZVNjcmFwZXJXaXRoQnJvd3NlciIsImUiLCJfX2VzTW9kdWxlIiwiZGVmYXVsdCIsImFwaUhlYWRlcnMiLCJPcmlnaW4iLCJSZWZlcmVyIiwiTE9HSU5fVVJMIiwiVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQiLCJGUkFNRVNfUkVRVUVTVF9FTkRQT0lOVCIsIlBFTkRJTkdfVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQiLCJTU09fQVVUSE9SSVpBVElPTl9SRVFVRVNUX0VORFBPSU5UIiwiSW52YWxpZFBhc3N3b3JkTWVzc2FnZSIsIkNoYW5nZVBhc3N3b3JkTWVzc2FnZSIsIkNoYW5nZVBhc3N3b3JkU3VidGl0bGUiLCJDaGFuZ2VQYXNzd29yZFVybCIsImRlYnVnIiwiZ2V0RGVidWciLCJTRVNTSU9OX0RBVEFfVElNRU9VVF9NUyIsIlRyblR5cGVDb2RlIiwiaXNBdXRoTW9kdWxlIiwicmVzdWx0IiwiQm9vbGVhbiIsImF1dGgiLCJjYWxDb25uZWN0VG9rZW4iLCJTdHJpbmciLCJ0cmltIiwiYXV0aE1vZHVsZU9yVW5kZWZpbmVkIiwidW5kZWZpbmVkIiwiaXNQZW5kaW5nIiwidHJhbnNhY3Rpb24iLCJkZWJDcmREYXRlIiwiaXNDYXJkVHJhbnNhY3Rpb25EZXRhaWxzIiwiaXNDYXJkUGVuZGluZ1RyYW5zYWN0aW9uRGV0YWlscyIsImdldEJhbGFuY2VBbW91bnQiLCJmcmFtZSIsImFjY291bnRHcm91cCIsIm5leHRUb3RhbERlYml0IiwibmV4dFRvdGFsRGViaXRGb3JBY2NvdW50IiwiZnJhbWVMaW1pdEZvckNhcmRBbW91bnQiLCJmaWN0aXZlTWF4QWNjQW10IiwiZ2V0TG9naW5GcmFtZSIsInBhZ2UiLCJ3YWl0VW50aWwiLCJmcmFtZXMiLCJmaW5kIiwiZiIsInVybCIsImluY2x1ZGVzIiwiUHJvbWlzZSIsInJlc29sdmUiLCJFcnJvciIsImhhc0ludmFsaWRQYXNzd29yZEVycm9yIiwiZXJyb3JGb3VuZCIsImVsZW1lbnRQcmVzZW50T25QYWdlIiwiZXJyb3JNZXNzYWdlIiwicGFnZUV2YWwiLCJpdGVtIiwiaW5uZXJUZXh0IiwicmFjZU5hdmlnYXRpb25XaXRoSW52YWxpZFBhc3N3b3JkIiwibmF2aWdhdGlvbiIsImlzSW52YWxpZFBhc3N3b3JkIiwicG9sbEludGVydmFsTXMiLCJzdG9wcGVkIiwidGltZXIiLCJpbnZhbGlkUGFzc3dvcmRQb2xsIiwidGljayIsImludmFsaWQiLCJzZXRUaW1lb3V0IiwicmFjZSIsInRoZW4iLCJjbGVhclRpbWVvdXQiLCJoYXNDaGFuZ2VQYXNzd29yZEZvcm0iLCJjaGFuZ2VQYXNzd29yZEZyYW1lIiwic3VidGl0bGVUZXh0IiwiZXJyVGV4dCIsIm1lc3NhZ2UiLCJnZXRQb3NzaWJsZUxvZ2luUmVzdWx0cyIsInVybHMiLCJMb2dpblJlc3VsdHMiLCJTdWNjZXNzIiwiSW52YWxpZFBhc3N3b3JkIiwib3B0aW9ucyIsIkNoYW5nZVBhc3N3b3JkIiwiY3JlYXRlTG9naW5GaWVsZHMiLCJjcmVkZW50aWFscyIsInNlbGVjdG9yIiwidmFsdWUiLCJ1c2VybmFtZSIsInBhc3N3b3JkIiwiY29udmVydFBhcnNlZERhdGFUb1RyYW5zYWN0aW9ucyIsImRhdGEiLCJwZW5kaW5nRGF0YSIsInBlbmRpbmdUcmFuc2FjdGlvbnMiLCJjYXJkc0xpc3QiLCJmbGF0TWFwIiwiY2FyZCIsImF1dGhEZXRhbGlzTGlzdCIsImJhbmtBY2NvdW50cyIsIm1vbnRoRGF0YSIsInJlZ3VsYXJEZWJpdERheXMiLCJhY2NvdW50cyIsImRlYml0RGF0ZXMiLCJpbW1lZGlhdGVEZWJpdERheXMiLCJpbW1pZGlhdGVEZWJpdHMiLCJkZWJpdERheXMiLCJjb21wbGV0ZWRUcmFuc2FjdGlvbnMiLCJkZWJpdERhdGUiLCJ0cmFuc2FjdGlvbnMiLCJhbGwiLCJtYXAiLCJudW1PZlBheW1lbnRzIiwibnVtYmVyT2ZQYXltZW50cyIsImluc3RhbGxtZW50cyIsIm51bWJlciIsImN1clBheW1lbnROdW0iLCJ0b3RhbCIsImRhdGUiLCJtb21lbnQiLCJ0cm5QdXJjaGFzZURhdGUiLCJjaGFyZ2VkQW1vdW50IiwidHJuQW10IiwiYW10QmVmb3JlQ29udkFuZEluZGV4Iiwib3JpZ2luYWxBbW91bnQiLCJ0cm5UeXBlQ29kZSIsImNyZWRpdCIsImlkZW50aWZpZXIiLCJ0cm5JbnRJZCIsInR5cGUiLCJyZWd1bGFyIiwic3RhbmRpbmdPcmRlciIsIlRyYW5zYWN0aW9uVHlwZXMiLCJOb3JtYWwiLCJJbnN0YWxsbWVudHMiLCJzdGF0dXMiLCJUcmFuc2FjdGlvblN0YXR1c2VzIiwiUGVuZGluZyIsIkNvbXBsZXRlZCIsImFkZCIsInRvSVNPU3RyaW5nIiwicHJvY2Vzc2VkRGF0ZSIsIkRhdGUiLCJvcmlnaW5hbEN1cnJlbmN5IiwidHJuQ3VycmVuY3lTeW1ib2wiLCJjaGFyZ2VkQ3VycmVuY3kiLCJkZWJDcmRDdXJyZW5jeVN5bWJvbCIsImRlc2NyaXB0aW9uIiwibWVyY2hhbnROYW1lIiwibWVtbyIsInRyYW5zVHlwZUNvbW1lbnREZXRhaWxzIiwidG9TdHJpbmciLCJjYXRlZ29yeSIsImJyYW5jaENvZGVEZXNjIiwiaW5jbHVkZVJhd1RyYW5zYWN0aW9uIiwicmF3VHJhbnNhY3Rpb24iLCJnZXRSYXdUcmFuc2FjdGlvbiIsIlZpc2FDYWxTY3JhcGVyIiwiQmFzZVNjcmFwZXJXaXRoQnJvd3NlciIsImF1dGhvcml6YXRpb24iLCJvcGVuTG9naW5Qb3B1cCIsIndhaXRVbnRpbEVsZW1lbnRGb3VuZCIsImNsaWNrQnV0dG9uIiwiZ2V0Q2FyZHMiLCJpbml0RGF0YSIsImdldEZyb21TZXNzaW9uU3RvcmFnZSIsImNhcmRzIiwiY2FyZFVuaXF1ZUlkIiwibGFzdDREaWdpdHMiLCJnZXRBdXRob3JpemF0aW9uSGVhZGVyIiwiYXV0aE1vZHVsZSIsImdldFhTaXRlSWQiLCJnZXRMb2dpbk9wdGlvbnMiLCJhdXRoUmVxdWVzdFByb21pc2UiLCJ3YWl0Rm9yUmVxdWVzdCIsInRpbWVvdXQiLCJjYXRjaCIsImxvZ2luVXJsIiwiZmllbGRzIiwic3VibWl0QnV0dG9uU2VsZWN0b3IiLCJwb3NzaWJsZVJlc3VsdHMiLCJjaGVja1JlYWRpbmVzcyIsInByZUFjdGlvbiIsInBvc3RBY3Rpb24iLCJyYWNlUmVzdWx0Iiwid2FpdEZvck5hdmlnYXRpb24iLCJjdXJyZW50VXJsIiwiZ2V0Q3VycmVudFVybCIsImVuZHNXaXRoIiwicmVxdWVzdCIsImhlYWRlcnMiLCJyZXF1aXJlc0NoYW5nZVBhc3N3b3JkIiwiaW52YWxpZFBhc3N3b3JkIiwidXNlckFnZW50IiwiZmV0Y2hDYXJkRGF0YSIsInN0YXJ0TW9tZW50Iiwic3RhcnREYXRlIiwiZnV0dXJlTW9udGhzVG9TY3JhcGUiLCJBdXRob3JpemF0aW9uIiwieFNpdGVJZCIsImZldGNoUG9zdCIsImNhcmRzRm9yRnJhbWVEYXRhIiwiYmFua0lzc3VlZEZyYW1lIiwiYmFua0lzc3VlZENhcmRzIiwiY2FyZExldmVsRnJhbWVzIiwiY2FsSXNzdWVkRnJhbWUiLCJjYWxJc3N1ZWRDYXJkcyIsImNhcmRUeXBlIiwiQ2FyZFR5cGUiLCJDb21wYW55SXNzdWVkIiwiQmFua0lzc3VlZCIsImJhbGFuY2VEYXRlIiwibmV4dERlYml0RGF0ZSIsIm5leHRUb3RhbERlYml0RGF0ZUZvckFjY291bnQiLCJmaW5hbE1vbnRoVG9GZXRjaE1vbWVudCIsIm1vbnRocyIsImRpZmYiLCJhbGxNb250aHNEYXRhIiwiY2FyZFVuaXF1ZUlEQXJyYXkiLCJpIiwibW9udGgiLCJjbG9uZSIsInN1YnRyYWN0IiwiZm9ybWF0IiwieWVhciIsInN0YXR1c0NvZGUiLCJ0aXRsZSIsInB1c2giLCJ0eG5zIiwib3V0cHV0RGF0YSIsImVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZSIsImZpbHRlck9sZFRyYW5zYWN0aW9ucyIsImNvbWJpbmVJbnN0YWxsbWVudHMiLCJiYWxhbmNlQW1vdW50IiwiYmFsYW5jZSIsImFjY291bnROdW1iZXIiLCJjYXJkRnJhbWUiLCJmZXRjaERhdGEiLCJkZWZhdWx0U3RhcnRNb21lbnQiLCJ0b0RhdGUiLCJtYXgiLCJKU09OIiwic3RyaW5naWZ5Iiwic3VjY2VzcyIsIl9kZWZhdWx0IiwiZXhwb3J0cyJdLCJzb3VyY2VzIjpbIi4uLy4uL3NyYy9zY3JhcGVycy92aXNhLWNhbC50cyJdLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgbW9tZW50IGZyb20gJ21vbWVudCc7XG5pbXBvcnQgeyB0eXBlIEhUVFBSZXF1ZXN0LCB0eXBlIEZyYW1lLCB0eXBlIFBhZ2UgfSBmcm9tICdwdXBwZXRlZXInO1xuaW1wb3J0IHsgZ2V0RGVidWcgfSBmcm9tICcuLi9oZWxwZXJzL2RlYnVnJztcbmltcG9ydCB7IGNsaWNrQnV0dG9uLCBlbGVtZW50UHJlc2VudE9uUGFnZSwgcGFnZUV2YWwsIHdhaXRVbnRpbEVsZW1lbnRGb3VuZCB9IGZyb20gJy4uL2hlbHBlcnMvZWxlbWVudHMtaW50ZXJhY3Rpb25zJztcbmltcG9ydCB7IGZldGNoUG9zdCB9IGZyb20gJy4uL2hlbHBlcnMvZmV0Y2gnO1xuaW1wb3J0IHsgZ2V0Q3VycmVudFVybCwgd2FpdEZvck5hdmlnYXRpb24gfSBmcm9tICcuLi9oZWxwZXJzL25hdmlnYXRpb24nO1xuaW1wb3J0IHsgZ2V0RnJvbVNlc3Npb25TdG9yYWdlIH0gZnJvbSAnLi4vaGVscGVycy9zdG9yYWdlJztcbmltcG9ydCB7IGZpbHRlck9sZFRyYW5zYWN0aW9ucywgZ2V0UmF3VHJhbnNhY3Rpb24gfSBmcm9tICcuLi9oZWxwZXJzL3RyYW5zYWN0aW9ucyc7XG5pbXBvcnQgeyB3YWl0VW50aWwgfSBmcm9tICcuLi9oZWxwZXJzL3dhaXRpbmcnO1xuaW1wb3J0IHtcbiAgQ2FyZFR5cGUsXG4gIFRyYW5zYWN0aW9uU3RhdHVzZXMsXG4gIFRyYW5zYWN0aW9uVHlwZXMsXG4gIHR5cGUgVHJhbnNhY3Rpb24sXG4gIHR5cGUgVHJhbnNhY3Rpb25zQWNjb3VudCxcbn0gZnJvbSAnLi4vdHJhbnNhY3Rpb25zJztcbmltcG9ydCB7IEJhc2VTY3JhcGVyV2l0aEJyb3dzZXIsIExvZ2luUmVzdWx0cywgdHlwZSBMb2dpbk9wdGlvbnMgfSBmcm9tICcuL2Jhc2Utc2NyYXBlci13aXRoLWJyb3dzZXInO1xuaW1wb3J0IHsgdHlwZSBTY3JhcGVyU2NyYXBpbmdSZXN1bHQsIHR5cGUgU2NyYXBlck9wdGlvbnMgfSBmcm9tICcuL2ludGVyZmFjZSc7XG5cbmNvbnN0IGFwaUhlYWRlcnMgPSB7XG4gICdVc2VyLUFnZW50JzpcbiAgICAnTW96aWxsYS81LjAgKE1hY2ludG9zaDsgSW50ZWwgTWFjIE9TIFggMTBfMTVfNykgQXBwbGVXZWJLaXQvNTM3LjM2IChLSFRNTCwgbGlrZSBHZWNrbykgQ2hyb21lLzE0Mi4wLjAuMCBTYWZhcmkvNTM3LjM2JyxcbiAgT3JpZ2luOiAnaHR0cHM6Ly9kaWdpdGFsLXdlYi5jYWwtb25saW5lLmNvLmlsJyxcbiAgUmVmZXJlcjogJ2h0dHBzOi8vZGlnaXRhbC13ZWIuY2FsLW9ubGluZS5jby5pbCcsXG4gICdBY2NlcHQtTGFuZ3VhZ2UnOiAnaGUtSUwsaGU7cT0wLjksZW4tVVM7cT0wLjgsZW47cT0wLjcnLFxuICAnU2VjLUZldGNoLVNpdGUnOiAnc2FtZS1zaXRlJyxcbiAgJ1NlYy1GZXRjaC1Nb2RlJzogJ2NvcnMnLFxuICAnU2VjLUZldGNoLURlc3QnOiAnZW1wdHknLFxufTtcbmNvbnN0IExPR0lOX1VSTCA9ICdodHRwczovL3d3dy5jYWwtb25saW5lLmNvLmlsLyc7XG5jb25zdCBUUkFOU0FDVElPTlNfUkVRVUVTVF9FTkRQT0lOVCA9XG4gICdodHRwczovL2FwaS5jYWwtb25saW5lLmNvLmlsL1RyYW5zYWN0aW9ucy9hcGkvdHJhbnNhY3Rpb25zRGV0YWlscy9nZXRDYXJkVHJhbnNhY3Rpb25zRGV0YWlscyc7XG5jb25zdCBGUkFNRVNfUkVRVUVTVF9FTkRQT0lOVCA9ICdodHRwczovL2FwaS5jYWwtb25saW5lLmNvLmlsL0ZyYW1lcy9hcGkvRnJhbWVzL0dldEZyYW1lU3RhdHVzJztcbmNvbnN0IFBFTkRJTkdfVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQgPVxuICAnaHR0cHM6Ly9hcGkuY2FsLW9ubGluZS5jby5pbC9UcmFuc2FjdGlvbnMvYXBpL2FwcHJvdmFscy9nZXRDbGVhcmFuY2VSZXF1ZXN0cyc7XG5jb25zdCBTU09fQVVUSE9SSVpBVElPTl9SRVFVRVNUX0VORFBPSU5UID0gJ2h0dHBzOi8vY29ubmVjdC5jYWwtb25saW5lLmNvLmlsL2NvbC1yZXN0L2NhbGNvbm5lY3QvYXV0aGVudGljYXRpb24vU1NPJztcblxuY29uc3QgSW52YWxpZFBhc3N3b3JkTWVzc2FnZSA9ICfXqdedINeU157Xqdeq157XqSDXkNeVINeU16HXmdeh157XlCDXqdeU15XXlteg15Ug16nXkteV15nXmdedJztcbmNvbnN0IENoYW5nZVBhc3N3b3JkTWVzc2FnZSA9ICfXnNeU15fXnNeZ16Mg16HXmdeh157XlCc7XG5jb25zdCBDaGFuZ2VQYXNzd29yZFN1YnRpdGxlID0gJ9eU15LXmdeiINeU15bXntefINec16HXmdeh157XlCDXl9eT16nXlCc7XG5jb25zdCBDaGFuZ2VQYXNzd29yZFVybCA9ICcvY2hhbmdlLXBhc3N3b3JkJztcblxuY29uc3QgZGVidWcgPSBnZXREZWJ1ZygndmlzYS1jYWwnKTtcblxuLyoqXG4gKiBCdWRnZXQgZm9yIHdhaXRpbmcgb24gZGF0YSB0aGUgQ2FsIFNQQSB3cml0ZXMgdG8gc2Vzc2lvblN0b3JhZ2UgYWZ0ZXIgbG9naW5cbiAqIChcImluaXRcIiwgXCJhdXRoLW1vZHVsZVwiKS4gQm90aCB3YWl0cyBkZXBlbmQgb24gdGhlIHNhbWUgcGFnZSBoeWRyYXRpb24sIHNvIHRoZXlcbiAqIHNoYXJlIGEgc2luZ2xlIGJ1ZGdldC4gTm90ZSB0aGlzIG11c3Qgc3RheSB3ZWxsIGJlbG93IGFueSBvdXRlci9oYXJkIHRpbWVvdXQgb2ZcbiAqIHRoZSBjYWxsZXIsIHNvIGEgc2xvdyBDYWwgc3VyZmFjZXMgYXMgYSB0eXBlZCBUSU1FT1VUIGVycm9yIHJhdGhlciB0aGFuIGFuXG4gKiBvcGFxdWUgYWJvcnQuIERvIG5vdCBzZXQgdGhpcyB0byAwIGV4cGVjdGluZyBcIm5vIHRpbWVvdXRcIiAtIHdhaXRVbnRpbCByZWplY3RzXG4gKiBpbW1lZGlhdGVseSBpbiB0aGF0IGNhc2UuXG4gKi9cbmNvbnN0IFNFU1NJT05fREFUQV9USU1FT1VUX01TID0gNjBfMDAwO1xuXG5lbnVtIFRyblR5cGVDb2RlIHtcbiAgcmVndWxhciA9ICc1JyxcbiAgY3JlZGl0ID0gJzYnLFxuICBpbnN0YWxsbWVudHMgPSAnOCcsXG4gIHN0YW5kaW5nT3JkZXIgPSAnOScsXG59XG5cbmludGVyZmFjZSBTY3JhcGVkVHJhbnNhY3Rpb24ge1xuICBhbXRCZWZvcmVDb252QW5kSW5kZXg6IG51bWJlcjtcbiAgYnJhbmNoQ29kZURlc2M6IHN0cmluZztcbiAgY2FzaEFjY01hbmFnZXJOYW1lOiBudWxsO1xuICBjYXNoQWNjb3VudE1hbmFnZXI6IG51bGw7XG4gIGNhc2hBY2NvdW50VHJuQW10OiBudW1iZXI7XG4gIGNoYXJnZUV4dGVybmFsVG9DYXJkQ29tbWVudDogc3RyaW5nO1xuICBjb21tZW50czogW107XG4gIGN1clBheW1lbnROdW06IG51bWJlcjtcbiAgZGViQ3JkQ3VycmVuY3lTeW1ib2w6IEN1cnJlbmN5U3ltYm9sO1xuICBkZWJDcmREYXRlOiBzdHJpbmc7XG4gIGRlYml0U3ByZWFkSW5kOiBib29sZWFuO1xuICBkaXNjb3VudEFtb3VudDogdW5rbm93bjtcbiAgZGlzY291bnRSZWFzb246IHVua25vd247XG4gIGltbWVkaWF0ZUNvbW1lbnRzOiBbXTtcbiAgaXNJbW1lZGlhdGVDb21tZW50SW5kOiBib29sZWFuO1xuICBpc0ltbWVkaWF0ZUhIS0luZDogYm9vbGVhbjtcbiAgaXNNYXJnYXJpdGE6IGJvb2xlYW47XG4gIGlzU3ByZWFkUGF5bWVuc3RBYnJvYWQ6IGJvb2xlYW47XG4gIGxpbmtlZENvbW1lbnRzOiBbXTtcbiAgbWVyY2hhbnRBZGRyZXNzOiBzdHJpbmc7XG4gIG1lcmNoYW50TmFtZTogc3RyaW5nO1xuICBtZXJjaGFudFBob25lTm86IHN0cmluZztcbiAgbnVtT2ZQYXltZW50czogbnVtYmVyO1xuICBvbkdvaW5nVHJhbnNhY3Rpb25zQ29tbWVudDogc3RyaW5nO1xuICByZWZ1bmRJbmQ6IGJvb2xlYW47XG4gIHJvdW5kaW5nQW1vdW50OiB1bmtub3duO1xuICByb3VuZGluZ1JlYXNvbjogdW5rbm93bjtcbiAgdG9rZW5JbmQ6IDA7XG4gIHRva2VuTnVtYmVyUGFydDQ6ICcnO1xuICB0cmFuc0NhcmRQcmVzZW50SW5kOiBib29sZWFuO1xuICB0cmFuc1R5cGVDb21tZW50RGV0YWlsczogW107XG4gIHRybkFtdDogbnVtYmVyO1xuICB0cm5DdXJyZW5jeVN5bWJvbDogQ3VycmVuY3lTeW1ib2w7XG4gIHRybkV4YWNXYXk6IG51bWJlcjtcbiAgdHJuSW50SWQ6IHN0cmluZztcbiAgdHJuTnVtYXJldG9yOiBudW1iZXI7XG4gIHRyblB1cmNoYXNlRGF0ZTogc3RyaW5nO1xuICB0cm5UeXBlOiBzdHJpbmc7XG4gIHRyblR5cGVDb2RlOiBUcm5UeXBlQ29kZTtcbiAgd2FsbGV0UHJvdmlkZXJDb2RlOiAwO1xuICB3YWxsZXRQcm92aWRlckRlc2M6ICcnO1xuICBlYXJseVBheW1lbnRJbmQ6IGJvb2xlYW47XG59XG5pbnRlcmZhY2UgU2NyYXBlZFBlbmRpbmdUcmFuc2FjdGlvbiB7XG4gIG1lcmNoYW50SUQ6IHN0cmluZztcbiAgbWVyY2hhbnROYW1lOiBzdHJpbmc7XG4gIHRyblB1cmNoYXNlRGF0ZTogc3RyaW5nO1xuICB3YWxsZXRUcmFuSW5kOiBudW1iZXI7XG4gIHRyYW5zYWN0aW9uc09yaWdpbjogbnVtYmVyO1xuICB0cm5BbXQ6IG51bWJlcjtcbiAgdHBhQXBwcm92YWxBbW91bnQ6IHVua25vd247XG4gIHRybkN1cnJlbmN5U3ltYm9sOiBDdXJyZW5jeVN5bWJvbDtcbiAgdHJuVHlwZUNvZGU6IFRyblR5cGVDb2RlO1xuICB0cm5UeXBlOiBzdHJpbmc7XG4gIGJyYW5jaENvZGVEZXNjOiBzdHJpbmc7XG4gIHRyYW5zQ2FyZFByZXNlbnRJbmQ6IGJvb2xlYW47XG4gIGo1SW5kaWNhdG9yOiBzdHJpbmc7XG4gIG51bWJlck9mUGF5bWVudHM6IG51bWJlcjtcbiAgZmlyc3RQYXltZW50QW1vdW50OiBudW1iZXI7XG4gIHRyYW5zVHlwZUNvbW1lbnREZXRhaWxzOiBbXTtcbn1cbmludGVyZmFjZSBJbml0UmVzcG9uc2Uge1xuICByZXN1bHQ6IHtcbiAgICBjYXJkczoge1xuICAgICAgY2FyZFVuaXF1ZUlkOiBzdHJpbmc7XG4gICAgICBsYXN0NERpZ2l0czogc3RyaW5nO1xuICAgICAgW2tleTogc3RyaW5nXTogdW5rbm93bjtcbiAgICB9W107XG4gIH07XG59XG50eXBlIEN1cnJlbmN5U3ltYm9sID0gc3RyaW5nO1xuaW50ZXJmYWNlIENhcmRUcmFuc2FjdGlvbkRldGFpbHNFcnJvciB7XG4gIHRpdGxlOiBzdHJpbmc7XG4gIHN0YXR1c0NvZGU6IG51bWJlcjtcbn1cbmludGVyZmFjZSBDYXJkVHJhbnNhY3Rpb25EZXRhaWxzIGV4dGVuZHMgQ2FyZFRyYW5zYWN0aW9uRGV0YWlsc0Vycm9yIHtcbiAgcmVzdWx0OiB7XG4gICAgYmFua0FjY291bnRzOiB7XG4gICAgICBiYW5rQWNjb3VudE51bTogc3RyaW5nO1xuICAgICAgYmFua05hbWU6IHN0cmluZztcbiAgICAgIGNob2ljZUV4dGVybmFsVHJhbnNhY3Rpb25zOiBhbnk7XG4gICAgICBjdXJyZW50QmFua0FjY291bnRJbmQ6IGJvb2xlYW47XG4gICAgICBkZWJpdERhdGVzOiB7XG4gICAgICAgIGJhc2tldEFtb3VudENvbW1lbnQ6IHVua25vd247XG4gICAgICAgIGNob2ljZUhIS0RlYml0OiBudW1iZXI7XG4gICAgICAgIGRhdGU6IHN0cmluZztcbiAgICAgICAgZGViaXRSZWFzb246IHVua25vd247XG4gICAgICAgIGZpeERlYml0QW1vdW50OiBudW1iZXI7XG4gICAgICAgIGZyb21QdXJjaGFzZURhdGU6IHN0cmluZztcbiAgICAgICAgaXNDaG9pY2VSZXBhaW1lbnQ6IGJvb2xlYW47XG4gICAgICAgIHRvUHVyY2hhc2VEYXRlOiBzdHJpbmc7XG4gICAgICAgIHRvdGFsQmFza2V0QW1vdW50OiBudW1iZXI7XG4gICAgICAgIHRvdGFsRGViaXRzOiB7XG4gICAgICAgICAgY3VycmVuY3lTeW1ib2w6IEN1cnJlbmN5U3ltYm9sO1xuICAgICAgICAgIGFtb3VudDogbnVtYmVyO1xuICAgICAgICB9W107XG4gICAgICAgIHRyYW5zYWN0aW9uczogU2NyYXBlZFRyYW5zYWN0aW9uW107XG4gICAgICB9W107XG4gICAgICBpbW1pZGlhdGVEZWJpdHM6IHsgdG90YWxEZWJpdHM6IFtdOyBkZWJpdERheXM6IFtdIH07XG4gICAgfVtdO1xuICAgIGJsb2NrZWRDYXJkSW5kOiBib29sZWFuO1xuICB9O1xuICBzdGF0dXNDb2RlOiAxO1xuICBzdGF0dXNEZXNjcmlwdGlvbjogc3RyaW5nO1xuICBzdGF0dXNUaXRsZTogc3RyaW5nO1xufVxuaW50ZXJmYWNlIENhcmRQZW5kaW5nVHJhbnNhY3Rpb25EZXRhaWxzIGV4dGVuZHMgQ2FyZFRyYW5zYWN0aW9uRGV0YWlsc0Vycm9yIHtcbiAgcmVzdWx0OiB7XG4gICAgY2FyZHNMaXN0OiB7XG4gICAgICBjYXJkVW5pcXVlSUQ6IHN0cmluZztcbiAgICAgIGF1dGhEZXRhbGlzTGlzdDogU2NyYXBlZFBlbmRpbmdUcmFuc2FjdGlvbltdO1xuICAgIH1bXTtcbiAgfTtcbiAgc3RhdHVzQ29kZTogMTtcbiAgc3RhdHVzRGVzY3JpcHRpb246IHN0cmluZztcbiAgc3RhdHVzVGl0bGU6IHN0cmluZztcbn1cblxuaW50ZXJmYWNlIENhcmRMZXZlbEZyYW1lIHtcbiAgY2FyZFVuaXF1ZUlkOiBzdHJpbmc7XG4gIG5leHRUb3RhbERlYml0PzogbnVtYmVyO1xuICBuZXh0RGViaXREYXRlPzogc3RyaW5nO1xufVxuXG5pbnRlcmZhY2UgSXNzdWVkQ2FyZHNHcm91cCB7XG4gIG5leHRUb3RhbERlYml0Rm9yQWNjb3VudD86IG51bWJlcjtcbiAgbmV4dFRvdGFsRGViaXREYXRlRm9yQWNjb3VudD86IHN0cmluZyB8IG51bGw7XG4gIGZyYW1lTGltaXRGb3JDYXJkQW1vdW50PzogbnVtYmVyO1xuICBmaWN0aXZlTWF4QWNjQW10PzogbnVtYmVyO1xuICBjYXJkTGV2ZWxGcmFtZXM/OiBDYXJkTGV2ZWxGcmFtZVtdO1xufVxuXG5pbnRlcmZhY2UgRnJhbWVzUmVzcG9uc2Uge1xuICByZXN1bHQ/OiB7XG4gICAgY2FsSXNzdWVkQ2FyZHM/OiBJc3N1ZWRDYXJkc0dyb3VwO1xuICAgIGJhbmtJc3N1ZWRDYXJkcz86IElzc3VlZENhcmRzR3JvdXA7XG4gIH07XG59XG5cbmludGVyZmFjZSBBdXRoTW9kdWxlIHtcbiAgYXV0aDoge1xuICAgIGNhbENvbm5lY3RUb2tlbjogc3RyaW5nIHwgbnVsbDtcbiAgfTtcbn1cblxuZnVuY3Rpb24gaXNBdXRoTW9kdWxlKHJlc3VsdDogYW55KTogcmVzdWx0IGlzIEF1dGhNb2R1bGUge1xuICByZXR1cm4gQm9vbGVhbihyZXN1bHQ/LmF1dGg/LmNhbENvbm5lY3RUb2tlbiAmJiBTdHJpbmcocmVzdWx0LmF1dGguY2FsQ29ubmVjdFRva2VuKS50cmltKCkpO1xufVxuXG5mdW5jdGlvbiBhdXRoTW9kdWxlT3JVbmRlZmluZWQocmVzdWx0OiBhbnkpOiBBdXRoTW9kdWxlIHwgdW5kZWZpbmVkIHtcbiAgcmV0dXJuIGlzQXV0aE1vZHVsZShyZXN1bHQpID8gcmVzdWx0IDogdW5kZWZpbmVkO1xufVxuXG5mdW5jdGlvbiBpc1BlbmRpbmcoXG4gIHRyYW5zYWN0aW9uOiBTY3JhcGVkVHJhbnNhY3Rpb24gfCBTY3JhcGVkUGVuZGluZ1RyYW5zYWN0aW9uLFxuKTogdHJhbnNhY3Rpb24gaXMgU2NyYXBlZFBlbmRpbmdUcmFuc2FjdGlvbiB7XG4gIHJldHVybiAodHJhbnNhY3Rpb24gYXMgU2NyYXBlZFRyYW5zYWN0aW9uKS5kZWJDcmREYXRlID09PSB1bmRlZmluZWQ7IC8vIGFuIGFyYml0cmFyeSBmaWVsZCB0aGF0IG9ubHkgYXBwZWFycyBpbiBhIGNvbXBsZXRlZCB0cmFuc2FjdGlvblxufVxuXG5mdW5jdGlvbiBpc0NhcmRUcmFuc2FjdGlvbkRldGFpbHMoXG4gIHJlc3VsdDogQ2FyZFRyYW5zYWN0aW9uRGV0YWlscyB8IENhcmRUcmFuc2FjdGlvbkRldGFpbHNFcnJvcixcbik6IHJlc3VsdCBpcyBDYXJkVHJhbnNhY3Rpb25EZXRhaWxzIHtcbiAgcmV0dXJuIChyZXN1bHQgYXMgQ2FyZFRyYW5zYWN0aW9uRGV0YWlscykucmVzdWx0ICE9PSB1bmRlZmluZWQ7XG59XG5cbmZ1bmN0aW9uIGlzQ2FyZFBlbmRpbmdUcmFuc2FjdGlvbkRldGFpbHMoXG4gIHJlc3VsdDogQ2FyZFBlbmRpbmdUcmFuc2FjdGlvbkRldGFpbHMgfCBDYXJkVHJhbnNhY3Rpb25EZXRhaWxzRXJyb3IsXG4pOiByZXN1bHQgaXMgQ2FyZFBlbmRpbmdUcmFuc2FjdGlvbkRldGFpbHMge1xuICByZXR1cm4gKHJlc3VsdCBhcyBDYXJkUGVuZGluZ1RyYW5zYWN0aW9uRGV0YWlscykucmVzdWx0ICE9PSB1bmRlZmluZWQ7XG59XG5cbmZ1bmN0aW9uIGdldEJhbGFuY2VBbW91bnQoZnJhbWU6IENhcmRMZXZlbEZyYW1lIHwgdW5kZWZpbmVkLCBhY2NvdW50R3JvdXA6IElzc3VlZENhcmRzR3JvdXAgfCB1bmRlZmluZWQpIHtcbiAgaWYgKGZyYW1lPy5uZXh0VG90YWxEZWJpdCAhPSBudWxsKSB7XG4gICAgcmV0dXJuIGZyYW1lLm5leHRUb3RhbERlYml0O1xuICB9XG5cbiAgaWYgKGFjY291bnRHcm91cD8ubmV4dFRvdGFsRGViaXRGb3JBY2NvdW50ICE9IG51bGwpIHtcbiAgICByZXR1cm4gYWNjb3VudEdyb3VwLm5leHRUb3RhbERlYml0Rm9yQWNjb3VudDtcbiAgfVxuXG4gIGlmIChhY2NvdW50R3JvdXA/LmZyYW1lTGltaXRGb3JDYXJkQW1vdW50ID09IG51bGwgfHwgYWNjb3VudEdyb3VwLmZpY3RpdmVNYXhBY2NBbXQgPT0gbnVsbCkge1xuICAgIHJldHVybiB1bmRlZmluZWQ7XG4gIH1cblxuICByZXR1cm4gYWNjb3VudEdyb3VwLmZyYW1lTGltaXRGb3JDYXJkQW1vdW50IC0gYWNjb3VudEdyb3VwLmZpY3RpdmVNYXhBY2NBbXQ7XG59XG5cbmFzeW5jIGZ1bmN0aW9uIGdldExvZ2luRnJhbWUocGFnZTogUGFnZSkge1xuICBsZXQgZnJhbWU6IEZyYW1lIHwgbnVsbCA9IG51bGw7XG4gIGRlYnVnKCd3YWl0IHVudGlsIGxvZ2luIGZyYW1lIGZvdW5kJyk7XG4gIGF3YWl0IHdhaXRVbnRpbChcbiAgICAoKSA9PiB7XG4gICAgICBmcmFtZSA9IHBhZ2UuZnJhbWVzKCkuZmluZChmID0+IGYudXJsKCkuaW5jbHVkZXMoJ2Nvbm5lY3QnKSkgfHwgbnVsbDtcbiAgICAgIHJldHVybiBQcm9taXNlLnJlc29sdmUoISFmcmFtZSk7XG4gICAgfSxcbiAgICAnd2FpdCBmb3IgaWZyYW1lIHdpdGggbG9naW4gZm9ybScsXG4gICAgMTAwMDAsXG4gICAgMTAwMCxcbiAgKTtcblxuICBpZiAoIWZyYW1lKSB7XG4gICAgZGVidWcoJ2ZhaWxlZCB0byBmaW5kIGxvZ2luIGZyYW1lIGZvciAxMCBzZWNvbmRzJyk7XG4gICAgdGhyb3cgbmV3IEVycm9yKCdmYWlsZWQgdG8gZXh0cmFjdCBsb2dpbiBpZnJhbWUnKTtcbiAgfVxuXG4gIHJldHVybiBmcmFtZTtcbn1cblxuYXN5bmMgZnVuY3Rpb24gaGFzSW52YWxpZFBhc3N3b3JkRXJyb3IocGFnZTogUGFnZSkge1xuICBjb25zdCBmcmFtZSA9IGF3YWl0IGdldExvZ2luRnJhbWUocGFnZSk7XG4gIGNvbnN0IGVycm9yRm91bmQgPSBhd2FpdCBlbGVtZW50UHJlc2VudE9uUGFnZShmcmFtZSwgJ2Rpdi5nZW5lcmFsLWVycm9yID4gZGl2Jyk7XG4gIGNvbnN0IGVycm9yTWVzc2FnZSA9IGVycm9yRm91bmRcbiAgICA/IGF3YWl0IHBhZ2VFdmFsKGZyYW1lLCAnZGl2LmdlbmVyYWwtZXJyb3IgPiBkaXYnLCAnJywgaXRlbSA9PiB7XG4gICAgICAgIHJldHVybiAoaXRlbSBhcyBIVE1MRGl2RWxlbWVudCkuaW5uZXJUZXh0O1xuICAgICAgfSlcbiAgICA6ICcnO1xuICByZXR1cm4gZXJyb3JNZXNzYWdlID09PSBJbnZhbGlkUGFzc3dvcmRNZXNzYWdlO1xufVxuXG5leHBvcnQgdHlwZSBOYXZpZ2F0aW9uUmFjZVJlc3VsdCA9ICduYXZpZ2F0ZWQnIHwgJ2ludmFsaWQtcGFzc3dvcmQnO1xuXG4vKipcbiAqIENhbCByZXBvcnRzIGEgd3JvbmcgcGFzc3dvcmQgd2l0aCBhbiBpbmxpbmUgZXJyb3IgaW5zaWRlIHRoZSBsb2dpbiBpZnJhbWUsIHdpdGhvdXQgYW55IG5hdmlnYXRpb24sIHNvIHdhaXRpbmcgb25seVxuICogZm9yIGEgbmF2aWdhdGlvbiBidXJucyB0aGUgd2hvbGUgbmF2aWdhdGlvbiB0aW1lb3V0LiBUaGlzIHJhY2VzIHRoZSBuYXZpZ2F0aW9uIGFnYWluc3QgYSBwb2xsIG9mIHRoZSBpbnZhbGlkXG4gKiBwYXNzd29yZCBlcnJvci4gRXJyb3JzIHRocm93biBieSB0aGUgZGV0ZWN0b3IgKGUuZy4gdGhlIGxvZ2luIGlmcmFtZSBpcyBub3QgcHJlc2VudCB5ZXQpIGNvdW50IGFzIFwibm8gZXJyb3JcIi5cbiAqIFRoZSBwb2xsIGlzIGFsd2F5cyBzdG9wcGVkIG9uY2UgdGhlIHJhY2Ugc2V0dGxlcy4gQSBuYXZpZ2F0aW9uIHJlamVjdGlvbiBwcm9wYWdhdGVzIHRvIHRoZSBjYWxsZXIuXG4gKi9cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiByYWNlTmF2aWdhdGlvbldpdGhJbnZhbGlkUGFzc3dvcmQoXG4gIG5hdmlnYXRpb246IFByb21pc2U8dW5rbm93bj4sXG4gIGlzSW52YWxpZFBhc3N3b3JkOiAoKSA9PiBQcm9taXNlPGJvb2xlYW4+LFxuICBwb2xsSW50ZXJ2YWxNcyA9IDEwMDAsXG4pOiBQcm9taXNlPE5hdmlnYXRpb25SYWNlUmVzdWx0PiB7XG4gIGxldCBzdG9wcGVkID0gZmFsc2U7XG4gIGxldCB0aW1lcjogUmV0dXJuVHlwZTx0eXBlb2Ygc2V0VGltZW91dD4gfCB1bmRlZmluZWQ7XG4gIGNvbnN0IGludmFsaWRQYXNzd29yZFBvbGwgPSBuZXcgUHJvbWlzZTxOYXZpZ2F0aW9uUmFjZVJlc3VsdD4ocmVzb2x2ZSA9PiB7XG4gICAgY29uc3QgdGljayA9IGFzeW5jICgpID0+IHtcbiAgICAgIGlmIChzdG9wcGVkKSByZXR1cm47XG4gICAgICBsZXQgaW52YWxpZCA9IGZhbHNlO1xuICAgICAgdHJ5IHtcbiAgICAgICAgaW52YWxpZCA9IGF3YWl0IGlzSW52YWxpZFBhc3N3b3JkKCk7XG4gICAgICB9IGNhdGNoIChlKSB7XG4gICAgICAgIGRlYnVnKCdpbnZhbGlkIHBhc3N3b3JkIGNoZWNrIGZhaWxlZCB3aGlsZSBwb2xsaW5nLCBpZ25vcmluZycsIGUpO1xuICAgICAgfVxuICAgICAgaWYgKHN0b3BwZWQpIHJldHVybjtcbiAgICAgIGlmIChpbnZhbGlkKSB7XG4gICAgICAgIHJlc29sdmUoJ2ludmFsaWQtcGFzc3dvcmQnKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgdGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IHZvaWQgdGljaygpLCBwb2xsSW50ZXJ2YWxNcyk7XG4gICAgfTtcbiAgICB0aW1lciA9IHNldFRpbWVvdXQoKCkgPT4gdm9pZCB0aWNrKCksIHBvbGxJbnRlcnZhbE1zKTtcbiAgfSk7XG4gIHRyeSB7XG4gICAgcmV0dXJuIGF3YWl0IFByb21pc2UucmFjZShbbmF2aWdhdGlvbi50aGVuKCgpOiBOYXZpZ2F0aW9uUmFjZVJlc3VsdCA9PiAnbmF2aWdhdGVkJyksIGludmFsaWRQYXNzd29yZFBvbGxdKTtcbiAgfSBmaW5hbGx5IHtcbiAgICBzdG9wcGVkID0gdHJ1ZTtcbiAgICBpZiAodGltZXIpIGNsZWFyVGltZW91dCh0aW1lcik7XG4gIH1cbn1cblxuYXN5bmMgZnVuY3Rpb24gaGFzQ2hhbmdlUGFzc3dvcmRGb3JtKHBhZ2U6IFBhZ2UpIHtcbiAgLy8gQ2hlY2sgaWYgYW55IGZyYW1lIG5hdmlnYXRlZCB0byB0aGUgY2hhbmdlLXBhc3N3b3JkIHJvdXRlXG4gIGNvbnN0IGNoYW5nZVBhc3N3b3JkRnJhbWUgPSBwYWdlLmZyYW1lcygpLmZpbmQoZiA9PiB7XG4gICAgY29uc3QgdXJsID0gZi51cmwoKTtcbiAgICByZXR1cm4gdXJsLmluY2x1ZGVzKCdjb25uZWN0LmNhbC1vbmxpbmUuY28uaWwnKSAmJiB1cmwuaW5jbHVkZXMoQ2hhbmdlUGFzc3dvcmRVcmwpO1xuICB9KTtcbiAgaWYgKGNoYW5nZVBhc3N3b3JkRnJhbWUpIHtcbiAgICByZXR1cm4gdHJ1ZTtcbiAgfVxuXG4gIHRyeSB7XG4gICAgY29uc3QgZnJhbWUgPSBhd2FpdCBnZXRMb2dpbkZyYW1lKHBhZ2UpO1xuXG4gICAgLy8gQ2hlY2sgZm9yIHRoZSBjaGFuZ2UtcGFzc3dvcmQgQW5ndWxhciBjb21wb25lbnRcbiAgICBpZiAoYXdhaXQgZWxlbWVudFByZXNlbnRPblBhZ2UoZnJhbWUsICdjaGFuZ2UtcGFzc3dvcmQnKSkge1xuICAgICAgcmV0dXJuIHRydWU7XG4gICAgfVxuXG4gICAgLy8gQ2hlY2sgZm9yIHRoZSBjaGFuZ2UgcGFzc3dvcmQgdGl0bGUgZWxlbWVudFxuICAgIGlmIChhd2FpdCBlbGVtZW50UHJlc2VudE9uUGFnZShmcmFtZSwgJy5jaGFuZ2UtcGFzc3dvcmQtdGl0bGUnKSkge1xuICAgICAgcmV0dXJuIHRydWU7XG4gICAgfVxuXG4gICAgLy8gQ2hlY2sgZm9yIHRoZSBjaGFuZ2UgcGFzc3dvcmQgc3VidGl0bGUgdGV4dFxuICAgIGlmIChhd2FpdCBlbGVtZW50UHJlc2VudE9uUGFnZShmcmFtZSwgJy5jaGFuZ2UtcGFzc3dvcmQtc3VidGl0bGUnKSkge1xuICAgICAgY29uc3Qgc3VidGl0bGVUZXh0ID0gYXdhaXQgcGFnZUV2YWwoZnJhbWUsICcuY2hhbmdlLXBhc3N3b3JkLXN1YnRpdGxlJywgJycsIGl0ZW0gPT4ge1xuICAgICAgICByZXR1cm4gKGl0ZW0gYXMgSFRNTEVsZW1lbnQpLmlubmVyVGV4dC50cmltKCk7XG4gICAgICB9KTtcbiAgICAgIGlmIChzdWJ0aXRsZVRleHQuaW5jbHVkZXMoQ2hhbmdlUGFzc3dvcmRTdWJ0aXRsZSkpIHtcbiAgICAgICAgcmV0dXJuIHRydWU7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gTGVnYWN5OiBjaGVjayBmb3IgdGhlIG9sZCAuZXJyLWRlc2MgYmFzZWQgY2hhbmdlIHBhc3N3b3JkIG1lc3NhZ2VcbiAgICBjb25zdCBlcnJvckZvdW5kID0gYXdhaXQgZWxlbWVudFByZXNlbnRPblBhZ2UoZnJhbWUsICcuZXJyLWRlc2MnKTtcbiAgICBpZiAoZXJyb3JGb3VuZCkge1xuICAgICAgY29uc3QgZXJyVGV4dCA9IGF3YWl0IHBhZ2VFdmFsKGZyYW1lLCAnLmVyci1kZXNjJywgJycsIGl0ZW0gPT4ge1xuICAgICAgICByZXR1cm4gKGl0ZW0gYXMgSFRNTEVsZW1lbnQpLmlubmVyVGV4dC50cmltKCk7XG4gICAgICB9KTtcbiAgICAgIHJldHVybiBlcnJUZXh0LmluY2x1ZGVzKENoYW5nZVBhc3N3b3JkTWVzc2FnZSk7XG4gICAgfVxuICB9IGNhdGNoIChlKSB7XG4gICAgZGVidWcoJ2ZhaWxlZCB0byBjaGVjayBjaGFuZ2UgcGFzc3dvcmQgZm9ybSBpbiBsb2dpbiBmcmFtZTogJXMnLCAoZSBhcyBFcnJvcikubWVzc2FnZSk7XG4gIH1cbiAgcmV0dXJuIGZhbHNlO1xufVxuXG5mdW5jdGlvbiBnZXRQb3NzaWJsZUxvZ2luUmVzdWx0cygpIHtcbiAgZGVidWcoJ3JldHVybiBwb3NzaWJsZSBsb2dpbiByZXN1bHRzJyk7XG4gIGNvbnN0IHVybHM6IExvZ2luT3B0aW9uc1sncG9zc2libGVSZXN1bHRzJ10gPSB7XG4gICAgW0xvZ2luUmVzdWx0cy5TdWNjZXNzXTogWy9kYXNoYm9hcmQvaV0sXG4gICAgW0xvZ2luUmVzdWx0cy5JbnZhbGlkUGFzc3dvcmRdOiBbXG4gICAgICBhc3luYyAob3B0aW9ucz86IHsgcGFnZT86IFBhZ2UgfSkgPT4ge1xuICAgICAgICBjb25zdCBwYWdlID0gb3B0aW9ucz8ucGFnZTtcbiAgICAgICAgaWYgKCFwYWdlKSB7XG4gICAgICAgICAgcmV0dXJuIGZhbHNlO1xuICAgICAgICB9XG4gICAgICAgIHJldHVybiBoYXNJbnZhbGlkUGFzc3dvcmRFcnJvcihwYWdlKTtcbiAgICAgIH0sXG4gICAgXSxcbiAgICAvLyBbTG9naW5SZXN1bHRzLkFjY291bnRCbG9ja2VkXTogW10sIC8vIFRPRE8gYWRkIHdoZW4gcmVhY2hpbmcgdGhpcyBzY2VuYXJpb1xuICAgIFtMb2dpblJlc3VsdHMuQ2hhbmdlUGFzc3dvcmRdOiBbXG4gICAgICBhc3luYyAob3B0aW9ucz86IHsgcGFnZT86IFBhZ2UgfSkgPT4ge1xuICAgICAgICBjb25zdCBwYWdlID0gb3B0aW9ucz8ucGFnZTtcbiAgICAgICAgaWYgKCFwYWdlKSB7XG4gICAgICAgICAgcmV0dXJuIGZhbHNlO1xuICAgICAgICB9XG4gICAgICAgIHJldHVybiBoYXNDaGFuZ2VQYXNzd29yZEZvcm0ocGFnZSk7XG4gICAgICB9LFxuICAgIF0sXG4gIH07XG4gIHJldHVybiB1cmxzO1xufVxuXG5mdW5jdGlvbiBjcmVhdGVMb2dpbkZpZWxkcyhjcmVkZW50aWFsczogU2NyYXBlclNwZWNpZmljQ3JlZGVudGlhbHMpIHtcbiAgZGVidWcoJ2NyZWF0ZSBsb2dpbiBmaWVsZHMgZm9yIHVzZXJuYW1lIGFuZCBwYXNzd29yZCcpO1xuICByZXR1cm4gW1xuICAgIHsgc2VsZWN0b3I6ICdbZm9ybWNvbnRyb2xuYW1lPVwidXNlck5hbWVcIl0nLCB2YWx1ZTogY3JlZGVudGlhbHMudXNlcm5hbWUgfSxcbiAgICB7IHNlbGVjdG9yOiAnW2Zvcm1jb250cm9sbmFtZT1cInBhc3N3b3JkXCJdJywgdmFsdWU6IGNyZWRlbnRpYWxzLnBhc3N3b3JkIH0sXG4gIF07XG59XG5cbmZ1bmN0aW9uIGNvbnZlcnRQYXJzZWREYXRhVG9UcmFuc2FjdGlvbnMoXG4gIGRhdGE6IENhcmRUcmFuc2FjdGlvbkRldGFpbHNbXSxcbiAgcGVuZGluZ0RhdGE/OiBDYXJkUGVuZGluZ1RyYW5zYWN0aW9uRGV0YWlscyB8IG51bGwsXG4gIG9wdGlvbnM/OiBTY3JhcGVyT3B0aW9ucyxcbik6IFRyYW5zYWN0aW9uW10ge1xuICBjb25zdCBwZW5kaW5nVHJhbnNhY3Rpb25zID0gcGVuZGluZ0RhdGE/LnJlc3VsdFxuICAgID8gcGVuZGluZ0RhdGEucmVzdWx0LmNhcmRzTGlzdC5mbGF0TWFwKGNhcmQgPT4gY2FyZC5hdXRoRGV0YWxpc0xpc3QpXG4gICAgOiBbXTtcblxuICBjb25zdCBiYW5rQWNjb3VudHMgPSBkYXRhLmZsYXRNYXAobW9udGhEYXRhID0+IG1vbnRoRGF0YS5yZXN1bHQuYmFua0FjY291bnRzKTtcbiAgY29uc3QgcmVndWxhckRlYml0RGF5cyA9IGJhbmtBY2NvdW50cy5mbGF0TWFwKGFjY291bnRzID0+IGFjY291bnRzLmRlYml0RGF0ZXMpO1xuICBjb25zdCBpbW1lZGlhdGVEZWJpdERheXMgPSBiYW5rQWNjb3VudHMuZmxhdE1hcChhY2NvdW50cyA9PiBhY2NvdW50cy5pbW1pZGlhdGVEZWJpdHMuZGViaXREYXlzKTtcbiAgY29uc3QgY29tcGxldGVkVHJhbnNhY3Rpb25zID0gWy4uLnJlZ3VsYXJEZWJpdERheXMsIC4uLmltbWVkaWF0ZURlYml0RGF5c10uZmxhdE1hcChcbiAgICBkZWJpdERhdGUgPT4gZGViaXREYXRlLnRyYW5zYWN0aW9ucyxcbiAgKTtcblxuICBjb25zdCBhbGw6IChTY3JhcGVkVHJhbnNhY3Rpb24gfCBTY3JhcGVkUGVuZGluZ1RyYW5zYWN0aW9uKVtdID0gWy4uLnBlbmRpbmdUcmFuc2FjdGlvbnMsIC4uLmNvbXBsZXRlZFRyYW5zYWN0aW9uc107XG5cbiAgcmV0dXJuIGFsbC5tYXAodHJhbnNhY3Rpb24gPT4ge1xuICAgIGNvbnN0IG51bU9mUGF5bWVudHMgPSBpc1BlbmRpbmcodHJhbnNhY3Rpb24pID8gdHJhbnNhY3Rpb24ubnVtYmVyT2ZQYXltZW50cyA6IHRyYW5zYWN0aW9uLm51bU9mUGF5bWVudHM7XG4gICAgY29uc3QgaW5zdGFsbG1lbnRzID0gbnVtT2ZQYXltZW50c1xuICAgICAgPyB7XG4gICAgICAgICAgbnVtYmVyOiBpc1BlbmRpbmcodHJhbnNhY3Rpb24pID8gMSA6IHRyYW5zYWN0aW9uLmN1clBheW1lbnROdW0sXG4gICAgICAgICAgdG90YWw6IG51bU9mUGF5bWVudHMsXG4gICAgICAgIH1cbiAgICAgIDogdW5kZWZpbmVkO1xuXG4gICAgY29uc3QgZGF0ZSA9IG1vbWVudCh0cmFuc2FjdGlvbi50cm5QdXJjaGFzZURhdGUpO1xuXG4gICAgY29uc3QgY2hhcmdlZEFtb3VudCA9IChpc1BlbmRpbmcodHJhbnNhY3Rpb24pID8gdHJhbnNhY3Rpb24udHJuQW10IDogdHJhbnNhY3Rpb24uYW10QmVmb3JlQ29udkFuZEluZGV4KSAqIC0xO1xuICAgIGNvbnN0IG9yaWdpbmFsQW1vdW50ID0gdHJhbnNhY3Rpb24udHJuQW10ICogKHRyYW5zYWN0aW9uLnRyblR5cGVDb2RlID09PSBUcm5UeXBlQ29kZS5jcmVkaXQgPyAxIDogLTEpO1xuXG4gICAgY29uc3QgcmVzdWx0OiBUcmFuc2FjdGlvbiA9IHtcbiAgICAgIGlkZW50aWZpZXI6ICFpc1BlbmRpbmcodHJhbnNhY3Rpb24pID8gdHJhbnNhY3Rpb24udHJuSW50SWQgOiB1bmRlZmluZWQsXG4gICAgICB0eXBlOiBbVHJuVHlwZUNvZGUucmVndWxhciwgVHJuVHlwZUNvZGUuc3RhbmRpbmdPcmRlcl0uaW5jbHVkZXModHJhbnNhY3Rpb24udHJuVHlwZUNvZGUpXG4gICAgICAgID8gVHJhbnNhY3Rpb25UeXBlcy5Ob3JtYWxcbiAgICAgICAgOiBUcmFuc2FjdGlvblR5cGVzLkluc3RhbGxtZW50cyxcbiAgICAgIHN0YXR1czogaXNQZW5kaW5nKHRyYW5zYWN0aW9uKSA/IFRyYW5zYWN0aW9uU3RhdHVzZXMuUGVuZGluZyA6IFRyYW5zYWN0aW9uU3RhdHVzZXMuQ29tcGxldGVkLFxuICAgICAgZGF0ZTogaW5zdGFsbG1lbnRzID8gZGF0ZS5hZGQoaW5zdGFsbG1lbnRzLm51bWJlciAtIDEsICdtb250aCcpLnRvSVNPU3RyaW5nKCkgOiBkYXRlLnRvSVNPU3RyaW5nKCksXG4gICAgICBwcm9jZXNzZWREYXRlOiBpc1BlbmRpbmcodHJhbnNhY3Rpb24pID8gZGF0ZS50b0lTT1N0cmluZygpIDogbmV3IERhdGUodHJhbnNhY3Rpb24uZGViQ3JkRGF0ZSkudG9JU09TdHJpbmcoKSxcbiAgICAgIG9yaWdpbmFsQW1vdW50LFxuICAgICAgb3JpZ2luYWxDdXJyZW5jeTogdHJhbnNhY3Rpb24udHJuQ3VycmVuY3lTeW1ib2wsXG4gICAgICBjaGFyZ2VkQW1vdW50LFxuICAgICAgY2hhcmdlZEN1cnJlbmN5OiAhaXNQZW5kaW5nKHRyYW5zYWN0aW9uKSA/IHRyYW5zYWN0aW9uLmRlYkNyZEN1cnJlbmN5U3ltYm9sIDogdW5kZWZpbmVkLFxuICAgICAgZGVzY3JpcHRpb246IHRyYW5zYWN0aW9uLm1lcmNoYW50TmFtZSxcbiAgICAgIG1lbW86IHRyYW5zYWN0aW9uLnRyYW5zVHlwZUNvbW1lbnREZXRhaWxzLnRvU3RyaW5nKCksXG4gICAgICBjYXRlZ29yeTogdHJhbnNhY3Rpb24uYnJhbmNoQ29kZURlc2MsXG4gICAgfTtcblxuICAgIGlmIChpbnN0YWxsbWVudHMpIHtcbiAgICAgIHJlc3VsdC5pbnN0YWxsbWVudHMgPSBpbnN0YWxsbWVudHM7XG4gICAgfVxuXG4gICAgaWYgKG9wdGlvbnM/LmluY2x1ZGVSYXdUcmFuc2FjdGlvbikge1xuICAgICAgcmVzdWx0LnJhd1RyYW5zYWN0aW9uID0gZ2V0UmF3VHJhbnNhY3Rpb24odHJhbnNhY3Rpb24pO1xuICAgIH1cblxuICAgIHJldHVybiByZXN1bHQ7XG4gIH0pO1xufVxuXG50eXBlIFNjcmFwZXJTcGVjaWZpY0NyZWRlbnRpYWxzID0geyB1c2VybmFtZTogc3RyaW5nOyBwYXNzd29yZDogc3RyaW5nIH07XG5cbmNsYXNzIFZpc2FDYWxTY3JhcGVyIGV4dGVuZHMgQmFzZVNjcmFwZXJXaXRoQnJvd3NlcjxTY3JhcGVyU3BlY2lmaWNDcmVkZW50aWFscz4ge1xuICBwcml2YXRlIGF1dGhvcml6YXRpb246IHN0cmluZyB8IHVuZGVmaW5lZCA9IHVuZGVmaW5lZDtcblxuICBwcml2YXRlIGF1dGhSZXF1ZXN0UHJvbWlzZTogUHJvbWlzZTxIVFRQUmVxdWVzdCB8IHVuZGVmaW5lZD4gfCB1bmRlZmluZWQ7XG5cbiAgb3BlbkxvZ2luUG9wdXAgPSBhc3luYyAoKSA9PiB7XG4gICAgZGVidWcoJ29wZW4gbG9naW4gcG9wdXAsIHdhaXQgdW50aWwgbG9naW4gYnV0dG9uIGF2YWlsYWJsZScpO1xuICAgIGF3YWl0IHdhaXRVbnRpbEVsZW1lbnRGb3VuZCh0aGlzLnBhZ2UsICcjY2NMb2dpbkRlc2t0b3BCdG4nLCB0cnVlKTtcbiAgICBkZWJ1ZygnY2xpY2sgb24gdGhlIGxvZ2luIGJ1dHRvbicpO1xuICAgIGF3YWl0IGNsaWNrQnV0dG9uKHRoaXMucGFnZSwgJyNjY0xvZ2luRGVza3RvcEJ0bicpO1xuICAgIGRlYnVnKCdnZXQgdGhlIGZyYW1lIHRoYXQgaG9sZHMgdGhlIGxvZ2luJyk7XG4gICAgY29uc3QgZnJhbWUgPSBhd2FpdCBnZXRMb2dpbkZyYW1lKHRoaXMucGFnZSk7XG4gICAgZGVidWcoJ3dhaXQgdW50aWwgdGhlIHBhc3N3b3JkIGxvZ2luIHRhYiBoZWFkZXIgaXMgYXZhaWxhYmxlJyk7XG4gICAgYXdhaXQgd2FpdFVudGlsRWxlbWVudEZvdW5kKGZyYW1lLCAnI3JlZ3VsYXItbG9naW4nKTtcbiAgICBkZWJ1ZygnbmF2aWdhdGUgdG8gdGhlIHBhc3N3b3JkIGxvZ2luIHRhYicpO1xuICAgIGF3YWl0IGNsaWNrQnV0dG9uKGZyYW1lLCAnI3JlZ3VsYXItbG9naW4nKTtcbiAgICBkZWJ1Zygnd2FpdCB1bnRpbCB0aGUgcGFzc3dvcmQgbG9naW4gdGFiIGlzIGFjdGl2ZScpO1xuICAgIGF3YWl0IHdhaXRVbnRpbEVsZW1lbnRGb3VuZChmcmFtZSwgJ3JlZ3VsYXItbG9naW4nKTtcblxuICAgIHJldHVybiBmcmFtZTtcbiAgfTtcblxuICBhc3luYyBnZXRDYXJkcygpIHtcbiAgICBjb25zdCBpbml0RGF0YSA9IGF3YWl0IHdhaXRVbnRpbChcbiAgICAgICgpID0+IGdldEZyb21TZXNzaW9uU3RvcmFnZTxJbml0UmVzcG9uc2U+KHRoaXMucGFnZSwgJ2luaXQnKSxcbiAgICAgICdnZXQgaW5pdCBkYXRhIGluIHNlc3Npb24gc3RvcmFnZScsXG4gICAgICBTRVNTSU9OX0RBVEFfVElNRU9VVF9NUyxcbiAgICAgIDI1MCxcbiAgICApO1xuICAgIGlmICghaW5pdERhdGEpIHtcbiAgICAgIHRocm93IG5ldyBFcnJvcignY291bGQgbm90IGZpbmQgXCJpbml0XCIgZGF0YSBpbiBzZXNzaW9uIHN0b3JhZ2UnKTtcbiAgICB9XG4gICAgcmV0dXJuIGluaXREYXRhPy5yZXN1bHQuY2FyZHMubWFwKCh7IGNhcmRVbmlxdWVJZCwgbGFzdDREaWdpdHMgfSkgPT4gKHsgY2FyZFVuaXF1ZUlkLCBsYXN0NERpZ2l0cyB9KSk7XG4gIH1cblxuICBhc3luYyBnZXRBdXRob3JpemF0aW9uSGVhZGVyKCkge1xuICAgIGlmICghdGhpcy5hdXRob3JpemF0aW9uKSB7XG4gICAgICBkZWJ1ZygnZmV0Y2hpbmcgYXV0aG9yaXphdGlvbiBoZWFkZXInKTtcbiAgICAgIGNvbnN0IGF1dGhNb2R1bGUgPSBhd2FpdCB3YWl0VW50aWwoXG4gICAgICAgIGFzeW5jICgpID0+IGF1dGhNb2R1bGVPclVuZGVmaW5lZChhd2FpdCBnZXRGcm9tU2Vzc2lvblN0b3JhZ2U8QXV0aE1vZHVsZT4odGhpcy5wYWdlLCAnYXV0aC1tb2R1bGUnKSksXG4gICAgICAgICdnZXQgYXV0aG9yaXphdGlvbiBoZWFkZXIgd2l0aCB2YWxpZCB0b2tlbiBpbiBzZXNzaW9uIHN0b3JhZ2UnLFxuICAgICAgICBTRVNTSU9OX0RBVEFfVElNRU9VVF9NUyxcbiAgICAgICAgNTAsXG4gICAgICApO1xuICAgICAgcmV0dXJuIGBDQUxBdXRoU2NoZW1lICR7YXV0aE1vZHVsZS5hdXRoLmNhbENvbm5lY3RUb2tlbn1gO1xuICAgIH1cbiAgICByZXR1cm4gdGhpcy5hdXRob3JpemF0aW9uO1xuICB9XG5cbiAgYXN5bmMgZ2V0WFNpdGVJZCgpIHtcbiAgICAvKlxuICAgICAgSSBkb24ndCBrbm93IGlmIHRoZSBjb25zdGFudCBiZWxvdyB3aWxsIGNoYW5nZSBpbiB0aGUgZmVhdHVyZS5cbiAgICAgIElmIHNvLCB1c2UgdGhlIG5leHQgY29kZTpcblxuICAgICAgcmV0dXJuIHRoaXMucGFnZS5ldmFsdWF0ZSgoKSA9PiBuZXcgVXQoKS54U2l0ZUlkKTtcblxuICAgICAgVG8gZ2V0IHRoZSBjbGFzc25hbWUgc2VhcmNoIGZvciAneFNpdGVJZCcgaW4gdGhlIHBhZ2Ugc291cmNlXG4gICAgICBjbGFzcyBVdCB7XG4gICAgICAgIGNvbnN0cnVjdG9yKF9lLCBvbiwgeW4pIHtcbiAgICAgICAgICAgIHRoaXMuc3RvcmUgPSBfZSxcbiAgICAgICAgICAgIHRoaXMuY29uZmlnID0gb24sXG4gICAgICAgICAgICB0aGlzLmV2ZW50QnVzU2VydmljZSA9IHluLFxuICAgICAgICAgICAgdGhpcy54U2l0ZUlkID0gXCIwOTAzMTk4Ny0yNzNFLTIzMTEtOTA2Qy04QUY4NUIxN0M4RDlcIixcbiAgICAqL1xuICAgIHJldHVybiBQcm9taXNlLnJlc29sdmUoJzA5MDMxOTg3LTI3M0UtMjMxMS05MDZDLThBRjg1QjE3QzhEOScpO1xuICB9XG5cbiAgZ2V0TG9naW5PcHRpb25zKGNyZWRlbnRpYWxzOiBTY3JhcGVyU3BlY2lmaWNDcmVkZW50aWFscyk6IExvZ2luT3B0aW9ucyB7XG4gICAgdGhpcy5hdXRoUmVxdWVzdFByb21pc2UgPSB0aGlzLnBhZ2VcbiAgICAgIC53YWl0Rm9yUmVxdWVzdChTU09fQVVUSE9SSVpBVElPTl9SRVFVRVNUX0VORFBPSU5ULCB7IHRpbWVvdXQ6IDEwXzAwMCB9KVxuICAgICAgLmNhdGNoKGUgPT4ge1xuICAgICAgICBkZWJ1ZygnZXJyb3Igd2hpbGUgd2FpdGluZyBmb3IgdGhlIHRva2VuIHJlcXVlc3QnLCBlKTtcbiAgICAgICAgcmV0dXJuIHVuZGVmaW5lZDtcbiAgICAgIH0pO1xuICAgIHJldHVybiB7XG4gICAgICBsb2dpblVybDogYCR7TE9HSU5fVVJMfWAsXG4gICAgICBmaWVsZHM6IGNyZWF0ZUxvZ2luRmllbGRzKGNyZWRlbnRpYWxzKSxcbiAgICAgIHN1Ym1pdEJ1dHRvblNlbGVjdG9yOiAnYnV0dG9uW3R5cGU9XCJzdWJtaXRcIl0nLFxuICAgICAgcG9zc2libGVSZXN1bHRzOiBnZXRQb3NzaWJsZUxvZ2luUmVzdWx0cygpLFxuICAgICAgY2hlY2tSZWFkaW5lc3M6IGFzeW5jICgpID0+IHdhaXRVbnRpbEVsZW1lbnRGb3VuZCh0aGlzLnBhZ2UsICcjY2NMb2dpbkRlc2t0b3BCdG4nKSxcbiAgICAgIHByZUFjdGlvbjogdGhpcy5vcGVuTG9naW5Qb3B1cCxcbiAgICAgIHBvc3RBY3Rpb246IGFzeW5jICgpID0+IHtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBjb25zdCByYWNlUmVzdWx0ID0gYXdhaXQgcmFjZU5hdmlnYXRpb25XaXRoSW52YWxpZFBhc3N3b3JkKHdhaXRGb3JOYXZpZ2F0aW9uKHRoaXMucGFnZSksICgpID0+XG4gICAgICAgICAgICBoYXNJbnZhbGlkUGFzc3dvcmRFcnJvcih0aGlzLnBhZ2UpLFxuICAgICAgICAgICk7XG4gICAgICAgICAgaWYgKHJhY2VSZXN1bHQgPT09ICdpbnZhbGlkLXBhc3N3b3JkJykgcmV0dXJuO1xuICAgICAgICAgIGNvbnN0IGN1cnJlbnRVcmwgPSBhd2FpdCBnZXRDdXJyZW50VXJsKHRoaXMucGFnZSk7XG4gICAgICAgICAgaWYgKGN1cnJlbnRVcmwuZW5kc1dpdGgoJ3NpdGUtdHV0b3JpYWwnKSkge1xuICAgICAgICAgICAgYXdhaXQgY2xpY2tCdXR0b24odGhpcy5wYWdlLCAnYnV0dG9uLmJ0bi1jbG9zZScpO1xuICAgICAgICAgIH1cbiAgICAgICAgICBjb25zdCByZXF1ZXN0ID0gYXdhaXQgdGhpcy5hdXRoUmVxdWVzdFByb21pc2U7XG4gICAgICAgICAgdGhpcy5hdXRob3JpemF0aW9uID0gU3RyaW5nKHJlcXVlc3Q/LmhlYWRlcnMoKS5hdXRob3JpemF0aW9uIHx8ICcnKS50cmltKCk7XG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcbiAgICAgICAgICBjb25zdCBjdXJyZW50VXJsID0gYXdhaXQgZ2V0Q3VycmVudFVybCh0aGlzLnBhZ2UpO1xuICAgICAgICAgIGlmIChjdXJyZW50VXJsLmVuZHNXaXRoKCdkYXNoYm9hcmQnKSkgcmV0dXJuO1xuICAgICAgICAgIGNvbnN0IHJlcXVpcmVzQ2hhbmdlUGFzc3dvcmQgPSBhd2FpdCBoYXNDaGFuZ2VQYXNzd29yZEZvcm0odGhpcy5wYWdlKTtcbiAgICAgICAgICBpZiAocmVxdWlyZXNDaGFuZ2VQYXNzd29yZCkgcmV0dXJuO1xuICAgICAgICAgIGNvbnN0IGludmFsaWRQYXNzd29yZCA9IGF3YWl0IGhhc0ludmFsaWRQYXNzd29yZEVycm9yKHRoaXMucGFnZSkuY2F0Y2goKCkgPT4gZmFsc2UpO1xuICAgICAgICAgIGlmIChpbnZhbGlkUGFzc3dvcmQpIHJldHVybjtcbiAgICAgICAgICB0aHJvdyBlO1xuICAgICAgICB9XG4gICAgICB9LFxuICAgICAgdXNlckFnZW50OiBhcGlIZWFkZXJzWydVc2VyLUFnZW50J10sXG4gICAgfTtcbiAgfVxuXG4gIHByaXZhdGUgYXN5bmMgZmV0Y2hDYXJkRGF0YShcbiAgICBjYXJkOiB7IGNhcmRVbmlxdWVJZDogc3RyaW5nOyBsYXN0NERpZ2l0czogc3RyaW5nIH0sXG4gICAgc3RhcnRNb21lbnQ6IG1vbWVudC5Nb21lbnQsXG4gICAgc3RhcnREYXRlOiBEYXRlLFxuICAgIGZ1dHVyZU1vbnRoc1RvU2NyYXBlOiBudW1iZXIsXG4gICAgQXV0aG9yaXphdGlvbjogc3RyaW5nLFxuICAgIHhTaXRlSWQ6IHN0cmluZyxcbiAgKTogUHJvbWlzZTxUcmFuc2FjdGlvbnNBY2NvdW50PiB7XG4gICAgZGVidWcoJ2ZldGNoIGZyYW1lcyAobWlzZ2Fyb3QpIGZvciBjYXJkICVzJywgY2FyZC5jYXJkVW5pcXVlSWQpO1xuICAgIGNvbnN0IGZyYW1lcyA9IGF3YWl0IGZldGNoUG9zdDxGcmFtZXNSZXNwb25zZT4oXG4gICAgICBGUkFNRVNfUkVRVUVTVF9FTkRQT0lOVCxcbiAgICAgIHsgY2FyZHNGb3JGcmFtZURhdGE6IFt7IGNhcmRVbmlxdWVJZDogY2FyZC5jYXJkVW5pcXVlSWQgfV0gfSxcbiAgICAgIHtcbiAgICAgICAgQXV0aG9yaXphdGlvbixcbiAgICAgICAgJ1gtU2l0ZS1JZCc6IHhTaXRlSWQsXG4gICAgICAgICdDb250ZW50LVR5cGUnOiAnYXBwbGljYXRpb24vanNvbicsXG4gICAgICAgIC4uLmFwaUhlYWRlcnMsXG4gICAgICB9LFxuICAgICk7XG5cbiAgICBkZWJ1ZygnZnJhbWVzIHJlc3BvbnNlIGZvciBjYXJkICVzOiAlTycsIGNhcmQuY2FyZFVuaXF1ZUlkLCBmcmFtZXMpO1xuXG4gICAgLy8gTG9vayBmb3IgY2FyZC1sZXZlbCBmcmFtZSBpbiBib3RoIGNhbElzc3VlZENhcmRzIGFuZCBiYW5rSXNzdWVkQ2FyZHNcbiAgICBjb25zdCBiYW5rSXNzdWVkRnJhbWUgPSBmcmFtZXMucmVzdWx0Py5iYW5rSXNzdWVkQ2FyZHM/LmNhcmRMZXZlbEZyYW1lcz8uZmluZChcbiAgICAgIChmOiBDYXJkTGV2ZWxGcmFtZSkgPT4gZi5jYXJkVW5pcXVlSWQgPT09IGNhcmQuY2FyZFVuaXF1ZUlkLFxuICAgICk7XG5cbiAgICBjb25zdCBjYWxJc3N1ZWRGcmFtZSA9IGZyYW1lcy5yZXN1bHQ/LmNhbElzc3VlZENhcmRzPy5jYXJkTGV2ZWxGcmFtZXM/LmZpbmQoXG4gICAgICAoZjogQ2FyZExldmVsRnJhbWUpID0+IGYuY2FyZFVuaXF1ZUlkID09PSBjYXJkLmNhcmRVbmlxdWVJZCxcbiAgICApO1xuXG4gICAgbGV0IGZyYW1lOiBDYXJkTGV2ZWxGcmFtZSB8IHVuZGVmaW5lZDtcbiAgICBsZXQgY2FyZFR5cGU6IENhcmRUeXBlID0gQ2FyZFR5cGUuQ29tcGFueUlzc3VlZDtcbiAgICBsZXQgYWNjb3VudEdyb3VwOiBJc3N1ZWRDYXJkc0dyb3VwIHwgdW5kZWZpbmVkO1xuXG4gICAgaWYgKGJhbmtJc3N1ZWRGcmFtZSkge1xuICAgICAgZnJhbWUgPSBiYW5rSXNzdWVkRnJhbWU7XG4gICAgICBjYXJkVHlwZSA9IENhcmRUeXBlLkJhbmtJc3N1ZWQ7XG4gICAgICBhY2NvdW50R3JvdXAgPSBmcmFtZXMucmVzdWx0Py5iYW5rSXNzdWVkQ2FyZHM7XG4gICAgfSBlbHNlIGlmIChjYWxJc3N1ZWRGcmFtZSkge1xuICAgICAgZnJhbWUgPSBjYWxJc3N1ZWRGcmFtZTtcbiAgICAgIGNhcmRUeXBlID0gQ2FyZFR5cGUuQ29tcGFueUlzc3VlZDtcbiAgICAgIGFjY291bnRHcm91cCA9IGZyYW1lcy5yZXN1bHQ/LmNhbElzc3VlZENhcmRzO1xuICAgIH0gZWxzZSBpZiAoZnJhbWVzLnJlc3VsdD8uYmFua0lzc3VlZENhcmRzKSB7XG4gICAgICAvLyBObyBjYXJkLWxldmVsIGZyYW1lIGZvdW5kLCBidXQgYWNjb3VudCBoYXMgYmFua0lzc3VlZENhcmRzIGRhdGFcbiAgICAgIGNhcmRUeXBlID0gQ2FyZFR5cGUuQmFua0lzc3VlZDtcbiAgICAgIGFjY291bnRHcm91cCA9IGZyYW1lcy5yZXN1bHQuYmFua0lzc3VlZENhcmRzO1xuICAgIH0gZWxzZSBpZiAoZnJhbWVzLnJlc3VsdD8uY2FsSXNzdWVkQ2FyZHMpIHtcbiAgICAgIC8vIE5vIGNhcmQtbGV2ZWwgZnJhbWUgZm91bmQsIGJ1dCBhY2NvdW50IGhhcyBjYWxJc3N1ZWRDYXJkcyBkYXRhXG4gICAgICBjYXJkVHlwZSA9IENhcmRUeXBlLkNvbXBhbnlJc3N1ZWQ7XG4gICAgICBhY2NvdW50R3JvdXAgPSBmcmFtZXMucmVzdWx0LmNhbElzc3VlZENhcmRzO1xuICAgIH1cblxuICAgIGRlYnVnKCdzZWFyY2hpbmcgZm9yIGZyYW1lIGZvciBjYXJkICVzLCBmb3VuZDogJU8nLCBjYXJkLmNhcmRVbmlxdWVJZCwgZnJhbWUpO1xuICAgIGRlYnVnKCdjYXJkIHR5cGUgZm9yIGNhcmQgJXM6ICVzJywgY2FyZC5jYXJkVW5pcXVlSWQsIGNhcmRUeXBlKTtcblxuICAgIGNvbnN0IGJhbGFuY2VEYXRlOiBzdHJpbmcgfCBudWxsIHwgdW5kZWZpbmVkID0gZnJhbWU/Lm5leHREZWJpdERhdGUgPz8gYWNjb3VudEdyb3VwPy5uZXh0VG90YWxEZWJpdERhdGVGb3JBY2NvdW50O1xuXG4gICAgY29uc3QgZmluYWxNb250aFRvRmV0Y2hNb21lbnQgPSBtb21lbnQoKS5hZGQoZnV0dXJlTW9udGhzVG9TY3JhcGUsICdtb250aCcpO1xuICAgIGNvbnN0IG1vbnRocyA9IGZpbmFsTW9udGhUb0ZldGNoTW9tZW50LmRpZmYoc3RhcnRNb21lbnQsICdtb250aHMnKTtcbiAgICBjb25zdCBhbGxNb250aHNEYXRhOiBDYXJkVHJhbnNhY3Rpb25EZXRhaWxzW10gPSBbXTtcblxuICAgIGRlYnVnKGBmZXRjaCBwZW5kaW5nIHRyYW5zYWN0aW9ucyBmb3IgY2FyZCAke2NhcmQuY2FyZFVuaXF1ZUlkfWApO1xuICAgIGxldCBwZW5kaW5nRGF0YSA9IGF3YWl0IGZldGNoUG9zdChcbiAgICAgIFBFTkRJTkdfVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQsXG4gICAgICB7IGNhcmRVbmlxdWVJREFycmF5OiBbY2FyZC5jYXJkVW5pcXVlSWRdIH0sXG4gICAgICB7XG4gICAgICAgIEF1dGhvcml6YXRpb24sXG4gICAgICAgICdYLVNpdGUtSWQnOiB4U2l0ZUlkLFxuICAgICAgICAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nLFxuICAgICAgICAuLi5hcGlIZWFkZXJzLFxuICAgICAgfSxcbiAgICApO1xuXG4gICAgZGVidWcoYGZldGNoIGNvbXBsZXRlZCB0cmFuc2FjdGlvbnMgZm9yIGNhcmQgJHtjYXJkLmNhcmRVbmlxdWVJZH1gKTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8PSBtb250aHM7IGkrKykge1xuICAgICAgY29uc3QgbW9udGggPSBmaW5hbE1vbnRoVG9GZXRjaE1vbWVudC5jbG9uZSgpLnN1YnRyYWN0KGksICdtb250aHMnKTtcbiAgICAgIGNvbnN0IG1vbnRoRGF0YSA9IGF3YWl0IGZldGNoUG9zdChcbiAgICAgICAgVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQsXG4gICAgICAgIHsgY2FyZFVuaXF1ZUlkOiBjYXJkLmNhcmRVbmlxdWVJZCwgbW9udGg6IG1vbnRoLmZvcm1hdCgnTScpLCB5ZWFyOiBtb250aC5mb3JtYXQoJ1lZWVknKSB9LFxuICAgICAgICB7XG4gICAgICAgICAgQXV0aG9yaXphdGlvbixcbiAgICAgICAgICAnWC1TaXRlLUlkJzogeFNpdGVJZCxcbiAgICAgICAgICAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nLFxuICAgICAgICAgIC4uLmFwaUhlYWRlcnMsXG4gICAgICAgIH0sXG4gICAgICApO1xuXG4gICAgICBpZiAobW9udGhEYXRhPy5zdGF0dXNDb2RlICE9PSAxKVxuICAgICAgICB0aHJvdyBuZXcgRXJyb3IoXG4gICAgICAgICAgYGZhaWxlZCB0byBmZXRjaCB0cmFuc2FjdGlvbnMgZm9yIGNhcmQgJHtjYXJkLmxhc3Q0RGlnaXRzfS4gTWVzc2FnZTogJHttb250aERhdGE/LnRpdGxlIHx8ICcnfWAsXG4gICAgICAgICk7XG5cbiAgICAgIGlmICghaXNDYXJkVHJhbnNhY3Rpb25EZXRhaWxzKG1vbnRoRGF0YSkpIHtcbiAgICAgICAgdGhyb3cgbmV3IEVycm9yKCdtb250aERhdGEgaXMgbm90IG9mIHR5cGUgQ2FyZFRyYW5zYWN0aW9uRGV0YWlscycpO1xuICAgICAgfVxuXG4gICAgICBhbGxNb250aHNEYXRhLnB1c2gobW9udGhEYXRhKTtcbiAgICB9XG5cbiAgICBpZiAocGVuZGluZ0RhdGE/LnN0YXR1c0NvZGUgIT09IDEgJiYgcGVuZGluZ0RhdGE/LnN0YXR1c0NvZGUgIT09IDk2KSB7XG4gICAgICBkZWJ1ZyhgZmFpbGVkIHRvIGZldGNoIHBlbmRpbmcgdHJhbnNhY3Rpb25zIGZvciBjYXJkICR7Y2FyZC5sYXN0NERpZ2l0c30uIE1lc3NhZ2U6ICR7cGVuZGluZ0RhdGE/LnRpdGxlIHx8ICcnfWApO1xuICAgICAgcGVuZGluZ0RhdGEgPSBudWxsO1xuICAgIH0gZWxzZSBpZiAoIWlzQ2FyZFBlbmRpbmdUcmFuc2FjdGlvbkRldGFpbHMocGVuZGluZ0RhdGEpKSB7XG4gICAgICBkZWJ1ZygncGVuZGluZ0RhdGEgaXMgbm90IG9mIHR5cGUgQ2FyZFRyYW5zYWN0aW9uRGV0YWlscycpO1xuICAgICAgcGVuZGluZ0RhdGEgPSBudWxsO1xuICAgIH1cblxuICAgIGNvbnN0IHRyYW5zYWN0aW9ucyA9IGNvbnZlcnRQYXJzZWREYXRhVG9UcmFuc2FjdGlvbnMoYWxsTW9udGhzRGF0YSwgcGVuZGluZ0RhdGEsIHRoaXMub3B0aW9ucyk7XG5cbiAgICBkZWJ1ZygnZmlsdGVyIG91dCBvbGQgdHJhbnNhY3Rpb25zJyk7XG4gICAgY29uc3QgdHhucyA9XG4gICAgICAodGhpcy5vcHRpb25zLm91dHB1dERhdGE/LmVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZSA/PyB0cnVlKVxuICAgICAgICA/IGZpbHRlck9sZFRyYW5zYWN0aW9ucyh0cmFuc2FjdGlvbnMsIG1vbWVudChzdGFydERhdGUpLCB0aGlzLm9wdGlvbnMuY29tYmluZUluc3RhbGxtZW50cyB8fCBmYWxzZSlcbiAgICAgICAgOiB0cmFuc2FjdGlvbnM7XG5cbiAgICBjb25zdCBiYWxhbmNlQW1vdW50ID0gZ2V0QmFsYW5jZUFtb3VudChmcmFtZSwgYWNjb3VudEdyb3VwKTtcblxuICAgIGNvbnN0IHJlc3VsdDogVHJhbnNhY3Rpb25zQWNjb3VudCA9IHtcbiAgICAgIHR4bnMsXG4gICAgICBiYWxhbmNlOiBiYWxhbmNlQW1vdW50ICE9IG51bGwgPyAtYmFsYW5jZUFtb3VudCA6IHVuZGVmaW5lZCxcbiAgICAgIGJhbGFuY2VEYXRlOiBiYWxhbmNlRGF0ZSAhPSBudWxsID8gYmFsYW5jZURhdGUgOiB1bmRlZmluZWQsXG4gICAgICBhY2NvdW50TnVtYmVyOiBjYXJkLmxhc3Q0RGlnaXRzLFxuICAgICAgY2FyZFR5cGUsXG4gICAgICBjYXJkRnJhbWU6IGFjY291bnRHcm91cD8uZnJhbWVMaW1pdEZvckNhcmRBbW91bnQsXG4gICAgfTtcblxuICAgIHJldHVybiByZXN1bHQ7XG4gIH1cblxuICBhc3luYyBmZXRjaERhdGEoKTogUHJvbWlzZTxTY3JhcGVyU2NyYXBpbmdSZXN1bHQ+IHtcbiAgICBjb25zdCBkZWZhdWx0U3RhcnRNb21lbnQgPSBtb21lbnQoKS5zdWJ0cmFjdCgxLCAneWVhcnMnKS5zdWJ0cmFjdCg2LCAnbW9udGhzJykuYWRkKDEsICdkYXknKTtcbiAgICBjb25zdCBzdGFydERhdGUgPSB0aGlzLm9wdGlvbnMuc3RhcnREYXRlIHx8IGRlZmF1bHRTdGFydE1vbWVudC50b0RhdGUoKTtcbiAgICBjb25zdCBzdGFydE1vbWVudCA9IG1vbWVudC5tYXgoZGVmYXVsdFN0YXJ0TW9tZW50LCBtb21lbnQoc3RhcnREYXRlKSk7XG4gICAgZGVidWcoYGZldGNoIHRyYW5zYWN0aW9ucyBzdGFydGluZyAke3N0YXJ0TW9tZW50LmZvcm1hdCgpfWApO1xuXG4gICAgY29uc3QgW2NhcmRzLCB4U2l0ZUlkLCBBdXRob3JpemF0aW9uXSA9IGF3YWl0IFByb21pc2UuYWxsKFtcbiAgICAgIHRoaXMuZ2V0Q2FyZHMoKSxcbiAgICAgIHRoaXMuZ2V0WFNpdGVJZCgpLFxuICAgICAgdGhpcy5nZXRBdXRob3JpemF0aW9uSGVhZGVyKCksXG4gICAgXSk7XG5cbiAgICBjb25zdCBmdXR1cmVNb250aHNUb1NjcmFwZSA9IHRoaXMub3B0aW9ucy5mdXR1cmVNb250aHNUb1NjcmFwZSA/PyAxO1xuXG4gICAgY29uc3QgYWNjb3VudHMgPSBhd2FpdCBQcm9taXNlLmFsbChcbiAgICAgIGNhcmRzLm1hcChjYXJkID0+IHRoaXMuZmV0Y2hDYXJkRGF0YShjYXJkLCBzdGFydE1vbWVudCwgc3RhcnREYXRlLCBmdXR1cmVNb250aHNUb1NjcmFwZSwgQXV0aG9yaXphdGlvbiwgeFNpdGVJZCkpLFxuICAgICk7XG5cbiAgICBkZWJ1ZygncmV0dXJuIHRoZSBzY3JhcGVkIGFjY291bnRzJyk7XG5cbiAgICBkZWJ1ZyhKU09OLnN0cmluZ2lmeShhY2NvdW50cywgbnVsbCwgMikpO1xuICAgIHJldHVybiB7XG4gICAgICBzdWNjZXNzOiB0cnVlLFxuICAgICAgYWNjb3VudHMsXG4gICAgfTtcbiAgfVxufVxuXG5leHBvcnQgZGVmYXVsdCBWaXNhQ2FsU2NyYXBlcjtcbiJdLCJtYXBwaW5ncyI6Ijs7Ozs7OztBQUFBLElBQUFBLE9BQUEsR0FBQUMsc0JBQUEsQ0FBQUMsT0FBQTtBQUVBLElBQUFDLE1BQUEsR0FBQUQsT0FBQTtBQUNBLElBQUFFLHFCQUFBLEdBQUFGLE9BQUE7QUFDQSxJQUFBRyxNQUFBLEdBQUFILE9BQUE7QUFDQSxJQUFBSSxXQUFBLEdBQUFKLE9BQUE7QUFDQSxJQUFBSyxRQUFBLEdBQUFMLE9BQUE7QUFDQSxJQUFBTSxhQUFBLEdBQUFOLE9BQUE7QUFDQSxJQUFBTyxRQUFBLEdBQUFQLE9BQUE7QUFDQSxJQUFBUSxjQUFBLEdBQUFSLE9BQUE7QUFPQSxJQUFBUyx1QkFBQSxHQUFBVCxPQUFBO0FBQXNHLFNBQUFELHVCQUFBVyxDQUFBLFdBQUFBLENBQUEsSUFBQUEsQ0FBQSxDQUFBQyxVQUFBLEdBQUFELENBQUEsS0FBQUUsT0FBQSxFQUFBRixDQUFBO0FBR3RHLE1BQU1HLFVBQVUsR0FBRztFQUNqQixZQUFZLEVBQ1YsdUhBQXVIO0VBQ3pIQyxNQUFNLEVBQUUsc0NBQXNDO0VBQzlDQyxPQUFPLEVBQUUsc0NBQXNDO0VBQy9DLGlCQUFpQixFQUFFLHFDQUFxQztFQUN4RCxnQkFBZ0IsRUFBRSxXQUFXO0VBQzdCLGdCQUFnQixFQUFFLE1BQU07RUFDeEIsZ0JBQWdCLEVBQUU7QUFDcEIsQ0FBQztBQUNELE1BQU1DLFNBQVMsR0FBRywrQkFBK0I7QUFDakQsTUFBTUMsNkJBQTZCLEdBQ2pDLDhGQUE4RjtBQUNoRyxNQUFNQyx1QkFBdUIsR0FBRywrREFBK0Q7QUFDL0YsTUFBTUMscUNBQXFDLEdBQ3pDLDhFQUE4RTtBQUNoRixNQUFNQyxrQ0FBa0MsR0FBRyx5RUFBeUU7QUFFcEgsTUFBTUMsc0JBQXNCLEdBQUcsbUNBQW1DO0FBQ2xFLE1BQU1DLHFCQUFxQixHQUFHLGNBQWM7QUFDNUMsTUFBTUMsc0JBQXNCLEdBQUcsdUJBQXVCO0FBQ3RELE1BQU1DLGlCQUFpQixHQUFHLGtCQUFrQjtBQUU1QyxNQUFNQyxLQUFLLEdBQUcsSUFBQUMsZUFBUSxFQUFDLFVBQVUsQ0FBQzs7QUFFbEM7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBLE1BQU1DLHVCQUF1QixHQUFHLE1BQU07QUFBQyxJQUVsQ0MsV0FBVywwQkFBWEEsV0FBVztFQUFYQSxXQUFXO0VBQVhBLFdBQVc7RUFBWEEsV0FBVztFQUFYQSxXQUFXO0VBQUEsT0FBWEEsV0FBVztBQUFBLEVBQVhBLFdBQVc7QUF5SmhCLFNBQVNDLFlBQVlBLENBQUNDLE1BQVcsRUFBd0I7RUFDdkQsT0FBT0MsT0FBTyxDQUFDRCxNQUFNLEVBQUVFLElBQUksRUFBRUMsZUFBZSxJQUFJQyxNQUFNLENBQUNKLE1BQU0sQ0FBQ0UsSUFBSSxDQUFDQyxlQUFlLENBQUMsQ0FBQ0UsSUFBSSxDQUFDLENBQUMsQ0FBQztBQUM3RjtBQUVBLFNBQVNDLHFCQUFxQkEsQ0FBQ04sTUFBVyxFQUEwQjtFQUNsRSxPQUFPRCxZQUFZLENBQUNDLE1BQU0sQ0FBQyxHQUFHQSxNQUFNLEdBQUdPLFNBQVM7QUFDbEQ7QUFFQSxTQUFTQyxTQUFTQSxDQUNoQkMsV0FBMkQsRUFDakI7RUFDMUMsT0FBUUEsV0FBVyxDQUF3QkMsVUFBVSxLQUFLSCxTQUFTLENBQUMsQ0FBQztBQUN2RTtBQUVBLFNBQVNJLHdCQUF3QkEsQ0FDL0JYLE1BQTRELEVBQzFCO0VBQ2xDLE9BQVFBLE1BQU0sQ0FBNEJBLE1BQU0sS0FBS08sU0FBUztBQUNoRTtBQUVBLFNBQVNLLCtCQUErQkEsQ0FDdENaLE1BQW1FLEVBQzFCO0VBQ3pDLE9BQVFBLE1BQU0sQ0FBbUNBLE1BQU0sS0FBS08sU0FBUztBQUN2RTtBQUVBLFNBQVNNLGdCQUFnQkEsQ0FBQ0MsS0FBaUMsRUFBRUMsWUFBMEMsRUFBRTtFQUN2RyxJQUFJRCxLQUFLLEVBQUVFLGNBQWMsSUFBSSxJQUFJLEVBQUU7SUFDakMsT0FBT0YsS0FBSyxDQUFDRSxjQUFjO0VBQzdCO0VBRUEsSUFBSUQsWUFBWSxFQUFFRSx3QkFBd0IsSUFBSSxJQUFJLEVBQUU7SUFDbEQsT0FBT0YsWUFBWSxDQUFDRSx3QkFBd0I7RUFDOUM7RUFFQSxJQUFJRixZQUFZLEVBQUVHLHVCQUF1QixJQUFJLElBQUksSUFBSUgsWUFBWSxDQUFDSSxnQkFBZ0IsSUFBSSxJQUFJLEVBQUU7SUFDMUYsT0FBT1osU0FBUztFQUNsQjtFQUVBLE9BQU9RLFlBQVksQ0FBQ0csdUJBQXVCLEdBQUdILFlBQVksQ0FBQ0ksZ0JBQWdCO0FBQzdFO0FBRUEsZUFBZUMsYUFBYUEsQ0FBQ0MsSUFBVSxFQUFFO0VBQ3ZDLElBQUlQLEtBQW1CLEdBQUcsSUFBSTtFQUM5Qm5CLEtBQUssQ0FBQyw4QkFBOEIsQ0FBQztFQUNyQyxNQUFNLElBQUEyQixrQkFBUyxFQUNiLE1BQU07SUFDSlIsS0FBSyxHQUFHTyxJQUFJLENBQUNFLE1BQU0sQ0FBQyxDQUFDLENBQUNDLElBQUksQ0FBQ0MsQ0FBQyxJQUFJQSxDQUFDLENBQUNDLEdBQUcsQ0FBQyxDQUFDLENBQUNDLFFBQVEsQ0FBQyxTQUFTLENBQUMsQ0FBQyxJQUFJLElBQUk7SUFDcEUsT0FBT0MsT0FBTyxDQUFDQyxPQUFPLENBQUMsQ0FBQyxDQUFDZixLQUFLLENBQUM7RUFDakMsQ0FBQyxFQUNELGlDQUFpQyxFQUNqQyxLQUFLLEVBQ0wsSUFDRixDQUFDO0VBRUQsSUFBSSxDQUFDQSxLQUFLLEVBQUU7SUFDVm5CLEtBQUssQ0FBQywyQ0FBMkMsQ0FBQztJQUNsRCxNQUFNLElBQUltQyxLQUFLLENBQUMsZ0NBQWdDLENBQUM7RUFDbkQ7RUFFQSxPQUFPaEIsS0FBSztBQUNkO0FBRUEsZUFBZWlCLHVCQUF1QkEsQ0FBQ1YsSUFBVSxFQUFFO0VBQ2pELE1BQU1QLEtBQUssR0FBRyxNQUFNTSxhQUFhLENBQUNDLElBQUksQ0FBQztFQUN2QyxNQUFNVyxVQUFVLEdBQUcsTUFBTSxJQUFBQywwQ0FBb0IsRUFBQ25CLEtBQUssRUFBRSx5QkFBeUIsQ0FBQztFQUMvRSxNQUFNb0IsWUFBWSxHQUFHRixVQUFVLEdBQzNCLE1BQU0sSUFBQUcsOEJBQVEsRUFBQ3JCLEtBQUssRUFBRSx5QkFBeUIsRUFBRSxFQUFFLEVBQUVzQixJQUFJLElBQUk7SUFDM0QsT0FBUUEsSUFBSSxDQUFvQkMsU0FBUztFQUMzQyxDQUFDLENBQUMsR0FDRixFQUFFO0VBQ04sT0FBT0gsWUFBWSxLQUFLM0Msc0JBQXNCO0FBQ2hEO0FBSUE7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ08sZUFBZStDLGlDQUFpQ0EsQ0FDckRDLFVBQTRCLEVBQzVCQyxpQkFBeUMsRUFDekNDLGNBQWMsR0FBRyxJQUFJLEVBQ1U7RUFDL0IsSUFBSUMsT0FBTyxHQUFHLEtBQUs7RUFDbkIsSUFBSUMsS0FBZ0Q7RUFDcEQsTUFBTUMsbUJBQW1CLEdBQUcsSUFBSWhCLE9BQU8sQ0FBdUJDLE9BQU8sSUFBSTtJQUN2RSxNQUFNZ0IsSUFBSSxHQUFHLE1BQUFBLENBQUEsS0FBWTtNQUN2QixJQUFJSCxPQUFPLEVBQUU7TUFDYixJQUFJSSxPQUFPLEdBQUcsS0FBSztNQUNuQixJQUFJO1FBQ0ZBLE9BQU8sR0FBRyxNQUFNTixpQkFBaUIsQ0FBQyxDQUFDO01BQ3JDLENBQUMsQ0FBQyxPQUFPNUQsQ0FBQyxFQUFFO1FBQ1ZlLEtBQUssQ0FBQyx1REFBdUQsRUFBRWYsQ0FBQyxDQUFDO01BQ25FO01BQ0EsSUFBSThELE9BQU8sRUFBRTtNQUNiLElBQUlJLE9BQU8sRUFBRTtRQUNYakIsT0FBTyxDQUFDLGtCQUFrQixDQUFDO1FBQzNCO01BQ0Y7TUFDQWMsS0FBSyxHQUFHSSxVQUFVLENBQUMsTUFBTSxLQUFLRixJQUFJLENBQUMsQ0FBQyxFQUFFSixjQUFjLENBQUM7SUFDdkQsQ0FBQztJQUNERSxLQUFLLEdBQUdJLFVBQVUsQ0FBQyxNQUFNLEtBQUtGLElBQUksQ0FBQyxDQUFDLEVBQUVKLGNBQWMsQ0FBQztFQUN2RCxDQUFDLENBQUM7RUFDRixJQUFJO0lBQ0YsT0FBTyxNQUFNYixPQUFPLENBQUNvQixJQUFJLENBQUMsQ0FBQ1QsVUFBVSxDQUFDVSxJQUFJLENBQUMsTUFBNEIsV0FBVyxDQUFDLEVBQUVMLG1CQUFtQixDQUFDLENBQUM7RUFDNUcsQ0FBQyxTQUFTO0lBQ1JGLE9BQU8sR0FBRyxJQUFJO0lBQ2QsSUFBSUMsS0FBSyxFQUFFTyxZQUFZLENBQUNQLEtBQUssQ0FBQztFQUNoQztBQUNGO0FBRUEsZUFBZVEscUJBQXFCQSxDQUFDOUIsSUFBVSxFQUFFO0VBQy9DO0VBQ0EsTUFBTStCLG1CQUFtQixHQUFHL0IsSUFBSSxDQUFDRSxNQUFNLENBQUMsQ0FBQyxDQUFDQyxJQUFJLENBQUNDLENBQUMsSUFBSTtJQUNsRCxNQUFNQyxHQUFHLEdBQUdELENBQUMsQ0FBQ0MsR0FBRyxDQUFDLENBQUM7SUFDbkIsT0FBT0EsR0FBRyxDQUFDQyxRQUFRLENBQUMsMEJBQTBCLENBQUMsSUFBSUQsR0FBRyxDQUFDQyxRQUFRLENBQUNqQyxpQkFBaUIsQ0FBQztFQUNwRixDQUFDLENBQUM7RUFDRixJQUFJMEQsbUJBQW1CLEVBQUU7SUFDdkIsT0FBTyxJQUFJO0VBQ2I7RUFFQSxJQUFJO0lBQ0YsTUFBTXRDLEtBQUssR0FBRyxNQUFNTSxhQUFhLENBQUNDLElBQUksQ0FBQzs7SUFFdkM7SUFDQSxJQUFJLE1BQU0sSUFBQVksMENBQW9CLEVBQUNuQixLQUFLLEVBQUUsaUJBQWlCLENBQUMsRUFBRTtNQUN4RCxPQUFPLElBQUk7SUFDYjs7SUFFQTtJQUNBLElBQUksTUFBTSxJQUFBbUIsMENBQW9CLEVBQUNuQixLQUFLLEVBQUUsd0JBQXdCLENBQUMsRUFBRTtNQUMvRCxPQUFPLElBQUk7SUFDYjs7SUFFQTtJQUNBLElBQUksTUFBTSxJQUFBbUIsMENBQW9CLEVBQUNuQixLQUFLLEVBQUUsMkJBQTJCLENBQUMsRUFBRTtNQUNsRSxNQUFNdUMsWUFBWSxHQUFHLE1BQU0sSUFBQWxCLDhCQUFRLEVBQUNyQixLQUFLLEVBQUUsMkJBQTJCLEVBQUUsRUFBRSxFQUFFc0IsSUFBSSxJQUFJO1FBQ2xGLE9BQVFBLElBQUksQ0FBaUJDLFNBQVMsQ0FBQ2hDLElBQUksQ0FBQyxDQUFDO01BQy9DLENBQUMsQ0FBQztNQUNGLElBQUlnRCxZQUFZLENBQUMxQixRQUFRLENBQUNsQyxzQkFBc0IsQ0FBQyxFQUFFO1FBQ2pELE9BQU8sSUFBSTtNQUNiO0lBQ0Y7O0lBRUE7SUFDQSxNQUFNdUMsVUFBVSxHQUFHLE1BQU0sSUFBQUMsMENBQW9CLEVBQUNuQixLQUFLLEVBQUUsV0FBVyxDQUFDO0lBQ2pFLElBQUlrQixVQUFVLEVBQUU7TUFDZCxNQUFNc0IsT0FBTyxHQUFHLE1BQU0sSUFBQW5CLDhCQUFRLEVBQUNyQixLQUFLLEVBQUUsV0FBVyxFQUFFLEVBQUUsRUFBRXNCLElBQUksSUFBSTtRQUM3RCxPQUFRQSxJQUFJLENBQWlCQyxTQUFTLENBQUNoQyxJQUFJLENBQUMsQ0FBQztNQUMvQyxDQUFDLENBQUM7TUFDRixPQUFPaUQsT0FBTyxDQUFDM0IsUUFBUSxDQUFDbkMscUJBQXFCLENBQUM7SUFDaEQ7RUFDRixDQUFDLENBQUMsT0FBT1osQ0FBQyxFQUFFO0lBQ1ZlLEtBQUssQ0FBQyx5REFBeUQsRUFBR2YsQ0FBQyxDQUFXMkUsT0FBTyxDQUFDO0VBQ3hGO0VBQ0EsT0FBTyxLQUFLO0FBQ2Q7QUFFQSxTQUFTQyx1QkFBdUJBLENBQUEsRUFBRztFQUNqQzdELEtBQUssQ0FBQywrQkFBK0IsQ0FBQztFQUN0QyxNQUFNOEQsSUFBcUMsR0FBRztJQUM1QyxDQUFDQyxvQ0FBWSxDQUFDQyxPQUFPLEdBQUcsQ0FBQyxZQUFZLENBQUM7SUFDdEMsQ0FBQ0Qsb0NBQVksQ0FBQ0UsZUFBZSxHQUFHLENBQzlCLE1BQU9DLE9BQXlCLElBQUs7TUFDbkMsTUFBTXhDLElBQUksR0FBR3dDLE9BQU8sRUFBRXhDLElBQUk7TUFDMUIsSUFBSSxDQUFDQSxJQUFJLEVBQUU7UUFDVCxPQUFPLEtBQUs7TUFDZDtNQUNBLE9BQU9VLHVCQUF1QixDQUFDVixJQUFJLENBQUM7SUFDdEMsQ0FBQyxDQUNGO0lBQ0Q7SUFDQSxDQUFDcUMsb0NBQVksQ0FBQ0ksY0FBYyxHQUFHLENBQzdCLE1BQU9ELE9BQXlCLElBQUs7TUFDbkMsTUFBTXhDLElBQUksR0FBR3dDLE9BQU8sRUFBRXhDLElBQUk7TUFDMUIsSUFBSSxDQUFDQSxJQUFJLEVBQUU7UUFDVCxPQUFPLEtBQUs7TUFDZDtNQUNBLE9BQU84QixxQkFBcUIsQ0FBQzlCLElBQUksQ0FBQztJQUNwQyxDQUFDO0VBRUwsQ0FBQztFQUNELE9BQU9vQyxJQUFJO0FBQ2I7QUFFQSxTQUFTTSxpQkFBaUJBLENBQUNDLFdBQXVDLEVBQUU7RUFDbEVyRSxLQUFLLENBQUMsK0NBQStDLENBQUM7RUFDdEQsT0FBTyxDQUNMO0lBQUVzRSxRQUFRLEVBQUUsOEJBQThCO0lBQUVDLEtBQUssRUFBRUYsV0FBVyxDQUFDRztFQUFTLENBQUMsRUFDekU7SUFBRUYsUUFBUSxFQUFFLDhCQUE4QjtJQUFFQyxLQUFLLEVBQUVGLFdBQVcsQ0FBQ0k7RUFBUyxDQUFDLENBQzFFO0FBQ0g7QUFFQSxTQUFTQywrQkFBK0JBLENBQ3RDQyxJQUE4QixFQUM5QkMsV0FBa0QsRUFDbERWLE9BQXdCLEVBQ1Q7RUFDZixNQUFNVyxtQkFBbUIsR0FBR0QsV0FBVyxFQUFFdkUsTUFBTSxHQUMzQ3VFLFdBQVcsQ0FBQ3ZFLE1BQU0sQ0FBQ3lFLFNBQVMsQ0FBQ0MsT0FBTyxDQUFDQyxJQUFJLElBQUlBLElBQUksQ0FBQ0MsZUFBZSxDQUFDLEdBQ2xFLEVBQUU7RUFFTixNQUFNQyxZQUFZLEdBQUdQLElBQUksQ0FBQ0ksT0FBTyxDQUFDSSxTQUFTLElBQUlBLFNBQVMsQ0FBQzlFLE1BQU0sQ0FBQzZFLFlBQVksQ0FBQztFQUM3RSxNQUFNRSxnQkFBZ0IsR0FBR0YsWUFBWSxDQUFDSCxPQUFPLENBQUNNLFFBQVEsSUFBSUEsUUFBUSxDQUFDQyxVQUFVLENBQUM7RUFDOUUsTUFBTUMsa0JBQWtCLEdBQUdMLFlBQVksQ0FBQ0gsT0FBTyxDQUFDTSxRQUFRLElBQUlBLFFBQVEsQ0FBQ0csZUFBZSxDQUFDQyxTQUFTLENBQUM7RUFDL0YsTUFBTUMscUJBQXFCLEdBQUcsQ0FBQyxHQUFHTixnQkFBZ0IsRUFBRSxHQUFHRyxrQkFBa0IsQ0FBQyxDQUFDUixPQUFPLENBQ2hGWSxTQUFTLElBQUlBLFNBQVMsQ0FBQ0MsWUFDekIsQ0FBQztFQUVELE1BQU1DLEdBQXVELEdBQUcsQ0FBQyxHQUFHaEIsbUJBQW1CLEVBQUUsR0FBR2EscUJBQXFCLENBQUM7RUFFbEgsT0FBT0csR0FBRyxDQUFDQyxHQUFHLENBQUNoRixXQUFXLElBQUk7SUFDNUIsTUFBTWlGLGFBQWEsR0FBR2xGLFNBQVMsQ0FBQ0MsV0FBVyxDQUFDLEdBQUdBLFdBQVcsQ0FBQ2tGLGdCQUFnQixHQUFHbEYsV0FBVyxDQUFDaUYsYUFBYTtJQUN2RyxNQUFNRSxZQUFZLEdBQUdGLGFBQWEsR0FDOUI7TUFDRUcsTUFBTSxFQUFFckYsU0FBUyxDQUFDQyxXQUFXLENBQUMsR0FBRyxDQUFDLEdBQUdBLFdBQVcsQ0FBQ3FGLGFBQWE7TUFDOURDLEtBQUssRUFBRUw7SUFDVCxDQUFDLEdBQ0RuRixTQUFTO0lBRWIsTUFBTXlGLElBQUksR0FBRyxJQUFBQyxlQUFNLEVBQUN4RixXQUFXLENBQUN5RixlQUFlLENBQUM7SUFFaEQsTUFBTUMsYUFBYSxHQUFHLENBQUMzRixTQUFTLENBQUNDLFdBQVcsQ0FBQyxHQUFHQSxXQUFXLENBQUMyRixNQUFNLEdBQUczRixXQUFXLENBQUM0RixxQkFBcUIsSUFBSSxDQUFDLENBQUM7SUFDNUcsTUFBTUMsY0FBYyxHQUFHN0YsV0FBVyxDQUFDMkYsTUFBTSxJQUFJM0YsV0FBVyxDQUFDOEYsV0FBVyxLQUFLekcsV0FBVyxDQUFDMEcsTUFBTSxHQUFHLENBQUMsR0FBRyxDQUFDLENBQUMsQ0FBQztJQUVyRyxNQUFNeEcsTUFBbUIsR0FBRztNQUMxQnlHLFVBQVUsRUFBRSxDQUFDakcsU0FBUyxDQUFDQyxXQUFXLENBQUMsR0FBR0EsV0FBVyxDQUFDaUcsUUFBUSxHQUFHbkcsU0FBUztNQUN0RW9HLElBQUksRUFBRSxDQUFDN0csV0FBVyxDQUFDOEcsT0FBTyxFQUFFOUcsV0FBVyxDQUFDK0csYUFBYSxDQUFDLENBQUNsRixRQUFRLENBQUNsQixXQUFXLENBQUM4RixXQUFXLENBQUMsR0FDcEZPLCtCQUFnQixDQUFDQyxNQUFNLEdBQ3ZCRCwrQkFBZ0IsQ0FBQ0UsWUFBWTtNQUNqQ0MsTUFBTSxFQUFFekcsU0FBUyxDQUFDQyxXQUFXLENBQUMsR0FBR3lHLGtDQUFtQixDQUFDQyxPQUFPLEdBQUdELGtDQUFtQixDQUFDRSxTQUFTO01BQzVGcEIsSUFBSSxFQUFFSixZQUFZLEdBQUdJLElBQUksQ0FBQ3FCLEdBQUcsQ0FBQ3pCLFlBQVksQ0FBQ0MsTUFBTSxHQUFHLENBQUMsRUFBRSxPQUFPLENBQUMsQ0FBQ3lCLFdBQVcsQ0FBQyxDQUFDLEdBQUd0QixJQUFJLENBQUNzQixXQUFXLENBQUMsQ0FBQztNQUNsR0MsYUFBYSxFQUFFL0csU0FBUyxDQUFDQyxXQUFXLENBQUMsR0FBR3VGLElBQUksQ0FBQ3NCLFdBQVcsQ0FBQyxDQUFDLEdBQUcsSUFBSUUsSUFBSSxDQUFDL0csV0FBVyxDQUFDQyxVQUFVLENBQUMsQ0FBQzRHLFdBQVcsQ0FBQyxDQUFDO01BQzNHaEIsY0FBYztNQUNkbUIsZ0JBQWdCLEVBQUVoSCxXQUFXLENBQUNpSCxpQkFBaUI7TUFDL0N2QixhQUFhO01BQ2J3QixlQUFlLEVBQUUsQ0FBQ25ILFNBQVMsQ0FBQ0MsV0FBVyxDQUFDLEdBQUdBLFdBQVcsQ0FBQ21ILG9CQUFvQixHQUFHckgsU0FBUztNQUN2RnNILFdBQVcsRUFBRXBILFdBQVcsQ0FBQ3FILFlBQVk7TUFDckNDLElBQUksRUFBRXRILFdBQVcsQ0FBQ3VILHVCQUF1QixDQUFDQyxRQUFRLENBQUMsQ0FBQztNQUNwREMsUUFBUSxFQUFFekgsV0FBVyxDQUFDMEg7SUFDeEIsQ0FBQztJQUVELElBQUl2QyxZQUFZLEVBQUU7TUFDaEI1RixNQUFNLENBQUM0RixZQUFZLEdBQUdBLFlBQVk7SUFDcEM7SUFFQSxJQUFJL0IsT0FBTyxFQUFFdUUscUJBQXFCLEVBQUU7TUFDbENwSSxNQUFNLENBQUNxSSxjQUFjLEdBQUcsSUFBQUMsK0JBQWlCLEVBQUM3SCxXQUFXLENBQUM7SUFDeEQ7SUFFQSxPQUFPVCxNQUFNO0VBQ2YsQ0FBQyxDQUFDO0FBQ0o7QUFJQSxNQUFNdUksY0FBYyxTQUFTQyw4Q0FBc0IsQ0FBNkI7RUFDdEVDLGFBQWEsR0FBdUJsSSxTQUFTO0VBSXJEbUksY0FBYyxHQUFHLE1BQUFBLENBQUEsS0FBWTtJQUMzQi9JLEtBQUssQ0FBQyxxREFBcUQsQ0FBQztJQUM1RCxNQUFNLElBQUFnSiwyQ0FBcUIsRUFBQyxJQUFJLENBQUN0SCxJQUFJLEVBQUUsb0JBQW9CLEVBQUUsSUFBSSxDQUFDO0lBQ2xFMUIsS0FBSyxDQUFDLDJCQUEyQixDQUFDO0lBQ2xDLE1BQU0sSUFBQWlKLGlDQUFXLEVBQUMsSUFBSSxDQUFDdkgsSUFBSSxFQUFFLG9CQUFvQixDQUFDO0lBQ2xEMUIsS0FBSyxDQUFDLG9DQUFvQyxDQUFDO0lBQzNDLE1BQU1tQixLQUFLLEdBQUcsTUFBTU0sYUFBYSxDQUFDLElBQUksQ0FBQ0MsSUFBSSxDQUFDO0lBQzVDMUIsS0FBSyxDQUFDLHVEQUF1RCxDQUFDO0lBQzlELE1BQU0sSUFBQWdKLDJDQUFxQixFQUFDN0gsS0FBSyxFQUFFLGdCQUFnQixDQUFDO0lBQ3BEbkIsS0FBSyxDQUFDLG9DQUFvQyxDQUFDO0lBQzNDLE1BQU0sSUFBQWlKLGlDQUFXLEVBQUM5SCxLQUFLLEVBQUUsZ0JBQWdCLENBQUM7SUFDMUNuQixLQUFLLENBQUMsNkNBQTZDLENBQUM7SUFDcEQsTUFBTSxJQUFBZ0osMkNBQXFCLEVBQUM3SCxLQUFLLEVBQUUsZUFBZSxDQUFDO0lBRW5ELE9BQU9BLEtBQUs7RUFDZCxDQUFDO0VBRUQsTUFBTStILFFBQVFBLENBQUEsRUFBRztJQUNmLE1BQU1DLFFBQVEsR0FBRyxNQUFNLElBQUF4SCxrQkFBUyxFQUM5QixNQUFNLElBQUF5SCw4QkFBcUIsRUFBZSxJQUFJLENBQUMxSCxJQUFJLEVBQUUsTUFBTSxDQUFDLEVBQzVELGtDQUFrQyxFQUNsQ3hCLHVCQUF1QixFQUN2QixHQUNGLENBQUM7SUFDRCxJQUFJLENBQUNpSixRQUFRLEVBQUU7TUFDYixNQUFNLElBQUloSCxLQUFLLENBQUMsK0NBQStDLENBQUM7SUFDbEU7SUFDQSxPQUFPZ0gsUUFBUSxFQUFFOUksTUFBTSxDQUFDZ0osS0FBSyxDQUFDdkQsR0FBRyxDQUFDLENBQUM7TUFBRXdELFlBQVk7TUFBRUM7SUFBWSxDQUFDLE1BQU07TUFBRUQsWUFBWTtNQUFFQztJQUFZLENBQUMsQ0FBQyxDQUFDO0VBQ3ZHO0VBRUEsTUFBTUMsc0JBQXNCQSxDQUFBLEVBQUc7SUFDN0IsSUFBSSxDQUFDLElBQUksQ0FBQ1YsYUFBYSxFQUFFO01BQ3ZCOUksS0FBSyxDQUFDLCtCQUErQixDQUFDO01BQ3RDLE1BQU15SixVQUFVLEdBQUcsTUFBTSxJQUFBOUgsa0JBQVMsRUFDaEMsWUFBWWhCLHFCQUFxQixDQUFDLE1BQU0sSUFBQXlJLDhCQUFxQixFQUFhLElBQUksQ0FBQzFILElBQUksRUFBRSxhQUFhLENBQUMsQ0FBQyxFQUNwRyw4REFBOEQsRUFDOUR4Qix1QkFBdUIsRUFDdkIsRUFDRixDQUFDO01BQ0QsT0FBTyxpQkFBaUJ1SixVQUFVLENBQUNsSixJQUFJLENBQUNDLGVBQWUsRUFBRTtJQUMzRDtJQUNBLE9BQU8sSUFBSSxDQUFDc0ksYUFBYTtFQUMzQjtFQUVBLE1BQU1ZLFVBQVVBLENBQUEsRUFBRztJQUNqQjtBQUNKO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7SUFHSSxPQUFPekgsT0FBTyxDQUFDQyxPQUFPLENBQUMsc0NBQXNDLENBQUM7RUFDaEU7RUFFQXlILGVBQWVBLENBQUN0RixXQUF1QyxFQUFnQjtJQUNyRSxJQUFJLENBQUN1RixrQkFBa0IsR0FBRyxJQUFJLENBQUNsSSxJQUFJLENBQ2hDbUksY0FBYyxDQUFDbEssa0NBQWtDLEVBQUU7TUFBRW1LLE9BQU8sRUFBRTtJQUFPLENBQUMsQ0FBQyxDQUN2RUMsS0FBSyxDQUFDOUssQ0FBQyxJQUFJO01BQ1ZlLEtBQUssQ0FBQywyQ0FBMkMsRUFBRWYsQ0FBQyxDQUFDO01BQ3JELE9BQU8yQixTQUFTO0lBQ2xCLENBQUMsQ0FBQztJQUNKLE9BQU87TUFDTG9KLFFBQVEsRUFBRSxHQUFHekssU0FBUyxFQUFFO01BQ3hCMEssTUFBTSxFQUFFN0YsaUJBQWlCLENBQUNDLFdBQVcsQ0FBQztNQUN0QzZGLG9CQUFvQixFQUFFLHVCQUF1QjtNQUM3Q0MsZUFBZSxFQUFFdEcsdUJBQXVCLENBQUMsQ0FBQztNQUMxQ3VHLGNBQWMsRUFBRSxNQUFBQSxDQUFBLEtBQVksSUFBQXBCLDJDQUFxQixFQUFDLElBQUksQ0FBQ3RILElBQUksRUFBRSxvQkFBb0IsQ0FBQztNQUNsRjJJLFNBQVMsRUFBRSxJQUFJLENBQUN0QixjQUFjO01BQzlCdUIsVUFBVSxFQUFFLE1BQUFBLENBQUEsS0FBWTtRQUN0QixJQUFJO1VBQ0YsTUFBTUMsVUFBVSxHQUFHLE1BQU01SCxpQ0FBaUMsQ0FBQyxJQUFBNkgsNkJBQWlCLEVBQUMsSUFBSSxDQUFDOUksSUFBSSxDQUFDLEVBQUUsTUFDdkZVLHVCQUF1QixDQUFDLElBQUksQ0FBQ1YsSUFBSSxDQUNuQyxDQUFDO1VBQ0QsSUFBSTZJLFVBQVUsS0FBSyxrQkFBa0IsRUFBRTtVQUN2QyxNQUFNRSxVQUFVLEdBQUcsTUFBTSxJQUFBQyx5QkFBYSxFQUFDLElBQUksQ0FBQ2hKLElBQUksQ0FBQztVQUNqRCxJQUFJK0ksVUFBVSxDQUFDRSxRQUFRLENBQUMsZUFBZSxDQUFDLEVBQUU7WUFDeEMsTUFBTSxJQUFBMUIsaUNBQVcsRUFBQyxJQUFJLENBQUN2SCxJQUFJLEVBQUUsa0JBQWtCLENBQUM7VUFDbEQ7VUFDQSxNQUFNa0osT0FBTyxHQUFHLE1BQU0sSUFBSSxDQUFDaEIsa0JBQWtCO1VBQzdDLElBQUksQ0FBQ2QsYUFBYSxHQUFHckksTUFBTSxDQUFDbUssT0FBTyxFQUFFQyxPQUFPLENBQUMsQ0FBQyxDQUFDL0IsYUFBYSxJQUFJLEVBQUUsQ0FBQyxDQUFDcEksSUFBSSxDQUFDLENBQUM7UUFDNUUsQ0FBQyxDQUFDLE9BQU96QixDQUFDLEVBQUU7VUFDVixNQUFNd0wsVUFBVSxHQUFHLE1BQU0sSUFBQUMseUJBQWEsRUFBQyxJQUFJLENBQUNoSixJQUFJLENBQUM7VUFDakQsSUFBSStJLFVBQVUsQ0FBQ0UsUUFBUSxDQUFDLFdBQVcsQ0FBQyxFQUFFO1VBQ3RDLE1BQU1HLHNCQUFzQixHQUFHLE1BQU10SCxxQkFBcUIsQ0FBQyxJQUFJLENBQUM5QixJQUFJLENBQUM7VUFDckUsSUFBSW9KLHNCQUFzQixFQUFFO1VBQzVCLE1BQU1DLGVBQWUsR0FBRyxNQUFNM0ksdUJBQXVCLENBQUMsSUFBSSxDQUFDVixJQUFJLENBQUMsQ0FBQ3FJLEtBQUssQ0FBQyxNQUFNLEtBQUssQ0FBQztVQUNuRixJQUFJZ0IsZUFBZSxFQUFFO1VBQ3JCLE1BQU05TCxDQUFDO1FBQ1Q7TUFDRixDQUFDO01BQ0QrTCxTQUFTLEVBQUU1TCxVQUFVLENBQUMsWUFBWTtJQUNwQyxDQUFDO0VBQ0g7RUFFQSxNQUFjNkwsYUFBYUEsQ0FDekJqRyxJQUFtRCxFQUNuRGtHLFdBQTBCLEVBQzFCQyxTQUFlLEVBQ2ZDLG9CQUE0QixFQUM1QkMsYUFBcUIsRUFDckJDLE9BQWUsRUFDZTtJQUM5QnRMLEtBQUssQ0FBQyxxQ0FBcUMsRUFBRWdGLElBQUksQ0FBQ3NFLFlBQVksQ0FBQztJQUMvRCxNQUFNMUgsTUFBTSxHQUFHLE1BQU0sSUFBQTJKLGdCQUFTLEVBQzVCOUwsdUJBQXVCLEVBQ3ZCO01BQUUrTCxpQkFBaUIsRUFBRSxDQUFDO1FBQUVsQyxZQUFZLEVBQUV0RSxJQUFJLENBQUNzRTtNQUFhLENBQUM7SUFBRSxDQUFDLEVBQzVEO01BQ0UrQixhQUFhO01BQ2IsV0FBVyxFQUFFQyxPQUFPO01BQ3BCLGNBQWMsRUFBRSxrQkFBa0I7TUFDbEMsR0FBR2xNO0lBQ0wsQ0FDRixDQUFDO0lBRURZLEtBQUssQ0FBQyxpQ0FBaUMsRUFBRWdGLElBQUksQ0FBQ3NFLFlBQVksRUFBRTFILE1BQU0sQ0FBQzs7SUFFbkU7SUFDQSxNQUFNNkosZUFBZSxHQUFHN0osTUFBTSxDQUFDdkIsTUFBTSxFQUFFcUwsZUFBZSxFQUFFQyxlQUFlLEVBQUU5SixJQUFJLENBQzFFQyxDQUFpQixJQUFLQSxDQUFDLENBQUN3SCxZQUFZLEtBQUt0RSxJQUFJLENBQUNzRSxZQUNqRCxDQUFDO0lBRUQsTUFBTXNDLGNBQWMsR0FBR2hLLE1BQU0sQ0FBQ3ZCLE1BQU0sRUFBRXdMLGNBQWMsRUFBRUYsZUFBZSxFQUFFOUosSUFBSSxDQUN4RUMsQ0FBaUIsSUFBS0EsQ0FBQyxDQUFDd0gsWUFBWSxLQUFLdEUsSUFBSSxDQUFDc0UsWUFDakQsQ0FBQztJQUVELElBQUluSSxLQUFpQztJQUNyQyxJQUFJMkssUUFBa0IsR0FBR0MsdUJBQVEsQ0FBQ0MsYUFBYTtJQUMvQyxJQUFJNUssWUFBMEM7SUFFOUMsSUFBSXFLLGVBQWUsRUFBRTtNQUNuQnRLLEtBQUssR0FBR3NLLGVBQWU7TUFDdkJLLFFBQVEsR0FBR0MsdUJBQVEsQ0FBQ0UsVUFBVTtNQUM5QjdLLFlBQVksR0FBR1EsTUFBTSxDQUFDdkIsTUFBTSxFQUFFcUwsZUFBZTtJQUMvQyxDQUFDLE1BQU0sSUFBSUUsY0FBYyxFQUFFO01BQ3pCekssS0FBSyxHQUFHeUssY0FBYztNQUN0QkUsUUFBUSxHQUFHQyx1QkFBUSxDQUFDQyxhQUFhO01BQ2pDNUssWUFBWSxHQUFHUSxNQUFNLENBQUN2QixNQUFNLEVBQUV3TCxjQUFjO0lBQzlDLENBQUMsTUFBTSxJQUFJakssTUFBTSxDQUFDdkIsTUFBTSxFQUFFcUwsZUFBZSxFQUFFO01BQ3pDO01BQ0FJLFFBQVEsR0FBR0MsdUJBQVEsQ0FBQ0UsVUFBVTtNQUM5QjdLLFlBQVksR0FBR1EsTUFBTSxDQUFDdkIsTUFBTSxDQUFDcUwsZUFBZTtJQUM5QyxDQUFDLE1BQU0sSUFBSTlKLE1BQU0sQ0FBQ3ZCLE1BQU0sRUFBRXdMLGNBQWMsRUFBRTtNQUN4QztNQUNBQyxRQUFRLEdBQUdDLHVCQUFRLENBQUNDLGFBQWE7TUFDakM1SyxZQUFZLEdBQUdRLE1BQU0sQ0FBQ3ZCLE1BQU0sQ0FBQ3dMLGNBQWM7SUFDN0M7SUFFQTdMLEtBQUssQ0FBQyw0Q0FBNEMsRUFBRWdGLElBQUksQ0FBQ3NFLFlBQVksRUFBRW5JLEtBQUssQ0FBQztJQUM3RW5CLEtBQUssQ0FBQywyQkFBMkIsRUFBRWdGLElBQUksQ0FBQ3NFLFlBQVksRUFBRXdDLFFBQVEsQ0FBQztJQUUvRCxNQUFNSSxXQUFzQyxHQUFHL0ssS0FBSyxFQUFFZ0wsYUFBYSxJQUFJL0ssWUFBWSxFQUFFZ0wsNEJBQTRCO0lBRWpILE1BQU1DLHVCQUF1QixHQUFHLElBQUEvRixlQUFNLEVBQUMsQ0FBQyxDQUFDb0IsR0FBRyxDQUFDMEQsb0JBQW9CLEVBQUUsT0FBTyxDQUFDO0lBQzNFLE1BQU1rQixNQUFNLEdBQUdELHVCQUF1QixDQUFDRSxJQUFJLENBQUNyQixXQUFXLEVBQUUsUUFBUSxDQUFDO0lBQ2xFLE1BQU1zQixhQUF1QyxHQUFHLEVBQUU7SUFFbER4TSxLQUFLLENBQUMsdUNBQXVDZ0YsSUFBSSxDQUFDc0UsWUFBWSxFQUFFLENBQUM7SUFDakUsSUFBSTFFLFdBQVcsR0FBRyxNQUFNLElBQUEyRyxnQkFBUyxFQUMvQjdMLHFDQUFxQyxFQUNyQztNQUFFK00saUJBQWlCLEVBQUUsQ0FBQ3pILElBQUksQ0FBQ3NFLFlBQVk7SUFBRSxDQUFDLEVBQzFDO01BQ0UrQixhQUFhO01BQ2IsV0FBVyxFQUFFQyxPQUFPO01BQ3BCLGNBQWMsRUFBRSxrQkFBa0I7TUFDbEMsR0FBR2xNO0lBQ0wsQ0FDRixDQUFDO0lBRURZLEtBQUssQ0FBQyx5Q0FBeUNnRixJQUFJLENBQUNzRSxZQUFZLEVBQUUsQ0FBQztJQUNuRSxLQUFLLElBQUlvRCxDQUFDLEdBQUcsQ0FBQyxFQUFFQSxDQUFDLElBQUlKLE1BQU0sRUFBRUksQ0FBQyxFQUFFLEVBQUU7TUFDaEMsTUFBTUMsS0FBSyxHQUFHTix1QkFBdUIsQ0FBQ08sS0FBSyxDQUFDLENBQUMsQ0FBQ0MsUUFBUSxDQUFDSCxDQUFDLEVBQUUsUUFBUSxDQUFDO01BQ25FLE1BQU12SCxTQUFTLEdBQUcsTUFBTSxJQUFBb0csZ0JBQVMsRUFDL0IvTCw2QkFBNkIsRUFDN0I7UUFBRThKLFlBQVksRUFBRXRFLElBQUksQ0FBQ3NFLFlBQVk7UUFBRXFELEtBQUssRUFBRUEsS0FBSyxDQUFDRyxNQUFNLENBQUMsR0FBRyxDQUFDO1FBQUVDLElBQUksRUFBRUosS0FBSyxDQUFDRyxNQUFNLENBQUMsTUFBTTtNQUFFLENBQUMsRUFDekY7UUFDRXpCLGFBQWE7UUFDYixXQUFXLEVBQUVDLE9BQU87UUFDcEIsY0FBYyxFQUFFLGtCQUFrQjtRQUNsQyxHQUFHbE07TUFDTCxDQUNGLENBQUM7TUFFRCxJQUFJK0YsU0FBUyxFQUFFNkgsVUFBVSxLQUFLLENBQUMsRUFDN0IsTUFBTSxJQUFJN0ssS0FBSyxDQUNiLHlDQUF5QzZDLElBQUksQ0FBQ3VFLFdBQVcsY0FBY3BFLFNBQVMsRUFBRThILEtBQUssSUFBSSxFQUFFLEVBQy9GLENBQUM7TUFFSCxJQUFJLENBQUNqTSx3QkFBd0IsQ0FBQ21FLFNBQVMsQ0FBQyxFQUFFO1FBQ3hDLE1BQU0sSUFBSWhELEtBQUssQ0FBQyxpREFBaUQsQ0FBQztNQUNwRTtNQUVBcUssYUFBYSxDQUFDVSxJQUFJLENBQUMvSCxTQUFTLENBQUM7SUFDL0I7SUFFQSxJQUFJUCxXQUFXLEVBQUVvSSxVQUFVLEtBQUssQ0FBQyxJQUFJcEksV0FBVyxFQUFFb0ksVUFBVSxLQUFLLEVBQUUsRUFBRTtNQUNuRWhOLEtBQUssQ0FBQyxpREFBaURnRixJQUFJLENBQUN1RSxXQUFXLGNBQWMzRSxXQUFXLEVBQUVxSSxLQUFLLElBQUksRUFBRSxFQUFFLENBQUM7TUFDaEhySSxXQUFXLEdBQUcsSUFBSTtJQUNwQixDQUFDLE1BQU0sSUFBSSxDQUFDM0QsK0JBQStCLENBQUMyRCxXQUFXLENBQUMsRUFBRTtNQUN4RDVFLEtBQUssQ0FBQyxtREFBbUQsQ0FBQztNQUMxRDRFLFdBQVcsR0FBRyxJQUFJO0lBQ3BCO0lBRUEsTUFBTWdCLFlBQVksR0FBR2xCLCtCQUErQixDQUFDOEgsYUFBYSxFQUFFNUgsV0FBVyxFQUFFLElBQUksQ0FBQ1YsT0FBTyxDQUFDO0lBRTlGbEUsS0FBSyxDQUFDLDZCQUE2QixDQUFDO0lBQ3BDLE1BQU1tTixJQUFJLEdBQ1AsSUFBSSxDQUFDakosT0FBTyxDQUFDa0osVUFBVSxFQUFFQyw4QkFBOEIsSUFBSSxJQUFJLEdBQzVELElBQUFDLG1DQUFxQixFQUFDMUgsWUFBWSxFQUFFLElBQUFVLGVBQU0sRUFBQzZFLFNBQVMsQ0FBQyxFQUFFLElBQUksQ0FBQ2pILE9BQU8sQ0FBQ3FKLG1CQUFtQixJQUFJLEtBQUssQ0FBQyxHQUNqRzNILFlBQVk7SUFFbEIsTUFBTTRILGFBQWEsR0FBR3RNLGdCQUFnQixDQUFDQyxLQUFLLEVBQUVDLFlBQVksQ0FBQztJQUUzRCxNQUFNZixNQUEyQixHQUFHO01BQ2xDOE0sSUFBSTtNQUNKTSxPQUFPLEVBQUVELGFBQWEsSUFBSSxJQUFJLEdBQUcsQ0FBQ0EsYUFBYSxHQUFHNU0sU0FBUztNQUMzRHNMLFdBQVcsRUFBRUEsV0FBVyxJQUFJLElBQUksR0FBR0EsV0FBVyxHQUFHdEwsU0FBUztNQUMxRDhNLGFBQWEsRUFBRTFJLElBQUksQ0FBQ3VFLFdBQVc7TUFDL0J1QyxRQUFRO01BQ1I2QixTQUFTLEVBQUV2TSxZQUFZLEVBQUVHO0lBQzNCLENBQUM7SUFFRCxPQUFPbEIsTUFBTTtFQUNmO0VBRUEsTUFBTXVOLFNBQVNBLENBQUEsRUFBbUM7SUFDaEQsTUFBTUMsa0JBQWtCLEdBQUcsSUFBQXZILGVBQU0sRUFBQyxDQUFDLENBQUN1RyxRQUFRLENBQUMsQ0FBQyxFQUFFLE9BQU8sQ0FBQyxDQUFDQSxRQUFRLENBQUMsQ0FBQyxFQUFFLFFBQVEsQ0FBQyxDQUFDbkYsR0FBRyxDQUFDLENBQUMsRUFBRSxLQUFLLENBQUM7SUFDNUYsTUFBTXlELFNBQVMsR0FBRyxJQUFJLENBQUNqSCxPQUFPLENBQUNpSCxTQUFTLElBQUkwQyxrQkFBa0IsQ0FBQ0MsTUFBTSxDQUFDLENBQUM7SUFDdkUsTUFBTTVDLFdBQVcsR0FBRzVFLGVBQU0sQ0FBQ3lILEdBQUcsQ0FBQ0Ysa0JBQWtCLEVBQUUsSUFBQXZILGVBQU0sRUFBQzZFLFNBQVMsQ0FBQyxDQUFDO0lBQ3JFbkwsS0FBSyxDQUFDLCtCQUErQmtMLFdBQVcsQ0FBQzRCLE1BQU0sQ0FBQyxDQUFDLEVBQUUsQ0FBQztJQUU1RCxNQUFNLENBQUN6RCxLQUFLLEVBQUVpQyxPQUFPLEVBQUVELGFBQWEsQ0FBQyxHQUFHLE1BQU1wSixPQUFPLENBQUM0RCxHQUFHLENBQUMsQ0FDeEQsSUFBSSxDQUFDcUQsUUFBUSxDQUFDLENBQUMsRUFDZixJQUFJLENBQUNRLFVBQVUsQ0FBQyxDQUFDLEVBQ2pCLElBQUksQ0FBQ0Ysc0JBQXNCLENBQUMsQ0FBQyxDQUM5QixDQUFDO0lBRUYsTUFBTTRCLG9CQUFvQixHQUFHLElBQUksQ0FBQ2xILE9BQU8sQ0FBQ2tILG9CQUFvQixJQUFJLENBQUM7SUFFbkUsTUFBTS9GLFFBQVEsR0FBRyxNQUFNcEQsT0FBTyxDQUFDNEQsR0FBRyxDQUNoQ3dELEtBQUssQ0FBQ3ZELEdBQUcsQ0FBQ2QsSUFBSSxJQUFJLElBQUksQ0FBQ2lHLGFBQWEsQ0FBQ2pHLElBQUksRUFBRWtHLFdBQVcsRUFBRUMsU0FBUyxFQUFFQyxvQkFBb0IsRUFBRUMsYUFBYSxFQUFFQyxPQUFPLENBQUMsQ0FDbEgsQ0FBQztJQUVEdEwsS0FBSyxDQUFDLDZCQUE2QixDQUFDO0lBRXBDQSxLQUFLLENBQUNnTyxJQUFJLENBQUNDLFNBQVMsQ0FBQzVJLFFBQVEsRUFBRSxJQUFJLEVBQUUsQ0FBQyxDQUFDLENBQUM7SUFDeEMsT0FBTztNQUNMNkksT0FBTyxFQUFFLElBQUk7TUFDYjdJO0lBQ0YsQ0FBQztFQUNIO0FBQ0Y7QUFBQyxJQUFBOEksUUFBQSxHQUFBQyxPQUFBLENBQUFqUCxPQUFBLEdBRWN5SixjQUFjIiwiaWdub3JlTGlzdCI6W119