"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
exports.getMemo = getMemo;
var _moment = _interopRequireDefault(require("moment"));
var _constants = require("../constants");
var _dates = _interopRequireDefault(require("../helpers/dates"));
var _debug = require("../helpers/debug");
var _fetch = require("../helpers/fetch");
var _transactions = require("../helpers/transactions");
var _transactions2 = require("../transactions");
var _baseScraperWithBrowser = require("./base-scraper-with-browser");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
const debug = (0, _debug.getDebug)('max');
const BASE_API_ACTIONS_URL = 'https://onlinelcapi.max.co.il';
const HOME_PAGE_DATA_URL = `${BASE_API_ACTIONS_URL}/api/registered/getHomePageData`;
const LOGIN_URL = `${BASE_API_ACTIONS_URL}/api/registered/clientcontext`;
var MaxPlanName = /*#__PURE__*/function (MaxPlanName) {
  MaxPlanName["Normal"] = "\u05E8\u05D2\u05D9\u05DC\u05D4";
  MaxPlanName["ImmediateCharge"] = "\u05D7\u05D9\u05D5\u05D1 \u05E2\u05E1\u05E7\u05D5\u05EA \u05DE\u05D9\u05D9\u05D3\u05D9";
  MaxPlanName["InternetShopping"] = "\u05D0\u05D9\u05E0\u05D8\u05E8\u05E0\u05D8/\u05D7\u05D5\"\u05DC";
  MaxPlanName["Installments"] = "\u05EA\u05E9\u05DC\u05D5\u05DE\u05D9\u05DD";
  MaxPlanName["MonthlyCharge"] = "\u05D7\u05D9\u05D5\u05D1 \u05D7\u05D5\u05D3\u05E9\u05D9";
  MaxPlanName["OneMonthPostponed"] = "\u05D3\u05D7\u05D5\u05D9 \u05D7\u05D5\u05D3\u05E9";
  MaxPlanName["MonthlyPostponed"] = "\u05D3\u05D7\u05D5\u05D9 \u05DC\u05D7\u05D9\u05D5\u05D1 \u05D4\u05D7\u05D5\u05D3\u05E9\u05D9";
  MaxPlanName["MonthlyPayment"] = "\u05EA\u05E9\u05DC\u05D5\u05DD \u05D7\u05D5\u05D3\u05E9\u05D9";
  MaxPlanName["FuturePurchaseFinancing"] = "\u05DE\u05D9\u05DE\u05D5\u05DF \u05DC\u05E8\u05DB\u05D9\u05E9\u05D4 \u05E2\u05EA\u05D9\u05D3\u05D9\u05EA";
  MaxPlanName["MonthlyPostponedInstallments"] = "\u05D3\u05D7\u05D5\u05D9 \u05D7\u05D5\u05D3\u05E9 \u05EA\u05E9\u05DC\u05D5\u05DE\u05D9\u05DD";
  MaxPlanName["ThirtyDaysPlus"] = "\u05E2\u05E1\u05E7\u05EA 30 \u05E4\u05DC\u05D5\u05E1";
  MaxPlanName["TwoMonthsPostponed"] = "\u05D3\u05D7\u05D5\u05D9 \u05D7\u05D5\u05D3\u05E9\u05D9\u05D9\u05DD";
  MaxPlanName["TwoMonthsPostponed2"] = "\u05D3\u05D7\u05D5\u05D9 2 \u05D7' \u05EA\u05E9\u05DC\u05D5\u05DE\u05D9\u05DD";
  MaxPlanName["MonthlyChargePlusInterest"] = "\u05D7\u05D5\u05D3\u05E9\u05D9 + \u05E8\u05D9\u05D1\u05D9\u05EA";
  MaxPlanName["Credit"] = "\u05E7\u05E8\u05D3\u05D9\u05D8";
  MaxPlanName["CreditOutsideTheLimit"] = "\u05E7\u05E8\u05D3\u05D9\u05D8-\u05DE\u05D7\u05D5\u05E5 \u05DC\u05DE\u05E1\u05D2\u05E8\u05EA";
  MaxPlanName["AccumulatingBasket"] = "\u05E1\u05DC \u05DE\u05E6\u05D8\u05D1\u05E8";
  MaxPlanName["PostponedTransactionInstallments"] = "\u05E4\u05E8\u05D9\u05E1\u05EA \u05D4\u05E2\u05E1\u05E7\u05D4 \u05D4\u05D3\u05D7\u05D5\u05D9\u05D4";
  MaxPlanName["ReplacementCard"] = "\u05DB\u05E8\u05D8\u05D9\u05E1 \u05D7\u05DC\u05D9\u05E4\u05D9";
  MaxPlanName["EarlyRepayment"] = "\u05E4\u05E8\u05E2\u05D5\u05DF \u05DE\u05D5\u05E7\u05D3\u05DD";
  MaxPlanName["MonthlyCardFee"] = "\u05D3\u05DE\u05D9 \u05DB\u05E8\u05D8\u05D9\u05E1";
  MaxPlanName["CurrencyPocket"] = "\u05D7\u05D9\u05D5\u05D1 \u05D0\u05E8\u05E0\u05E7 \u05DE\u05D8\u05D7";
  MaxPlanName["MonthlyChargeDistribution"] = "\u05D7\u05DC\u05D5\u05E7\u05EA \u05D7\u05D9\u05D5\u05D1 \u05D7\u05D5\u05D3\u05E9\u05D9";
  return MaxPlanName;
}(MaxPlanName || {});
const categories = new Map();
function getTransactionsUrl(monthMoment) {
  const month = monthMoment.month() + 1;
  const year = monthMoment.year();
  const date = `${year}-${month}-01`;

  /**
   * url explanation:
   * userIndex: -1 for all account owners
   * cardIndex: -1 for all cards under the account
   * all other query params are static, beside the date which changes for request per month
   */
  const url = new URL(`${BASE_API_ACTIONS_URL}/api/registered/transactionDetails/getTransactionsAndGraphs`);
  url.searchParams.set('filterData', `{"userIndex":-1,"cardIndex":-1,"monthView":true,"date":"${date}","dates":{"startDate":"0","endDate":"0"},"bankAccount":{"bankAccountIndex":-1,"cards":null}}`);
  url.searchParams.set('firstCallCardIndex', '-1');
  return url.toString();
}
async function loadHomePageData(page) {
  debug('Loading home page data for card balances');
  const res = await (0, _fetch.fetchGetWithinPage)(page, HOME_PAGE_DATA_URL);
  const cardMap = new Map();
  if (res?.Result?.UserCards?.Cards) {
    for (const card of res.Result.UserCards.Cards) {
      cardMap.set(card.Last4Digits, card);
    }
  }
  return cardMap;
}
function getCardBalance(card) {
  if (card.CreditLimit == null || card.OpenToBuy == null) return undefined;
  const balance = -(card.CreditLimit - card.OpenToBuy);
  return Math.round(balance * 100) / 100;
}
function getCardBalanceDate(card) {
  const shekelEntry = card.CycleSummary?.find(entry => entry.CurrencySymbol.includes('₪'));
  return shekelEntry ? shekelEntry.Date : undefined;
}
async function loadCategories(page) {
  debug('Loading categories');
  const res = await (0, _fetch.fetchGetWithinPage)(page, `${BASE_API_ACTIONS_URL}/api/contents/getCategories`);
  if (res && Array.isArray(res.result)) {
    debug(`${res.result.length} categories loaded`);
    res.result?.forEach(({
      id,
      name
    }) => categories.set(id, name));
  }
}
function getTransactionType(planName, planTypeId) {
  const cleanedUpTxnTypeStr = planName.replace('\t', ' ').trim();
  switch (cleanedUpTxnTypeStr) {
    case MaxPlanName.ImmediateCharge:
    case MaxPlanName.Normal:
    case MaxPlanName.MonthlyCharge:
    case MaxPlanName.OneMonthPostponed:
    case MaxPlanName.MonthlyPostponed:
    case MaxPlanName.FuturePurchaseFinancing:
    case MaxPlanName.MonthlyPayment:
    case MaxPlanName.MonthlyPostponedInstallments:
    case MaxPlanName.ThirtyDaysPlus:
    case MaxPlanName.TwoMonthsPostponed:
    case MaxPlanName.TwoMonthsPostponed2:
    case MaxPlanName.AccumulatingBasket:
    case MaxPlanName.InternetShopping:
    case MaxPlanName.MonthlyChargePlusInterest:
    case MaxPlanName.PostponedTransactionInstallments:
    case MaxPlanName.ReplacementCard:
    case MaxPlanName.EarlyRepayment:
    case MaxPlanName.MonthlyCardFee:
    case MaxPlanName.CurrencyPocket:
    case MaxPlanName.MonthlyChargeDistribution:
      return _transactions2.TransactionTypes.Normal;
    case MaxPlanName.Installments:
    case MaxPlanName.Credit:
    case MaxPlanName.CreditOutsideTheLimit:
      return _transactions2.TransactionTypes.Installments;
    default:
      switch (planTypeId) {
        case 2:
        case 3:
          return _transactions2.TransactionTypes.Installments;
        case 5:
          return _transactions2.TransactionTypes.Normal;
        default:
          throw new Error(`Unknown transaction type ${cleanedUpTxnTypeStr}`);
      }
  }
}
function getInstallmentsInfo(comments) {
  if (!comments) {
    return undefined;
  }
  const matches = comments.match(/\d+/g);
  if (!matches || matches.length < 2) {
    return undefined;
  }
  return {
    number: parseInt(matches[0], 10),
    total: parseInt(matches[1], 10)
  };
}
function getChargedCurrency(currencyId) {
  switch (currencyId) {
    case 376:
      return _constants.SHEKEL_CURRENCY;
    case 840:
      return _constants.DOLLAR_CURRENCY;
    case 978:
      return _constants.EURO_CURRENCY;
    default:
      return undefined;
  }
}
function getMemo({
  comments,
  fundsTransferReceiverOrTransfer,
  fundsTransferComment,
  promotionClub,
  promotionAmount
}) {
  let memo = comments;
  if (fundsTransferReceiverOrTransfer) {
    memo = comments ? `${comments} ${fundsTransferReceiverOrTransfer}` : fundsTransferReceiverOrTransfer;
    memo = fundsTransferComment ? `${memo}: ${fundsTransferComment}` : memo;
  }
  const promotion = [promotionClub, promotionAmount].filter(value => value != null && value !== '').join(': ');
  return promotion ? [memo, promotion].filter(Boolean).join(' | ') : memo;
}
function mapTransaction(rawTransaction, options) {
  const isPending = rawTransaction.paymentDate === null;
  const processedDate = (0, _moment.default)(isPending ? rawTransaction.purchaseDate : rawTransaction.paymentDate).toISOString();
  const status = isPending ? _transactions2.TransactionStatuses.Pending : _transactions2.TransactionStatuses.Completed;
  const installments = getInstallmentsInfo(rawTransaction.comments);
  const identifier = installments ? `${rawTransaction.dealData?.arn}_${installments.number}` : rawTransaction.dealData?.arn;
  const result = {
    type: getTransactionType(rawTransaction.planName, rawTransaction.planTypeId),
    date: (0, _moment.default)(rawTransaction.purchaseDate).toISOString(),
    processedDate,
    originalAmount: -rawTransaction.originalAmount,
    originalCurrency: rawTransaction.originalCurrency,
    chargedAmount: -rawTransaction.actualPaymentAmount,
    chargedCurrency: getChargedCurrency(rawTransaction.paymentCurrency),
    description: rawTransaction.merchantName.trim(),
    memo: getMemo(rawTransaction),
    category: categories.get(rawTransaction?.categoryId),
    installments,
    identifier,
    status
  };
  if (options?.includeRawTransaction) {
    result.rawTransaction = (0, _transactions.getRawTransaction)(rawTransaction);
  }
  return result;
}
async function fetchTransactionsForMonth(page, monthMoment, options) {
  const url = getTransactionsUrl(monthMoment);
  const data = await (0, _fetch.fetchGetWithinPage)(page, url);
  const transactionsByAccount = {};
  if (!data || !data.result) return transactionsByAccount;
  data.result.transactions
  // Filter out non-transactions without a plan type, e.g. summary rows
  .filter(transaction => !!transaction.planName).forEach(transaction => {
    if (!transactionsByAccount[transaction.shortCardNumber]) {
      transactionsByAccount[transaction.shortCardNumber] = [];
    }
    const mappedTransaction = mapTransaction(transaction, options);
    transactionsByAccount[transaction.shortCardNumber].push(mappedTransaction);
  });
  return transactionsByAccount;
}
function addResult(allResults, result) {
  const clonedResults = {
    ...allResults
  };
  Object.keys(result).forEach(accountNumber => {
    if (!clonedResults[accountNumber]) {
      clonedResults[accountNumber] = [];
    }
    clonedResults[accountNumber].push(...result[accountNumber]);
  });
  return clonedResults;
}
function prepareTransactions(txns, startMoment, combineInstallments, enableTransactionsFilterByDate) {
  let clonedTxns = Array.from(txns);
  if (!combineInstallments) {
    clonedTxns = (0, _transactions.fixInstallments)(clonedTxns);
  }
  clonedTxns = (0, _transactions.sortTransactionsByDate)(clonedTxns);
  clonedTxns = enableTransactionsFilterByDate ? (0, _transactions.filterOldTransactions)(clonedTxns, startMoment, combineInstallments || false) : clonedTxns;
  return clonedTxns;
}
async function fetchTransactions(page, options) {
  const futureMonthsToScrape = options.futureMonthsToScrape ?? 1;
  const defaultStartMoment = (0, _moment.default)().subtract(1, 'years');
  const startMomentLimit = (0, _moment.default)().subtract(4, 'years');
  const startDate = options.startDate || defaultStartMoment.toDate();
  const startMoment = _moment.default.max(startMomentLimit, (0, _moment.default)(startDate));
  const allMonths = (0, _dates.default)(startMoment, futureMonthsToScrape);
  await loadCategories(page);
  const homePageCards = await loadHomePageData(page);
  let allResults = {};
  for (let i = 0; i < allMonths.length; i += 1) {
    const result = await fetchTransactionsForMonth(page, allMonths[i], options);
    allResults = addResult(allResults, result);
  }
  Object.keys(allResults).forEach(accountNumber => {
    let txns = allResults[accountNumber];
    txns = prepareTransactions(txns, startMoment, options.combineInstallments || false, options.outputData?.enableTransactionsFilterByDate ?? true);
    allResults[accountNumber] = txns;
  });
  return {
    allResults,
    homePageCards
  };
}
class MaxScraper extends _baseScraperWithBrowser.BaseScraperWithBrowser {
  getLoginOptions(credentials) {
    let version = '';
    let loginResult;
    return {
      loginUrl: LOGIN_URL,
      fields: [],
      checkReadiness: async () => {
        const context = await this.page.evaluate(() => {
          try {
            const body = JSON.parse(document.querySelector('pre')?.textContent || document.body.innerText);
            return {
              code: body.ReturnCode,
              authenticated: body.Result?.IsAuthenticated,
              version: body.Result?.Version
            };
          } catch {
            return null;
          }
        });
        if (context?.code !== 0 || typeof context.authenticated !== 'boolean') {
          throw new Error('Max API login bootstrap is unavailable or blocked');
        }
        version = context.version || '';
      },
      submitButtonSelector: async () => {
        loginResult = await this.page.evaluate(async ({
          baseUrl,
          credentials,
          version
        }) => {
          let token = null;
          let sessionId = crypto.randomUUID();
          const correlationId = crypto.randomUUID();
          async function post(path, body) {
            const headers = {
              'Content-Type': 'application/json',
              SID: sessionId,
              CID: correlationId,
              URF: '',
              CAV: version
            };
            const xsrf = document.cookie.split('; ').find(cookie => cookie.startsWith('OnlineLC-XSRF-TOKEN='));
            if (xsrf) headers['X-OnlineLC-XSRF-TOKEN'] = xsrf.slice('OnlineLC-XSRF-TOKEN='.length);
            if (token) headers.Authorization = `Bearer ${token}`;
            const response = await fetch(`${baseUrl}/api/login/${path}`, {
              method: 'POST',
              credentials: 'include',
              redirect: 'error',
              headers,
              body: JSON.stringify(body)
            });
            if (!response.ok) throw new Error(`Max API login request failed (${response.status})`);
            token = response.headers.get('Token');
            if (response.status === 204) return null;
            if (!response.headers.get('Content-Type')?.includes('application/json')) {
              throw new Error('Max API login returned a non-JSON response or challenge');
            }
            return response.json();
          }
          await post('logoff', {
            logoff: true
          });
          sessionId = crypto.randomUUID();
          const response = await post('login', {
            username: credentials.username,
            password: credentials.password,
            id: null
          });
          return {
            code: response.ReturnCode,
            status: response.Result?.LoginStatus
          };
        }, {
          baseUrl: BASE_API_ACTIONS_URL,
          credentials,
          version
        });
      },
      postAction: async () => {},
      possibleResults: {
        [_baseScraperWithBrowser.LoginResults.Success]: [() => Promise.resolve(loginResult?.code === 0 && loginResult.status === 0)],
        [_baseScraperWithBrowser.LoginResults.ChangePassword]: [() => Promise.resolve(loginResult?.status === 1)],
        [_baseScraperWithBrowser.LoginResults.UnknownError]: [() => Promise.resolve(true)]
      },
      waitUntil: 'domcontentloaded'
    };
  }
  async fetchData() {
    const {
      allResults,
      homePageCards
    } = await fetchTransactions(this.page, this.options);
    const accounts = Object.keys(allResults).map(accountNumber => {
      const card = homePageCards.get(accountNumber);
      return {
        accountNumber,
        txns: allResults[accountNumber],
        balance: card ? getCardBalance(card) : undefined,
        balanceDate: card ? getCardBalanceDate(card) : undefined,
        cardFrame: card?.CreditLimit ?? undefined
      };
    });
    return {
      success: true,
      accounts
    };
  }
}
var _default = exports.default = MaxScraper;
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfbW9tZW50IiwiX2ludGVyb3BSZXF1aXJlRGVmYXVsdCIsInJlcXVpcmUiLCJfY29uc3RhbnRzIiwiX2RhdGVzIiwiX2RlYnVnIiwiX2ZldGNoIiwiX3RyYW5zYWN0aW9ucyIsIl90cmFuc2FjdGlvbnMyIiwiX2Jhc2VTY3JhcGVyV2l0aEJyb3dzZXIiLCJlIiwiX19lc01vZHVsZSIsImRlZmF1bHQiLCJkZWJ1ZyIsImdldERlYnVnIiwiQkFTRV9BUElfQUNUSU9OU19VUkwiLCJIT01FX1BBR0VfREFUQV9VUkwiLCJMT0dJTl9VUkwiLCJNYXhQbGFuTmFtZSIsImNhdGVnb3JpZXMiLCJNYXAiLCJnZXRUcmFuc2FjdGlvbnNVcmwiLCJtb250aE1vbWVudCIsIm1vbnRoIiwieWVhciIsImRhdGUiLCJ1cmwiLCJVUkwiLCJzZWFyY2hQYXJhbXMiLCJzZXQiLCJ0b1N0cmluZyIsImxvYWRIb21lUGFnZURhdGEiLCJwYWdlIiwicmVzIiwiZmV0Y2hHZXRXaXRoaW5QYWdlIiwiY2FyZE1hcCIsIlJlc3VsdCIsIlVzZXJDYXJkcyIsIkNhcmRzIiwiY2FyZCIsIkxhc3Q0RGlnaXRzIiwiZ2V0Q2FyZEJhbGFuY2UiLCJDcmVkaXRMaW1pdCIsIk9wZW5Ub0J1eSIsInVuZGVmaW5lZCIsImJhbGFuY2UiLCJNYXRoIiwicm91bmQiLCJnZXRDYXJkQmFsYW5jZURhdGUiLCJzaGVrZWxFbnRyeSIsIkN5Y2xlU3VtbWFyeSIsImZpbmQiLCJlbnRyeSIsIkN1cnJlbmN5U3ltYm9sIiwiaW5jbHVkZXMiLCJEYXRlIiwibG9hZENhdGVnb3JpZXMiLCJBcnJheSIsImlzQXJyYXkiLCJyZXN1bHQiLCJsZW5ndGgiLCJmb3JFYWNoIiwiaWQiLCJuYW1lIiwiZ2V0VHJhbnNhY3Rpb25UeXBlIiwicGxhbk5hbWUiLCJwbGFuVHlwZUlkIiwiY2xlYW5lZFVwVHhuVHlwZVN0ciIsInJlcGxhY2UiLCJ0cmltIiwiSW1tZWRpYXRlQ2hhcmdlIiwiTm9ybWFsIiwiTW9udGhseUNoYXJnZSIsIk9uZU1vbnRoUG9zdHBvbmVkIiwiTW9udGhseVBvc3Rwb25lZCIsIkZ1dHVyZVB1cmNoYXNlRmluYW5jaW5nIiwiTW9udGhseVBheW1lbnQiLCJNb250aGx5UG9zdHBvbmVkSW5zdGFsbG1lbnRzIiwiVGhpcnR5RGF5c1BsdXMiLCJUd29Nb250aHNQb3N0cG9uZWQiLCJUd29Nb250aHNQb3N0cG9uZWQyIiwiQWNjdW11bGF0aW5nQmFza2V0IiwiSW50ZXJuZXRTaG9wcGluZyIsIk1vbnRobHlDaGFyZ2VQbHVzSW50ZXJlc3QiLCJQb3N0cG9uZWRUcmFuc2FjdGlvbkluc3RhbGxtZW50cyIsIlJlcGxhY2VtZW50Q2FyZCIsIkVhcmx5UmVwYXltZW50IiwiTW9udGhseUNhcmRGZWUiLCJDdXJyZW5jeVBvY2tldCIsIk1vbnRobHlDaGFyZ2VEaXN0cmlidXRpb24iLCJUcmFuc2FjdGlvblR5cGVzIiwiSW5zdGFsbG1lbnRzIiwiQ3JlZGl0IiwiQ3JlZGl0T3V0c2lkZVRoZUxpbWl0IiwiRXJyb3IiLCJnZXRJbnN0YWxsbWVudHNJbmZvIiwiY29tbWVudHMiLCJtYXRjaGVzIiwibWF0Y2giLCJudW1iZXIiLCJwYXJzZUludCIsInRvdGFsIiwiZ2V0Q2hhcmdlZEN1cnJlbmN5IiwiY3VycmVuY3lJZCIsIlNIRUtFTF9DVVJSRU5DWSIsIkRPTExBUl9DVVJSRU5DWSIsIkVVUk9fQ1VSUkVOQ1kiLCJnZXRNZW1vIiwiZnVuZHNUcmFuc2ZlclJlY2VpdmVyT3JUcmFuc2ZlciIsImZ1bmRzVHJhbnNmZXJDb21tZW50IiwicHJvbW90aW9uQ2x1YiIsInByb21vdGlvbkFtb3VudCIsIm1lbW8iLCJwcm9tb3Rpb24iLCJmaWx0ZXIiLCJ2YWx1ZSIsImpvaW4iLCJCb29sZWFuIiwibWFwVHJhbnNhY3Rpb24iLCJyYXdUcmFuc2FjdGlvbiIsIm9wdGlvbnMiLCJpc1BlbmRpbmciLCJwYXltZW50RGF0ZSIsInByb2Nlc3NlZERhdGUiLCJtb21lbnQiLCJwdXJjaGFzZURhdGUiLCJ0b0lTT1N0cmluZyIsInN0YXR1cyIsIlRyYW5zYWN0aW9uU3RhdHVzZXMiLCJQZW5kaW5nIiwiQ29tcGxldGVkIiwiaW5zdGFsbG1lbnRzIiwiaWRlbnRpZmllciIsImRlYWxEYXRhIiwiYXJuIiwidHlwZSIsIm9yaWdpbmFsQW1vdW50Iiwib3JpZ2luYWxDdXJyZW5jeSIsImNoYXJnZWRBbW91bnQiLCJhY3R1YWxQYXltZW50QW1vdW50IiwiY2hhcmdlZEN1cnJlbmN5IiwicGF5bWVudEN1cnJlbmN5IiwiZGVzY3JpcHRpb24iLCJtZXJjaGFudE5hbWUiLCJjYXRlZ29yeSIsImdldCIsImNhdGVnb3J5SWQiLCJpbmNsdWRlUmF3VHJhbnNhY3Rpb24iLCJnZXRSYXdUcmFuc2FjdGlvbiIsImZldGNoVHJhbnNhY3Rpb25zRm9yTW9udGgiLCJkYXRhIiwidHJhbnNhY3Rpb25zQnlBY2NvdW50IiwidHJhbnNhY3Rpb25zIiwidHJhbnNhY3Rpb24iLCJzaG9ydENhcmROdW1iZXIiLCJtYXBwZWRUcmFuc2FjdGlvbiIsInB1c2giLCJhZGRSZXN1bHQiLCJhbGxSZXN1bHRzIiwiY2xvbmVkUmVzdWx0cyIsIk9iamVjdCIsImtleXMiLCJhY2NvdW50TnVtYmVyIiwicHJlcGFyZVRyYW5zYWN0aW9ucyIsInR4bnMiLCJzdGFydE1vbWVudCIsImNvbWJpbmVJbnN0YWxsbWVudHMiLCJlbmFibGVUcmFuc2FjdGlvbnNGaWx0ZXJCeURhdGUiLCJjbG9uZWRUeG5zIiwiZnJvbSIsImZpeEluc3RhbGxtZW50cyIsInNvcnRUcmFuc2FjdGlvbnNCeURhdGUiLCJmaWx0ZXJPbGRUcmFuc2FjdGlvbnMiLCJmZXRjaFRyYW5zYWN0aW9ucyIsImZ1dHVyZU1vbnRoc1RvU2NyYXBlIiwiZGVmYXVsdFN0YXJ0TW9tZW50Iiwic3VidHJhY3QiLCJzdGFydE1vbWVudExpbWl0Iiwic3RhcnREYXRlIiwidG9EYXRlIiwibWF4IiwiYWxsTW9udGhzIiwiZ2V0QWxsTW9udGhNb21lbnRzIiwiaG9tZVBhZ2VDYXJkcyIsImkiLCJvdXRwdXREYXRhIiwiTWF4U2NyYXBlciIsIkJhc2VTY3JhcGVyV2l0aEJyb3dzZXIiLCJnZXRMb2dpbk9wdGlvbnMiLCJjcmVkZW50aWFscyIsInZlcnNpb24iLCJsb2dpblJlc3VsdCIsImxvZ2luVXJsIiwiZmllbGRzIiwiY2hlY2tSZWFkaW5lc3MiLCJjb250ZXh0IiwiZXZhbHVhdGUiLCJib2R5IiwiSlNPTiIsInBhcnNlIiwiZG9jdW1lbnQiLCJxdWVyeVNlbGVjdG9yIiwidGV4dENvbnRlbnQiLCJpbm5lclRleHQiLCJjb2RlIiwiUmV0dXJuQ29kZSIsImF1dGhlbnRpY2F0ZWQiLCJJc0F1dGhlbnRpY2F0ZWQiLCJWZXJzaW9uIiwic3VibWl0QnV0dG9uU2VsZWN0b3IiLCJiYXNlVXJsIiwidG9rZW4iLCJzZXNzaW9uSWQiLCJjcnlwdG8iLCJyYW5kb21VVUlEIiwiY29ycmVsYXRpb25JZCIsInBvc3QiLCJwYXRoIiwiaGVhZGVycyIsIlNJRCIsIkNJRCIsIlVSRiIsIkNBViIsInhzcmYiLCJjb29raWUiLCJzcGxpdCIsInN0YXJ0c1dpdGgiLCJzbGljZSIsIkF1dGhvcml6YXRpb24iLCJyZXNwb25zZSIsImZldGNoIiwibWV0aG9kIiwicmVkaXJlY3QiLCJzdHJpbmdpZnkiLCJvayIsImpzb24iLCJsb2dvZmYiLCJ1c2VybmFtZSIsInBhc3N3b3JkIiwiTG9naW5TdGF0dXMiLCJwb3N0QWN0aW9uIiwicG9zc2libGVSZXN1bHRzIiwiTG9naW5SZXN1bHRzIiwiU3VjY2VzcyIsIlByb21pc2UiLCJyZXNvbHZlIiwiQ2hhbmdlUGFzc3dvcmQiLCJVbmtub3duRXJyb3IiLCJ3YWl0VW50aWwiLCJmZXRjaERhdGEiLCJhY2NvdW50cyIsIm1hcCIsImJhbGFuY2VEYXRlIiwiY2FyZEZyYW1lIiwic3VjY2VzcyIsIl9kZWZhdWx0IiwiZXhwb3J0cyJdLCJzb3VyY2VzIjpbIi4uLy4uL3NyYy9zY3JhcGVycy9tYXgudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IG1vbWVudCwgeyB0eXBlIE1vbWVudCB9IGZyb20gJ21vbWVudCc7XHJcbmltcG9ydCB7IHR5cGUgUGFnZSB9IGZyb20gJ3B1cHBldGVlcic7XHJcbmltcG9ydCB7IERPTExBUl9DVVJSRU5DWSwgRVVST19DVVJSRU5DWSwgU0hFS0VMX0NVUlJFTkNZIH0gZnJvbSAnLi4vY29uc3RhbnRzJztcclxuaW1wb3J0IGdldEFsbE1vbnRoTW9tZW50cyBmcm9tICcuLi9oZWxwZXJzL2RhdGVzJztcclxuaW1wb3J0IHsgZ2V0RGVidWcgfSBmcm9tICcuLi9oZWxwZXJzL2RlYnVnJztcclxuaW1wb3J0IHsgZmV0Y2hHZXRXaXRoaW5QYWdlIH0gZnJvbSAnLi4vaGVscGVycy9mZXRjaCc7XHJcbmltcG9ydCB7XHJcbiAgZmlsdGVyT2xkVHJhbnNhY3Rpb25zLFxyXG4gIGZpeEluc3RhbGxtZW50cyxcclxuICBzb3J0VHJhbnNhY3Rpb25zQnlEYXRlLFxyXG4gIGdldFJhd1RyYW5zYWN0aW9uLFxyXG59IGZyb20gJy4uL2hlbHBlcnMvdHJhbnNhY3Rpb25zJztcclxuaW1wb3J0IHsgVHJhbnNhY3Rpb25TdGF0dXNlcywgVHJhbnNhY3Rpb25UeXBlcywgdHlwZSBUcmFuc2FjdGlvbiwgdHlwZSBUcmFuc2FjdGlvbnNBY2NvdW50IH0gZnJvbSAnLi4vdHJhbnNhY3Rpb25zJztcclxuaW1wb3J0IHsgQmFzZVNjcmFwZXJXaXRoQnJvd3NlciwgTG9naW5SZXN1bHRzLCB0eXBlIExvZ2luT3B0aW9ucyB9IGZyb20gJy4vYmFzZS1zY3JhcGVyLXdpdGgtYnJvd3Nlcic7XHJcbmltcG9ydCB7IHR5cGUgU2NyYXBlck9wdGlvbnMgfSBmcm9tICcuL2ludGVyZmFjZSc7XHJcblxyXG5jb25zdCBkZWJ1ZyA9IGdldERlYnVnKCdtYXgnKTtcclxuXHJcbmV4cG9ydCBpbnRlcmZhY2UgU2NyYXBlZFRyYW5zYWN0aW9uIHtcclxuICBzaG9ydENhcmROdW1iZXI6IHN0cmluZztcclxuICBwYXltZW50RGF0ZT86IHN0cmluZztcclxuICBwdXJjaGFzZURhdGU6IHN0cmluZztcclxuICBhY3R1YWxQYXltZW50QW1vdW50OiBzdHJpbmc7XHJcbiAgcGF5bWVudEN1cnJlbmN5OiBudW1iZXIgfCBudWxsO1xyXG4gIG9yaWdpbmFsQ3VycmVuY3k6IHN0cmluZztcclxuICBvcmlnaW5hbEFtb3VudDogbnVtYmVyO1xyXG4gIHBsYW5OYW1lOiBzdHJpbmc7XHJcbiAgcGxhblR5cGVJZDogbnVtYmVyO1xyXG4gIGNvbW1lbnRzOiBzdHJpbmc7XHJcbiAgbWVyY2hhbnROYW1lOiBzdHJpbmc7XHJcbiAgY2F0ZWdvcnlJZDogbnVtYmVyO1xyXG4gIGZ1bmRzVHJhbnNmZXJDb21tZW50Pzogc3RyaW5nO1xyXG4gIGZ1bmRzVHJhbnNmZXJSZWNlaXZlck9yVHJhbnNmZXI/OiBzdHJpbmc7XHJcbiAgcHJvbW90aW9uQ2x1Yj86IHN0cmluZyB8IG51bGw7XHJcbiAgcHJvbW90aW9uQW1vdW50PzogbnVtYmVyIHwgbnVsbDtcclxuICBkZWFsRGF0YT86IHtcclxuICAgIGFybjogc3RyaW5nO1xyXG4gIH07XHJcbn1cclxuXHJcbmNvbnN0IEJBU0VfQVBJX0FDVElPTlNfVVJMID0gJ2h0dHBzOi8vb25saW5lbGNhcGkubWF4LmNvLmlsJztcclxuY29uc3QgSE9NRV9QQUdFX0RBVEFfVVJMID0gYCR7QkFTRV9BUElfQUNUSU9OU19VUkx9L2FwaS9yZWdpc3RlcmVkL2dldEhvbWVQYWdlRGF0YWA7XHJcbmNvbnN0IExPR0lOX1VSTCA9IGAke0JBU0VfQVBJX0FDVElPTlNfVVJMfS9hcGkvcmVnaXN0ZXJlZC9jbGllbnRjb250ZXh0YDtcclxuXHJcbmVudW0gTWF4UGxhbk5hbWUge1xyXG4gIE5vcm1hbCA9ICfXqNeS15nXnNeUJyxcclxuICBJbW1lZGlhdGVDaGFyZ2UgPSAn15fXmdeV15Eg16LXoden15XXqiDXnteZ15nXk9eZJyxcclxuICBJbnRlcm5ldFNob3BwaW5nID0gJ9eQ15nXoNeY16jXoNeYL9eX15VcItecJyxcclxuICBJbnN0YWxsbWVudHMgPSAn16rXqdec15XXnteZ150nLFxyXG4gIE1vbnRobHlDaGFyZ2UgPSAn15fXmdeV15Eg15fXldeT16nXmScsXHJcbiAgT25lTW9udGhQb3N0cG9uZWQgPSAn15PXl9eV15kg15fXldeT16knLFxyXG4gIE1vbnRobHlQb3N0cG9uZWQgPSAn15PXl9eV15kg15zXl9eZ15XXkSDXlNeX15XXk9ep15knLFxyXG4gIE1vbnRobHlQYXltZW50ID0gJ9eq16nXnNeV150g15fXldeT16nXmScsXHJcbiAgRnV0dXJlUHVyY2hhc2VGaW5hbmNpbmcgPSAn157Xmdee15XXnyDXnNeo15vXmdep15Qg16LXqteZ15PXmdeqJyxcclxuICBNb250aGx5UG9zdHBvbmVkSW5zdGFsbG1lbnRzID0gJ9eT15fXldeZINeX15XXk9epINeq16nXnNeV157XmdedJyxcclxuICBUaGlydHlEYXlzUGx1cyA9ICfXoteh16fXqiAzMCDXpNec15XXoScsXHJcbiAgVHdvTW9udGhzUG9zdHBvbmVkID0gJ9eT15fXldeZINeX15XXk9ep15nXmdedJyxcclxuICBUd29Nb250aHNQb3N0cG9uZWQyID0gXCLXk9eX15XXmSAyINeXJyDXqtep15zXldee15nXnVwiLFxyXG4gIE1vbnRobHlDaGFyZ2VQbHVzSW50ZXJlc3QgPSAn15fXldeT16nXmSArINeo15nXkdeZ16onLFxyXG4gIENyZWRpdCA9ICfXp9eo15PXmdeYJyxcclxuICBDcmVkaXRPdXRzaWRlVGhlTGltaXQgPSAn16fXqNeT15nXmC3XnteX15XXpSDXnNee16HXkteo16onLFxyXG4gIEFjY3VtdWxhdGluZ0Jhc2tldCA9ICfXodecINee16bXmNeR16gnLFxyXG4gIFBvc3Rwb25lZFRyYW5zYWN0aW9uSW5zdGFsbG1lbnRzID0gJ9ek16jXmdeh16og15TXoteh16fXlCDXlNeT15fXldeZ15QnLFxyXG4gIFJlcGxhY2VtZW50Q2FyZCA9ICfXm9eo15jXmdehINeX15zXmdek15knLFxyXG4gIEVhcmx5UmVwYXltZW50ID0gJ9ek16jXoteV158g157Xlden15PXnScsXHJcbiAgTW9udGhseUNhcmRGZWUgPSAn15PXnteZINeb16jXmNeZ16EnLFxyXG4gIEN1cnJlbmN5UG9ja2V0ID0gJ9eX15nXldeRINeQ16jXoNenINee15jXlycsXHJcbiAgTW9udGhseUNoYXJnZURpc3RyaWJ1dGlvbiA9ICfXl9ec15XXp9eqINeX15nXldeRINeX15XXk9ep15knLFxyXG59XHJcblxyXG5pbnRlcmZhY2UgSG9tZVBhZ2VDYXJkIHtcclxuICBMYXN0NERpZ2l0czogc3RyaW5nO1xyXG4gIENyZWRpdExpbWl0OiBudW1iZXIgfCBudWxsO1xyXG4gIE9wZW5Ub0J1eTogbnVtYmVyIHwgbnVsbDtcclxuICBDeWNsZVN1bW1hcnk6IEFycmF5PHtcclxuICAgIERhdGU6IHN0cmluZztcclxuICAgIEN1cnJlbmN5U3ltYm9sOiBzdHJpbmc7XHJcbiAgfT47XHJcbn1cclxuXHJcbmludGVyZmFjZSBIb21lUGFnZURhdGFSZXN1bHQge1xyXG4gIFJlc3VsdD86IHtcclxuICAgIFVzZXJDYXJkcz86IHtcclxuICAgICAgQ2FyZHM/OiBIb21lUGFnZUNhcmRbXTtcclxuICAgIH07XHJcbiAgfTtcclxufVxyXG5cclxuY29uc3QgY2F0ZWdvcmllcyA9IG5ldyBNYXA8bnVtYmVyLCBzdHJpbmc+KCk7XHJcblxyXG5mdW5jdGlvbiBnZXRUcmFuc2FjdGlvbnNVcmwobW9udGhNb21lbnQ6IE1vbWVudCkge1xyXG4gIGNvbnN0IG1vbnRoID0gbW9udGhNb21lbnQubW9udGgoKSArIDE7XHJcbiAgY29uc3QgeWVhciA9IG1vbnRoTW9tZW50LnllYXIoKTtcclxuICBjb25zdCBkYXRlID0gYCR7eWVhcn0tJHttb250aH0tMDFgO1xyXG5cclxuICAvKipcclxuICAgKiB1cmwgZXhwbGFuYXRpb246XHJcbiAgICogdXNlckluZGV4OiAtMSBmb3IgYWxsIGFjY291bnQgb3duZXJzXHJcbiAgICogY2FyZEluZGV4OiAtMSBmb3IgYWxsIGNhcmRzIHVuZGVyIHRoZSBhY2NvdW50XHJcbiAgICogYWxsIG90aGVyIHF1ZXJ5IHBhcmFtcyBhcmUgc3RhdGljLCBiZXNpZGUgdGhlIGRhdGUgd2hpY2ggY2hhbmdlcyBmb3IgcmVxdWVzdCBwZXIgbW9udGhcclxuICAgKi9cclxuICBjb25zdCB1cmwgPSBuZXcgVVJMKGAke0JBU0VfQVBJX0FDVElPTlNfVVJMfS9hcGkvcmVnaXN0ZXJlZC90cmFuc2FjdGlvbkRldGFpbHMvZ2V0VHJhbnNhY3Rpb25zQW5kR3JhcGhzYCk7XHJcbiAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoXHJcbiAgICAnZmlsdGVyRGF0YScsXHJcbiAgICBge1widXNlckluZGV4XCI6LTEsXCJjYXJkSW5kZXhcIjotMSxcIm1vbnRoVmlld1wiOnRydWUsXCJkYXRlXCI6XCIke2RhdGV9XCIsXCJkYXRlc1wiOntcInN0YXJ0RGF0ZVwiOlwiMFwiLFwiZW5kRGF0ZVwiOlwiMFwifSxcImJhbmtBY2NvdW50XCI6e1wiYmFua0FjY291bnRJbmRleFwiOi0xLFwiY2FyZHNcIjpudWxsfX1gLFxyXG4gICk7XHJcbiAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2ZpcnN0Q2FsbENhcmRJbmRleCcsICctMScpO1xyXG4gIHJldHVybiB1cmwudG9TdHJpbmcoKTtcclxufVxyXG5cclxuaW50ZXJmYWNlIEZldGNoQ2F0ZWdvcnlSZXN1bHQge1xyXG4gIHJlc3VsdD86IEFycmF5PHtcclxuICAgIGlkOiBudW1iZXI7XHJcbiAgICBuYW1lOiBzdHJpbmc7XHJcbiAgfT47XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGxvYWRIb21lUGFnZURhdGEocGFnZTogUGFnZSk6IFByb21pc2U8TWFwPHN0cmluZywgSG9tZVBhZ2VDYXJkPj4ge1xyXG4gIGRlYnVnKCdMb2FkaW5nIGhvbWUgcGFnZSBkYXRhIGZvciBjYXJkIGJhbGFuY2VzJyk7XHJcbiAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2hHZXRXaXRoaW5QYWdlPEhvbWVQYWdlRGF0YVJlc3VsdD4ocGFnZSwgSE9NRV9QQUdFX0RBVEFfVVJMKTtcclxuICBjb25zdCBjYXJkTWFwID0gbmV3IE1hcDxzdHJpbmcsIEhvbWVQYWdlQ2FyZD4oKTtcclxuICBpZiAocmVzPy5SZXN1bHQ/LlVzZXJDYXJkcz8uQ2FyZHMpIHtcclxuICAgIGZvciAoY29uc3QgY2FyZCBvZiByZXMuUmVzdWx0LlVzZXJDYXJkcy5DYXJkcykge1xyXG4gICAgICBjYXJkTWFwLnNldChjYXJkLkxhc3Q0RGlnaXRzLCBjYXJkKTtcclxuICAgIH1cclxuICB9XHJcbiAgcmV0dXJuIGNhcmRNYXA7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGdldENhcmRCYWxhbmNlKGNhcmQ6IEhvbWVQYWdlQ2FyZCk6IG51bWJlciB8IHVuZGVmaW5lZCB7XHJcbiAgaWYgKGNhcmQuQ3JlZGl0TGltaXQgPT0gbnVsbCB8fCBjYXJkLk9wZW5Ub0J1eSA9PSBudWxsKSByZXR1cm4gdW5kZWZpbmVkO1xyXG4gIGNvbnN0IGJhbGFuY2UgPSAtKGNhcmQuQ3JlZGl0TGltaXQgLSBjYXJkLk9wZW5Ub0J1eSk7XHJcbiAgcmV0dXJuIE1hdGgucm91bmQoYmFsYW5jZSAqIDEwMCkgLyAxMDA7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGdldENhcmRCYWxhbmNlRGF0ZShjYXJkOiBIb21lUGFnZUNhcmQpOiBzdHJpbmcgfCB1bmRlZmluZWQge1xyXG4gIGNvbnN0IHNoZWtlbEVudHJ5ID0gY2FyZC5DeWNsZVN1bW1hcnk/LmZpbmQoZW50cnkgPT4gZW50cnkuQ3VycmVuY3lTeW1ib2wuaW5jbHVkZXMoJ+KCqicpKTtcclxuICByZXR1cm4gc2hla2VsRW50cnkgPyBzaGVrZWxFbnRyeS5EYXRlIDogdW5kZWZpbmVkO1xyXG59XHJcblxyXG5hc3luYyBmdW5jdGlvbiBsb2FkQ2F0ZWdvcmllcyhwYWdlOiBQYWdlKSB7XHJcbiAgZGVidWcoJ0xvYWRpbmcgY2F0ZWdvcmllcycpO1xyXG4gIGNvbnN0IHJlcyA9IGF3YWl0IGZldGNoR2V0V2l0aGluUGFnZTxGZXRjaENhdGVnb3J5UmVzdWx0PihwYWdlLCBgJHtCQVNFX0FQSV9BQ1RJT05TX1VSTH0vYXBpL2NvbnRlbnRzL2dldENhdGVnb3JpZXNgKTtcclxuICBpZiAocmVzICYmIEFycmF5LmlzQXJyYXkocmVzLnJlc3VsdCkpIHtcclxuICAgIGRlYnVnKGAke3Jlcy5yZXN1bHQubGVuZ3RofSBjYXRlZ29yaWVzIGxvYWRlZGApO1xyXG4gICAgcmVzLnJlc3VsdD8uZm9yRWFjaCgoeyBpZCwgbmFtZSB9KSA9PiBjYXRlZ29yaWVzLnNldChpZCwgbmFtZSkpO1xyXG4gIH1cclxufVxyXG5cclxuZnVuY3Rpb24gZ2V0VHJhbnNhY3Rpb25UeXBlKHBsYW5OYW1lOiBzdHJpbmcsIHBsYW5UeXBlSWQ6IG51bWJlcikge1xyXG4gIGNvbnN0IGNsZWFuZWRVcFR4blR5cGVTdHIgPSBwbGFuTmFtZS5yZXBsYWNlKCdcXHQnLCAnICcpLnRyaW0oKSBhcyBNYXhQbGFuTmFtZTtcclxuICBzd2l0Y2ggKGNsZWFuZWRVcFR4blR5cGVTdHIpIHtcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuSW1tZWRpYXRlQ2hhcmdlOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5Ob3JtYWw6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLk1vbnRobHlDaGFyZ2U6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLk9uZU1vbnRoUG9zdHBvbmVkOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5Nb250aGx5UG9zdHBvbmVkOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5GdXR1cmVQdXJjaGFzZUZpbmFuY2luZzpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuTW9udGhseVBheW1lbnQ6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLk1vbnRobHlQb3N0cG9uZWRJbnN0YWxsbWVudHM6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLlRoaXJ0eURheXNQbHVzOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5Ud29Nb250aHNQb3N0cG9uZWQ6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLlR3b01vbnRoc1Bvc3Rwb25lZDI6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLkFjY3VtdWxhdGluZ0Jhc2tldDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuSW50ZXJuZXRTaG9wcGluZzpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuTW9udGhseUNoYXJnZVBsdXNJbnRlcmVzdDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuUG9zdHBvbmVkVHJhbnNhY3Rpb25JbnN0YWxsbWVudHM6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLlJlcGxhY2VtZW50Q2FyZDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuRWFybHlSZXBheW1lbnQ6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLk1vbnRobHlDYXJkRmVlOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5DdXJyZW5jeVBvY2tldDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuTW9udGhseUNoYXJnZURpc3RyaWJ1dGlvbjpcclxuICAgICAgcmV0dXJuIFRyYW5zYWN0aW9uVHlwZXMuTm9ybWFsO1xyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5JbnN0YWxsbWVudHM6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLkNyZWRpdDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuQ3JlZGl0T3V0c2lkZVRoZUxpbWl0OlxyXG4gICAgICByZXR1cm4gVHJhbnNhY3Rpb25UeXBlcy5JbnN0YWxsbWVudHM7XHJcbiAgICBkZWZhdWx0OlxyXG4gICAgICBzd2l0Y2ggKHBsYW5UeXBlSWQpIHtcclxuICAgICAgICBjYXNlIDI6XHJcbiAgICAgICAgY2FzZSAzOlxyXG4gICAgICAgICAgcmV0dXJuIFRyYW5zYWN0aW9uVHlwZXMuSW5zdGFsbG1lbnRzO1xyXG4gICAgICAgIGNhc2UgNTpcclxuICAgICAgICAgIHJldHVybiBUcmFuc2FjdGlvblR5cGVzLk5vcm1hbDtcclxuICAgICAgICBkZWZhdWx0OlxyXG4gICAgICAgICAgdGhyb3cgbmV3IEVycm9yKGBVbmtub3duIHRyYW5zYWN0aW9uIHR5cGUgJHtjbGVhbmVkVXBUeG5UeXBlU3RyIGFzIHN0cmluZ31gKTtcclxuICAgICAgfVxyXG4gIH1cclxufVxyXG5cclxuZnVuY3Rpb24gZ2V0SW5zdGFsbG1lbnRzSW5mbyhjb21tZW50czogc3RyaW5nKSB7XHJcbiAgaWYgKCFjb21tZW50cykge1xyXG4gICAgcmV0dXJuIHVuZGVmaW5lZDtcclxuICB9XHJcbiAgY29uc3QgbWF0Y2hlcyA9IGNvbW1lbnRzLm1hdGNoKC9cXGQrL2cpO1xyXG4gIGlmICghbWF0Y2hlcyB8fCBtYXRjaGVzLmxlbmd0aCA8IDIpIHtcclxuICAgIHJldHVybiB1bmRlZmluZWQ7XHJcbiAgfVxyXG5cclxuICByZXR1cm4ge1xyXG4gICAgbnVtYmVyOiBwYXJzZUludChtYXRjaGVzWzBdLCAxMCksXHJcbiAgICB0b3RhbDogcGFyc2VJbnQobWF0Y2hlc1sxXSwgMTApLFxyXG4gIH07XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGdldENoYXJnZWRDdXJyZW5jeShjdXJyZW5jeUlkOiBudW1iZXIgfCBudWxsKSB7XHJcbiAgc3dpdGNoIChjdXJyZW5jeUlkKSB7XHJcbiAgICBjYXNlIDM3NjpcclxuICAgICAgcmV0dXJuIFNIRUtFTF9DVVJSRU5DWTtcclxuICAgIGNhc2UgODQwOlxyXG4gICAgICByZXR1cm4gRE9MTEFSX0NVUlJFTkNZO1xyXG4gICAgY2FzZSA5Nzg6XHJcbiAgICAgIHJldHVybiBFVVJPX0NVUlJFTkNZO1xyXG4gICAgZGVmYXVsdDpcclxuICAgICAgcmV0dXJuIHVuZGVmaW5lZDtcclxuICB9XHJcbn1cclxuXHJcbmV4cG9ydCBmdW5jdGlvbiBnZXRNZW1vKHtcclxuICBjb21tZW50cyxcclxuICBmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyLFxyXG4gIGZ1bmRzVHJhbnNmZXJDb21tZW50LFxyXG4gIHByb21vdGlvbkNsdWIsXHJcbiAgcHJvbW90aW9uQW1vdW50LFxyXG59OiBQaWNrPFxyXG4gIFNjcmFwZWRUcmFuc2FjdGlvbixcclxuICAnY29tbWVudHMnIHwgJ2Z1bmRzVHJhbnNmZXJSZWNlaXZlck9yVHJhbnNmZXInIHwgJ2Z1bmRzVHJhbnNmZXJDb21tZW50JyB8ICdwcm9tb3Rpb25DbHViJyB8ICdwcm9tb3Rpb25BbW91bnQnXHJcbj4pIHtcclxuICBsZXQgbWVtbyA9IGNvbW1lbnRzO1xyXG4gIGlmIChmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyKSB7XHJcbiAgICBtZW1vID0gY29tbWVudHMgPyBgJHtjb21tZW50c30gJHtmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyfWAgOiBmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyO1xyXG4gICAgbWVtbyA9IGZ1bmRzVHJhbnNmZXJDb21tZW50ID8gYCR7bWVtb306ICR7ZnVuZHNUcmFuc2ZlckNvbW1lbnR9YCA6IG1lbW87XHJcbiAgfVxyXG5cclxuICBjb25zdCBwcm9tb3Rpb24gPSBbcHJvbW90aW9uQ2x1YiwgcHJvbW90aW9uQW1vdW50XS5maWx0ZXIodmFsdWUgPT4gdmFsdWUgIT0gbnVsbCAmJiB2YWx1ZSAhPT0gJycpLmpvaW4oJzogJyk7XHJcbiAgcmV0dXJuIHByb21vdGlvbiA/IFttZW1vLCBwcm9tb3Rpb25dLmZpbHRlcihCb29sZWFuKS5qb2luKCcgfCAnKSA6IG1lbW87XHJcbn1cclxuXHJcbmZ1bmN0aW9uIG1hcFRyYW5zYWN0aW9uKHJhd1RyYW5zYWN0aW9uOiBTY3JhcGVkVHJhbnNhY3Rpb24sIG9wdGlvbnM/OiBTY3JhcGVyT3B0aW9ucyk6IFRyYW5zYWN0aW9uIHtcclxuICBjb25zdCBpc1BlbmRpbmcgPSByYXdUcmFuc2FjdGlvbi5wYXltZW50RGF0ZSA9PT0gbnVsbDtcclxuICBjb25zdCBwcm9jZXNzZWREYXRlID0gbW9tZW50KGlzUGVuZGluZyA/IHJhd1RyYW5zYWN0aW9uLnB1cmNoYXNlRGF0ZSA6IHJhd1RyYW5zYWN0aW9uLnBheW1lbnREYXRlKS50b0lTT1N0cmluZygpO1xyXG4gIGNvbnN0IHN0YXR1cyA9IGlzUGVuZGluZyA/IFRyYW5zYWN0aW9uU3RhdHVzZXMuUGVuZGluZyA6IFRyYW5zYWN0aW9uU3RhdHVzZXMuQ29tcGxldGVkO1xyXG5cclxuICBjb25zdCBpbnN0YWxsbWVudHMgPSBnZXRJbnN0YWxsbWVudHNJbmZvKHJhd1RyYW5zYWN0aW9uLmNvbW1lbnRzKTtcclxuICBjb25zdCBpZGVudGlmaWVyID0gaW5zdGFsbG1lbnRzXHJcbiAgICA/IGAke3Jhd1RyYW5zYWN0aW9uLmRlYWxEYXRhPy5hcm59XyR7aW5zdGFsbG1lbnRzLm51bWJlcn1gXHJcbiAgICA6IHJhd1RyYW5zYWN0aW9uLmRlYWxEYXRhPy5hcm47XHJcblxyXG4gIGNvbnN0IHJlc3VsdDogVHJhbnNhY3Rpb24gPSB7XHJcbiAgICB0eXBlOiBnZXRUcmFuc2FjdGlvblR5cGUocmF3VHJhbnNhY3Rpb24ucGxhbk5hbWUsIHJhd1RyYW5zYWN0aW9uLnBsYW5UeXBlSWQpLFxyXG4gICAgZGF0ZTogbW9tZW50KHJhd1RyYW5zYWN0aW9uLnB1cmNoYXNlRGF0ZSkudG9JU09TdHJpbmcoKSxcclxuICAgIHByb2Nlc3NlZERhdGUsXHJcbiAgICBvcmlnaW5hbEFtb3VudDogLXJhd1RyYW5zYWN0aW9uLm9yaWdpbmFsQW1vdW50LFxyXG4gICAgb3JpZ2luYWxDdXJyZW5jeTogcmF3VHJhbnNhY3Rpb24ub3JpZ2luYWxDdXJyZW5jeSxcclxuICAgIGNoYXJnZWRBbW91bnQ6IC1yYXdUcmFuc2FjdGlvbi5hY3R1YWxQYXltZW50QW1vdW50LFxyXG4gICAgY2hhcmdlZEN1cnJlbmN5OiBnZXRDaGFyZ2VkQ3VycmVuY3kocmF3VHJhbnNhY3Rpb24ucGF5bWVudEN1cnJlbmN5KSxcclxuICAgIGRlc2NyaXB0aW9uOiByYXdUcmFuc2FjdGlvbi5tZXJjaGFudE5hbWUudHJpbSgpLFxyXG4gICAgbWVtbzogZ2V0TWVtbyhyYXdUcmFuc2FjdGlvbiksXHJcbiAgICBjYXRlZ29yeTogY2F0ZWdvcmllcy5nZXQocmF3VHJhbnNhY3Rpb24/LmNhdGVnb3J5SWQpLFxyXG4gICAgaW5zdGFsbG1lbnRzLFxyXG4gICAgaWRlbnRpZmllcixcclxuICAgIHN0YXR1cyxcclxuICB9O1xyXG5cclxuICBpZiAob3B0aW9ucz8uaW5jbHVkZVJhd1RyYW5zYWN0aW9uKSB7XHJcbiAgICByZXN1bHQucmF3VHJhbnNhY3Rpb24gPSBnZXRSYXdUcmFuc2FjdGlvbihyYXdUcmFuc2FjdGlvbik7XHJcbiAgfVxyXG5cclxuICByZXR1cm4gcmVzdWx0O1xyXG59XHJcbmludGVyZmFjZSBTY3JhcGVkVHJhbnNhY3Rpb25zUmVzdWx0IHtcclxuICByZXN1bHQ/OiB7XHJcbiAgICB0cmFuc2FjdGlvbnM6IFNjcmFwZWRUcmFuc2FjdGlvbltdO1xyXG4gIH07XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGZldGNoVHJhbnNhY3Rpb25zRm9yTW9udGgocGFnZTogUGFnZSwgbW9udGhNb21lbnQ6IE1vbWVudCwgb3B0aW9ucz86IFNjcmFwZXJPcHRpb25zKSB7XHJcbiAgY29uc3QgdXJsID0gZ2V0VHJhbnNhY3Rpb25zVXJsKG1vbnRoTW9tZW50KTtcclxuXHJcbiAgY29uc3QgZGF0YSA9IGF3YWl0IGZldGNoR2V0V2l0aGluUGFnZTxTY3JhcGVkVHJhbnNhY3Rpb25zUmVzdWx0PihwYWdlLCB1cmwpO1xyXG4gIGNvbnN0IHRyYW5zYWN0aW9uc0J5QWNjb3VudDogUmVjb3JkPHN0cmluZywgVHJhbnNhY3Rpb25bXT4gPSB7fTtcclxuXHJcbiAgaWYgKCFkYXRhIHx8ICFkYXRhLnJlc3VsdCkgcmV0dXJuIHRyYW5zYWN0aW9uc0J5QWNjb3VudDtcclxuXHJcbiAgZGF0YS5yZXN1bHQudHJhbnNhY3Rpb25zXHJcbiAgICAvLyBGaWx0ZXIgb3V0IG5vbi10cmFuc2FjdGlvbnMgd2l0aG91dCBhIHBsYW4gdHlwZSwgZS5nLiBzdW1tYXJ5IHJvd3NcclxuICAgIC5maWx0ZXIodHJhbnNhY3Rpb24gPT4gISF0cmFuc2FjdGlvbi5wbGFuTmFtZSlcclxuICAgIC5mb3JFYWNoKCh0cmFuc2FjdGlvbjogU2NyYXBlZFRyYW5zYWN0aW9uKSA9PiB7XHJcbiAgICAgIGlmICghdHJhbnNhY3Rpb25zQnlBY2NvdW50W3RyYW5zYWN0aW9uLnNob3J0Q2FyZE51bWJlcl0pIHtcclxuICAgICAgICB0cmFuc2FjdGlvbnNCeUFjY291bnRbdHJhbnNhY3Rpb24uc2hvcnRDYXJkTnVtYmVyXSA9IFtdO1xyXG4gICAgICB9XHJcblxyXG4gICAgICBjb25zdCBtYXBwZWRUcmFuc2FjdGlvbiA9IG1hcFRyYW5zYWN0aW9uKHRyYW5zYWN0aW9uLCBvcHRpb25zKTtcclxuICAgICAgdHJhbnNhY3Rpb25zQnlBY2NvdW50W3RyYW5zYWN0aW9uLnNob3J0Q2FyZE51bWJlcl0ucHVzaChtYXBwZWRUcmFuc2FjdGlvbik7XHJcbiAgICB9KTtcclxuXHJcbiAgcmV0dXJuIHRyYW5zYWN0aW9uc0J5QWNjb3VudDtcclxufVxyXG5cclxuZnVuY3Rpb24gYWRkUmVzdWx0KGFsbFJlc3VsdHM6IFJlY29yZDxzdHJpbmcsIFRyYW5zYWN0aW9uW10+LCByZXN1bHQ6IFJlY29yZDxzdHJpbmcsIFRyYW5zYWN0aW9uW10+KSB7XHJcbiAgY29uc3QgY2xvbmVkUmVzdWx0czogUmVjb3JkPHN0cmluZywgVHJhbnNhY3Rpb25bXT4gPSB7IC4uLmFsbFJlc3VsdHMgfTtcclxuICBPYmplY3Qua2V5cyhyZXN1bHQpLmZvckVhY2goYWNjb3VudE51bWJlciA9PiB7XHJcbiAgICBpZiAoIWNsb25lZFJlc3VsdHNbYWNjb3VudE51bWJlcl0pIHtcclxuICAgICAgY2xvbmVkUmVzdWx0c1thY2NvdW50TnVtYmVyXSA9IFtdO1xyXG4gICAgfVxyXG4gICAgY2xvbmVkUmVzdWx0c1thY2NvdW50TnVtYmVyXS5wdXNoKC4uLnJlc3VsdFthY2NvdW50TnVtYmVyXSk7XHJcbiAgfSk7XHJcbiAgcmV0dXJuIGNsb25lZFJlc3VsdHM7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIHByZXBhcmVUcmFuc2FjdGlvbnMoXHJcbiAgdHhuczogVHJhbnNhY3Rpb25bXSxcclxuICBzdGFydE1vbWVudDogbW9tZW50Lk1vbWVudCxcclxuICBjb21iaW5lSW5zdGFsbG1lbnRzOiBib29sZWFuLFxyXG4gIGVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZTogYm9vbGVhbixcclxuKSB7XHJcbiAgbGV0IGNsb25lZFR4bnMgPSBBcnJheS5mcm9tKHR4bnMpO1xyXG4gIGlmICghY29tYmluZUluc3RhbGxtZW50cykge1xyXG4gICAgY2xvbmVkVHhucyA9IGZpeEluc3RhbGxtZW50cyhjbG9uZWRUeG5zKTtcclxuICB9XHJcbiAgY2xvbmVkVHhucyA9IHNvcnRUcmFuc2FjdGlvbnNCeURhdGUoY2xvbmVkVHhucyk7XHJcbiAgY2xvbmVkVHhucyA9IGVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZVxyXG4gICAgPyBmaWx0ZXJPbGRUcmFuc2FjdGlvbnMoY2xvbmVkVHhucywgc3RhcnRNb21lbnQsIGNvbWJpbmVJbnN0YWxsbWVudHMgfHwgZmFsc2UpXHJcbiAgICA6IGNsb25lZFR4bnM7XHJcbiAgcmV0dXJuIGNsb25lZFR4bnM7XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGZldGNoVHJhbnNhY3Rpb25zKHBhZ2U6IFBhZ2UsIG9wdGlvbnM6IFNjcmFwZXJPcHRpb25zKSB7XHJcbiAgY29uc3QgZnV0dXJlTW9udGhzVG9TY3JhcGUgPSBvcHRpb25zLmZ1dHVyZU1vbnRoc1RvU2NyYXBlID8/IDE7XHJcbiAgY29uc3QgZGVmYXVsdFN0YXJ0TW9tZW50ID0gbW9tZW50KCkuc3VidHJhY3QoMSwgJ3llYXJzJyk7XHJcbiAgY29uc3Qgc3RhcnRNb21lbnRMaW1pdCA9IG1vbWVudCgpLnN1YnRyYWN0KDQsICd5ZWFycycpO1xyXG4gIGNvbnN0IHN0YXJ0RGF0ZSA9IG9wdGlvbnMuc3RhcnREYXRlIHx8IGRlZmF1bHRTdGFydE1vbWVudC50b0RhdGUoKTtcclxuICBjb25zdCBzdGFydE1vbWVudCA9IG1vbWVudC5tYXgoc3RhcnRNb21lbnRMaW1pdCwgbW9tZW50KHN0YXJ0RGF0ZSkpO1xyXG4gIGNvbnN0IGFsbE1vbnRocyA9IGdldEFsbE1vbnRoTW9tZW50cyhzdGFydE1vbWVudCwgZnV0dXJlTW9udGhzVG9TY3JhcGUpO1xyXG5cclxuICBhd2FpdCBsb2FkQ2F0ZWdvcmllcyhwYWdlKTtcclxuICBjb25zdCBob21lUGFnZUNhcmRzID0gYXdhaXQgbG9hZEhvbWVQYWdlRGF0YShwYWdlKTtcclxuXHJcbiAgbGV0IGFsbFJlc3VsdHM6IFJlY29yZDxzdHJpbmcsIFRyYW5zYWN0aW9uW10+ID0ge307XHJcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCBhbGxNb250aHMubGVuZ3RoOyBpICs9IDEpIHtcclxuICAgIGNvbnN0IHJlc3VsdCA9IGF3YWl0IGZldGNoVHJhbnNhY3Rpb25zRm9yTW9udGgocGFnZSwgYWxsTW9udGhzW2ldLCBvcHRpb25zKTtcclxuICAgIGFsbFJlc3VsdHMgPSBhZGRSZXN1bHQoYWxsUmVzdWx0cywgcmVzdWx0KTtcclxuICB9XHJcblxyXG4gIE9iamVjdC5rZXlzKGFsbFJlc3VsdHMpLmZvckVhY2goYWNjb3VudE51bWJlciA9PiB7XHJcbiAgICBsZXQgdHhucyA9IGFsbFJlc3VsdHNbYWNjb3VudE51bWJlcl07XHJcbiAgICB0eG5zID0gcHJlcGFyZVRyYW5zYWN0aW9ucyhcclxuICAgICAgdHhucyxcclxuICAgICAgc3RhcnRNb21lbnQsXHJcbiAgICAgIG9wdGlvbnMuY29tYmluZUluc3RhbGxtZW50cyB8fCBmYWxzZSxcclxuICAgICAgb3B0aW9ucy5vdXRwdXREYXRhPy5lbmFibGVUcmFuc2FjdGlvbnNGaWx0ZXJCeURhdGUgPz8gdHJ1ZSxcclxuICAgICk7XHJcbiAgICBhbGxSZXN1bHRzW2FjY291bnROdW1iZXJdID0gdHhucztcclxuICB9KTtcclxuXHJcbiAgcmV0dXJuIHsgYWxsUmVzdWx0cywgaG9tZVBhZ2VDYXJkcyB9O1xyXG59XHJcblxyXG50eXBlIFNjcmFwZXJTcGVjaWZpY0NyZWRlbnRpYWxzID0geyB1c2VybmFtZTogc3RyaW5nOyBwYXNzd29yZDogc3RyaW5nIH07XHJcblxyXG5jbGFzcyBNYXhTY3JhcGVyIGV4dGVuZHMgQmFzZVNjcmFwZXJXaXRoQnJvd3NlcjxTY3JhcGVyU3BlY2lmaWNDcmVkZW50aWFscz4ge1xyXG4gIGdldExvZ2luT3B0aW9ucyhjcmVkZW50aWFsczogU2NyYXBlclNwZWNpZmljQ3JlZGVudGlhbHMpOiBMb2dpbk9wdGlvbnMge1xyXG4gICAgbGV0IHZlcnNpb24gPSAnJztcclxuICAgIGxldCBsb2dpblJlc3VsdDogeyBjb2RlOiBudW1iZXI7IHN0YXR1cz86IG51bWJlciB9IHwgdW5kZWZpbmVkO1xyXG4gICAgcmV0dXJuIHtcclxuICAgICAgbG9naW5Vcmw6IExPR0lOX1VSTCxcclxuICAgICAgZmllbGRzOiBbXSxcclxuICAgICAgY2hlY2tSZWFkaW5lc3M6IGFzeW5jICgpID0+IHtcclxuICAgICAgICBjb25zdCBjb250ZXh0ID0gYXdhaXQgdGhpcy5wYWdlLmV2YWx1YXRlKCgpID0+IHtcclxuICAgICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGJvZHkgPSBKU09OLnBhcnNlKGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoJ3ByZScpPy50ZXh0Q29udGVudCB8fCBkb2N1bWVudC5ib2R5LmlubmVyVGV4dCk7XHJcbiAgICAgICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICAgY29kZTogYm9keS5SZXR1cm5Db2RlLFxyXG4gICAgICAgICAgICAgIGF1dGhlbnRpY2F0ZWQ6IGJvZHkuUmVzdWx0Py5Jc0F1dGhlbnRpY2F0ZWQsXHJcbiAgICAgICAgICAgICAgdmVyc2lvbjogYm9keS5SZXN1bHQ/LlZlcnNpb24sXHJcbiAgICAgICAgICAgIH07XHJcbiAgICAgICAgICB9IGNhdGNoIHtcclxuICAgICAgICAgICAgcmV0dXJuIG51bGw7XHJcbiAgICAgICAgICB9XHJcbiAgICAgICAgfSk7XHJcbiAgICAgICAgaWYgKGNvbnRleHQ/LmNvZGUgIT09IDAgfHwgdHlwZW9mIGNvbnRleHQuYXV0aGVudGljYXRlZCAhPT0gJ2Jvb2xlYW4nKSB7XHJcbiAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ01heCBBUEkgbG9naW4gYm9vdHN0cmFwIGlzIHVuYXZhaWxhYmxlIG9yIGJsb2NrZWQnKTtcclxuICAgICAgICB9XHJcbiAgICAgICAgdmVyc2lvbiA9IGNvbnRleHQudmVyc2lvbiB8fCAnJztcclxuICAgICAgfSxcclxuICAgICAgc3VibWl0QnV0dG9uU2VsZWN0b3I6IGFzeW5jICgpID0+IHtcclxuICAgICAgICBsb2dpblJlc3VsdCA9IGF3YWl0IHRoaXMucGFnZS5ldmFsdWF0ZShcclxuICAgICAgICAgIGFzeW5jICh7IGJhc2VVcmwsIGNyZWRlbnRpYWxzLCB2ZXJzaW9uIH0pID0+IHtcclxuICAgICAgICAgICAgbGV0IHRva2VuOiBzdHJpbmcgfCBudWxsID0gbnVsbDtcclxuICAgICAgICAgICAgbGV0IHNlc3Npb25JZCA9IGNyeXB0by5yYW5kb21VVUlEKCk7XHJcbiAgICAgICAgICAgIGNvbnN0IGNvcnJlbGF0aW9uSWQgPSBjcnlwdG8ucmFuZG9tVVVJRCgpO1xyXG4gICAgICAgICAgICBhc3luYyBmdW5jdGlvbiBwb3N0KHBhdGg6IHN0cmluZywgYm9keTogUmVjb3JkPHN0cmluZywgdW5rbm93bj4pIHtcclxuICAgICAgICAgICAgICBjb25zdCBoZWFkZXJzOiBSZWNvcmQ8c3RyaW5nLCBzdHJpbmc+ID0ge1xyXG4gICAgICAgICAgICAgICAgJ0NvbnRlbnQtVHlwZSc6ICdhcHBsaWNhdGlvbi9qc29uJyxcclxuICAgICAgICAgICAgICAgIFNJRDogc2Vzc2lvbklkLFxyXG4gICAgICAgICAgICAgICAgQ0lEOiBjb3JyZWxhdGlvbklkLFxyXG4gICAgICAgICAgICAgICAgVVJGOiAnJyxcclxuICAgICAgICAgICAgICAgIENBVjogdmVyc2lvbixcclxuICAgICAgICAgICAgICB9O1xyXG4gICAgICAgICAgICAgIGNvbnN0IHhzcmYgPSBkb2N1bWVudC5jb29raWUuc3BsaXQoJzsgJykuZmluZChjb29raWUgPT4gY29va2llLnN0YXJ0c1dpdGgoJ09ubGluZUxDLVhTUkYtVE9LRU49JykpO1xyXG4gICAgICAgICAgICAgIGlmICh4c3JmKSBoZWFkZXJzWydYLU9ubGluZUxDLVhTUkYtVE9LRU4nXSA9IHhzcmYuc2xpY2UoJ09ubGluZUxDLVhTUkYtVE9LRU49Jy5sZW5ndGgpO1xyXG4gICAgICAgICAgICAgIGlmICh0b2tlbikgaGVhZGVycy5BdXRob3JpemF0aW9uID0gYEJlYXJlciAke3Rva2VufWA7XHJcbiAgICAgICAgICAgICAgY29uc3QgcmVzcG9uc2UgPSBhd2FpdCBmZXRjaChgJHtiYXNlVXJsfS9hcGkvbG9naW4vJHtwYXRofWAsIHtcclxuICAgICAgICAgICAgICAgIG1ldGhvZDogJ1BPU1QnLFxyXG4gICAgICAgICAgICAgICAgY3JlZGVudGlhbHM6ICdpbmNsdWRlJyxcclxuICAgICAgICAgICAgICAgIHJlZGlyZWN0OiAnZXJyb3InLFxyXG4gICAgICAgICAgICAgICAgaGVhZGVycyxcclxuICAgICAgICAgICAgICAgIGJvZHk6IEpTT04uc3RyaW5naWZ5KGJvZHkpLFxyXG4gICAgICAgICAgICAgIH0pO1xyXG4gICAgICAgICAgICAgIGlmICghcmVzcG9uc2Uub2spIHRocm93IG5ldyBFcnJvcihgTWF4IEFQSSBsb2dpbiByZXF1ZXN0IGZhaWxlZCAoJHtyZXNwb25zZS5zdGF0dXN9KWApO1xyXG4gICAgICAgICAgICAgIHRva2VuID0gcmVzcG9uc2UuaGVhZGVycy5nZXQoJ1Rva2VuJyk7XHJcbiAgICAgICAgICAgICAgaWYgKHJlc3BvbnNlLnN0YXR1cyA9PT0gMjA0KSByZXR1cm4gbnVsbDtcclxuICAgICAgICAgICAgICBpZiAoIXJlc3BvbnNlLmhlYWRlcnMuZ2V0KCdDb250ZW50LVR5cGUnKT8uaW5jbHVkZXMoJ2FwcGxpY2F0aW9uL2pzb24nKSkge1xyXG4gICAgICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKCdNYXggQVBJIGxvZ2luIHJldHVybmVkIGEgbm9uLUpTT04gcmVzcG9uc2Ugb3IgY2hhbGxlbmdlJyk7XHJcbiAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgIHJldHVybiByZXNwb25zZS5qc29uKCk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgYXdhaXQgcG9zdCgnbG9nb2ZmJywgeyBsb2dvZmY6IHRydWUgfSk7XHJcbiAgICAgICAgICAgIHNlc3Npb25JZCA9IGNyeXB0by5yYW5kb21VVUlEKCk7XHJcbiAgICAgICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgcG9zdCgnbG9naW4nLCB7XHJcbiAgICAgICAgICAgICAgdXNlcm5hbWU6IGNyZWRlbnRpYWxzLnVzZXJuYW1lLFxyXG4gICAgICAgICAgICAgIHBhc3N3b3JkOiBjcmVkZW50aWFscy5wYXNzd29yZCxcclxuICAgICAgICAgICAgICBpZDogbnVsbCxcclxuICAgICAgICAgICAgfSk7XHJcbiAgICAgICAgICAgIHJldHVybiB7IGNvZGU6IHJlc3BvbnNlLlJldHVybkNvZGUsIHN0YXR1czogcmVzcG9uc2UuUmVzdWx0Py5Mb2dpblN0YXR1cyB9O1xyXG4gICAgICAgICAgfSxcclxuICAgICAgICAgIHsgYmFzZVVybDogQkFTRV9BUElfQUNUSU9OU19VUkwsIGNyZWRlbnRpYWxzLCB2ZXJzaW9uIH0sXHJcbiAgICAgICAgKTtcclxuICAgICAgfSxcclxuICAgICAgcG9zdEFjdGlvbjogYXN5bmMgKCkgPT4ge30sXHJcbiAgICAgIHBvc3NpYmxlUmVzdWx0czoge1xyXG4gICAgICAgIFtMb2dpblJlc3VsdHMuU3VjY2Vzc106IFsoKSA9PiBQcm9taXNlLnJlc29sdmUobG9naW5SZXN1bHQ/LmNvZGUgPT09IDAgJiYgbG9naW5SZXN1bHQuc3RhdHVzID09PSAwKV0sXHJcbiAgICAgICAgW0xvZ2luUmVzdWx0cy5DaGFuZ2VQYXNzd29yZF06IFsoKSA9PiBQcm9taXNlLnJlc29sdmUobG9naW5SZXN1bHQ/LnN0YXR1cyA9PT0gMSldLFxyXG4gICAgICAgIFtMb2dpblJlc3VsdHMuVW5rbm93bkVycm9yXTogWygpID0+IFByb21pc2UucmVzb2x2ZSh0cnVlKV0sXHJcbiAgICAgIH0sXHJcbiAgICAgIHdhaXRVbnRpbDogJ2RvbWNvbnRlbnRsb2FkZWQnLFxyXG4gICAgfTtcclxuICB9XHJcblxyXG4gIGFzeW5jIGZldGNoRGF0YSgpIHtcclxuICAgIGNvbnN0IHsgYWxsUmVzdWx0cywgaG9tZVBhZ2VDYXJkcyB9ID0gYXdhaXQgZmV0Y2hUcmFuc2FjdGlvbnModGhpcy5wYWdlLCB0aGlzLm9wdGlvbnMpO1xyXG4gICAgY29uc3QgYWNjb3VudHM6IFRyYW5zYWN0aW9uc0FjY291bnRbXSA9IE9iamVjdC5rZXlzKGFsbFJlc3VsdHMpLm1hcChhY2NvdW50TnVtYmVyID0+IHtcclxuICAgICAgY29uc3QgY2FyZCA9IGhvbWVQYWdlQ2FyZHMuZ2V0KGFjY291bnROdW1iZXIpO1xyXG4gICAgICByZXR1cm4ge1xyXG4gICAgICAgIGFjY291bnROdW1iZXIsXHJcbiAgICAgICAgdHhuczogYWxsUmVzdWx0c1thY2NvdW50TnVtYmVyXSxcclxuICAgICAgICBiYWxhbmNlOiBjYXJkID8gZ2V0Q2FyZEJhbGFuY2UoY2FyZCkgOiB1bmRlZmluZWQsXHJcbiAgICAgICAgYmFsYW5jZURhdGU6IGNhcmQgPyBnZXRDYXJkQmFsYW5jZURhdGUoY2FyZCkgOiB1bmRlZmluZWQsXHJcbiAgICAgICAgY2FyZEZyYW1lOiBjYXJkPy5DcmVkaXRMaW1pdCA/PyB1bmRlZmluZWQsXHJcbiAgICAgIH07XHJcbiAgICB9KTtcclxuXHJcbiAgICByZXR1cm4ge1xyXG4gICAgICBzdWNjZXNzOiB0cnVlLFxyXG4gICAgICBhY2NvdW50cyxcclxuICAgIH07XHJcbiAgfVxyXG59XHJcblxyXG5leHBvcnQgZGVmYXVsdCBNYXhTY3JhcGVyO1xyXG4iXSwibWFwcGluZ3MiOiI7Ozs7Ozs7QUFBQSxJQUFBQSxPQUFBLEdBQUFDLHNCQUFBLENBQUFDLE9BQUE7QUFFQSxJQUFBQyxVQUFBLEdBQUFELE9BQUE7QUFDQSxJQUFBRSxNQUFBLEdBQUFILHNCQUFBLENBQUFDLE9BQUE7QUFDQSxJQUFBRyxNQUFBLEdBQUFILE9BQUE7QUFDQSxJQUFBSSxNQUFBLEdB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