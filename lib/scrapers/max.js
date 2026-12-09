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
var _elementsInteractions = require("../helpers/elements-interactions");
var _fetch = require("../helpers/fetch");
var _navigation = require("../helpers/navigation");
var _transactions = require("../helpers/transactions");
var _waiting = require("../helpers/waiting");
var _transactions2 = require("../transactions");
var _baseScraperWithBrowser = require("./base-scraper-with-browser");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
const debug = (0, _debug.getDebug)('max');
const BASE_API_ACTIONS_URL = 'https://onlinelcapi.max.co.il';
const BASE_WELCOME_URL = 'https://www.max.co.il';
const HOME_PAGE_DATA_URL = `${BASE_WELCOME_URL}/api/registered/getHomePageData`;
const LOGIN_URL = `${BASE_WELCOME_URL}/login`;
const PASSWORD_EXPIRED_URL = `${BASE_WELCOME_URL}/renew-password`;
const SUCCESS_URL = `${BASE_WELCOME_URL}/homepage/personal`;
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
const INVALID_DETAILS_SELECTOR = '#popupWrongDetails';
const LOGIN_ERROR_SELECTOR = '#popupCardHoldersLoginError';
const categories = new Map();
function redirectOrDialog(page) {
  return Promise.race([(0, _navigation.waitForRedirect)(page, 20000, false, [BASE_WELCOME_URL, `${BASE_WELCOME_URL}/`]), (0, _elementsInteractions.waitUntilElementFound)(page, INVALID_DETAILS_SELECTOR, true), (0, _elementsInteractions.waitUntilElementFound)(page, LOGIN_ERROR_SELECTOR, true)]);
}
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
function getPossibleLoginResults(page) {
  const urls = {};
  urls[_baseScraperWithBrowser.LoginResults.Success] = [SUCCESS_URL];
  urls[_baseScraperWithBrowser.LoginResults.ChangePassword] = [PASSWORD_EXPIRED_URL];
  urls[_baseScraperWithBrowser.LoginResults.InvalidPassword] = [async () => {
    return (0, _elementsInteractions.elementPresentOnPage)(page, INVALID_DETAILS_SELECTOR);
  }];
  urls[_baseScraperWithBrowser.LoginResults.UnknownError] = [async () => {
    return (0, _elementsInteractions.elementPresentOnPage)(page, LOGIN_ERROR_SELECTOR);
  }];
  return urls;
}
function createLoginFields(credentials) {
  return [{
    selector: '#user-name',
    value: credentials.username
  }, {
    selector: '#password',
    value: credentials.password
  }];
}
class MaxScraper extends _baseScraperWithBrowser.BaseScraperWithBrowser {
  getLoginOptions(credentials) {
    return {
      loginUrl: LOGIN_URL,
      fields: createLoginFields(credentials),
      submitButtonSelector: 'app-user-login-form .general-button.send-me-code',
      preAction: async () => {
        if (await (0, _elementsInteractions.elementPresentOnPage)(this.page, '#closePopup')) {
          await (0, _elementsInteractions.clickButton)(this.page, '#closePopup');
        }
        await (0, _elementsInteractions.clickButton)(this.page, '.personal-area > a.go-to-personal-area');
        if (await (0, _elementsInteractions.elementPresentOnPage)(this.page, '.login-link#private')) {
          await (0, _elementsInteractions.clickButton)(this.page, '.login-link#private');
        }
        // Try twice in case it can't find it the first time
        try {
          await (0, _elementsInteractions.waitUntilElementFound)(this.page, '#login-password-link', true, 10000);
        } catch {
          await (0, _waiting.sleep)(1000);
          await (0, _elementsInteractions.waitUntilElementFound)(this.page, '#login-password-link', true, 10000);
        }
        await (0, _elementsInteractions.clickButton)(this.page, '#login-password-link');
        await (0, _elementsInteractions.waitUntilElementFound)(this.page, '#login-password.tab-pane.active app-user-login-form', true);
      },
      checkReadiness: async () => {
        await (0, _elementsInteractions.waitUntilElementFound)(this.page, '.personal-area > a.go-to-personal-area', true);
      },
      postAction: async () => redirectOrDialog(this.page),
      possibleResults: getPossibleLoginResults(this.page),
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
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfbW9tZW50IiwiX2ludGVyb3BSZXF1aXJlRGVmYXVsdCIsInJlcXVpcmUiLCJfY29uc3RhbnRzIiwiX2RhdGVzIiwiX2RlYnVnIiwiX2VsZW1lbnRzSW50ZXJhY3Rpb25zIiwiX2ZldGNoIiwiX25hdmlnYXRpb24iLCJfdHJhbnNhY3Rpb25zIiwiX3dhaXRpbmciLCJfdHJhbnNhY3Rpb25zMiIsIl9iYXNlU2NyYXBlcldpdGhCcm93c2VyIiwiZSIsIl9fZXNNb2R1bGUiLCJkZWZhdWx0IiwiZGVidWciLCJnZXREZWJ1ZyIsIkJBU0VfQVBJX0FDVElPTlNfVVJMIiwiQkFTRV9XRUxDT01FX1VSTCIsIkhPTUVfUEFHRV9EQVRBX1VSTCIsIkxPR0lOX1VSTCIsIlBBU1NXT1JEX0VYUElSRURfVVJMIiwiU1VDQ0VTU19VUkwiLCJNYXhQbGFuTmFtZSIsIklOVkFMSURfREVUQUlMU19TRUxFQ1RPUiIsIkxPR0lOX0VSUk9SX1NFTEVDVE9SIiwiY2F0ZWdvcmllcyIsIk1hcCIsInJlZGlyZWN0T3JEaWFsb2ciLCJwYWdlIiwiUHJvbWlzZSIsInJhY2UiLCJ3YWl0Rm9yUmVkaXJlY3QiLCJ3YWl0VW50aWxFbGVtZW50Rm91bmQiLCJnZXRUcmFuc2FjdGlvbnNVcmwiLCJtb250aE1vbWVudCIsIm1vbnRoIiwieWVhciIsImRhdGUiLCJ1cmwiLCJVUkwiLCJzZWFyY2hQYXJhbXMiLCJzZXQiLCJ0b1N0cmluZyIsImxvYWRIb21lUGFnZURhdGEiLCJyZXMiLCJmZXRjaEdldFdpdGhpblBhZ2UiLCJjYXJkTWFwIiwiUmVzdWx0IiwiVXNlckNhcmRzIiwiQ2FyZHMiLCJjYXJkIiwiTGFzdDREaWdpdHMiLCJnZXRDYXJkQmFsYW5jZSIsIkNyZWRpdExpbWl0IiwiT3BlblRvQnV5IiwidW5kZWZpbmVkIiwiYmFsYW5jZSIsIk1hdGgiLCJyb3VuZCIsImdldENhcmRCYWxhbmNlRGF0ZSIsInNoZWtlbEVudHJ5IiwiQ3ljbGVTdW1tYXJ5IiwiZmluZCIsImVudHJ5IiwiQ3VycmVuY3lTeW1ib2wiLCJpbmNsdWRlcyIsIkRhdGUiLCJsb2FkQ2F0ZWdvcmllcyIsIkFycmF5IiwiaXNBcnJheSIsInJlc3VsdCIsImxlbmd0aCIsImZvckVhY2giLCJpZCIsIm5hbWUiLCJnZXRUcmFuc2FjdGlvblR5cGUiLCJwbGFuTmFtZSIsInBsYW5UeXBlSWQiLCJjbGVhbmVkVXBUeG5UeXBlU3RyIiwicmVwbGFjZSIsInRyaW0iLCJJbW1lZGlhdGVDaGFyZ2UiLCJOb3JtYWwiLCJNb250aGx5Q2hhcmdlIiwiT25lTW9udGhQb3N0cG9uZWQiLCJNb250aGx5UG9zdHBvbmVkIiwiRnV0dXJlUHVyY2hhc2VGaW5hbmNpbmciLCJNb250aGx5UGF5bWVudCIsIk1vbnRobHlQb3N0cG9uZWRJbnN0YWxsbWVudHMiLCJUaGlydHlEYXlzUGx1cyIsIlR3b01vbnRoc1Bvc3Rwb25lZCIsIlR3b01vbnRoc1Bvc3Rwb25lZDIiLCJBY2N1bXVsYXRpbmdCYXNrZXQiLCJJbnRlcm5ldFNob3BwaW5nIiwiTW9udGhseUNoYXJnZVBsdXNJbnRlcmVzdCIsIlBvc3Rwb25lZFRyYW5zYWN0aW9uSW5zdGFsbG1lbnRzIiwiUmVwbGFjZW1lbnRDYXJkIiwiRWFybHlSZXBheW1lbnQiLCJNb250aGx5Q2FyZEZlZSIsIkN1cnJlbmN5UG9ja2V0IiwiTW9udGhseUNoYXJnZURpc3RyaWJ1dGlvbiIsIlRyYW5zYWN0aW9uVHlwZXMiLCJJbnN0YWxsbWVudHMiLCJDcmVkaXQiLCJDcmVkaXRPdXRzaWRlVGhlTGltaXQiLCJFcnJvciIsImdldEluc3RhbGxtZW50c0luZm8iLCJjb21tZW50cyIsIm1hdGNoZXMiLCJtYXRjaCIsIm51bWJlciIsInBhcnNlSW50IiwidG90YWwiLCJnZXRDaGFyZ2VkQ3VycmVuY3kiLCJjdXJyZW5jeUlkIiwiU0hFS0VMX0NVUlJFTkNZIiwiRE9MTEFSX0NVUlJFTkNZIiwiRVVST19DVVJSRU5DWSIsImdldE1lbW8iLCJmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyIiwiZnVuZHNUcmFuc2ZlckNvbW1lbnQiLCJwcm9tb3Rpb25DbHViIiwicHJvbW90aW9uQW1vdW50IiwibWVtbyIsInByb21vdGlvbiIsImZpbHRlciIsInZhbHVlIiwiam9pbiIsIkJvb2xlYW4iLCJtYXBUcmFuc2FjdGlvbiIsInJhd1RyYW5zYWN0aW9uIiwib3B0aW9ucyIsImlzUGVuZGluZyIsInBheW1lbnREYXRlIiwicHJvY2Vzc2VkRGF0ZSIsIm1vbWVudCIsInB1cmNoYXNlRGF0ZSIsInRvSVNPU3RyaW5nIiwic3RhdHVzIiwiVHJhbnNhY3Rpb25TdGF0dXNlcyIsIlBlbmRpbmciLCJDb21wbGV0ZWQiLCJpbnN0YWxsbWVudHMiLCJpZGVudGlmaWVyIiwiZGVhbERhdGEiLCJhcm4iLCJ0eXBlIiwib3JpZ2luYWxBbW91bnQiLCJvcmlnaW5hbEN1cnJlbmN5IiwiY2hhcmdlZEFtb3VudCIsImFjdHVhbFBheW1lbnRBbW91bnQiLCJjaGFyZ2VkQ3VycmVuY3kiLCJwYXltZW50Q3VycmVuY3kiLCJkZXNjcmlwdGlvbiIsIm1lcmNoYW50TmFtZSIsImNhdGVnb3J5IiwiZ2V0IiwiY2F0ZWdvcnlJZCIsImluY2x1ZGVSYXdUcmFuc2FjdGlvbiIsImdldFJhd1RyYW5zYWN0aW9uIiwiZmV0Y2hUcmFuc2FjdGlvbnNGb3JNb250aCIsImRhdGEiLCJ0cmFuc2FjdGlvbnNCeUFjY291bnQiLCJ0cmFuc2FjdGlvbnMiLCJ0cmFuc2FjdGlvbiIsInNob3J0Q2FyZE51bWJlciIsIm1hcHBlZFRyYW5zYWN0aW9uIiwicHVzaCIsImFkZFJlc3VsdCIsImFsbFJlc3VsdHMiLCJjbG9uZWRSZXN1bHRzIiwiT2JqZWN0Iiwia2V5cyIsImFjY291bnROdW1iZXIiLCJwcmVwYXJlVHJhbnNhY3Rpb25zIiwidHhucyIsInN0YXJ0TW9tZW50IiwiY29tYmluZUluc3RhbGxtZW50cyIsImVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZSIsImNsb25lZFR4bnMiLCJmcm9tIiwiZml4SW5zdGFsbG1lbnRzIiwic29ydFRyYW5zYWN0aW9uc0J5RGF0ZSIsImZpbHRlck9sZFRyYW5zYWN0aW9ucyIsImZldGNoVHJhbnNhY3Rpb25zIiwiZnV0dXJlTW9udGhzVG9TY3JhcGUiLCJkZWZhdWx0U3RhcnRNb21lbnQiLCJzdWJ0cmFjdCIsInN0YXJ0TW9tZW50TGltaXQiLCJzdGFydERhdGUiLCJ0b0RhdGUiLCJtYXgiLCJhbGxNb250aHMiLCJnZXRBbGxNb250aE1vbWVudHMiLCJob21lUGFnZUNhcmRzIiwiaSIsIm91dHB1dERhdGEiLCJnZXRQb3NzaWJsZUxvZ2luUmVzdWx0cyIsInVybHMiLCJMb2dpblJlc3VsdHMiLCJTdWNjZXNzIiwiQ2hhbmdlUGFzc3dvcmQiLCJJbnZhbGlkUGFzc3dvcmQiLCJlbGVtZW50UHJlc2VudE9uUGFnZSIsIlVua25vd25FcnJvciIsImNyZWF0ZUxvZ2luRmllbGRzIiwiY3JlZGVudGlhbHMiLCJzZWxlY3RvciIsInVzZXJuYW1lIiwicGFzc3dvcmQiLCJNYXhTY3JhcGVyIiwiQmFzZVNjcmFwZXJXaXRoQnJvd3NlciIsImdldExvZ2luT3B0aW9ucyIsImxvZ2luVXJsIiwiZmllbGRzIiwic3VibWl0QnV0dG9uU2VsZWN0b3IiLCJwcmVBY3Rpb24iLCJjbGlja0J1dHRvbiIsInNsZWVwIiwiY2hlY2tSZWFkaW5lc3MiLCJwb3N0QWN0aW9uIiwicG9zc2libGVSZXN1bHRzIiwid2FpdFVudGlsIiwiZmV0Y2hEYXRhIiwiYWNjb3VudHMiLCJtYXAiLCJiYWxhbmNlRGF0ZSIsImNhcmRGcmFtZSIsInN1Y2Nlc3MiLCJfZGVmYXVsdCIsImV4cG9ydHMiXSwic291cmNlcyI6WyIuLi8uLi9zcmMvc2NyYXBlcnMvbWF4LnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCBtb21lbnQsIHsgdHlwZSBNb21lbnQgfSBmcm9tICdtb21lbnQnO1xyXG5pbXBvcnQgeyB0eXBlIFBhZ2UgfSBmcm9tICdwdXBwZXRlZXInO1xyXG5pbXBvcnQgeyBET0xMQVJfQ1VSUkVOQ1ksIEVVUk9fQ1VSUkVOQ1ksIFNIRUtFTF9DVVJSRU5DWSB9IGZyb20gJy4uL2NvbnN0YW50cyc7XHJcbmltcG9ydCBnZXRBbGxNb250aE1vbWVudHMgZnJvbSAnLi4vaGVscGVycy9kYXRlcyc7XHJcbmltcG9ydCB7IGdldERlYnVnIH0gZnJvbSAnLi4vaGVscGVycy9kZWJ1Zyc7XHJcbmltcG9ydCB7IGNsaWNrQnV0dG9uLCBlbGVtZW50UHJlc2VudE9uUGFnZSwgd2FpdFVudGlsRWxlbWVudEZvdW5kIH0gZnJvbSAnLi4vaGVscGVycy9lbGVtZW50cy1pbnRlcmFjdGlvbnMnO1xyXG5pbXBvcnQgeyBmZXRjaEdldFdpdGhpblBhZ2UgfSBmcm9tICcuLi9oZWxwZXJzL2ZldGNoJztcclxuaW1wb3J0IHsgd2FpdEZvclJlZGlyZWN0IH0gZnJvbSAnLi4vaGVscGVycy9uYXZpZ2F0aW9uJztcclxuaW1wb3J0IHtcclxuICBmaWx0ZXJPbGRUcmFuc2FjdGlvbnMsXHJcbiAgZml4SW5zdGFsbG1lbnRzLFxyXG4gIHNvcnRUcmFuc2FjdGlvbnNCeURhdGUsXHJcbiAgZ2V0UmF3VHJhbnNhY3Rpb24sXHJcbn0gZnJvbSAnLi4vaGVscGVycy90cmFuc2FjdGlvbnMnO1xyXG5pbXBvcnQgeyBzbGVlcCB9IGZyb20gJy4uL2hlbHBlcnMvd2FpdGluZyc7XHJcbmltcG9ydCB7IFRyYW5zYWN0aW9uU3RhdHVzZXMsIFRyYW5zYWN0aW9uVHlwZXMsIHR5cGUgVHJhbnNhY3Rpb24sIHR5cGUgVHJhbnNhY3Rpb25zQWNjb3VudCB9IGZyb20gJy4uL3RyYW5zYWN0aW9ucyc7XHJcbmltcG9ydCB7XHJcbiAgQmFzZVNjcmFwZXJXaXRoQnJvd3NlcixcclxuICBMb2dpblJlc3VsdHMsXHJcbiAgdHlwZSBMb2dpbk9wdGlvbnMsXHJcbiAgdHlwZSBQb3NzaWJsZUxvZ2luUmVzdWx0cyxcclxufSBmcm9tICcuL2Jhc2Utc2NyYXBlci13aXRoLWJyb3dzZXInO1xyXG5pbXBvcnQgeyB0eXBlIFNjcmFwZXJPcHRpb25zIH0gZnJvbSAnLi9pbnRlcmZhY2UnO1xyXG5cclxuY29uc3QgZGVidWcgPSBnZXREZWJ1ZygnbWF4Jyk7XHJcblxyXG5leHBvcnQgaW50ZXJmYWNlIFNjcmFwZWRUcmFuc2FjdGlvbiB7XHJcbiAgc2hvcnRDYXJkTnVtYmVyOiBzdHJpbmc7XHJcbiAgcGF5bWVudERhdGU/OiBzdHJpbmc7XHJcbiAgcHVyY2hhc2VEYXRlOiBzdHJpbmc7XHJcbiAgYWN0dWFsUGF5bWVudEFtb3VudDogc3RyaW5nO1xyXG4gIHBheW1lbnRDdXJyZW5jeTogbnVtYmVyIHwgbnVsbDtcclxuICBvcmlnaW5hbEN1cnJlbmN5OiBzdHJpbmc7XHJcbiAgb3JpZ2luYWxBbW91bnQ6IG51bWJlcjtcclxuICBwbGFuTmFtZTogc3RyaW5nO1xyXG4gIHBsYW5UeXBlSWQ6IG51bWJlcjtcclxuICBjb21tZW50czogc3RyaW5nO1xyXG4gIG1lcmNoYW50TmFtZTogc3RyaW5nO1xyXG4gIGNhdGVnb3J5SWQ6IG51bWJlcjtcclxuICBmdW5kc1RyYW5zZmVyQ29tbWVudD86IHN0cmluZztcclxuICBmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyPzogc3RyaW5nO1xyXG4gIHByb21vdGlvbkNsdWI/OiBzdHJpbmcgfCBudWxsO1xyXG4gIHByb21vdGlvbkFtb3VudD86IG51bWJlciB8IG51bGw7XHJcbiAgZGVhbERhdGE/OiB7XHJcbiAgICBhcm46IHN0cmluZztcclxuICB9O1xyXG59XHJcblxyXG5jb25zdCBCQVNFX0FQSV9BQ1RJT05TX1VSTCA9ICdodHRwczovL29ubGluZWxjYXBpLm1heC5jby5pbCc7XHJcbmNvbnN0IEJBU0VfV0VMQ09NRV9VUkwgPSAnaHR0cHM6Ly93d3cubWF4LmNvLmlsJztcclxuY29uc3QgSE9NRV9QQUdFX0RBVEFfVVJMID0gYCR7QkFTRV9XRUxDT01FX1VSTH0vYXBpL3JlZ2lzdGVyZWQvZ2V0SG9tZVBhZ2VEYXRhYDtcclxuXHJcbmNvbnN0IExPR0lOX1VSTCA9IGAke0JBU0VfV0VMQ09NRV9VUkx9L2xvZ2luYDtcclxuY29uc3QgUEFTU1dPUkRfRVhQSVJFRF9VUkwgPSBgJHtCQVNFX1dFTENPTUVfVVJMfS9yZW5ldy1wYXNzd29yZGA7XHJcbmNvbnN0IFNVQ0NFU1NfVVJMID0gYCR7QkFTRV9XRUxDT01FX1VSTH0vaG9tZXBhZ2UvcGVyc29uYWxgO1xyXG5cclxuZW51bSBNYXhQbGFuTmFtZSB7XHJcbiAgTm9ybWFsID0gJ9eo15LXmdec15QnLFxyXG4gIEltbWVkaWF0ZUNoYXJnZSA9ICfXl9eZ15XXkSDXoteh16fXldeqINee15nXmdeT15knLFxyXG4gIEludGVybmV0U2hvcHBpbmcgPSAn15DXmdeg15jXqNeg15gv15fXlVwi15wnLFxyXG4gIEluc3RhbGxtZW50cyA9ICfXqtep15zXldee15nXnScsXHJcbiAgTW9udGhseUNoYXJnZSA9ICfXl9eZ15XXkSDXl9eV15PXqdeZJyxcclxuICBPbmVNb250aFBvc3Rwb25lZCA9ICfXk9eX15XXmSDXl9eV15PXqScsXHJcbiAgTW9udGhseVBvc3Rwb25lZCA9ICfXk9eX15XXmSDXnNeX15nXldeRINeU15fXldeT16nXmScsXHJcbiAgTW9udGhseVBheW1lbnQgPSAn16rXqdec15XXnSDXl9eV15PXqdeZJyxcclxuICBGdXR1cmVQdXJjaGFzZUZpbmFuY2luZyA9ICfXnteZ157XldefINec16jXm9eZ16nXlCDXoteq15nXk9eZ16onLFxyXG4gIE1vbnRobHlQb3N0cG9uZWRJbnN0YWxsbWVudHMgPSAn15PXl9eV15kg15fXldeT16kg16rXqdec15XXnteZ150nLFxyXG4gIFRoaXJ0eURheXNQbHVzID0gJ9ei16HXp9eqIDMwINek15zXldehJyxcclxuICBUd29Nb250aHNQb3N0cG9uZWQgPSAn15PXl9eV15kg15fXldeT16nXmdeZ150nLFxyXG4gIFR3b01vbnRoc1Bvc3Rwb25lZDIgPSBcIteT15fXldeZIDIg15cnINeq16nXnNeV157XmdedXCIsXHJcbiAgTW9udGhseUNoYXJnZVBsdXNJbnRlcmVzdCA9ICfXl9eV15PXqdeZICsg16jXmdeR15nXqicsXHJcbiAgQ3JlZGl0ID0gJ9en16jXk9eZ15gnLFxyXG4gIENyZWRpdE91dHNpZGVUaGVMaW1pdCA9ICfXp9eo15PXmdeYLdee15fXldelINec157XodeS16jXqicsXHJcbiAgQWNjdW11bGF0aW5nQmFza2V0ID0gJ9eh15wg157XpteY15HXqCcsXHJcbiAgUG9zdHBvbmVkVHJhbnNhY3Rpb25JbnN0YWxsbWVudHMgPSAn16TXqNeZ16HXqiDXlNei16HXp9eUINeU15PXl9eV15nXlCcsXHJcbiAgUmVwbGFjZW1lbnRDYXJkID0gJ9eb16jXmNeZ16Eg15fXnNeZ16TXmScsXHJcbiAgRWFybHlSZXBheW1lbnQgPSAn16TXqNei15XXnyDXnteV16fXk9edJyxcclxuICBNb250aGx5Q2FyZEZlZSA9ICfXk9ee15kg15vXqNeY15nXoScsXHJcbiAgQ3VycmVuY3lQb2NrZXQgPSAn15fXmdeV15Eg15DXqNeg16cg157XmNeXJyxcclxuICBNb250aGx5Q2hhcmdlRGlzdHJpYnV0aW9uID0gJ9eX15zXlden16og15fXmdeV15Eg15fXldeT16nXmScsXHJcbn1cclxuXHJcbmNvbnN0IElOVkFMSURfREVUQUlMU19TRUxFQ1RPUiA9ICcjcG9wdXBXcm9uZ0RldGFpbHMnO1xyXG5jb25zdCBMT0dJTl9FUlJPUl9TRUxFQ1RPUiA9ICcjcG9wdXBDYXJkSG9sZGVyc0xvZ2luRXJyb3InO1xyXG5cclxuaW50ZXJmYWNlIEhvbWVQYWdlQ2FyZCB7XHJcbiAgTGFzdDREaWdpdHM6IHN0cmluZztcclxuICBDcmVkaXRMaW1pdDogbnVtYmVyIHwgbnVsbDtcclxuICBPcGVuVG9CdXk6IG51bWJlciB8IG51bGw7XHJcbiAgQ3ljbGVTdW1tYXJ5OiBBcnJheTx7XHJcbiAgICBEYXRlOiBzdHJpbmc7XHJcbiAgICBDdXJyZW5jeVN5bWJvbDogc3RyaW5nO1xyXG4gIH0+O1xyXG59XHJcblxyXG5pbnRlcmZhY2UgSG9tZVBhZ2VEYXRhUmVzdWx0IHtcclxuICBSZXN1bHQ/OiB7XHJcbiAgICBVc2VyQ2FyZHM/OiB7XHJcbiAgICAgIENhcmRzPzogSG9tZVBhZ2VDYXJkW107XHJcbiAgICB9O1xyXG4gIH07XHJcbn1cclxuXHJcbmNvbnN0IGNhdGVnb3JpZXMgPSBuZXcgTWFwPG51bWJlciwgc3RyaW5nPigpO1xyXG5cclxuZnVuY3Rpb24gcmVkaXJlY3RPckRpYWxvZyhwYWdlOiBQYWdlKSB7XHJcbiAgcmV0dXJuIFByb21pc2UucmFjZShbXHJcbiAgICB3YWl0Rm9yUmVkaXJlY3QocGFnZSwgMjAwMDAsIGZhbHNlLCBbQkFTRV9XRUxDT01FX1VSTCwgYCR7QkFTRV9XRUxDT01FX1VSTH0vYF0pLFxyXG4gICAgd2FpdFVudGlsRWxlbWVudEZvdW5kKHBhZ2UsIElOVkFMSURfREVUQUlMU19TRUxFQ1RPUiwgdHJ1ZSksXHJcbiAgICB3YWl0VW50aWxFbGVtZW50Rm91bmQocGFnZSwgTE9HSU5fRVJST1JfU0VMRUNUT1IsIHRydWUpLFxyXG4gIF0pO1xyXG59XHJcblxyXG5mdW5jdGlvbiBnZXRUcmFuc2FjdGlvbnNVcmwobW9udGhNb21lbnQ6IE1vbWVudCkge1xyXG4gIGNvbnN0IG1vbnRoID0gbW9udGhNb21lbnQubW9udGgoKSArIDE7XHJcbiAgY29uc3QgeWVhciA9IG1vbnRoTW9tZW50LnllYXIoKTtcclxuICBjb25zdCBkYXRlID0gYCR7eWVhcn0tJHttb250aH0tMDFgO1xyXG5cclxuICAvKipcclxuICAgKiB1cmwgZXhwbGFuYXRpb246XHJcbiAgICogdXNlckluZGV4OiAtMSBmb3IgYWxsIGFjY291bnQgb3duZXJzXHJcbiAgICogY2FyZEluZGV4OiAtMSBmb3IgYWxsIGNhcmRzIHVuZGVyIHRoZSBhY2NvdW50XHJcbiAgICogYWxsIG90aGVyIHF1ZXJ5IHBhcmFtcyBhcmUgc3RhdGljLCBiZXNpZGUgdGhlIGRhdGUgd2hpY2ggY2hhbmdlcyBmb3IgcmVxdWVzdCBwZXIgbW9udGhcclxuICAgKi9cclxuICBjb25zdCB1cmwgPSBuZXcgVVJMKGAke0JBU0VfQVBJX0FDVElPTlNfVVJMfS9hcGkvcmVnaXN0ZXJlZC90cmFuc2FjdGlvbkRldGFpbHMvZ2V0VHJhbnNhY3Rpb25zQW5kR3JhcGhzYCk7XHJcbiAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoXHJcbiAgICAnZmlsdGVyRGF0YScsXHJcbiAgICBge1widXNlckluZGV4XCI6LTEsXCJjYXJkSW5kZXhcIjotMSxcIm1vbnRoVmlld1wiOnRydWUsXCJkYXRlXCI6XCIke2RhdGV9XCIsXCJkYXRlc1wiOntcInN0YXJ0RGF0ZVwiOlwiMFwiLFwiZW5kRGF0ZVwiOlwiMFwifSxcImJhbmtBY2NvdW50XCI6e1wiYmFua0FjY291bnRJbmRleFwiOi0xLFwiY2FyZHNcIjpudWxsfX1gLFxyXG4gICk7XHJcbiAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2ZpcnN0Q2FsbENhcmRJbmRleCcsICctMScpO1xyXG4gIHJldHVybiB1cmwudG9TdHJpbmcoKTtcclxufVxyXG5cclxuaW50ZXJmYWNlIEZldGNoQ2F0ZWdvcnlSZXN1bHQge1xyXG4gIHJlc3VsdD86IEFycmF5PHtcclxuICAgIGlkOiBudW1iZXI7XHJcbiAgICBuYW1lOiBzdHJpbmc7XHJcbiAgfT47XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGxvYWRIb21lUGFnZURhdGEocGFnZTogUGFnZSk6IFByb21pc2U8TWFwPHN0cmluZywgSG9tZVBhZ2VDYXJkPj4ge1xyXG4gIGRlYnVnKCdMb2FkaW5nIGhvbWUgcGFnZSBkYXRhIGZvciBjYXJkIGJhbGFuY2VzJyk7XHJcbiAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2hHZXRXaXRoaW5QYWdlPEhvbWVQYWdlRGF0YVJlc3VsdD4ocGFnZSwgSE9NRV9QQUdFX0RBVEFfVVJMKTtcclxuICBjb25zdCBjYXJkTWFwID0gbmV3IE1hcDxzdHJpbmcsIEhvbWVQYWdlQ2FyZD4oKTtcclxuICBpZiAocmVzPy5SZXN1bHQ/LlVzZXJDYXJkcz8uQ2FyZHMpIHtcclxuICAgIGZvciAoY29uc3QgY2FyZCBvZiByZXMuUmVzdWx0LlVzZXJDYXJkcy5DYXJkcykge1xyXG4gICAgICBjYXJkTWFwLnNldChjYXJkLkxhc3Q0RGlnaXRzLCBjYXJkKTtcclxuICAgIH1cclxuICB9XHJcbiAgcmV0dXJuIGNhcmRNYXA7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGdldENhcmRCYWxhbmNlKGNhcmQ6IEhvbWVQYWdlQ2FyZCk6IG51bWJlciB8IHVuZGVmaW5lZCB7XHJcbiAgaWYgKGNhcmQuQ3JlZGl0TGltaXQgPT0gbnVsbCB8fCBjYXJkLk9wZW5Ub0J1eSA9PSBudWxsKSByZXR1cm4gdW5kZWZpbmVkO1xyXG4gIGNvbnN0IGJhbGFuY2UgPSAtKGNhcmQuQ3JlZGl0TGltaXQgLSBjYXJkLk9wZW5Ub0J1eSk7XHJcbiAgcmV0dXJuIE1hdGgucm91bmQoYmFsYW5jZSAqIDEwMCkgLyAxMDA7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGdldENhcmRCYWxhbmNlRGF0ZShjYXJkOiBIb21lUGFnZUNhcmQpOiBzdHJpbmcgfCB1bmRlZmluZWQge1xyXG4gIGNvbnN0IHNoZWtlbEVudHJ5ID0gY2FyZC5DeWNsZVN1bW1hcnk/LmZpbmQoZW50cnkgPT4gZW50cnkuQ3VycmVuY3lTeW1ib2wuaW5jbHVkZXMoJ+KCqicpKTtcclxuICByZXR1cm4gc2hla2VsRW50cnkgPyBzaGVrZWxFbnRyeS5EYXRlIDogdW5kZWZpbmVkO1xyXG59XHJcblxyXG5hc3luYyBmdW5jdGlvbiBsb2FkQ2F0ZWdvcmllcyhwYWdlOiBQYWdlKSB7XHJcbiAgZGVidWcoJ0xvYWRpbmcgY2F0ZWdvcmllcycpO1xyXG4gIGNvbnN0IHJlcyA9IGF3YWl0IGZldGNoR2V0V2l0aGluUGFnZTxGZXRjaENhdGVnb3J5UmVzdWx0PihwYWdlLCBgJHtCQVNFX0FQSV9BQ1RJT05TX1VSTH0vYXBpL2NvbnRlbnRzL2dldENhdGVnb3JpZXNgKTtcclxuICBpZiAocmVzICYmIEFycmF5LmlzQXJyYXkocmVzLnJlc3VsdCkpIHtcclxuICAgIGRlYnVnKGAke3Jlcy5yZXN1bHQubGVuZ3RofSBjYXRlZ29yaWVzIGxvYWRlZGApO1xyXG4gICAgcmVzLnJlc3VsdD8uZm9yRWFjaCgoeyBpZCwgbmFtZSB9KSA9PiBjYXRlZ29yaWVzLnNldChpZCwgbmFtZSkpO1xyXG4gIH1cclxufVxyXG5cclxuZnVuY3Rpb24gZ2V0VHJhbnNhY3Rpb25UeXBlKHBsYW5OYW1lOiBzdHJpbmcsIHBsYW5UeXBlSWQ6IG51bWJlcikge1xyXG4gIGNvbnN0IGNsZWFuZWRVcFR4blR5cGVTdHIgPSBwbGFuTmFtZS5yZXBsYWNlKCdcXHQnLCAnICcpLnRyaW0oKSBhcyBNYXhQbGFuTmFtZTtcclxuICBzd2l0Y2ggKGNsZWFuZWRVcFR4blR5cGVTdHIpIHtcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuSW1tZWRpYXRlQ2hhcmdlOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5Ob3JtYWw6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLk1vbnRobHlDaGFyZ2U6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLk9uZU1vbnRoUG9zdHBvbmVkOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5Nb250aGx5UG9zdHBvbmVkOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5GdXR1cmVQdXJjaGFzZUZpbmFuY2luZzpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuTW9udGhseVBheW1lbnQ6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLk1vbnRobHlQb3N0cG9uZWRJbnN0YWxsbWVudHM6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLlRoaXJ0eURheXNQbHVzOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5Ud29Nb250aHNQb3N0cG9uZWQ6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLlR3b01vbnRoc1Bvc3Rwb25lZDI6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLkFjY3VtdWxhdGluZ0Jhc2tldDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuSW50ZXJuZXRTaG9wcGluZzpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuTW9udGhseUNoYXJnZVBsdXNJbnRlcmVzdDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuUG9zdHBvbmVkVHJhbnNhY3Rpb25JbnN0YWxsbWVudHM6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLlJlcGxhY2VtZW50Q2FyZDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuRWFybHlSZXBheW1lbnQ6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLk1vbnRobHlDYXJkRmVlOlxyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5DdXJyZW5jeVBvY2tldDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuTW9udGhseUNoYXJnZURpc3RyaWJ1dGlvbjpcclxuICAgICAgcmV0dXJuIFRyYW5zYWN0aW9uVHlwZXMuTm9ybWFsO1xyXG4gICAgY2FzZSBNYXhQbGFuTmFtZS5JbnN0YWxsbWVudHM6XHJcbiAgICBjYXNlIE1heFBsYW5OYW1lLkNyZWRpdDpcclxuICAgIGNhc2UgTWF4UGxhbk5hbWUuQ3JlZGl0T3V0c2lkZVRoZUxpbWl0OlxyXG4gICAgICByZXR1cm4gVHJhbnNhY3Rpb25UeXBlcy5JbnN0YWxsbWVudHM7XHJcbiAgICBkZWZhdWx0OlxyXG4gICAgICBzd2l0Y2ggKHBsYW5UeXBlSWQpIHtcclxuICAgICAgICBjYXNlIDI6XHJcbiAgICAgICAgY2FzZSAzOlxyXG4gICAgICAgICAgcmV0dXJuIFRyYW5zYWN0aW9uVHlwZXMuSW5zdGFsbG1lbnRzO1xyXG4gICAgICAgIGNhc2UgNTpcclxuICAgICAgICAgIHJldHVybiBUcmFuc2FjdGlvblR5cGVzLk5vcm1hbDtcclxuICAgICAgICBkZWZhdWx0OlxyXG4gICAgICAgICAgdGhyb3cgbmV3IEVycm9yKGBVbmtub3duIHRyYW5zYWN0aW9uIHR5cGUgJHtjbGVhbmVkVXBUeG5UeXBlU3RyIGFzIHN0cmluZ31gKTtcclxuICAgICAgfVxyXG4gIH1cclxufVxyXG5cclxuZnVuY3Rpb24gZ2V0SW5zdGFsbG1lbnRzSW5mbyhjb21tZW50czogc3RyaW5nKSB7XHJcbiAgaWYgKCFjb21tZW50cykge1xyXG4gICAgcmV0dXJuIHVuZGVmaW5lZDtcclxuICB9XHJcbiAgY29uc3QgbWF0Y2hlcyA9IGNvbW1lbnRzLm1hdGNoKC9cXGQrL2cpO1xyXG4gIGlmICghbWF0Y2hlcyB8fCBtYXRjaGVzLmxlbmd0aCA8IDIpIHtcclxuICAgIHJldHVybiB1bmRlZmluZWQ7XHJcbiAgfVxyXG5cclxuICByZXR1cm4ge1xyXG4gICAgbnVtYmVyOiBwYXJzZUludChtYXRjaGVzWzBdLCAxMCksXHJcbiAgICB0b3RhbDogcGFyc2VJbnQobWF0Y2hlc1sxXSwgMTApLFxyXG4gIH07XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGdldENoYXJnZWRDdXJyZW5jeShjdXJyZW5jeUlkOiBudW1iZXIgfCBudWxsKSB7XHJcbiAgc3dpdGNoIChjdXJyZW5jeUlkKSB7XHJcbiAgICBjYXNlIDM3NjpcclxuICAgICAgcmV0dXJuIFNIRUtFTF9DVVJSRU5DWTtcclxuICAgIGNhc2UgODQwOlxyXG4gICAgICByZXR1cm4gRE9MTEFSX0NVUlJFTkNZO1xyXG4gICAgY2FzZSA5Nzg6XHJcbiAgICAgIHJldHVybiBFVVJPX0NVUlJFTkNZO1xyXG4gICAgZGVmYXVsdDpcclxuICAgICAgcmV0dXJuIHVuZGVmaW5lZDtcclxuICB9XHJcbn1cclxuXHJcbmV4cG9ydCBmdW5jdGlvbiBnZXRNZW1vKHtcclxuICBjb21tZW50cyxcclxuICBmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyLFxyXG4gIGZ1bmRzVHJhbnNmZXJDb21tZW50LFxyXG4gIHByb21vdGlvbkNsdWIsXHJcbiAgcHJvbW90aW9uQW1vdW50LFxyXG59OiBQaWNrPFxyXG4gIFNjcmFwZWRUcmFuc2FjdGlvbixcclxuICAnY29tbWVudHMnIHwgJ2Z1bmRzVHJhbnNmZXJSZWNlaXZlck9yVHJhbnNmZXInIHwgJ2Z1bmRzVHJhbnNmZXJDb21tZW50JyB8ICdwcm9tb3Rpb25DbHViJyB8ICdwcm9tb3Rpb25BbW91bnQnXHJcbj4pIHtcclxuICBsZXQgbWVtbyA9IGNvbW1lbnRzO1xyXG4gIGlmIChmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyKSB7XHJcbiAgICBtZW1vID0gY29tbWVudHMgPyBgJHtjb21tZW50c30gJHtmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyfWAgOiBmdW5kc1RyYW5zZmVyUmVjZWl2ZXJPclRyYW5zZmVyO1xyXG4gICAgbWVtbyA9IGZ1bmRzVHJhbnNmZXJDb21tZW50ID8gYCR7bWVtb306ICR7ZnVuZHNUcmFuc2ZlckNvbW1lbnR9YCA6IG1lbW87XHJcbiAgfVxyXG5cclxuICBjb25zdCBwcm9tb3Rpb24gPSBbcHJvbW90aW9uQ2x1YiwgcHJvbW90aW9uQW1vdW50XS5maWx0ZXIodmFsdWUgPT4gdmFsdWUgIT0gbnVsbCAmJiB2YWx1ZSAhPT0gJycpLmpvaW4oJzogJyk7XHJcbiAgcmV0dXJuIHByb21vdGlvbiA/IFttZW1vLCBwcm9tb3Rpb25dLmZpbHRlcihCb29sZWFuKS5qb2luKCcgfCAnKSA6IG1lbW87XHJcbn1cclxuXHJcbmZ1bmN0aW9uIG1hcFRyYW5zYWN0aW9uKHJhd1RyYW5zYWN0aW9uOiBTY3JhcGVkVHJhbnNhY3Rpb24sIG9wdGlvbnM/OiBTY3JhcGVyT3B0aW9ucyk6IFRyYW5zYWN0aW9uIHtcclxuICBjb25zdCBpc1BlbmRpbmcgPSByYXdUcmFuc2FjdGlvbi5wYXltZW50RGF0ZSA9PT0gbnVsbDtcclxuICBjb25zdCBwcm9jZXNzZWREYXRlID0gbW9tZW50KGlzUGVuZGluZyA/IHJhd1RyYW5zYWN0aW9uLnB1cmNoYXNlRGF0ZSA6IHJhd1RyYW5zYWN0aW9uLnBheW1lbnREYXRlKS50b0lTT1N0cmluZygpO1xyXG4gIGNvbnN0IHN0YXR1cyA9IGlzUGVuZGluZyA/IFRyYW5zYWN0aW9uU3RhdHVzZXMuUGVuZGluZyA6IFRyYW5zYWN0aW9uU3RhdHVzZXMuQ29tcGxldGVkO1xyXG5cclxuICBjb25zdCBpbnN0YWxsbWVudHMgPSBnZXRJbnN0YWxsbWVudHNJbmZvKHJhd1RyYW5zYWN0aW9uLmNvbW1lbnRzKTtcclxuICBjb25zdCBpZGVudGlmaWVyID0gaW5zdGFsbG1lbnRzXHJcbiAgICA/IGAke3Jhd1RyYW5zYWN0aW9uLmRlYWxEYXRhPy5hcm59XyR7aW5zdGFsbG1lbnRzLm51bWJlcn1gXHJcbiAgICA6IHJhd1RyYW5zYWN0aW9uLmRlYWxEYXRhPy5hcm47XHJcblxyXG4gIGNvbnN0IHJlc3VsdDogVHJhbnNhY3Rpb24gPSB7XHJcbiAgICB0eXBlOiBnZXRUcmFuc2FjdGlvblR5cGUocmF3VHJhbnNhY3Rpb24ucGxhbk5hbWUsIHJhd1RyYW5zYWN0aW9uLnBsYW5UeXBlSWQpLFxyXG4gICAgZGF0ZTogbW9tZW50KHJhd1RyYW5zYWN0aW9uLnB1cmNoYXNlRGF0ZSkudG9JU09TdHJpbmcoKSxcclxuICAgIHByb2Nlc3NlZERhdGUsXHJcbiAgICBvcmlnaW5hbEFtb3VudDogLXJhd1RyYW5zYWN0aW9uLm9yaWdpbmFsQW1vdW50LFxyXG4gICAgb3JpZ2luYWxDdXJyZW5jeTogcmF3VHJhbnNhY3Rpb24ub3JpZ2luYWxDdXJyZW5jeSxcclxuICAgIGNoYXJnZWRBbW91bnQ6IC1yYXdUcmFuc2FjdGlvbi5hY3R1YWxQYXltZW50QW1vdW50LFxyXG4gICAgY2hhcmdlZEN1cnJlbmN5OiBnZXRDaGFyZ2VkQ3VycmVuY3kocmF3VHJhbnNhY3Rpb24ucGF5bWVudEN1cnJlbmN5KSxcclxuICAgIGRlc2NyaXB0aW9uOiByYXdUcmFuc2FjdGlvbi5tZXJjaGFudE5hbWUudHJpbSgpLFxyXG4gICAgbWVtbzogZ2V0TWVtbyhyYXdUcmFuc2FjdGlvbiksXHJcbiAgICBjYXRlZ29yeTogY2F0ZWdvcmllcy5nZXQocmF3VHJhbnNhY3Rpb24/LmNhdGVnb3J5SWQpLFxyXG4gICAgaW5zdGFsbG1lbnRzLFxyXG4gICAgaWRlbnRpZmllcixcclxuICAgIHN0YXR1cyxcclxuICB9O1xyXG5cclxuICBpZiAob3B0aW9ucz8uaW5jbHVkZVJhd1RyYW5zYWN0aW9uKSB7XHJcbiAgICByZXN1bHQucmF3VHJhbnNhY3Rpb24gPSBnZXRSYXdUcmFuc2FjdGlvbihyYXdUcmFuc2FjdGlvbik7XHJcbiAgfVxyXG5cclxuICByZXR1cm4gcmVzdWx0O1xyXG59XHJcbmludGVyZmFjZSBTY3JhcGVkVHJhbnNhY3Rpb25zUmVzdWx0IHtcclxuICByZXN1bHQ/OiB7XHJcbiAgICB0cmFuc2FjdGlvbnM6IFNjcmFwZWRUcmFuc2FjdGlvbltdO1xyXG4gIH07XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGZldGNoVHJhbnNhY3Rpb25zRm9yTW9udGgocGFnZTogUGFnZSwgbW9udGhNb21lbnQ6IE1vbWVudCwgb3B0aW9ucz86IFNjcmFwZXJPcHRpb25zKSB7XHJcbiAgY29uc3QgdXJsID0gZ2V0VHJhbnNhY3Rpb25zVXJsKG1vbnRoTW9tZW50KTtcclxuXHJcbiAgY29uc3QgZGF0YSA9IGF3YWl0IGZldGNoR2V0V2l0aGluUGFnZTxTY3JhcGVkVHJhbnNhY3Rpb25zUmVzdWx0PihwYWdlLCB1cmwpO1xyXG4gIGNvbnN0IHRyYW5zYWN0aW9uc0J5QWNjb3VudDogUmVjb3JkPHN0cmluZywgVHJhbnNhY3Rpb25bXT4gPSB7fTtcclxuXHJcbiAgaWYgKCFkYXRhIHx8ICFkYXRhLnJlc3VsdCkgcmV0dXJuIHRyYW5zYWN0aW9uc0J5QWNjb3VudDtcclxuXHJcbiAgZGF0YS5yZXN1bHQudHJhbnNhY3Rpb25zXHJcbiAgICAvLyBGaWx0ZXIgb3V0IG5vbi10cmFuc2FjdGlvbnMgd2l0aG91dCBhIHBsYW4gdHlwZSwgZS5nLiBzdW1tYXJ5IHJvd3NcclxuICAgIC5maWx0ZXIodHJhbnNhY3Rpb24gPT4gISF0cmFuc2FjdGlvbi5wbGFuTmFtZSlcclxuICAgIC5mb3JFYWNoKCh0cmFuc2FjdGlvbjogU2NyYXBlZFRyYW5zYWN0aW9uKSA9PiB7XHJcbiAgICAgIGlmICghdHJhbnNhY3Rpb25zQnlBY2NvdW50W3RyYW5zYWN0aW9uLnNob3J0Q2FyZE51bWJlcl0pIHtcclxuICAgICAgICB0cmFuc2FjdGlvbnNCeUFjY291bnRbdHJhbnNhY3Rpb24uc2hvcnRDYXJkTnVtYmVyXSA9IFtdO1xyXG4gICAgICB9XHJcblxyXG4gICAgICBjb25zdCBtYXBwZWRUcmFuc2FjdGlvbiA9IG1hcFRyYW5zYWN0aW9uKHRyYW5zYWN0aW9uLCBvcHRpb25zKTtcclxuICAgICAgdHJhbnNhY3Rpb25zQnlBY2NvdW50W3RyYW5zYWN0aW9uLnNob3J0Q2FyZE51bWJlcl0ucHVzaChtYXBwZWRUcmFuc2FjdGlvbik7XHJcbiAgICB9KTtcclxuXHJcbiAgcmV0dXJuIHRyYW5zYWN0aW9uc0J5QWNjb3VudDtcclxufVxyXG5cclxuZnVuY3Rpb24gYWRkUmVzdWx0KGFsbFJlc3VsdHM6IFJlY29yZDxzdHJpbmcsIFRyYW5zYWN0aW9uW10+LCByZXN1bHQ6IFJlY29yZDxzdHJpbmcsIFRyYW5zYWN0aW9uW10+KSB7XHJcbiAgY29uc3QgY2xvbmVkUmVzdWx0czogUmVjb3JkPHN0cmluZywgVHJhbnNhY3Rpb25bXT4gPSB7IC4uLmFsbFJlc3VsdHMgfTtcclxuICBPYmplY3Qua2V5cyhyZXN1bHQpLmZvckVhY2goYWNjb3VudE51bWJlciA9PiB7XHJcbiAgICBpZiAoIWNsb25lZFJlc3VsdHNbYWNjb3VudE51bWJlcl0pIHtcclxuICAgICAgY2xvbmVkUmVzdWx0c1thY2NvdW50TnVtYmVyXSA9IFtdO1xyXG4gICAgfVxyXG4gICAgY2xvbmVkUmVzdWx0c1thY2NvdW50TnVtYmVyXS5wdXNoKC4uLnJlc3VsdFthY2NvdW50TnVtYmVyXSk7XHJcbiAgfSk7XHJcbiAgcmV0dXJuIGNsb25lZFJlc3VsdHM7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIHByZXBhcmVUcmFuc2FjdGlvbnMoXHJcbiAgdHhuczogVHJhbnNhY3Rpb25bXSxcclxuICBzdGFydE1vbWVudDogbW9tZW50Lk1vbWVudCxcclxuICBjb21iaW5lSW5zdGFsbG1lbnRzOiBib29sZWFuLFxyXG4gIGVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZTogYm9vbGVhbixcclxuKSB7XHJcbiAgbGV0IGNsb25lZFR4bnMgPSBBcnJheS5mcm9tKHR4bnMpO1xyXG4gIGlmICghY29tYmluZUluc3RhbGxtZW50cykge1xyXG4gICAgY2xvbmVkVHhucyA9IGZpeEluc3RhbGxtZW50cyhjbG9uZWRUeG5zKTtcclxuICB9XHJcbiAgY2xvbmVkVHhucyA9IHNvcnRUcmFuc2FjdGlvbnNCeURhdGUoY2xvbmVkVHhucyk7XHJcbiAgY2xvbmVkVHhucyA9IGVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZVxyXG4gICAgPyBmaWx0ZXJPbGRUcmFuc2FjdGlvbnMoY2xvbmVkVHhucywgc3RhcnRNb21lbnQsIGNvbWJpbmVJbnN0YWxsbWVudHMgfHwgZmFsc2UpXHJcbiAgICA6IGNsb25lZFR4bnM7XHJcbiAgcmV0dXJuIGNsb25lZFR4bnM7XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGZldGNoVHJhbnNhY3Rpb25zKHBhZ2U6IFBhZ2UsIG9wdGlvbnM6IFNjcmFwZXJPcHRpb25zKSB7XHJcbiAgY29uc3QgZnV0dXJlTW9udGhzVG9TY3JhcGUgPSBvcHRpb25zLmZ1dHVyZU1vbnRoc1RvU2NyYXBlID8/IDE7XHJcbiAgY29uc3QgZGVmYXVsdFN0YXJ0TW9tZW50ID0gbW9tZW50KCkuc3VidHJhY3QoMSwgJ3llYXJzJyk7XHJcbiAgY29uc3Qgc3RhcnRNb21lbnRMaW1pdCA9IG1vbWVudCgpLnN1YnRyYWN0KDQsICd5ZWFycycpO1xyXG4gIGNvbnN0IHN0YXJ0RGF0ZSA9IG9wdGlvbnMuc3RhcnREYXRlIHx8IGRlZmF1bHRTdGFydE1vbWVudC50b0RhdGUoKTtcclxuICBjb25zdCBzdGFydE1vbWVudCA9IG1vbWVudC5tYXgoc3RhcnRNb21lbnRMaW1pdCwgbW9tZW50KHN0YXJ0RGF0ZSkpO1xyXG4gIGNvbnN0IGFsbE1vbnRocyA9IGdldEFsbE1vbnRoTW9tZW50cyhzdGFydE1vbWVudCwgZnV0dXJlTW9udGhzVG9TY3JhcGUpO1xyXG5cclxuICBhd2FpdCBsb2FkQ2F0ZWdvcmllcyhwYWdlKTtcclxuICBjb25zdCBob21lUGFnZUNhcmRzID0gYXdhaXQgbG9hZEhvbWVQYWdlRGF0YShwYWdlKTtcclxuXHJcbiAgbGV0IGFsbFJlc3VsdHM6IFJlY29yZDxzdHJpbmcsIFRyYW5zYWN0aW9uW10+ID0ge307XHJcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCBhbGxNb250aHMubGVuZ3RoOyBpICs9IDEpIHtcclxuICAgIGNvbnN0IHJlc3VsdCA9IGF3YWl0IGZldGNoVHJhbnNhY3Rpb25zRm9yTW9udGgocGFnZSwgYWxsTW9udGhzW2ldLCBvcHRpb25zKTtcclxuICAgIGFsbFJlc3VsdHMgPSBhZGRSZXN1bHQoYWxsUmVzdWx0cywgcmVzdWx0KTtcclxuICB9XHJcblxyXG4gIE9iamVjdC5rZXlzKGFsbFJlc3VsdHMpLmZvckVhY2goYWNjb3VudE51bWJlciA9PiB7XHJcbiAgICBsZXQgdHhucyA9IGFsbFJlc3VsdHNbYWNjb3VudE51bWJlcl07XHJcbiAgICB0eG5zID0gcHJlcGFyZVRyYW5zYWN0aW9ucyhcclxuICAgICAgdHhucyxcclxuICAgICAgc3RhcnRNb21lbnQsXHJcbiAgICAgIG9wdGlvbnMuY29tYmluZUluc3RhbGxtZW50cyB8fCBmYWxzZSxcclxuICAgICAgb3B0aW9ucy5vdXRwdXREYXRhPy5lbmFibGVUcmFuc2FjdGlvbnNGaWx0ZXJCeURhdGUgPz8gdHJ1ZSxcclxuICAgICk7XHJcbiAgICBhbGxSZXN1bHRzW2FjY291bnROdW1iZXJdID0gdHhucztcclxuICB9KTtcclxuXHJcbiAgcmV0dXJuIHsgYWxsUmVzdWx0cywgaG9tZVBhZ2VDYXJkcyB9O1xyXG59XHJcblxyXG5mdW5jdGlvbiBnZXRQb3NzaWJsZUxvZ2luUmVzdWx0cyhwYWdlOiBQYWdlKTogUG9zc2libGVMb2dpblJlc3VsdHMge1xyXG4gIGNvbnN0IHVybHM6IFBvc3NpYmxlTG9naW5SZXN1bHRzID0ge307XHJcbiAgdXJsc1tMb2dpblJlc3VsdHMuU3VjY2Vzc10gPSBbU1VDQ0VTU19VUkxdO1xyXG4gIHVybHNbTG9naW5SZXN1bHRzLkNoYW5nZVBhc3N3b3JkXSA9IFtQQVNTV09SRF9FWFBJUkVEX1VSTF07XHJcbiAgdXJsc1tMb2dpblJlc3VsdHMuSW52YWxpZFBhc3N3b3JkXSA9IFtcclxuICAgIGFzeW5jICgpID0+IHtcclxuICAgICAgcmV0dXJuIGVsZW1lbnRQcmVzZW50T25QYWdlKHBhZ2UsIElOVkFMSURfREVUQUlMU19TRUxFQ1RPUik7XHJcbiAgICB9LFxyXG4gIF07XHJcbiAgdXJsc1tMb2dpblJlc3VsdHMuVW5rbm93bkVycm9yXSA9IFtcclxuICAgIGFzeW5jICgpID0+IHtcclxuICAgICAgcmV0dXJuIGVsZW1lbnRQcmVzZW50T25QYWdlKHBhZ2UsIExPR0lOX0VSUk9SX1NFTEVDVE9SKTtcclxuICAgIH0sXHJcbiAgXTtcclxuICByZXR1cm4gdXJscztcclxufVxyXG5cclxuZnVuY3Rpb24gY3JlYXRlTG9naW5GaWVsZHMoY3JlZGVudGlhbHM6IFNjcmFwZXJTcGVjaWZpY0NyZWRlbnRpYWxzKSB7XHJcbiAgcmV0dXJuIFtcclxuICAgIHsgc2VsZWN0b3I6ICcjdXNlci1uYW1lJywgdmFsdWU6IGNyZWRlbnRpYWxzLnVzZXJuYW1lIH0sXHJcbiAgICB7IHNlbGVjdG9yOiAnI3Bhc3N3b3JkJywgdmFsdWU6IGNyZWRlbnRpYWxzLnBhc3N3b3JkIH0sXHJcbiAgXTtcclxufVxyXG5cclxudHlwZSBTY3JhcGVyU3BlY2lmaWNDcmVkZW50aWFscyA9IHsgdXNlcm5hbWU6IHN0cmluZzsgcGFzc3dvcmQ6IHN0cmluZyB9O1xyXG5cclxuY2xhc3MgTWF4U2NyYXBlciBleHRlbmRzIEJhc2VTY3JhcGVyV2l0aEJyb3dzZXI8U2NyYXBlclNwZWNpZmljQ3JlZGVudGlhbHM+IHtcclxuICBnZXRMb2dpbk9wdGlvbnMoY3JlZGVudGlhbHM6IFNjcmFwZXJTcGVjaWZpY0NyZWRlbnRpYWxzKTogTG9naW5PcHRpb25zIHtcclxuICAgIHJldHVybiB7XHJcbiAgICAgIGxvZ2luVXJsOiBMT0dJTl9VUkwsXHJcbiAgICAgIGZpZWxkczogY3JlYXRlTG9naW5GaWVsZHMoY3JlZGVudGlhbHMpLFxyXG4gICAgICBzdWJtaXRCdXR0b25TZWxlY3RvcjogJ2FwcC11c2VyLWxvZ2luLWZvcm0gLmdlbmVyYWwtYnV0dG9uLnNlbmQtbWUtY29kZScsXHJcbiAgICAgIHByZUFjdGlvbjogYXN5bmMgKCkgPT4ge1xyXG4gICAgICAgIGlmIChhd2FpdCBlbGVtZW50UHJlc2VudE9uUGFnZSh0aGlzLnBhZ2UsICcjY2xvc2VQb3B1cCcpKSB7XHJcbiAgICAgICAgICBhd2FpdCBjbGlja0J1dHRvbih0aGlzLnBhZ2UsICcjY2xvc2VQb3B1cCcpO1xyXG4gICAgICAgIH1cclxuICAgICAgICBhd2FpdCBjbGlja0J1dHRvbih0aGlzLnBhZ2UsICcucGVyc29uYWwtYXJlYSA+IGEuZ28tdG8tcGVyc29uYWwtYXJlYScpO1xyXG4gICAgICAgIGlmIChhd2FpdCBlbGVtZW50UHJlc2VudE9uUGFnZSh0aGlzLnBhZ2UsICcubG9naW4tbGluayNwcml2YXRlJykpIHtcclxuICAgICAgICAgIGF3YWl0IGNsaWNrQnV0dG9uKHRoaXMucGFnZSwgJy5sb2dpbi1saW5rI3ByaXZhdGUnKTtcclxuICAgICAgICB9XHJcbiAgICAgICAgLy8gVHJ5IHR3aWNlIGluIGNhc2UgaXQgY2FuJ3QgZmluZCBpdCB0aGUgZmlyc3QgdGltZVxyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICBhd2FpdCB3YWl0VW50aWxFbGVtZW50Rm91bmQodGhpcy5wYWdlLCAnI2xvZ2luLXBhc3N3b3JkLWxpbmsnLCB0cnVlLCAxMDAwMCk7XHJcbiAgICAgICAgfSBjYXRjaCB7XHJcbiAgICAgICAgICBhd2FpdCBzbGVlcCgxMDAwKTtcclxuICAgICAgICAgIGF3YWl0IHdhaXRVbnRpbEVsZW1lbnRGb3VuZCh0aGlzLnBhZ2UsICcjbG9naW4tcGFzc3dvcmQtbGluaycsIHRydWUsIDEwMDAwKTtcclxuICAgICAgICB9XHJcbiAgICAgICAgYXdhaXQgY2xpY2tCdXR0b24odGhpcy5wYWdlLCAnI2xvZ2luLXBhc3N3b3JkLWxpbmsnKTtcclxuICAgICAgICBhd2FpdCB3YWl0VW50aWxFbGVtZW50Rm91bmQodGhpcy5wYWdlLCAnI2xvZ2luLXBhc3N3b3JkLnRhYi1wYW5lLmFjdGl2ZSBhcHAtdXNlci1sb2dpbi1mb3JtJywgdHJ1ZSk7XHJcbiAgICAgIH0sXHJcbiAgICAgIGNoZWNrUmVhZGluZXNzOiBhc3luYyAoKSA9PiB7XHJcbiAgICAgICAgYXdhaXQgd2FpdFVudGlsRWxlbWVudEZvdW5kKHRoaXMucGFnZSwgJy5wZXJzb25hbC1hcmVhID4gYS5nby10by1wZXJzb25hbC1hcmVhJywgdHJ1ZSk7XHJcbiAgICAgIH0sXHJcbiAgICAgIHBvc3RBY3Rpb246IGFzeW5jICgpID0+IHJlZGlyZWN0T3JEaWFsb2codGhpcy5wYWdlKSxcclxuICAgICAgcG9zc2libGVSZXN1bHRzOiBnZXRQb3NzaWJsZUxvZ2luUmVzdWx0cyh0aGlzLnBhZ2UpLFxyXG4gICAgICB3YWl0VW50aWw6ICdkb21jb250ZW50bG9hZGVkJyxcclxuICAgIH07XHJcbiAgfVxyXG5cclxuICBhc3luYyBmZXRjaERhdGEoKSB7XHJcbiAgICBjb25zdCB7IGFsbFJlc3VsdHMsIGhvbWVQYWdlQ2FyZHMgfSA9IGF3YWl0IGZldGNoVHJhbnNhY3Rpb25zKHRoaXMucGFnZSwgdGhpcy5vcHRpb25zKTtcclxuICAgIGNvbnN0IGFjY291bnRzOiBUcmFuc2FjdGlvbnNBY2NvdW50W10gPSBPYmplY3Qua2V5cyhhbGxSZXN1bHRzKS5tYXAoYWNjb3VudE51bWJlciA9PiB7XHJcbiAgICAgIGNvbnN0IGNhcmQgPSBob21lUGFnZUNhcmRzLmdldChhY2NvdW50TnVtYmVyKTtcclxuICAgICAgcmV0dXJuIHtcclxuICAgICAgICBhY2NvdW50TnVtYmVyLFxyXG4gICAgICAgIHR4bnM6IGFsbFJlc3VsdHNbYWNjb3VudE51bWJlcl0sXHJcbiAgICAgICAgYmFsYW5jZTogY2FyZCA/IGdldENhcmRCYWxhbmNlKGNhcmQpIDogdW5kZWZpbmVkLFxyXG4gICAgICAgIGJhbGFuY2VEYXRlOiBjYXJkID8gZ2V0Q2FyZEJhbGFuY2VEYXRlKGNhcmQpIDogdW5kZWZpbmVkLFxyXG4gICAgICAgIGNhcmRGcmFtZTogY2FyZD8uQ3JlZGl0TGltaXQgPz8gdW5kZWZpbmVkLFxyXG4gICAgICB9O1xyXG4gICAgfSk7XHJcblxyXG4gICAgcmV0dXJuIHtcclxuICAgICAgc3VjY2VzczogdHJ1ZSxcclxuICAgICAgYWNjb3VudHMsXHJcbiAgICB9O1xyXG4gIH1cclxufVxyXG5cclxuZXhwb3J0IGRlZmF1bHQgTWF4U2NyYXBlcjtcclxuIl0sIm1hcHBpbmdzIjoiOzs7Ozs7O0FBQUEsSUFBQUEsT0FBQSxHQUFBQyxzQkFBQSxDQUFBQyxPQUFBO0FBRUEsSUFBQUMsVUFBQSxHQUFBRCxPQUFBO0FBQ0EsSUFBQUUsTUFBQSxHQUFBSCxzQkFBQSxDQUFBQyxPQUFBO0FBQ0EsSUFBQUcsTUFBQSxHQUFBSCxPQUFBO0FBQ0EsSUFBQUkscUJBQUEsR0FBQUosT0FBQTtBQUNBLElBQUFLLE1BQUEsR0FBQUwsT0FBQTtBQUNBLElBQUFNLFdBQUEsR0FBQU4sT0FBQTtBQUNBLElBQUFPLGFBQUEsR0FBQVAsT0FBQTtBQU1BLElBQUFRLFFBQUEsR0FBQVIsT0FBQTtBQUNBLElBQUFTLGNBQUEsR0FBQVQsT0FBQTtBQUNBLElBQUFVLHVCQUFBLEdBQUFWLE9BQUE7QUFLcUMsU0FBQUQsdUJBQUFZLENBQUEsV0FBQUEsQ0FBQSxJQUFBQSxDQUFBLENBQUFDLFVBQUEsR0FBQUQsQ0FBQSxLQUFBRSxPQUFBLEVBQUFGLENBQUE7QUFHckMsTUFBTUcsS0FBSyxHQUFHLElBQUFDLGVBQVEsRUFBQyxLQUFLLENBQUM7QUF3QjdCLE1BQU1DLG9CQUFvQixHQUFHLCtCQUErQjtBQUM1RCxNQUFNQyxnQkFBZ0IsR0FBRyx1QkFBdUI7QUFDaEQsTUFBTUMsa0JBQWtCLEdBQUcsR0FBR0QsZ0JBQWdCLGlDQUFpQztBQUUvRSxNQUFNRSxTQUFTLEdBQUcsR0FBR0YsZ0JBQWdCLFFBQVE7QUFDN0MsTUFBTUcsb0JBQW9CLEdBQUcsR0FBR0gsZ0JBQWdCLGlCQUFpQjtBQUNqRSxNQUFNSSxXQUFXLEdBQUcsR0FBR0osZ0JBQWdCLG9CQUFvQjtBQUFDLElBRXZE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