"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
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
          await (0, _navigation.waitForNavigation)(this.page);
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
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfbW9tZW50IiwiX2ludGVyb3BSZXF1aXJlRGVmYXVsdCIsInJlcXVpcmUiLCJfZGVidWciLCJfZWxlbWVudHNJbnRlcmFjdGlvbnMiLCJfZmV0Y2giLCJfbmF2aWdhdGlvbiIsIl9zdG9yYWdlIiwiX3RyYW5zYWN0aW9ucyIsIl93YWl0aW5nIiwiX3RyYW5zYWN0aW9uczIiLCJfYmFzZVNjcmFwZXJXaXRoQnJvd3NlciIsImUiLCJfX2VzTW9kdWxlIiwiZGVmYXVsdCIsImFwaUhlYWRlcnMiLCJPcmlnaW4iLCJSZWZlcmVyIiwiTE9HSU5fVVJMIiwiVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQiLCJGUkFNRVNfUkVRVUVTVF9FTkRQT0lOVCIsIlBFTkRJTkdfVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQiLCJTU09fQVVUSE9SSVpBVElPTl9SRVFVRVNUX0VORFBPSU5UIiwiSW52YWxpZFBhc3N3b3JkTWVzc2FnZSIsIkNoYW5nZVBhc3N3b3JkTWVzc2FnZSIsIkNoYW5nZVBhc3N3b3JkU3VidGl0bGUiLCJDaGFuZ2VQYXNzd29yZFVybCIsImRlYnVnIiwiZ2V0RGVidWciLCJTRVNTSU9OX0RBVEFfVElNRU9VVF9NUyIsIlRyblR5cGVDb2RlIiwiaXNBdXRoTW9kdWxlIiwicmVzdWx0IiwiQm9vbGVhbiIsImF1dGgiLCJjYWxDb25uZWN0VG9rZW4iLCJTdHJpbmciLCJ0cmltIiwiYXV0aE1vZHVsZU9yVW5kZWZpbmVkIiwidW5kZWZpbmVkIiwiaXNQZW5kaW5nIiwidHJhbnNhY3Rpb24iLCJkZWJDcmREYXRlIiwiaXNDYXJkVHJhbnNhY3Rpb25EZXRhaWxzIiwiaXNDYXJkUGVuZGluZ1RyYW5zYWN0aW9uRGV0YWlscyIsImdldEJhbGFuY2VBbW91bnQiLCJmcmFtZSIsImFjY291bnRHcm91cCIsIm5leHRUb3RhbERlYml0IiwibmV4dFRvdGFsRGViaXRGb3JBY2NvdW50IiwiZnJhbWVMaW1pdEZvckNhcmRBbW91bnQiLCJmaWN0aXZlTWF4QWNjQW10IiwiZ2V0TG9naW5GcmFtZSIsInBhZ2UiLCJ3YWl0VW50aWwiLCJmcmFtZXMiLCJmaW5kIiwiZiIsInVybCIsImluY2x1ZGVzIiwiUHJvbWlzZSIsInJlc29sdmUiLCJFcnJvciIsImhhc0ludmFsaWRQYXNzd29yZEVycm9yIiwiZXJyb3JGb3VuZCIsImVsZW1lbnRQcmVzZW50T25QYWdlIiwiZXJyb3JNZXNzYWdlIiwicGFnZUV2YWwiLCJpdGVtIiwiaW5uZXJUZXh0IiwiaGFzQ2hhbmdlUGFzc3dvcmRGb3JtIiwiY2hhbmdlUGFzc3dvcmRGcmFtZSIsInN1YnRpdGxlVGV4dCIsImVyclRleHQiLCJtZXNzYWdlIiwiZ2V0UG9zc2libGVMb2dpblJlc3VsdHMiLCJ1cmxzIiwiTG9naW5SZXN1bHRzIiwiU3VjY2VzcyIsIkludmFsaWRQYXNzd29yZCIsIm9wdGlvbnMiLCJDaGFuZ2VQYXNzd29yZCIsImNyZWF0ZUxvZ2luRmllbGRzIiwiY3JlZGVudGlhbHMiLCJzZWxlY3RvciIsInZhbHVlIiwidXNlcm5hbWUiLCJwYXNzd29yZCIsImNvbnZlcnRQYXJzZWREYXRhVG9UcmFuc2FjdGlvbnMiLCJkYXRhIiwicGVuZGluZ0RhdGEiLCJwZW5kaW5nVHJhbnNhY3Rpb25zIiwiY2FyZHNMaXN0IiwiZmxhdE1hcCIsImNhcmQiLCJhdXRoRGV0YWxpc0xpc3QiLCJiYW5rQWNjb3VudHMiLCJtb250aERhdGEiLCJyZWd1bGFyRGViaXREYXlzIiwiYWNjb3VudHMiLCJkZWJpdERhdGVzIiwiaW1tZWRpYXRlRGViaXREYXlzIiwiaW1taWRpYXRlRGViaXRzIiwiZGViaXREYXlzIiwiY29tcGxldGVkVHJhbnNhY3Rpb25zIiwiZGViaXREYXRlIiwidHJhbnNhY3Rpb25zIiwiYWxsIiwibWFwIiwibnVtT2ZQYXltZW50cyIsIm51bWJlck9mUGF5bWVudHMiLCJpbnN0YWxsbWVudHMiLCJudW1iZXIiLCJjdXJQYXltZW50TnVtIiwidG90YWwiLCJkYXRlIiwibW9tZW50IiwidHJuUHVyY2hhc2VEYXRlIiwiY2hhcmdlZEFtb3VudCIsInRybkFtdCIsImFtdEJlZm9yZUNvbnZBbmRJbmRleCIsIm9yaWdpbmFsQW1vdW50IiwidHJuVHlwZUNvZGUiLCJjcmVkaXQiLCJpZGVudGlmaWVyIiwidHJuSW50SWQiLCJ0eXBlIiwicmVndWxhciIsInN0YW5kaW5nT3JkZXIiLCJUcmFuc2FjdGlvblR5cGVzIiwiTm9ybWFsIiwiSW5zdGFsbG1lbnRzIiwic3RhdHVzIiwiVHJhbnNhY3Rpb25TdGF0dXNlcyIsIlBlbmRpbmciLCJDb21wbGV0ZWQiLCJhZGQiLCJ0b0lTT1N0cmluZyIsInByb2Nlc3NlZERhdGUiLCJEYXRlIiwib3JpZ2luYWxDdXJyZW5jeSIsInRybkN1cnJlbmN5U3ltYm9sIiwiY2hhcmdlZEN1cnJlbmN5IiwiZGViQ3JkQ3VycmVuY3lTeW1ib2wiLCJkZXNjcmlwdGlvbiIsIm1lcmNoYW50TmFtZSIsIm1lbW8iLCJ0cmFuc1R5cGVDb21tZW50RGV0YWlscyIsInRvU3RyaW5nIiwiY2F0ZWdvcnkiLCJicmFuY2hDb2RlRGVzYyIsImluY2x1ZGVSYXdUcmFuc2FjdGlvbiIsInJhd1RyYW5zYWN0aW9uIiwiZ2V0UmF3VHJhbnNhY3Rpb24iLCJWaXNhQ2FsU2NyYXBlciIsIkJhc2VTY3JhcGVyV2l0aEJyb3dzZXIiLCJhdXRob3JpemF0aW9uIiwib3BlbkxvZ2luUG9wdXAiLCJ3YWl0VW50aWxFbGVtZW50Rm91bmQiLCJjbGlja0J1dHRvbiIsImdldENhcmRzIiwiaW5pdERhdGEiLCJnZXRGcm9tU2Vzc2lvblN0b3JhZ2UiLCJjYXJkcyIsImNhcmRVbmlxdWVJZCIsImxhc3Q0RGlnaXRzIiwiZ2V0QXV0aG9yaXphdGlvbkhlYWRlciIsImF1dGhNb2R1bGUiLCJnZXRYU2l0ZUlkIiwiZ2V0TG9naW5PcHRpb25zIiwiYXV0aFJlcXVlc3RQcm9taXNlIiwid2FpdEZvclJlcXVlc3QiLCJ0aW1lb3V0IiwiY2F0Y2giLCJsb2dpblVybCIsImZpZWxkcyIsInN1Ym1pdEJ1dHRvblNlbGVjdG9yIiwicG9zc2libGVSZXN1bHRzIiwiY2hlY2tSZWFkaW5lc3MiLCJwcmVBY3Rpb24iLCJwb3N0QWN0aW9uIiwid2FpdEZvck5hdmlnYXRpb24iLCJjdXJyZW50VXJsIiwiZ2V0Q3VycmVudFVybCIsImVuZHNXaXRoIiwicmVxdWVzdCIsImhlYWRlcnMiLCJyZXF1aXJlc0NoYW5nZVBhc3N3b3JkIiwidXNlckFnZW50IiwiZmV0Y2hDYXJkRGF0YSIsInN0YXJ0TW9tZW50Iiwic3RhcnREYXRlIiwiZnV0dXJlTW9udGhzVG9TY3JhcGUiLCJBdXRob3JpemF0aW9uIiwieFNpdGVJZCIsImZldGNoUG9zdCIsImNhcmRzRm9yRnJhbWVEYXRhIiwiYmFua0lzc3VlZEZyYW1lIiwiYmFua0lzc3VlZENhcmRzIiwiY2FyZExldmVsRnJhbWVzIiwiY2FsSXNzdWVkRnJhbWUiLCJjYWxJc3N1ZWRDYXJkcyIsImNhcmRUeXBlIiwiQ2FyZFR5cGUiLCJDb21wYW55SXNzdWVkIiwiQmFua0lzc3VlZCIsImJhbGFuY2VEYXRlIiwibmV4dERlYml0RGF0ZSIsIm5leHRUb3RhbERlYml0RGF0ZUZvckFjY291bnQiLCJmaW5hbE1vbnRoVG9GZXRjaE1vbWVudCIsIm1vbnRocyIsImRpZmYiLCJhbGxNb250aHNEYXRhIiwiY2FyZFVuaXF1ZUlEQXJyYXkiLCJpIiwibW9udGgiLCJjbG9uZSIsInN1YnRyYWN0IiwiZm9ybWF0IiwieWVhciIsInN0YXR1c0NvZGUiLCJ0aXRsZSIsInB1c2giLCJ0eG5zIiwib3V0cHV0RGF0YSIsImVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZSIsImZpbHRlck9sZFRyYW5zYWN0aW9ucyIsImNvbWJpbmVJbnN0YWxsbWVudHMiLCJiYWxhbmNlQW1vdW50IiwiYmFsYW5jZSIsImFjY291bnROdW1iZXIiLCJjYXJkRnJhbWUiLCJmZXRjaERhdGEiLCJkZWZhdWx0U3RhcnRNb21lbnQiLCJ0b0RhdGUiLCJtYXgiLCJKU09OIiwic3RyaW5naWZ5Iiwic3VjY2VzcyIsIl9kZWZhdWx0IiwiZXhwb3J0cyJdLCJzb3VyY2VzIjpbIi4uLy4uL3NyYy9zY3JhcGVycy92aXNhLWNhbC50cyJdLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgbW9tZW50IGZyb20gJ21vbWVudCc7XHJcbmltcG9ydCB7IHR5cGUgSFRUUFJlcXVlc3QsIHR5cGUgRnJhbWUsIHR5cGUgUGFnZSB9IGZyb20gJ3B1cHBldGVlcic7XHJcbmltcG9ydCB7IGdldERlYnVnIH0gZnJvbSAnLi4vaGVscGVycy9kZWJ1Zyc7XHJcbmltcG9ydCB7IGNsaWNrQnV0dG9uLCBlbGVtZW50UHJlc2VudE9uUGFnZSwgcGFnZUV2YWwsIHdhaXRVbnRpbEVsZW1lbnRGb3VuZCB9IGZyb20gJy4uL2hlbHBlcnMvZWxlbWVudHMtaW50ZXJhY3Rpb25zJztcclxuaW1wb3J0IHsgZmV0Y2hQb3N0IH0gZnJvbSAnLi4vaGVscGVycy9mZXRjaCc7XHJcbmltcG9ydCB7IGdldEN1cnJlbnRVcmwsIHdhaXRGb3JOYXZpZ2F0aW9uIH0gZnJvbSAnLi4vaGVscGVycy9uYXZpZ2F0aW9uJztcclxuaW1wb3J0IHsgZ2V0RnJvbVNlc3Npb25TdG9yYWdlIH0gZnJvbSAnLi4vaGVscGVycy9zdG9yYWdlJztcclxuaW1wb3J0IHsgZmlsdGVyT2xkVHJhbnNhY3Rpb25zLCBnZXRSYXdUcmFuc2FjdGlvbiB9IGZyb20gJy4uL2hlbHBlcnMvdHJhbnNhY3Rpb25zJztcclxuaW1wb3J0IHsgd2FpdFVudGlsIH0gZnJvbSAnLi4vaGVscGVycy93YWl0aW5nJztcclxuaW1wb3J0IHtcclxuICBDYXJkVHlwZSxcclxuICBUcmFuc2FjdGlvblN0YXR1c2VzLFxyXG4gIFRyYW5zYWN0aW9uVHlwZXMsXHJcbiAgdHlwZSBUcmFuc2FjdGlvbixcclxuICB0eXBlIFRyYW5zYWN0aW9uc0FjY291bnQsXHJcbn0gZnJvbSAnLi4vdHJhbnNhY3Rpb25zJztcclxuaW1wb3J0IHsgQmFzZVNjcmFwZXJXaXRoQnJvd3NlciwgTG9naW5SZXN1bHRzLCB0eXBlIExvZ2luT3B0aW9ucyB9IGZyb20gJy4vYmFzZS1zY3JhcGVyLXdpdGgtYnJvd3Nlcic7XHJcbmltcG9ydCB7IHR5cGUgU2NyYXBlclNjcmFwaW5nUmVzdWx0LCB0eXBlIFNjcmFwZXJPcHRpb25zIH0gZnJvbSAnLi9pbnRlcmZhY2UnO1xyXG5cclxuY29uc3QgYXBpSGVhZGVycyA9IHtcclxuICAnVXNlci1BZ2VudCc6XHJcbiAgICAnTW96aWxsYS81LjAgKE1hY2ludG9zaDsgSW50ZWwgTWFjIE9TIFggMTBfMTVfNykgQXBwbGVXZWJLaXQvNTM3LjM2IChLSFRNTCwgbGlrZSBHZWNrbykgQ2hyb21lLzE0Mi4wLjAuMCBTYWZhcmkvNTM3LjM2JyxcclxuICBPcmlnaW46ICdodHRwczovL2RpZ2l0YWwtd2ViLmNhbC1vbmxpbmUuY28uaWwnLFxyXG4gIFJlZmVyZXI6ICdodHRwczovL2RpZ2l0YWwtd2ViLmNhbC1vbmxpbmUuY28uaWwnLFxyXG4gICdBY2NlcHQtTGFuZ3VhZ2UnOiAnaGUtSUwsaGU7cT0wLjksZW4tVVM7cT0wLjgsZW47cT0wLjcnLFxyXG4gICdTZWMtRmV0Y2gtU2l0ZSc6ICdzYW1lLXNpdGUnLFxyXG4gICdTZWMtRmV0Y2gtTW9kZSc6ICdjb3JzJyxcclxuICAnU2VjLUZldGNoLURlc3QnOiAnZW1wdHknLFxyXG59O1xyXG5jb25zdCBMT0dJTl9VUkwgPSAnaHR0cHM6Ly93d3cuY2FsLW9ubGluZS5jby5pbC8nO1xyXG5jb25zdCBUUkFOU0FDVElPTlNfUkVRVUVTVF9FTkRQT0lOVCA9XHJcbiAgJ2h0dHBzOi8vYXBpLmNhbC1vbmxpbmUuY28uaWwvVHJhbnNhY3Rpb25zL2FwaS90cmFuc2FjdGlvbnNEZXRhaWxzL2dldENhcmRUcmFuc2FjdGlvbnNEZXRhaWxzJztcclxuY29uc3QgRlJBTUVTX1JFUVVFU1RfRU5EUE9JTlQgPSAnaHR0cHM6Ly9hcGkuY2FsLW9ubGluZS5jby5pbC9GcmFtZXMvYXBpL0ZyYW1lcy9HZXRGcmFtZVN0YXR1cyc7XHJcbmNvbnN0IFBFTkRJTkdfVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQgPVxyXG4gICdodHRwczovL2FwaS5jYWwtb25saW5lLmNvLmlsL1RyYW5zYWN0aW9ucy9hcGkvYXBwcm92YWxzL2dldENsZWFyYW5jZVJlcXVlc3RzJztcclxuY29uc3QgU1NPX0FVVEhPUklaQVRJT05fUkVRVUVTVF9FTkRQT0lOVCA9ICdodHRwczovL2Nvbm5lY3QuY2FsLW9ubGluZS5jby5pbC9jb2wtcmVzdC9jYWxjb25uZWN0L2F1dGhlbnRpY2F0aW9uL1NTTyc7XHJcblxyXG5jb25zdCBJbnZhbGlkUGFzc3dvcmRNZXNzYWdlID0gJ9ep150g15TXntep16rXntepINeQ15Ug15TXodeZ16HXnteUINep15TXldeW16DXlSDXqdeS15XXmdeZ150nO1xyXG5jb25zdCBDaGFuZ2VQYXNzd29yZE1lc3NhZ2UgPSAn15zXlNeX15zXmdejINeh15nXodee15QnO1xyXG5jb25zdCBDaGFuZ2VQYXNzd29yZFN1YnRpdGxlID0gJ9eU15LXmdeiINeU15bXntefINec16HXmdeh157XlCDXl9eT16nXlCc7XHJcbmNvbnN0IENoYW5nZVBhc3N3b3JkVXJsID0gJy9jaGFuZ2UtcGFzc3dvcmQnO1xyXG5cclxuY29uc3QgZGVidWcgPSBnZXREZWJ1ZygndmlzYS1jYWwnKTtcclxuXHJcbi8qKlxyXG4gKiBCdWRnZXQgZm9yIHdhaXRpbmcgb24gZGF0YSB0aGUgQ2FsIFNQQSB3cml0ZXMgdG8gc2Vzc2lvblN0b3JhZ2UgYWZ0ZXIgbG9naW5cclxuICogKFwiaW5pdFwiLCBcImF1dGgtbW9kdWxlXCIpLiBCb3RoIHdhaXRzIGRlcGVuZCBvbiB0aGUgc2FtZSBwYWdlIGh5ZHJhdGlvbiwgc28gdGhleVxyXG4gKiBzaGFyZSBhIHNpbmdsZSBidWRnZXQuIE5vdGUgdGhpcyBtdXN0IHN0YXkgd2VsbCBiZWxvdyBhbnkgb3V0ZXIvaGFyZCB0aW1lb3V0IG9mXHJcbiAqIHRoZSBjYWxsZXIsIHNvIGEgc2xvdyBDYWwgc3VyZmFjZXMgYXMgYSB0eXBlZCBUSU1FT1VUIGVycm9yIHJhdGhlciB0aGFuIGFuXHJcbiAqIG9wYXF1ZSBhYm9ydC4gRG8gbm90IHNldCB0aGlzIHRvIDAgZXhwZWN0aW5nIFwibm8gdGltZW91dFwiIC0gd2FpdFVudGlsIHJlamVjdHNcclxuICogaW1tZWRpYXRlbHkgaW4gdGhhdCBjYXNlLlxyXG4gKi9cclxuY29uc3QgU0VTU0lPTl9EQVRBX1RJTUVPVVRfTVMgPSA2MF8wMDA7XHJcblxyXG5lbnVtIFRyblR5cGVDb2RlIHtcclxuICByZWd1bGFyID0gJzUnLFxyXG4gIGNyZWRpdCA9ICc2JyxcclxuICBpbnN0YWxsbWVudHMgPSAnOCcsXHJcbiAgc3RhbmRpbmdPcmRlciA9ICc5JyxcclxufVxyXG5cclxuaW50ZXJmYWNlIFNjcmFwZWRUcmFuc2FjdGlvbiB7XHJcbiAgYW10QmVmb3JlQ29udkFuZEluZGV4OiBudW1iZXI7XHJcbiAgYnJhbmNoQ29kZURlc2M6IHN0cmluZztcclxuICBjYXNoQWNjTWFuYWdlck5hbWU6IG51bGw7XHJcbiAgY2FzaEFjY291bnRNYW5hZ2VyOiBudWxsO1xyXG4gIGNhc2hBY2NvdW50VHJuQW10OiBudW1iZXI7XHJcbiAgY2hhcmdlRXh0ZXJuYWxUb0NhcmRDb21tZW50OiBzdHJpbmc7XHJcbiAgY29tbWVudHM6IFtdO1xyXG4gIGN1clBheW1lbnROdW06IG51bWJlcjtcclxuICBkZWJDcmRDdXJyZW5jeVN5bWJvbDogQ3VycmVuY3lTeW1ib2w7XHJcbiAgZGViQ3JkRGF0ZTogc3RyaW5nO1xyXG4gIGRlYml0U3ByZWFkSW5kOiBib29sZWFuO1xyXG4gIGRpc2NvdW50QW1vdW50OiB1bmtub3duO1xyXG4gIGRpc2NvdW50UmVhc29uOiB1bmtub3duO1xyXG4gIGltbWVkaWF0ZUNvbW1lbnRzOiBbXTtcclxuICBpc0ltbWVkaWF0ZUNvbW1lbnRJbmQ6IGJvb2xlYW47XHJcbiAgaXNJbW1lZGlhdGVISEtJbmQ6IGJvb2xlYW47XHJcbiAgaXNNYXJnYXJpdGE6IGJvb2xlYW47XHJcbiAgaXNTcHJlYWRQYXltZW5zdEFicm9hZDogYm9vbGVhbjtcclxuICBsaW5rZWRDb21tZW50czogW107XHJcbiAgbWVyY2hhbnRBZGRyZXNzOiBzdHJpbmc7XHJcbiAgbWVyY2hhbnROYW1lOiBzdHJpbmc7XHJcbiAgbWVyY2hhbnRQaG9uZU5vOiBzdHJpbmc7XHJcbiAgbnVtT2ZQYXltZW50czogbnVtYmVyO1xyXG4gIG9uR29pbmdUcmFuc2FjdGlvbnNDb21tZW50OiBzdHJpbmc7XHJcbiAgcmVmdW5kSW5kOiBib29sZWFuO1xyXG4gIHJvdW5kaW5nQW1vdW50OiB1bmtub3duO1xyXG4gIHJvdW5kaW5nUmVhc29uOiB1bmtub3duO1xyXG4gIHRva2VuSW5kOiAwO1xyXG4gIHRva2VuTnVtYmVyUGFydDQ6ICcnO1xyXG4gIHRyYW5zQ2FyZFByZXNlbnRJbmQ6IGJvb2xlYW47XHJcbiAgdHJhbnNUeXBlQ29tbWVudERldGFpbHM6IFtdO1xyXG4gIHRybkFtdDogbnVtYmVyO1xyXG4gIHRybkN1cnJlbmN5U3ltYm9sOiBDdXJyZW5jeVN5bWJvbDtcclxuICB0cm5FeGFjV2F5OiBudW1iZXI7XHJcbiAgdHJuSW50SWQ6IHN0cmluZztcclxuICB0cm5OdW1hcmV0b3I6IG51bWJlcjtcclxuICB0cm5QdXJjaGFzZURhdGU6IHN0cmluZztcclxuICB0cm5UeXBlOiBzdHJpbmc7XHJcbiAgdHJuVHlwZUNvZGU6IFRyblR5cGVDb2RlO1xyXG4gIHdhbGxldFByb3ZpZGVyQ29kZTogMDtcclxuICB3YWxsZXRQcm92aWRlckRlc2M6ICcnO1xyXG4gIGVhcmx5UGF5bWVudEluZDogYm9vbGVhbjtcclxufVxyXG5pbnRlcmZhY2UgU2NyYXBlZFBlbmRpbmdUcmFuc2FjdGlvbiB7XHJcbiAgbWVyY2hhbnRJRDogc3RyaW5nO1xyXG4gIG1lcmNoYW50TmFtZTogc3RyaW5nO1xyXG4gIHRyblB1cmNoYXNlRGF0ZTogc3RyaW5nO1xyXG4gIHdhbGxldFRyYW5JbmQ6IG51bWJlcjtcclxuICB0cmFuc2FjdGlvbnNPcmlnaW46IG51bWJlcjtcclxuICB0cm5BbXQ6IG51bWJlcjtcclxuICB0cGFBcHByb3ZhbEFtb3VudDogdW5rbm93bjtcclxuICB0cm5DdXJyZW5jeVN5bWJvbDogQ3VycmVuY3lTeW1ib2w7XHJcbiAgdHJuVHlwZUNvZGU6IFRyblR5cGVDb2RlO1xyXG4gIHRyblR5cGU6IHN0cmluZztcclxuICBicmFuY2hDb2RlRGVzYzogc3RyaW5nO1xyXG4gIHRyYW5zQ2FyZFByZXNlbnRJbmQ6IGJvb2xlYW47XHJcbiAgajVJbmRpY2F0b3I6IHN0cmluZztcclxuICBudW1iZXJPZlBheW1lbnRzOiBudW1iZXI7XHJcbiAgZmlyc3RQYXltZW50QW1vdW50OiBudW1iZXI7XHJcbiAgdHJhbnNUeXBlQ29tbWVudERldGFpbHM6IFtdO1xyXG59XHJcbmludGVyZmFjZSBJbml0UmVzcG9uc2Uge1xyXG4gIHJlc3VsdDoge1xyXG4gICAgY2FyZHM6IHtcclxuICAgICAgY2FyZFVuaXF1ZUlkOiBzdHJpbmc7XHJcbiAgICAgIGxhc3Q0RGlnaXRzOiBzdHJpbmc7XHJcbiAgICAgIFtrZXk6IHN0cmluZ106IHVua25vd247XHJcbiAgICB9W107XHJcbiAgfTtcclxufVxyXG50eXBlIEN1cnJlbmN5U3ltYm9sID0gc3RyaW5nO1xyXG5pbnRlcmZhY2UgQ2FyZFRyYW5zYWN0aW9uRGV0YWlsc0Vycm9yIHtcclxuICB0aXRsZTogc3RyaW5nO1xyXG4gIHN0YXR1c0NvZGU6IG51bWJlcjtcclxufVxyXG5pbnRlcmZhY2UgQ2FyZFRyYW5zYWN0aW9uRGV0YWlscyBleHRlbmRzIENhcmRUcmFuc2FjdGlvbkRldGFpbHNFcnJvciB7XHJcbiAgcmVzdWx0OiB7XHJcbiAgICBiYW5rQWNjb3VudHM6IHtcclxuICAgICAgYmFua0FjY291bnROdW06IHN0cmluZztcclxuICAgICAgYmFua05hbWU6IHN0cmluZztcclxuICAgICAgY2hvaWNlRXh0ZXJuYWxUcmFuc2FjdGlvbnM6IGFueTtcclxuICAgICAgY3VycmVudEJhbmtBY2NvdW50SW5kOiBib29sZWFuO1xyXG4gICAgICBkZWJpdERhdGVzOiB7XHJcbiAgICAgICAgYmFza2V0QW1vdW50Q29tbWVudDogdW5rbm93bjtcclxuICAgICAgICBjaG9pY2VISEtEZWJpdDogbnVtYmVyO1xyXG4gICAgICAgIGRhdGU6IHN0cmluZztcclxuICAgICAgICBkZWJpdFJlYXNvbjogdW5rbm93bjtcclxuICAgICAgICBmaXhEZWJpdEFtb3VudDogbnVtYmVyO1xyXG4gICAgICAgIGZyb21QdXJjaGFzZURhdGU6IHN0cmluZztcclxuICAgICAgICBpc0Nob2ljZVJlcGFpbWVudDogYm9vbGVhbjtcclxuICAgICAgICB0b1B1cmNoYXNlRGF0ZTogc3RyaW5nO1xyXG4gICAgICAgIHRvdGFsQmFza2V0QW1vdW50OiBudW1iZXI7XHJcbiAgICAgICAgdG90YWxEZWJpdHM6IHtcclxuICAgICAgICAgIGN1cnJlbmN5U3ltYm9sOiBDdXJyZW5jeVN5bWJvbDtcclxuICAgICAgICAgIGFtb3VudDogbnVtYmVyO1xyXG4gICAgICAgIH1bXTtcclxuICAgICAgICB0cmFuc2FjdGlvbnM6IFNjcmFwZWRUcmFuc2FjdGlvbltdO1xyXG4gICAgICB9W107XHJcbiAgICAgIGltbWlkaWF0ZURlYml0czogeyB0b3RhbERlYml0czogW107IGRlYml0RGF5czogW10gfTtcclxuICAgIH1bXTtcclxuICAgIGJsb2NrZWRDYXJkSW5kOiBib29sZWFuO1xyXG4gIH07XHJcbiAgc3RhdHVzQ29kZTogMTtcclxuICBzdGF0dXNEZXNjcmlwdGlvbjogc3RyaW5nO1xyXG4gIHN0YXR1c1RpdGxlOiBzdHJpbmc7XHJcbn1cclxuaW50ZXJmYWNlIENhcmRQZW5kaW5nVHJhbnNhY3Rpb25EZXRhaWxzIGV4dGVuZHMgQ2FyZFRyYW5zYWN0aW9uRGV0YWlsc0Vycm9yIHtcclxuICByZXN1bHQ6IHtcclxuICAgIGNhcmRzTGlzdDoge1xyXG4gICAgICBjYXJkVW5pcXVlSUQ6IHN0cmluZztcclxuICAgICAgYXV0aERldGFsaXNMaXN0OiBTY3JhcGVkUGVuZGluZ1RyYW5zYWN0aW9uW107XHJcbiAgICB9W107XHJcbiAgfTtcclxuICBzdGF0dXNDb2RlOiAxO1xyXG4gIHN0YXR1c0Rlc2NyaXB0aW9uOiBzdHJpbmc7XHJcbiAgc3RhdHVzVGl0bGU6IHN0cmluZztcclxufVxyXG5cclxuaW50ZXJmYWNlIENhcmRMZXZlbEZyYW1lIHtcclxuICBjYXJkVW5pcXVlSWQ6IHN0cmluZztcclxuICBuZXh0VG90YWxEZWJpdD86IG51bWJlcjtcclxuICBuZXh0RGViaXREYXRlPzogc3RyaW5nO1xyXG59XHJcblxyXG5pbnRlcmZhY2UgSXNzdWVkQ2FyZHNHcm91cCB7XHJcbiAgbmV4dFRvdGFsRGViaXRGb3JBY2NvdW50PzogbnVtYmVyO1xyXG4gIG5leHRUb3RhbERlYml0RGF0ZUZvckFjY291bnQ/OiBzdHJpbmcgfCBudWxsO1xyXG4gIGZyYW1lTGltaXRGb3JDYXJkQW1vdW50PzogbnVtYmVyO1xyXG4gIGZpY3RpdmVNYXhBY2NBbXQ/OiBudW1iZXI7XHJcbiAgY2FyZExldmVsRnJhbWVzPzogQ2FyZExldmVsRnJhbWVbXTtcclxufVxyXG5cclxuaW50ZXJmYWNlIEZyYW1lc1Jlc3BvbnNlIHtcclxuICByZXN1bHQ/OiB7XHJcbiAgICBjYWxJc3N1ZWRDYXJkcz86IElzc3VlZENhcmRzR3JvdXA7XHJcbiAgICBiYW5rSXNzdWVkQ2FyZHM/OiBJc3N1ZWRDYXJkc0dyb3VwO1xyXG4gIH07XHJcbn1cclxuXHJcbmludGVyZmFjZSBBdXRoTW9kdWxlIHtcclxuICBhdXRoOiB7XHJcbiAgICBjYWxDb25uZWN0VG9rZW46IHN0cmluZyB8IG51bGw7XHJcbiAgfTtcclxufVxyXG5cclxuZnVuY3Rpb24gaXNBdXRoTW9kdWxlKHJlc3VsdDogYW55KTogcmVzdWx0IGlzIEF1dGhNb2R1bGUge1xyXG4gIHJldHVybiBCb29sZWFuKHJlc3VsdD8uYXV0aD8uY2FsQ29ubmVjdFRva2VuICYmIFN0cmluZyhyZXN1bHQuYXV0aC5jYWxDb25uZWN0VG9rZW4pLnRyaW0oKSk7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGF1dGhNb2R1bGVPclVuZGVmaW5lZChyZXN1bHQ6IGFueSk6IEF1dGhNb2R1bGUgfCB1bmRlZmluZWQge1xyXG4gIHJldHVybiBpc0F1dGhNb2R1bGUocmVzdWx0KSA/IHJlc3VsdCA6IHVuZGVmaW5lZDtcclxufVxyXG5cclxuZnVuY3Rpb24gaXNQZW5kaW5nKFxyXG4gIHRyYW5zYWN0aW9uOiBTY3JhcGVkVHJhbnNhY3Rpb24gfCBTY3JhcGVkUGVuZGluZ1RyYW5zYWN0aW9uLFxyXG4pOiB0cmFuc2FjdGlvbiBpcyBTY3JhcGVkUGVuZGluZ1RyYW5zYWN0aW9uIHtcclxuICByZXR1cm4gKHRyYW5zYWN0aW9uIGFzIFNjcmFwZWRUcmFuc2FjdGlvbikuZGViQ3JkRGF0ZSA9PT0gdW5kZWZpbmVkOyAvLyBhbiBhcmJpdHJhcnkgZmllbGQgdGhhdCBvbmx5IGFwcGVhcnMgaW4gYSBjb21wbGV0ZWQgdHJhbnNhY3Rpb25cclxufVxyXG5cclxuZnVuY3Rpb24gaXNDYXJkVHJhbnNhY3Rpb25EZXRhaWxzKFxyXG4gIHJlc3VsdDogQ2FyZFRyYW5zYWN0aW9uRGV0YWlscyB8IENhcmRUcmFuc2FjdGlvbkRldGFpbHNFcnJvcixcclxuKTogcmVzdWx0IGlzIENhcmRUcmFuc2FjdGlvbkRldGFpbHMge1xyXG4gIHJldHVybiAocmVzdWx0IGFzIENhcmRUcmFuc2FjdGlvbkRldGFpbHMpLnJlc3VsdCAhPT0gdW5kZWZpbmVkO1xyXG59XHJcblxyXG5mdW5jdGlvbiBpc0NhcmRQZW5kaW5nVHJhbnNhY3Rpb25EZXRhaWxzKFxyXG4gIHJlc3VsdDogQ2FyZFBlbmRpbmdUcmFuc2FjdGlvbkRldGFpbHMgfCBDYXJkVHJhbnNhY3Rpb25EZXRhaWxzRXJyb3IsXHJcbik6IHJlc3VsdCBpcyBDYXJkUGVuZGluZ1RyYW5zYWN0aW9uRGV0YWlscyB7XHJcbiAgcmV0dXJuIChyZXN1bHQgYXMgQ2FyZFBlbmRpbmdUcmFuc2FjdGlvbkRldGFpbHMpLnJlc3VsdCAhPT0gdW5kZWZpbmVkO1xyXG59XHJcblxyXG5mdW5jdGlvbiBnZXRCYWxhbmNlQW1vdW50KGZyYW1lOiBDYXJkTGV2ZWxGcmFtZSB8IHVuZGVmaW5lZCwgYWNjb3VudEdyb3VwOiBJc3N1ZWRDYXJkc0dyb3VwIHwgdW5kZWZpbmVkKSB7XHJcbiAgaWYgKGZyYW1lPy5uZXh0VG90YWxEZWJpdCAhPSBudWxsKSB7XHJcbiAgICByZXR1cm4gZnJhbWUubmV4dFRvdGFsRGViaXQ7XHJcbiAgfVxyXG5cclxuICBpZiAoYWNjb3VudEdyb3VwPy5uZXh0VG90YWxEZWJpdEZvckFjY291bnQgIT0gbnVsbCkge1xyXG4gICAgcmV0dXJuIGFjY291bnRHcm91cC5uZXh0VG90YWxEZWJpdEZvckFjY291bnQ7XHJcbiAgfVxyXG5cclxuICBpZiAoYWNjb3VudEdyb3VwPy5mcmFtZUxpbWl0Rm9yQ2FyZEFtb3VudCA9PSBudWxsIHx8IGFjY291bnRHcm91cC5maWN0aXZlTWF4QWNjQW10ID09IG51bGwpIHtcclxuICAgIHJldHVybiB1bmRlZmluZWQ7XHJcbiAgfVxyXG5cclxuICByZXR1cm4gYWNjb3VudEdyb3VwLmZyYW1lTGltaXRGb3JDYXJkQW1vdW50IC0gYWNjb3VudEdyb3VwLmZpY3RpdmVNYXhBY2NBbXQ7XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGdldExvZ2luRnJhbWUocGFnZTogUGFnZSkge1xyXG4gIGxldCBmcmFtZTogRnJhbWUgfCBudWxsID0gbnVsbDtcclxuICBkZWJ1Zygnd2FpdCB1bnRpbCBsb2dpbiBmcmFtZSBmb3VuZCcpO1xyXG4gIGF3YWl0IHdhaXRVbnRpbChcclxuICAgICgpID0+IHtcclxuICAgICAgZnJhbWUgPSBwYWdlLmZyYW1lcygpLmZpbmQoZiA9PiBmLnVybCgpLmluY2x1ZGVzKCdjb25uZWN0JykpIHx8IG51bGw7XHJcbiAgICAgIHJldHVybiBQcm9taXNlLnJlc29sdmUoISFmcmFtZSk7XHJcbiAgICB9LFxyXG4gICAgJ3dhaXQgZm9yIGlmcmFtZSB3aXRoIGxvZ2luIGZvcm0nLFxyXG4gICAgMTAwMDAsXHJcbiAgICAxMDAwLFxyXG4gICk7XHJcblxyXG4gIGlmICghZnJhbWUpIHtcclxuICAgIGRlYnVnKCdmYWlsZWQgdG8gZmluZCBsb2dpbiBmcmFtZSBmb3IgMTAgc2Vjb25kcycpO1xyXG4gICAgdGhyb3cgbmV3IEVycm9yKCdmYWlsZWQgdG8gZXh0cmFjdCBsb2dpbiBpZnJhbWUnKTtcclxuICB9XHJcblxyXG4gIHJldHVybiBmcmFtZTtcclxufVxyXG5cclxuYXN5bmMgZnVuY3Rpb24gaGFzSW52YWxpZFBhc3N3b3JkRXJyb3IocGFnZTogUGFnZSkge1xyXG4gIGNvbnN0IGZyYW1lID0gYXdhaXQgZ2V0TG9naW5GcmFtZShwYWdlKTtcclxuICBjb25zdCBlcnJvckZvdW5kID0gYXdhaXQgZWxlbWVudFByZXNlbnRPblBhZ2UoZnJhbWUsICdkaXYuZ2VuZXJhbC1lcnJvciA+IGRpdicpO1xyXG4gIGNvbnN0IGVycm9yTWVzc2FnZSA9IGVycm9yRm91bmRcclxuICAgID8gYXdhaXQgcGFnZUV2YWwoZnJhbWUsICdkaXYuZ2VuZXJhbC1lcnJvciA+IGRpdicsICcnLCBpdGVtID0+IHtcclxuICAgICAgICByZXR1cm4gKGl0ZW0gYXMgSFRNTERpdkVsZW1lbnQpLmlubmVyVGV4dDtcclxuICAgICAgfSlcclxuICAgIDogJyc7XHJcbiAgcmV0dXJuIGVycm9yTWVzc2FnZSA9PT0gSW52YWxpZFBhc3N3b3JkTWVzc2FnZTtcclxufVxyXG5cclxuYXN5bmMgZnVuY3Rpb24gaGFzQ2hhbmdlUGFzc3dvcmRGb3JtKHBhZ2U6IFBhZ2UpIHtcclxuICAvLyBDaGVjayBpZiBhbnkgZnJhbWUgbmF2aWdhdGVkIHRvIHRoZSBjaGFuZ2UtcGFzc3dvcmQgcm91dGVcclxuICBjb25zdCBjaGFuZ2VQYXNzd29yZEZyYW1lID0gcGFnZS5mcmFtZXMoKS5maW5kKGYgPT4ge1xyXG4gICAgY29uc3QgdXJsID0gZi51cmwoKTtcclxuICAgIHJldHVybiB1cmwuaW5jbHVkZXMoJ2Nvbm5lY3QuY2FsLW9ubGluZS5jby5pbCcpICYmIHVybC5pbmNsdWRlcyhDaGFuZ2VQYXNzd29yZFVybCk7XHJcbiAgfSk7XHJcbiAgaWYgKGNoYW5nZVBhc3N3b3JkRnJhbWUpIHtcclxuICAgIHJldHVybiB0cnVlO1xyXG4gIH1cclxuXHJcbiAgdHJ5IHtcclxuICAgIGNvbnN0IGZyYW1lID0gYXdhaXQgZ2V0TG9naW5GcmFtZShwYWdlKTtcclxuXHJcbiAgICAvLyBDaGVjayBmb3IgdGhlIGNoYW5nZS1wYXNzd29yZCBBbmd1bGFyIGNvbXBvbmVudFxyXG4gICAgaWYgKGF3YWl0IGVsZW1lbnRQcmVzZW50T25QYWdlKGZyYW1lLCAnY2hhbmdlLXBhc3N3b3JkJykpIHtcclxuICAgICAgcmV0dXJuIHRydWU7XHJcbiAgICB9XHJcblxyXG4gICAgLy8gQ2hlY2sgZm9yIHRoZSBjaGFuZ2UgcGFzc3dvcmQgdGl0bGUgZWxlbWVudFxyXG4gICAgaWYgKGF3YWl0IGVsZW1lbnRQcmVzZW50T25QYWdlKGZyYW1lLCAnLmNoYW5nZS1wYXNzd29yZC10aXRsZScpKSB7XHJcbiAgICAgIHJldHVybiB0cnVlO1xyXG4gICAgfVxyXG5cclxuICAgIC8vIENoZWNrIGZvciB0aGUgY2hhbmdlIHBhc3N3b3JkIHN1YnRpdGxlIHRleHRcclxuICAgIGlmIChhd2FpdCBlbGVtZW50UHJlc2VudE9uUGFnZShmcmFtZSwgJy5jaGFuZ2UtcGFzc3dvcmQtc3VidGl0bGUnKSkge1xyXG4gICAgICBjb25zdCBzdWJ0aXRsZVRleHQgPSBhd2FpdCBwYWdlRXZhbChmcmFtZSwgJy5jaGFuZ2UtcGFzc3dvcmQtc3VidGl0bGUnLCAnJywgaXRlbSA9PiB7XHJcbiAgICAgICAgcmV0dXJuIChpdGVtIGFzIEhUTUxFbGVtZW50KS5pbm5lclRleHQudHJpbSgpO1xyXG4gICAgICB9KTtcclxuICAgICAgaWYgKHN1YnRpdGxlVGV4dC5pbmNsdWRlcyhDaGFuZ2VQYXNzd29yZFN1YnRpdGxlKSkge1xyXG4gICAgICAgIHJldHVybiB0cnVlO1xyXG4gICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgLy8gTGVnYWN5OiBjaGVjayBmb3IgdGhlIG9sZCAuZXJyLWRlc2MgYmFzZWQgY2hhbmdlIHBhc3N3b3JkIG1lc3NhZ2VcclxuICAgIGNvbnN0IGVycm9yRm91bmQgPSBhd2FpdCBlbGVtZW50UHJlc2VudE9uUGFnZShmcmFtZSwgJy5lcnItZGVzYycpO1xyXG4gICAgaWYgKGVycm9yRm91bmQpIHtcclxuICAgICAgY29uc3QgZXJyVGV4dCA9IGF3YWl0IHBhZ2VFdmFsKGZyYW1lLCAnLmVyci1kZXNjJywgJycsIGl0ZW0gPT4ge1xyXG4gICAgICAgIHJldHVybiAoaXRlbSBhcyBIVE1MRWxlbWVudCkuaW5uZXJUZXh0LnRyaW0oKTtcclxuICAgICAgfSk7XHJcbiAgICAgIHJldHVybiBlcnJUZXh0LmluY2x1ZGVzKENoYW5nZVBhc3N3b3JkTWVzc2FnZSk7XHJcbiAgICB9XHJcbiAgfSBjYXRjaCAoZSkge1xyXG4gICAgZGVidWcoJ2ZhaWxlZCB0byBjaGVjayBjaGFuZ2UgcGFzc3dvcmQgZm9ybSBpbiBsb2dpbiBmcmFtZTogJXMnLCAoZSBhcyBFcnJvcikubWVzc2FnZSk7XHJcbiAgfVxyXG4gIHJldHVybiBmYWxzZTtcclxufVxyXG5cclxuZnVuY3Rpb24gZ2V0UG9zc2libGVMb2dpblJlc3VsdHMoKSB7XHJcbiAgZGVidWcoJ3JldHVybiBwb3NzaWJsZSBsb2dpbiByZXN1bHRzJyk7XHJcbiAgY29uc3QgdXJsczogTG9naW5PcHRpb25zWydwb3NzaWJsZVJlc3VsdHMnXSA9IHtcclxuICAgIFtMb2dpblJlc3VsdHMuU3VjY2Vzc106IFsvZGFzaGJvYXJkL2ldLFxyXG4gICAgW0xvZ2luUmVzdWx0cy5JbnZhbGlkUGFzc3dvcmRdOiBbXHJcbiAgICAgIGFzeW5jIChvcHRpb25zPzogeyBwYWdlPzogUGFnZSB9KSA9PiB7XHJcbiAgICAgICAgY29uc3QgcGFnZSA9IG9wdGlvbnM/LnBhZ2U7XHJcbiAgICAgICAgaWYgKCFwYWdlKSB7XHJcbiAgICAgICAgICByZXR1cm4gZmFsc2U7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIHJldHVybiBoYXNJbnZhbGlkUGFzc3dvcmRFcnJvcihwYWdlKTtcclxuICAgICAgfSxcclxuICAgIF0sXHJcbiAgICAvLyBbTG9naW5SZXN1bHRzLkFjY291bnRCbG9ja2VkXTogW10sIC8vIFRPRE8gYWRkIHdoZW4gcmVhY2hpbmcgdGhpcyBzY2VuYXJpb1xyXG4gICAgW0xvZ2luUmVzdWx0cy5DaGFuZ2VQYXNzd29yZF06IFtcclxuICAgICAgYXN5bmMgKG9wdGlvbnM/OiB7IHBhZ2U/OiBQYWdlIH0pID0+IHtcclxuICAgICAgICBjb25zdCBwYWdlID0gb3B0aW9ucz8ucGFnZTtcclxuICAgICAgICBpZiAoIXBhZ2UpIHtcclxuICAgICAgICAgIHJldHVybiBmYWxzZTtcclxuICAgICAgICB9XHJcbiAgICAgICAgcmV0dXJuIGhhc0NoYW5nZVBhc3N3b3JkRm9ybShwYWdlKTtcclxuICAgICAgfSxcclxuICAgIF0sXHJcbiAgfTtcclxuICByZXR1cm4gdXJscztcclxufVxyXG5cclxuZnVuY3Rpb24gY3JlYXRlTG9naW5GaWVsZHMoY3JlZGVudGlhbHM6IFNjcmFwZXJTcGVjaWZpY0NyZWRlbnRpYWxzKSB7XHJcbiAgZGVidWcoJ2NyZWF0ZSBsb2dpbiBmaWVsZHMgZm9yIHVzZXJuYW1lIGFuZCBwYXNzd29yZCcpO1xyXG4gIHJldHVybiBbXHJcbiAgICB7IHNlbGVjdG9yOiAnW2Zvcm1jb250cm9sbmFtZT1cInVzZXJOYW1lXCJdJywgdmFsdWU6IGNyZWRlbnRpYWxzLnVzZXJuYW1lIH0sXHJcbiAgICB7IHNlbGVjdG9yOiAnW2Zvcm1jb250cm9sbmFtZT1cInBhc3N3b3JkXCJdJywgdmFsdWU6IGNyZWRlbnRpYWxzLnBhc3N3b3JkIH0sXHJcbiAgXTtcclxufVxyXG5cclxuZnVuY3Rpb24gY29udmVydFBhcnNlZERhdGFUb1RyYW5zYWN0aW9ucyhcclxuICBkYXRhOiBDYXJkVHJhbnNhY3Rpb25EZXRhaWxzW10sXHJcbiAgcGVuZGluZ0RhdGE/OiBDYXJkUGVuZGluZ1RyYW5zYWN0aW9uRGV0YWlscyB8IG51bGwsXHJcbiAgb3B0aW9ucz86IFNjcmFwZXJPcHRpb25zLFxyXG4pOiBUcmFuc2FjdGlvbltdIHtcclxuICBjb25zdCBwZW5kaW5nVHJhbnNhY3Rpb25zID0gcGVuZGluZ0RhdGE/LnJlc3VsdFxyXG4gICAgPyBwZW5kaW5nRGF0YS5yZXN1bHQuY2FyZHNMaXN0LmZsYXRNYXAoY2FyZCA9PiBjYXJkLmF1dGhEZXRhbGlzTGlzdClcclxuICAgIDogW107XHJcblxyXG4gIGNvbnN0IGJhbmtBY2NvdW50cyA9IGRhdGEuZmxhdE1hcChtb250aERhdGEgPT4gbW9udGhEYXRhLnJlc3VsdC5iYW5rQWNjb3VudHMpO1xyXG4gIGNvbnN0IHJlZ3VsYXJEZWJpdERheXMgPSBiYW5rQWNjb3VudHMuZmxhdE1hcChhY2NvdW50cyA9PiBhY2NvdW50cy5kZWJpdERhdGVzKTtcclxuICBjb25zdCBpbW1lZGlhdGVEZWJpdERheXMgPSBiYW5rQWNjb3VudHMuZmxhdE1hcChhY2NvdW50cyA9PiBhY2NvdW50cy5pbW1pZGlhdGVEZWJpdHMuZGViaXREYXlzKTtcclxuICBjb25zdCBjb21wbGV0ZWRUcmFuc2FjdGlvbnMgPSBbLi4ucmVndWxhckRlYml0RGF5cywgLi4uaW1tZWRpYXRlRGViaXREYXlzXS5mbGF0TWFwKFxyXG4gICAgZGViaXREYXRlID0+IGRlYml0RGF0ZS50cmFuc2FjdGlvbnMsXHJcbiAgKTtcclxuXHJcbiAgY29uc3QgYWxsOiAoU2NyYXBlZFRyYW5zYWN0aW9uIHwgU2NyYXBlZFBlbmRpbmdUcmFuc2FjdGlvbilbXSA9IFsuLi5wZW5kaW5nVHJhbnNhY3Rpb25zLCAuLi5jb21wbGV0ZWRUcmFuc2FjdGlvbnNdO1xyXG5cclxuICByZXR1cm4gYWxsLm1hcCh0cmFuc2FjdGlvbiA9PiB7XHJcbiAgICBjb25zdCBudW1PZlBheW1lbnRzID0gaXNQZW5kaW5nKHRyYW5zYWN0aW9uKSA/IHRyYW5zYWN0aW9uLm51bWJlck9mUGF5bWVudHMgOiB0cmFuc2FjdGlvbi5udW1PZlBheW1lbnRzO1xyXG4gICAgY29uc3QgaW5zdGFsbG1lbnRzID0gbnVtT2ZQYXltZW50c1xyXG4gICAgICA/IHtcclxuICAgICAgICAgIG51bWJlcjogaXNQZW5kaW5nKHRyYW5zYWN0aW9uKSA/IDEgOiB0cmFuc2FjdGlvbi5jdXJQYXltZW50TnVtLFxyXG4gICAgICAgICAgdG90YWw6IG51bU9mUGF5bWVudHMsXHJcbiAgICAgICAgfVxyXG4gICAgICA6IHVuZGVmaW5lZDtcclxuXHJcbiAgICBjb25zdCBkYXRlID0gbW9tZW50KHRyYW5zYWN0aW9uLnRyblB1cmNoYXNlRGF0ZSk7XHJcblxyXG4gICAgY29uc3QgY2hhcmdlZEFtb3VudCA9IChpc1BlbmRpbmcodHJhbnNhY3Rpb24pID8gdHJhbnNhY3Rpb24udHJuQW10IDogdHJhbnNhY3Rpb24uYW10QmVmb3JlQ29udkFuZEluZGV4KSAqIC0xO1xyXG4gICAgY29uc3Qgb3JpZ2luYWxBbW91bnQgPSB0cmFuc2FjdGlvbi50cm5BbXQgKiAodHJhbnNhY3Rpb24udHJuVHlwZUNvZGUgPT09IFRyblR5cGVDb2RlLmNyZWRpdCA/IDEgOiAtMSk7XHJcblxyXG4gICAgY29uc3QgcmVzdWx0OiBUcmFuc2FjdGlvbiA9IHtcclxuICAgICAgaWRlbnRpZmllcjogIWlzUGVuZGluZyh0cmFuc2FjdGlvbikgPyB0cmFuc2FjdGlvbi50cm5JbnRJZCA6IHVuZGVmaW5lZCxcclxuICAgICAgdHlwZTogW1RyblR5cGVDb2RlLnJlZ3VsYXIsIFRyblR5cGVDb2RlLnN0YW5kaW5nT3JkZXJdLmluY2x1ZGVzKHRyYW5zYWN0aW9uLnRyblR5cGVDb2RlKVxyXG4gICAgICAgID8gVHJhbnNhY3Rpb25UeXBlcy5Ob3JtYWxcclxuICAgICAgICA6IFRyYW5zYWN0aW9uVHlwZXMuSW5zdGFsbG1lbnRzLFxyXG4gICAgICBzdGF0dXM6IGlzUGVuZGluZyh0cmFuc2FjdGlvbikgPyBUcmFuc2FjdGlvblN0YXR1c2VzLlBlbmRpbmcgOiBUcmFuc2FjdGlvblN0YXR1c2VzLkNvbXBsZXRlZCxcclxuICAgICAgZGF0ZTogaW5zdGFsbG1lbnRzID8gZGF0ZS5hZGQoaW5zdGFsbG1lbnRzLm51bWJlciAtIDEsICdtb250aCcpLnRvSVNPU3RyaW5nKCkgOiBkYXRlLnRvSVNPU3RyaW5nKCksXHJcbiAgICAgIHByb2Nlc3NlZERhdGU6IGlzUGVuZGluZyh0cmFuc2FjdGlvbikgPyBkYXRlLnRvSVNPU3RyaW5nKCkgOiBuZXcgRGF0ZSh0cmFuc2FjdGlvbi5kZWJDcmREYXRlKS50b0lTT1N0cmluZygpLFxyXG4gICAgICBvcmlnaW5hbEFtb3VudCxcclxuICAgICAgb3JpZ2luYWxDdXJyZW5jeTogdHJhbnNhY3Rpb24udHJuQ3VycmVuY3lTeW1ib2wsXHJcbiAgICAgIGNoYXJnZWRBbW91bnQsXHJcbiAgICAgIGNoYXJnZWRDdXJyZW5jeTogIWlzUGVuZGluZyh0cmFuc2FjdGlvbikgPyB0cmFuc2FjdGlvbi5kZWJDcmRDdXJyZW5jeVN5bWJvbCA6IHVuZGVmaW5lZCxcclxuICAgICAgZGVzY3JpcHRpb246IHRyYW5zYWN0aW9uLm1lcmNoYW50TmFtZSxcclxuICAgICAgbWVtbzogdHJhbnNhY3Rpb24udHJhbnNUeXBlQ29tbWVudERldGFpbHMudG9TdHJpbmcoKSxcclxuICAgICAgY2F0ZWdvcnk6IHRyYW5zYWN0aW9uLmJyYW5jaENvZGVEZXNjLFxyXG4gICAgfTtcclxuXHJcbiAgICBpZiAoaW5zdGFsbG1lbnRzKSB7XHJcbiAgICAgIHJlc3VsdC5pbnN0YWxsbWVudHMgPSBpbnN0YWxsbWVudHM7XHJcbiAgICB9XHJcblxyXG4gICAgaWYgKG9wdGlvbnM/LmluY2x1ZGVSYXdUcmFuc2FjdGlvbikge1xyXG4gICAgICByZXN1bHQucmF3VHJhbnNhY3Rpb24gPSBnZXRSYXdUcmFuc2FjdGlvbih0cmFuc2FjdGlvbik7XHJcbiAgICB9XHJcblxyXG4gICAgcmV0dXJuIHJlc3VsdDtcclxuICB9KTtcclxufVxyXG5cclxudHlwZSBTY3JhcGVyU3BlY2lmaWNDcmVkZW50aWFscyA9IHsgdXNlcm5hbWU6IHN0cmluZzsgcGFzc3dvcmQ6IHN0cmluZyB9O1xyXG5cclxuY2xhc3MgVmlzYUNhbFNjcmFwZXIgZXh0ZW5kcyBCYXNlU2NyYXBlcldpdGhCcm93c2VyPFNjcmFwZXJTcGVjaWZpY0NyZWRlbnRpYWxzPiB7XHJcbiAgcHJpdmF0ZSBhdXRob3JpemF0aW9uOiBzdHJpbmcgfCB1bmRlZmluZWQgPSB1bmRlZmluZWQ7XHJcblxyXG4gIHByaXZhdGUgYXV0aFJlcXVlc3RQcm9taXNlOiBQcm9taXNlPEhUVFBSZXF1ZXN0IHwgdW5kZWZpbmVkPiB8IHVuZGVmaW5lZDtcclxuXHJcbiAgb3BlbkxvZ2luUG9wdXAgPSBhc3luYyAoKSA9PiB7XHJcbiAgICBkZWJ1Zygnb3BlbiBsb2dpbiBwb3B1cCwgd2FpdCB1bnRpbCBsb2dpbiBidXR0b24gYXZhaWxhYmxlJyk7XHJcbiAgICBhd2FpdCB3YWl0VW50aWxFbGVtZW50Rm91bmQodGhpcy5wYWdlLCAnI2NjTG9naW5EZXNrdG9wQnRuJywgdHJ1ZSk7XHJcbiAgICBkZWJ1ZygnY2xpY2sgb24gdGhlIGxvZ2luIGJ1dHRvbicpO1xyXG4gICAgYXdhaXQgY2xpY2tCdXR0b24odGhpcy5wYWdlLCAnI2NjTG9naW5EZXNrdG9wQnRuJyk7XHJcbiAgICBkZWJ1ZygnZ2V0IHRoZSBmcmFtZSB0aGF0IGhvbGRzIHRoZSBsb2dpbicpO1xyXG4gICAgY29uc3QgZnJhbWUgPSBhd2FpdCBnZXRMb2dpbkZyYW1lKHRoaXMucGFnZSk7XHJcbiAgICBkZWJ1Zygnd2FpdCB1bnRpbCB0aGUgcGFzc3dvcmQgbG9naW4gdGFiIGhlYWRlciBpcyBhdmFpbGFibGUnKTtcclxuICAgIGF3YWl0IHdhaXRVbnRpbEVsZW1lbnRGb3VuZChmcmFtZSwgJyNyZWd1bGFyLWxvZ2luJyk7XHJcbiAgICBkZWJ1ZygnbmF2aWdhdGUgdG8gdGhlIHBhc3N3b3JkIGxvZ2luIHRhYicpO1xyXG4gICAgYXdhaXQgY2xpY2tCdXR0b24oZnJhbWUsICcjcmVndWxhci1sb2dpbicpO1xyXG4gICAgZGVidWcoJ3dhaXQgdW50aWwgdGhlIHBhc3N3b3JkIGxvZ2luIHRhYiBpcyBhY3RpdmUnKTtcclxuICAgIGF3YWl0IHdhaXRVbnRpbEVsZW1lbnRGb3VuZChmcmFtZSwgJ3JlZ3VsYXItbG9naW4nKTtcclxuXHJcbiAgICByZXR1cm4gZnJhbWU7XHJcbiAgfTtcclxuXHJcbiAgYXN5bmMgZ2V0Q2FyZHMoKSB7XHJcbiAgICBjb25zdCBpbml0RGF0YSA9IGF3YWl0IHdhaXRVbnRpbChcclxuICAgICAgKCkgPT4gZ2V0RnJvbVNlc3Npb25TdG9yYWdlPEluaXRSZXNwb25zZT4odGhpcy5wYWdlLCAnaW5pdCcpLFxyXG4gICAgICAnZ2V0IGluaXQgZGF0YSBpbiBzZXNzaW9uIHN0b3JhZ2UnLFxyXG4gICAgICBTRVNTSU9OX0RBVEFfVElNRU9VVF9NUyxcclxuICAgICAgMjUwLFxyXG4gICAgKTtcclxuICAgIGlmICghaW5pdERhdGEpIHtcclxuICAgICAgdGhyb3cgbmV3IEVycm9yKCdjb3VsZCBub3QgZmluZCBcImluaXRcIiBkYXRhIGluIHNlc3Npb24gc3RvcmFnZScpO1xyXG4gICAgfVxyXG4gICAgcmV0dXJuIGluaXREYXRhPy5yZXN1bHQuY2FyZHMubWFwKCh7IGNhcmRVbmlxdWVJZCwgbGFzdDREaWdpdHMgfSkgPT4gKHsgY2FyZFVuaXF1ZUlkLCBsYXN0NERpZ2l0cyB9KSk7XHJcbiAgfVxyXG5cclxuICBhc3luYyBnZXRBdXRob3JpemF0aW9uSGVhZGVyKCkge1xyXG4gICAgaWYgKCF0aGlzLmF1dGhvcml6YXRpb24pIHtcclxuICAgICAgZGVidWcoJ2ZldGNoaW5nIGF1dGhvcml6YXRpb24gaGVhZGVyJyk7XHJcbiAgICAgIGNvbnN0IGF1dGhNb2R1bGUgPSBhd2FpdCB3YWl0VW50aWwoXHJcbiAgICAgICAgYXN5bmMgKCkgPT4gYXV0aE1vZHVsZU9yVW5kZWZpbmVkKGF3YWl0IGdldEZyb21TZXNzaW9uU3RvcmFnZTxBdXRoTW9kdWxlPih0aGlzLnBhZ2UsICdhdXRoLW1vZHVsZScpKSxcclxuICAgICAgICAnZ2V0IGF1dGhvcml6YXRpb24gaGVhZGVyIHdpdGggdmFsaWQgdG9rZW4gaW4gc2Vzc2lvbiBzdG9yYWdlJyxcclxuICAgICAgICBTRVNTSU9OX0RBVEFfVElNRU9VVF9NUyxcclxuICAgICAgICA1MCxcclxuICAgICAgKTtcclxuICAgICAgcmV0dXJuIGBDQUxBdXRoU2NoZW1lICR7YXV0aE1vZHVsZS5hdXRoLmNhbENvbm5lY3RUb2tlbn1gO1xyXG4gICAgfVxyXG4gICAgcmV0dXJuIHRoaXMuYXV0aG9yaXphdGlvbjtcclxuICB9XHJcblxyXG4gIGFzeW5jIGdldFhTaXRlSWQoKSB7XHJcbiAgICAvKlxyXG4gICAgICBJIGRvbid0IGtub3cgaWYgdGhlIGNvbnN0YW50IGJlbG93IHdpbGwgY2hhbmdlIGluIHRoZSBmZWF0dXJlLlxyXG4gICAgICBJZiBzbywgdXNlIHRoZSBuZXh0IGNvZGU6XHJcblxyXG4gICAgICByZXR1cm4gdGhpcy5wYWdlLmV2YWx1YXRlKCgpID0+IG5ldyBVdCgpLnhTaXRlSWQpO1xyXG5cclxuICAgICAgVG8gZ2V0IHRoZSBjbGFzc25hbWUgc2VhcmNoIGZvciAneFNpdGVJZCcgaW4gdGhlIHBhZ2Ugc291cmNlXHJcbiAgICAgIGNsYXNzIFV0IHtcclxuICAgICAgICBjb25zdHJ1Y3RvcihfZSwgb24sIHluKSB7XHJcbiAgICAgICAgICAgIHRoaXMuc3RvcmUgPSBfZSxcclxuICAgICAgICAgICAgdGhpcy5jb25maWcgPSBvbixcclxuICAgICAgICAgICAgdGhpcy5ldmVudEJ1c1NlcnZpY2UgPSB5bixcclxuICAgICAgICAgICAgdGhpcy54U2l0ZUlkID0gXCIwOTAzMTk4Ny0yNzNFLTIzMTEtOTA2Qy04QUY4NUIxN0M4RDlcIixcclxuICAgICovXHJcbiAgICByZXR1cm4gUHJvbWlzZS5yZXNvbHZlKCcwOTAzMTk4Ny0yNzNFLTIzMTEtOTA2Qy04QUY4NUIxN0M4RDknKTtcclxuICB9XHJcblxyXG4gIGdldExvZ2luT3B0aW9ucyhjcmVkZW50aWFsczogU2NyYXBlclNwZWNpZmljQ3JlZGVudGlhbHMpOiBMb2dpbk9wdGlvbnMge1xyXG4gICAgdGhpcy5hdXRoUmVxdWVzdFByb21pc2UgPSB0aGlzLnBhZ2VcclxuICAgICAgLndhaXRGb3JSZXF1ZXN0KFNTT19BVVRIT1JJWkFUSU9OX1JFUVVFU1RfRU5EUE9JTlQsIHsgdGltZW91dDogMTBfMDAwIH0pXHJcbiAgICAgIC5jYXRjaChlID0+IHtcclxuICAgICAgICBkZWJ1ZygnZXJyb3Igd2hpbGUgd2FpdGluZyBmb3IgdGhlIHRva2VuIHJlcXVlc3QnLCBlKTtcclxuICAgICAgICByZXR1cm4gdW5kZWZpbmVkO1xyXG4gICAgICB9KTtcclxuICAgIHJldHVybiB7XHJcbiAgICAgIGxvZ2luVXJsOiBgJHtMT0dJTl9VUkx9YCxcclxuICAgICAgZmllbGRzOiBjcmVhdGVMb2dpbkZpZWxkcyhjcmVkZW50aWFscyksXHJcbiAgICAgIHN1Ym1pdEJ1dHRvblNlbGVjdG9yOiAnYnV0dG9uW3R5cGU9XCJzdWJtaXRcIl0nLFxyXG4gICAgICBwb3NzaWJsZVJlc3VsdHM6IGdldFBvc3NpYmxlTG9naW5SZXN1bHRzKCksXHJcbiAgICAgIGNoZWNrUmVhZGluZXNzOiBhc3luYyAoKSA9PiB3YWl0VW50aWxFbGVtZW50Rm91bmQodGhpcy5wYWdlLCAnI2NjTG9naW5EZXNrdG9wQnRuJyksXHJcbiAgICAgIHByZUFjdGlvbjogdGhpcy5vcGVuTG9naW5Qb3B1cCxcclxuICAgICAgcG9zdEFjdGlvbjogYXN5bmMgKCkgPT4ge1xyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICBhd2FpdCB3YWl0Rm9yTmF2aWdhdGlvbih0aGlzLnBhZ2UpO1xyXG4gICAgICAgICAgY29uc3QgY3VycmVudFVybCA9IGF3YWl0IGdldEN1cnJlbnRVcmwodGhpcy5wYWdlKTtcclxuICAgICAgICAgIGlmIChjdXJyZW50VXJsLmVuZHNXaXRoKCdzaXRlLXR1dG9yaWFsJykpIHtcclxuICAgICAgICAgICAgYXdhaXQgY2xpY2tCdXR0b24odGhpcy5wYWdlLCAnYnV0dG9uLmJ0bi1jbG9zZScpO1xyXG4gICAgICAgICAgfVxyXG4gICAgICAgICAgY29uc3QgcmVxdWVzdCA9IGF3YWl0IHRoaXMuYXV0aFJlcXVlc3RQcm9taXNlO1xyXG4gICAgICAgICAgdGhpcy5hdXRob3JpemF0aW9uID0gU3RyaW5nKHJlcXVlc3Q/LmhlYWRlcnMoKS5hdXRob3JpemF0aW9uIHx8ICcnKS50cmltKCk7XHJcbiAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgY29uc3QgY3VycmVudFVybCA9IGF3YWl0IGdldEN1cnJlbnRVcmwodGhpcy5wYWdlKTtcclxuICAgICAgICAgIGlmIChjdXJyZW50VXJsLmVuZHNXaXRoKCdkYXNoYm9hcmQnKSkgcmV0dXJuO1xyXG4gICAgICAgICAgY29uc3QgcmVxdWlyZXNDaGFuZ2VQYXNzd29yZCA9IGF3YWl0IGhhc0NoYW5nZVBhc3N3b3JkRm9ybSh0aGlzLnBhZ2UpO1xyXG4gICAgICAgICAgaWYgKHJlcXVpcmVzQ2hhbmdlUGFzc3dvcmQpIHJldHVybjtcclxuICAgICAgICAgIHRocm93IGU7XHJcbiAgICAgICAgfVxyXG4gICAgICB9LFxyXG4gICAgICB1c2VyQWdlbnQ6IGFwaUhlYWRlcnNbJ1VzZXItQWdlbnQnXSxcclxuICAgIH07XHJcbiAgfVxyXG5cclxuICBwcml2YXRlIGFzeW5jIGZldGNoQ2FyZERhdGEoXHJcbiAgICBjYXJkOiB7IGNhcmRVbmlxdWVJZDogc3RyaW5nOyBsYXN0NERpZ2l0czogc3RyaW5nIH0sXHJcbiAgICBzdGFydE1vbWVudDogbW9tZW50Lk1vbWVudCxcclxuICAgIHN0YXJ0RGF0ZTogRGF0ZSxcclxuICAgIGZ1dHVyZU1vbnRoc1RvU2NyYXBlOiBudW1iZXIsXHJcbiAgICBBdXRob3JpemF0aW9uOiBzdHJpbmcsXHJcbiAgICB4U2l0ZUlkOiBzdHJpbmcsXHJcbiAgKTogUHJvbWlzZTxUcmFuc2FjdGlvbnNBY2NvdW50PiB7XHJcbiAgICBkZWJ1ZygnZmV0Y2ggZnJhbWVzIChtaXNnYXJvdCkgZm9yIGNhcmQgJXMnLCBjYXJkLmNhcmRVbmlxdWVJZCk7XHJcbiAgICBjb25zdCBmcmFtZXMgPSBhd2FpdCBmZXRjaFBvc3Q8RnJhbWVzUmVzcG9uc2U+KFxyXG4gICAgICBGUkFNRVNfUkVRVUVTVF9FTkRQT0lOVCxcclxuICAgICAgeyBjYXJkc0ZvckZyYW1lRGF0YTogW3sgY2FyZFVuaXF1ZUlkOiBjYXJkLmNhcmRVbmlxdWVJZCB9XSB9LFxyXG4gICAgICB7XHJcbiAgICAgICAgQXV0aG9yaXphdGlvbixcclxuICAgICAgICAnWC1TaXRlLUlkJzogeFNpdGVJZCxcclxuICAgICAgICAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nLFxyXG4gICAgICAgIC4uLmFwaUhlYWRlcnMsXHJcbiAgICAgIH0sXHJcbiAgICApO1xyXG5cclxuICAgIGRlYnVnKCdmcmFtZXMgcmVzcG9uc2UgZm9yIGNhcmQgJXM6ICVPJywgY2FyZC5jYXJkVW5pcXVlSWQsIGZyYW1lcyk7XHJcblxyXG4gICAgLy8gTG9vayBmb3IgY2FyZC1sZXZlbCBmcmFtZSBpbiBib3RoIGNhbElzc3VlZENhcmRzIGFuZCBiYW5rSXNzdWVkQ2FyZHNcclxuICAgIGNvbnN0IGJhbmtJc3N1ZWRGcmFtZSA9IGZyYW1lcy5yZXN1bHQ/LmJhbmtJc3N1ZWRDYXJkcz8uY2FyZExldmVsRnJhbWVzPy5maW5kKFxyXG4gICAgICAoZjogQ2FyZExldmVsRnJhbWUpID0+IGYuY2FyZFVuaXF1ZUlkID09PSBjYXJkLmNhcmRVbmlxdWVJZCxcclxuICAgICk7XHJcblxyXG4gICAgY29uc3QgY2FsSXNzdWVkRnJhbWUgPSBmcmFtZXMucmVzdWx0Py5jYWxJc3N1ZWRDYXJkcz8uY2FyZExldmVsRnJhbWVzPy5maW5kKFxyXG4gICAgICAoZjogQ2FyZExldmVsRnJhbWUpID0+IGYuY2FyZFVuaXF1ZUlkID09PSBjYXJkLmNhcmRVbmlxdWVJZCxcclxuICAgICk7XHJcblxyXG4gICAgbGV0IGZyYW1lOiBDYXJkTGV2ZWxGcmFtZSB8IHVuZGVmaW5lZDtcclxuICAgIGxldCBjYXJkVHlwZTogQ2FyZFR5cGUgPSBDYXJkVHlwZS5Db21wYW55SXNzdWVkO1xyXG4gICAgbGV0IGFjY291bnRHcm91cDogSXNzdWVkQ2FyZHNHcm91cCB8IHVuZGVmaW5lZDtcclxuXHJcbiAgICBpZiAoYmFua0lzc3VlZEZyYW1lKSB7XHJcbiAgICAgIGZyYW1lID0gYmFua0lzc3VlZEZyYW1lO1xyXG4gICAgICBjYXJkVHlwZSA9IENhcmRUeXBlLkJhbmtJc3N1ZWQ7XHJcbiAgICAgIGFjY291bnRHcm91cCA9IGZyYW1lcy5yZXN1bHQ/LmJhbmtJc3N1ZWRDYXJkcztcclxuICAgIH0gZWxzZSBpZiAoY2FsSXNzdWVkRnJhbWUpIHtcclxuICAgICAgZnJhbWUgPSBjYWxJc3N1ZWRGcmFtZTtcclxuICAgICAgY2FyZFR5cGUgPSBDYXJkVHlwZS5Db21wYW55SXNzdWVkO1xyXG4gICAgICBhY2NvdW50R3JvdXAgPSBmcmFtZXMucmVzdWx0Py5jYWxJc3N1ZWRDYXJkcztcclxuICAgIH0gZWxzZSBpZiAoZnJhbWVzLnJlc3VsdD8uYmFua0lzc3VlZENhcmRzKSB7XHJcbiAgICAgIC8vIE5vIGNhcmQtbGV2ZWwgZnJhbWUgZm91bmQsIGJ1dCBhY2NvdW50IGhhcyBiYW5rSXNzdWVkQ2FyZHMgZGF0YVxyXG4gICAgICBjYXJkVHlwZSA9IENhcmRUeXBlLkJhbmtJc3N1ZWQ7XHJcbiAgICAgIGFjY291bnRHcm91cCA9IGZyYW1lcy5yZXN1bHQuYmFua0lzc3VlZENhcmRzO1xyXG4gICAgfSBlbHNlIGlmIChmcmFtZXMucmVzdWx0Py5jYWxJc3N1ZWRDYXJkcykge1xyXG4gICAgICAvLyBObyBjYXJkLWxldmVsIGZyYW1lIGZvdW5kLCBidXQgYWNjb3VudCBoYXMgY2FsSXNzdWVkQ2FyZHMgZGF0YVxyXG4gICAgICBjYXJkVHlwZSA9IENhcmRUeXBlLkNvbXBhbnlJc3N1ZWQ7XHJcbiAgICAgIGFjY291bnRHcm91cCA9IGZyYW1lcy5yZXN1bHQuY2FsSXNzdWVkQ2FyZHM7XHJcbiAgICB9XHJcblxyXG4gICAgZGVidWcoJ3NlYXJjaGluZyBmb3IgZnJhbWUgZm9yIGNhcmQgJXMsIGZvdW5kOiAlTycsIGNhcmQuY2FyZFVuaXF1ZUlkLCBmcmFtZSk7XHJcbiAgICBkZWJ1ZygnY2FyZCB0eXBlIGZvciBjYXJkICVzOiAlcycsIGNhcmQuY2FyZFVuaXF1ZUlkLCBjYXJkVHlwZSk7XHJcblxyXG4gICAgY29uc3QgYmFsYW5jZURhdGU6IHN0cmluZyB8IG51bGwgfCB1bmRlZmluZWQgPSBmcmFtZT8ubmV4dERlYml0RGF0ZSA/PyBhY2NvdW50R3JvdXA/Lm5leHRUb3RhbERlYml0RGF0ZUZvckFjY291bnQ7XHJcblxyXG4gICAgY29uc3QgZmluYWxNb250aFRvRmV0Y2hNb21lbnQgPSBtb21lbnQoKS5hZGQoZnV0dXJlTW9udGhzVG9TY3JhcGUsICdtb250aCcpO1xyXG4gICAgY29uc3QgbW9udGhzID0gZmluYWxNb250aFRvRmV0Y2hNb21lbnQuZGlmZihzdGFydE1vbWVudCwgJ21vbnRocycpO1xyXG4gICAgY29uc3QgYWxsTW9udGhzRGF0YTogQ2FyZFRyYW5zYWN0aW9uRGV0YWlsc1tdID0gW107XHJcblxyXG4gICAgZGVidWcoYGZldGNoIHBlbmRpbmcgdHJhbnNhY3Rpb25zIGZvciBjYXJkICR7Y2FyZC5jYXJkVW5pcXVlSWR9YCk7XHJcbiAgICBsZXQgcGVuZGluZ0RhdGEgPSBhd2FpdCBmZXRjaFBvc3QoXHJcbiAgICAgIFBFTkRJTkdfVFJBTlNBQ1RJT05TX1JFUVVFU1RfRU5EUE9JTlQsXHJcbiAgICAgIHsgY2FyZFVuaXF1ZUlEQXJyYXk6IFtjYXJkLmNhcmRVbmlxdWVJZF0gfSxcclxuICAgICAge1xyXG4gICAgICAgIEF1dGhvcml6YXRpb24sXHJcbiAgICAgICAgJ1gtU2l0ZS1JZCc6IHhTaXRlSWQsXHJcbiAgICAgICAgJ0NvbnRlbnQtVHlwZSc6ICdhcHBsaWNhdGlvbi9qc29uJyxcclxuICAgICAgICAuLi5hcGlIZWFkZXJzLFxyXG4gICAgICB9LFxyXG4gICAgKTtcclxuXHJcbiAgICBkZWJ1ZyhgZmV0Y2ggY29tcGxldGVkIHRyYW5zYWN0aW9ucyBmb3IgY2FyZCAke2NhcmQuY2FyZFVuaXF1ZUlkfWApO1xyXG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPD0gbW9udGhzOyBpKyspIHtcclxuICAgICAgY29uc3QgbW9udGggPSBmaW5hbE1vbnRoVG9GZXRjaE1vbWVudC5jbG9uZSgpLnN1YnRyYWN0KGksICdtb250aHMnKTtcclxuICAgICAgY29uc3QgbW9udGhEYXRhID0gYXdhaXQgZmV0Y2hQb3N0KFxyXG4gICAgICAgIFRSQU5TQUNUSU9OU19SRVFVRVNUX0VORFBPSU5ULFxyXG4gICAgICAgIHsgY2FyZFVuaXF1ZUlkOiBjYXJkLmNhcmRVbmlxdWVJZCwgbW9udGg6IG1vbnRoLmZvcm1hdCgnTScpLCB5ZWFyOiBtb250aC5mb3JtYXQoJ1lZWVknKSB9LFxyXG4gICAgICAgIHtcclxuICAgICAgICAgIEF1dGhvcml6YXRpb24sXHJcbiAgICAgICAgICAnWC1TaXRlLUlkJzogeFNpdGVJZCxcclxuICAgICAgICAgICdDb250ZW50LVR5cGUnOiAnYXBwbGljYXRpb24vanNvbicsXHJcbiAgICAgICAgICAuLi5hcGlIZWFkZXJzLFxyXG4gICAgICAgIH0sXHJcbiAgICAgICk7XHJcblxyXG4gICAgICBpZiAobW9udGhEYXRhPy5zdGF0dXNDb2RlICE9PSAxKVxyXG4gICAgICAgIHRocm93IG5ldyBFcnJvcihcclxuICAgICAgICAgIGBmYWlsZWQgdG8gZmV0Y2ggdHJhbnNhY3Rpb25zIGZvciBjYXJkICR7Y2FyZC5sYXN0NERpZ2l0c30uIE1lc3NhZ2U6ICR7bW9udGhEYXRhPy50aXRsZSB8fCAnJ31gLFxyXG4gICAgICAgICk7XHJcblxyXG4gICAgICBpZiAoIWlzQ2FyZFRyYW5zYWN0aW9uRGV0YWlscyhtb250aERhdGEpKSB7XHJcbiAgICAgICAgdGhyb3cgbmV3IEVycm9yKCdtb250aERhdGEgaXMgbm90IG9mIHR5cGUgQ2FyZFRyYW5zYWN0aW9uRGV0YWlscycpO1xyXG4gICAgICB9XHJcblxyXG4gICAgICBhbGxNb250aHNEYXRhLnB1c2gobW9udGhEYXRhKTtcclxuICAgIH1cclxuXHJcbiAgICBpZiAocGVuZGluZ0RhdGE/LnN0YXR1c0NvZGUgIT09IDEgJiYgcGVuZGluZ0RhdGE/LnN0YXR1c0NvZGUgIT09IDk2KSB7XHJcbiAgICAgIGRlYnVnKGBmYWlsZWQgdG8gZmV0Y2ggcGVuZGluZyB0cmFuc2FjdGlvbnMgZm9yIGNhcmQgJHtjYXJkLmxhc3Q0RGlnaXRzfS4gTWVzc2FnZTogJHtwZW5kaW5nRGF0YT8udGl0bGUgfHwgJyd9YCk7XHJcbiAgICAgIHBlbmRpbmdEYXRhID0gbnVsbDtcclxuICAgIH0gZWxzZSBpZiAoIWlzQ2FyZFBlbmRpbmdUcmFuc2FjdGlvbkRldGFpbHMocGVuZGluZ0RhdGEpKSB7XHJcbiAgICAgIGRlYnVnKCdwZW5kaW5nRGF0YSBpcyBub3Qgb2YgdHlwZSBDYXJkVHJhbnNhY3Rpb25EZXRhaWxzJyk7XHJcbiAgICAgIHBlbmRpbmdEYXRhID0gbnVsbDtcclxuICAgIH1cclxuXHJcbiAgICBjb25zdCB0cmFuc2FjdGlvbnMgPSBjb252ZXJ0UGFyc2VkRGF0YVRvVHJhbnNhY3Rpb25zKGFsbE1vbnRoc0RhdGEsIHBlbmRpbmdEYXRhLCB0aGlzLm9wdGlvbnMpO1xyXG5cclxuICAgIGRlYnVnKCdmaWx0ZXIgb3V0IG9sZCB0cmFuc2FjdGlvbnMnKTtcclxuICAgIGNvbnN0IHR4bnMgPVxyXG4gICAgICAodGhpcy5vcHRpb25zLm91dHB1dERhdGE/LmVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZSA/PyB0cnVlKVxyXG4gICAgICAgID8gZmlsdGVyT2xkVHJhbnNhY3Rpb25zKHRyYW5zYWN0aW9ucywgbW9tZW50KHN0YXJ0RGF0ZSksIHRoaXMub3B0aW9ucy5jb21iaW5lSW5zdGFsbG1lbnRzIHx8IGZhbHNlKVxyXG4gICAgICAgIDogdHJhbnNhY3Rpb25zO1xyXG5cclxuICAgIGNvbnN0IGJhbGFuY2VBbW91bnQgPSBnZXRCYWxhbmNlQW1vdW50KGZyYW1lLCBhY2NvdW50R3JvdXApO1xyXG5cclxuICAgIGNvbnN0IHJlc3VsdDogVHJhbnNhY3Rpb25zQWNjb3VudCA9IHtcclxuICAgICAgdHhucyxcclxuICAgICAgYmFsYW5jZTogYmFsYW5jZUFtb3VudCAhPSBudWxsID8gLWJhbGFuY2VBbW91bnQgOiB1bmRlZmluZWQsXHJcbiAgICAgIGJhbGFuY2VEYXRlOiBiYWxhbmNlRGF0ZSAhPSBudWxsID8gYmFsYW5jZURhdGUgOiB1bmRlZmluZWQsXHJcbiAgICAgIGFjY291bnROdW1iZXI6IGNhcmQubGFzdDREaWdpdHMsXHJcbiAgICAgIGNhcmRUeXBlLFxyXG4gICAgICBjYXJkRnJhbWU6IGFjY291bnRHcm91cD8uZnJhbWVMaW1pdEZvckNhcmRBbW91bnQsXHJcbiAgICB9O1xyXG5cclxuICAgIHJldHVybiByZXN1bHQ7XHJcbiAgfVxyXG5cclxuICBhc3luYyBmZXRjaERhdGEoKTogUHJvbWlzZTxTY3JhcGVyU2NyYXBpbmdSZXN1bHQ+IHtcclxuICAgIGNvbnN0IGRlZmF1bHRTdGFydE1vbWVudCA9IG1vbWVudCgpLnN1YnRyYWN0KDEsICd5ZWFycycpLnN1YnRyYWN0KDYsICdtb250aHMnKS5hZGQoMSwgJ2RheScpO1xyXG4gICAgY29uc3Qgc3RhcnREYXRlID0gdGhpcy5vcHRpb25zLnN0YXJ0RGF0ZSB8fCBkZWZhdWx0U3RhcnRNb21lbnQudG9EYXRlKCk7XHJcbiAgICBjb25zdCBzdGFydE1vbWVudCA9IG1vbWVudC5tYXgoZGVmYXVsdFN0YXJ0TW9tZW50LCBtb21lbnQoc3RhcnREYXRlKSk7XHJcbiAgICBkZWJ1ZyhgZmV0Y2ggdHJhbnNhY3Rpb25zIHN0YXJ0aW5nICR7c3RhcnRNb21lbnQuZm9ybWF0KCl9YCk7XHJcblxyXG4gICAgY29uc3QgW2NhcmRzLCB4U2l0ZUlkLCBBdXRob3JpemF0aW9uXSA9IGF3YWl0IFByb21pc2UuYWxsKFtcclxuICAgICAgdGhpcy5nZXRDYXJkcygpLFxyXG4gICAgICB0aGlzLmdldFhTaXRlSWQoKSxcclxuICAgICAgdGhpcy5nZXRBdXRob3JpemF0aW9uSGVhZGVyKCksXHJcbiAgICBdKTtcclxuXHJcbiAgICBjb25zdCBmdXR1cmVNb250aHNUb1NjcmFwZSA9IHRoaXMub3B0aW9ucy5mdXR1cmVNb250aHNUb1NjcmFwZSA/PyAxO1xyXG5cclxuICAgIGNvbnN0IGFjY291bnRzID0gYXdhaXQgUHJvbWlzZS5hbGwoXHJcbiAgICAgIGNhcmRzLm1hcChjYXJkID0+IHRoaXMuZmV0Y2hDYXJkRGF0YShjYXJkLCBzdGFydE1vbWVudCwgc3RhcnREYXRlLCBmdXR1cmVNb250aHNUb1NjcmFwZSwgQXV0aG9yaXphdGlvbiwgeFNpdGVJZCkpLFxyXG4gICAgKTtcclxuXHJcbiAgICBkZWJ1ZygncmV0dXJuIHRoZSBzY3JhcGVkIGFjY291bnRzJyk7XHJcblxyXG4gICAgZGVidWcoSlNPTi5zdHJpbmdpZnkoYWNjb3VudHMsIG51bGwsIDIpKTtcclxuICAgIHJldHVybiB7XHJcbiAgICAgIHN1Y2Nlc3M6IHRydWUsXHJcbiAgICAgIGFjY291bnRzLFxyXG4gICAgfTtcclxuICB9XHJcbn1cclxuXHJcbmV4cG9ydCBkZWZhdWx0IFZpc2FDYWxTY3JhcGVyO1xyXG4iXSwibWFwcGluZ3MiOiI7Ozs7OztBQUFBLElBQUFBLE9BQUEsR0FBQUMsc0JBQUEsQ0FBQUMsT0FBQTtBQUVBLElBQUFDLE1BQUEsR0FBQUQsT0FBQTtBQUNBLElBQUFFLHFCQUFBLEdBQUFGLE9BQUE7QUFDQSxJQUFBRyxNQUFBLEdBQUFILE9BQUE7QUFDQSxJQUFBSSxXQUFBLEdBQUFKLE9BQUE7QUFDQSxJQUFBSyxRQUFBLEdBQUFMLE9BQUE7QUFDQSxJQUFBTSxhQUFBLEdBQUFOLE9BQUE7QUFDQSxJQUFBTyxRQUFBLEdBQUFQLE9BQUE7QUFDQSxJQUFBUSxjQUFBLEdBQUFSLE9BQUE7QUFPQSxJQUFBUyx1QkFBQSxHQUFBVCxPQUFBO0FBQXNHLFNBQUFELHVCQUFBVyxDQUFBLFdBQUFBLENBQUEsSUFBQUEsQ0FBQSxDQUFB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