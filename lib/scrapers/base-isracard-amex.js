"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
exports.parseCardListBalances = parseCardListBalances;
var _moment = _interopRequireDefault(require("moment"));
var _constants = require("../constants");
var _definitions = require("../definitions");
var _browser = require("../helpers/browser");
var _dates = _interopRequireDefault(require("../helpers/dates"));
var _debug = require("../helpers/debug");
var _fetch = require("../helpers/fetch");
var _arrays = require("../helpers/arrays");
var _transactions = require("../helpers/transactions");
var _waiting = require("../helpers/waiting");
var _transactions2 = require("../transactions");
var _baseScraperWithBrowser = require("./base-scraper-with-browser");
var _errors = require("./errors");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
const RATE_LIMIT = {
  SLEEP_BETWEEN: 2500,
  // Sweet spot: 2.5s base delay (randomized up to 3s)
  TRANSACTIONS_BATCH_SIZE: 10
};
const COUNTRY_CODE = '212';
const ID_TYPE = '1';
const INSTALLMENTS_KEYWORD = 'תשלום';
const DATE_FORMAT = 'DD/MM/YYYY';
const BALANCE_DATE_OUTPUT_FORMAT = 'YYYY-MM-DD[T]HH:mm:ss';
const CARD_LIST_PAGE_PATH = '/personalarea/cardlist/?WebPage=true';
const CARD_LIST_BALANCE_READY_MARKERS = ['עבור כרטיס שמסתיים ב', 'נותר לניצול:'];
const CARD_SUFFIX_PATTERN = '(\\d{4})';
const AMEX_CARD_SECTION_SEPARATOR = new RegExp('עבור כרטיס שמסתיים ב\\s*');
const AMEX_CARD_BALANCE_PATTERN = /ניצלת עד כה\s*([\d,.]+)\s*(?:₪)?\s*מתוך מסגרת האשראי\s*([\d,.]+).*?נכון לתאריך\s*:?[\s]*(\d{2}[/\.\-]\d{2}[/\.\-]\d{4})/s;
const ISRACARD_CARD_BALANCE_PATTERN = new RegExp(`${CARD_SUFFIX_PATTERN}[\\s\\S]*?מסגרת:\\s*₪?\\s*([\\d,.]+)[\\s\\S]*?נותר לניצול:\\s*₪?\\s*([\\d,.]+)`, 'g');
const ISRACARD_CARD_BALANCE_DATE_PATTERN = /לחיוב ב-(\d{2}[/.\-]\d{2})/;
const debug = (0, _debug.getDebug)('base-isracard-amex');
function parseCardListBalances(pageText) {
  const balances = new Map();
  const cardSections = pageText.split(AMEX_CARD_SECTION_SEPARATOR).slice(1);
  cardSections.forEach(cardSection => {
    const cardSuffix = cardSection.match(new RegExp(`^${CARD_SUFFIX_PATTERN}`))?.[1];
    const balanceMatch = cardSection.match(AMEX_CARD_BALANCE_PATTERN);
    if (!cardSuffix || !balanceMatch) {
      return;
    }
    const balance = Number(balanceMatch[1].replace(/,/g, ''));
    const cardFrame = Number(balanceMatch[2].replace(/,/g, ''));
    const balanceDate = (0, _moment.default)(balanceMatch[3].replace(/[.-]/g, '/'), DATE_FORMAT, true);
    if (!Number.isFinite(balance) || !Number.isFinite(cardFrame) || !balanceDate.isValid()) {
      return;
    }
    balances.set(cardSuffix, {
      balance: -balance,
      balanceDate: balanceDate.format(BALANCE_DATE_OUTPUT_FORMAT),
      cardFrame
    });
  });
  const isracardBalanceDates = [...pageText.matchAll(new RegExp(ISRACARD_CARD_BALANCE_DATE_PATTERN, 'g'))].map(([, date]) => date);
  const uniqueIsracardBalanceDates = [...new Set(isracardBalanceDates)];
  const fallbackIsracardBalanceDate = uniqueIsracardBalanceDates.length === 1 ? uniqueIsracardBalanceDates[0] : undefined;
  const isracardCards = [...pageText.matchAll(ISRACARD_CARD_BALANCE_PATTERN)];
  for (const isracardCard of isracardCards) {
    const [, cardSuffix, cardFrameValue, remainingCreditValue] = isracardCard;
    const cardBalanceDateValue = isracardCard[0].match(ISRACARD_CARD_BALANCE_DATE_PATTERN)?.[1];
    const cardFrame = Number(cardFrameValue.replace(/,/g, ''));
    const remainingCredit = Number(remainingCreditValue.replace(/,/g, ''));
    // Cancelled cards have no usable frame and should not inherit another card's date.
    const canUseFallbackBalanceDate = cardFrame > 0;
    // Some active cards omit the date from their own block but share one page-level billing date.
    const balanceDateValue = cardBalanceDateValue ?? (canUseFallbackBalanceDate ? fallbackIsracardBalanceDate : undefined);
    const balanceDate = balanceDateValue ? (0, _moment.default)(balanceDateValue.replace(/[.-]/g, '/'), 'DD/MM', true) : undefined;
    if (!Number.isFinite(cardFrame) || !Number.isFinite(remainingCredit) || balanceDate && !balanceDate.isValid()) {
      continue;
    }
    const balance = remainingCredit - cardFrame;
    const formattedBalanceDate = balanceDate?.format(BALANCE_DATE_OUTPUT_FORMAT);
    balances.set(cardSuffix, {
      balance,
      cardFrame,
      ...(formattedBalanceDate ? {
        balanceDate: formattedBalanceDate
      } : {})
    });
  }
  return balances;
}
function getAccountsUrl(servicesUrl, monthMoment) {
  const billingDate = monthMoment.format('YYYY-MM-DD');
  const url = new URL(servicesUrl);
  url.searchParams.set('reqName', 'DashboardMonth');
  url.searchParams.set('actionCode', '0');
  url.searchParams.set('billingDate', billingDate);
  url.searchParams.set('format', 'Json');
  return url.toString();
}
async function fetchAccounts(page, servicesUrl, monthMoment) {
  const startTime = performance.now();
  const dataUrl = getAccountsUrl(servicesUrl, monthMoment);
  debug(`fetching accounts for ${monthMoment.format('YYYY-MM')} from ${dataUrl}`);
  await (0, _waiting.randomDelay)(RATE_LIMIT.SLEEP_BETWEEN, RATE_LIMIT.SLEEP_BETWEEN + 500);
  const dataResult = await (0, _fetch.fetchGetWithinPage)(page, dataUrl);
  debug(`Fetch for ${monthMoment.format('YYYY-MM')} completed in ${performance.now() - startTime}ms`);
  if (dataResult && dataResult.Header?.Status === '1' && dataResult.DashboardMonthBean) {
    const {
      cardsCharges
    } = dataResult.DashboardMonthBean;
    if (cardsCharges) {
      return cardsCharges.map(cardCharge => {
        return {
          index: parseInt(cardCharge.cardIndex, 10),
          accountNumber: cardCharge.cardNumber,
          processedDate: (0, _moment.default)(cardCharge.billingDate, DATE_FORMAT).toISOString()
        };
      });
    }
  }
  return [];
}
function getTransactionsUrl(servicesUrl, monthMoment) {
  const month = monthMoment.month() + 1;
  const year = monthMoment.year();
  const monthStr = month < 10 ? `0${month}` : month.toString();
  const url = new URL(servicesUrl);
  url.searchParams.set('reqName', 'CardsTransactionsList');
  url.searchParams.set('month', monthStr);
  url.searchParams.set('year', `${year}`);
  url.searchParams.set('requiredDate', 'N');
  return url.toString();
}
function convertCurrency(currencyStr) {
  if (currencyStr === _constants.SHEKEL_CURRENCY_KEYWORD || currencyStr === _constants.ALT_SHEKEL_CURRENCY) {
    return _constants.SHEKEL_CURRENCY;
  }
  return currencyStr;
}
function getInstallmentsInfo(txn) {
  if (!txn.moreInfo || !txn.moreInfo.includes(INSTALLMENTS_KEYWORD)) {
    return undefined;
  }
  const matches = txn.moreInfo.match(/\d+/g);
  if (!matches || matches.length < 2) {
    return undefined;
  }
  return {
    number: parseInt(matches[0], 10),
    total: parseInt(matches[1], 10)
  };
}
function getTransactionType(txn) {
  return getInstallmentsInfo(txn) ? _transactions2.TransactionTypes.Installments : _transactions2.TransactionTypes.Normal;
}
function convertTransactions(txns, processedDate, options) {
  const filteredTxns = txns.filter(txn => txn.dealSumType !== '1' && txn.voucherNumberRatz !== '000000000' && txn.voucherNumberRatzOutbound !== '000000000');
  return filteredTxns.map(txn => {
    const isOutbound = txn.dealSumOutbound;
    const txnDateStr = isOutbound ? txn.fullPurchaseDateOutbound : txn.fullPurchaseDate;
    const txnMoment = (0, _moment.default)(txnDateStr, DATE_FORMAT);
    const currentProcessedDate = txn.fullPaymentDate ? (0, _moment.default)(txn.fullPaymentDate, DATE_FORMAT).toISOString() : processedDate;
    const result = {
      type: getTransactionType(txn),
      identifier: parseInt(isOutbound ? txn.voucherNumberRatzOutbound : txn.voucherNumberRatz, 10),
      date: txnMoment.toISOString(),
      processedDate: currentProcessedDate,
      originalAmount: isOutbound ? -txn.dealSumOutbound : -txn.dealSum,
      originalCurrency: convertCurrency(txn.currentPaymentCurrency ?? txn.currencyId),
      chargedAmount: isOutbound ? -txn.paymentSumOutbound : -txn.paymentSum,
      chargedCurrency: convertCurrency(txn.currencyId),
      description: isOutbound ? txn.fullSupplierNameOutbound : txn.fullSupplierNameHeb,
      memo: txn.moreInfo || '',
      installments: getInstallmentsInfo(txn) || undefined,
      status: _transactions2.TransactionStatuses.Completed
    };
    if (options?.includeRawTransaction) {
      result.rawTransaction = (0, _transactions.getRawTransaction)(txn);
    }
    return result;
  });
}
async function fetchTransactions(page, options, companyServiceOptions, startMoment, monthMoment) {
  const startTime = performance.now();
  const accounts = await fetchAccounts(page, companyServiceOptions.servicesUrl, monthMoment);
  const dataUrl = getTransactionsUrl(companyServiceOptions.servicesUrl, monthMoment);
  debug(`fetching transactions for ${monthMoment.format('YYYY-MM')} from ${dataUrl}`);
  await (0, _waiting.randomDelay)(RATE_LIMIT.SLEEP_BETWEEN, RATE_LIMIT.SLEEP_BETWEEN + 500);
  const dataResult = await (0, _fetch.fetchGetWithinPage)(page, dataUrl);
  debug(`Fetch for ${monthMoment.format('YYYY-MM')} completed in ${performance.now() - startTime}ms`);
  if (dataResult && dataResult.Header?.Status === '1' && dataResult.CardsTransactionsListBean) {
    const accountTxns = {};
    accounts.forEach(account => {
      const txnGroups = dataResult.CardsTransactionsListBean?.[`Index${account.index}`]?.CurrentCardTransactions;
      if (txnGroups) {
        let allTxns = [];
        txnGroups.forEach(txnGroup => {
          if (txnGroup.txnIsrael) {
            const txns = convertTransactions(txnGroup.txnIsrael, account.processedDate, options);
            allTxns.push(...txns);
          }
          if (txnGroup.txnAbroad) {
            const txns = convertTransactions(txnGroup.txnAbroad, account.processedDate, options);
            allTxns.push(...txns);
          }
        });
        if (!options.combineInstallments) {
          allTxns = (0, _transactions.fixInstallments)(allTxns);
        }
        if (options.outputData?.enableTransactionsFilterByDate ?? true) {
          allTxns = (0, _transactions.filterOldTransactions)(allTxns, startMoment, options.combineInstallments || false);
        }
        accountTxns[account.accountNumber] = {
          accountNumber: account.accountNumber,
          index: account.index,
          txns: allTxns
        };
      }
    });
    return accountTxns;
  }
  return {};
}
async function fetchCardBalances(page, cardListPageUrl) {
  try {
    debug(`opening card balance page ${cardListPageUrl}`);
    await page.goto(cardListPageUrl, {
      waitUntil: 'domcontentloaded'
    });
    debug(`card balance page loaded at ${page.url()}`);
    await page.waitForFunction(markers => markers.some(marker => document.body.innerText.includes(marker)), {}, CARD_LIST_BALANCE_READY_MARKERS);
    const balances = parseCardListBalances(await page.evaluate(() => document.body.innerText));
    debug(`parsed card balances for ${balances.size} cards from card list page`);
    return balances;
  } catch (error) {
    debug(`failed to fetch card balances from ${cardListPageUrl}`, error);
    return new Map();
  }
}
async function getExtraScrapTransaction(page, options, month, accountIndex, transaction) {
  const url = new URL(options.servicesUrl);
  url.searchParams.set('reqName', 'PirteyIska_204');
  url.searchParams.set('CardIndex', accountIndex.toString());
  url.searchParams.set('shovarRatz', transaction.identifier.toString());
  url.searchParams.set('moedChiuv', month.format('MMYYYY'));
  debug(`fetching extra scrap for transaction ${transaction.identifier} for month ${month.format('YYYY-MM')}`);
  const data = await (0, _fetch.fetchGetWithinPage)(page, url.toString());
  if (!data) {
    return transaction;
  }
  const rawCategory = data.PirteyIska_204Bean?.sector ?? '';
  return {
    ...transaction,
    category: rawCategory.trim(),
    rawTransaction: (0, _transactions.getRawTransaction)(data, transaction)
  };
}
async function getExtraScrapAccount(page, options, accountMap, month) {
  const accounts = [];
  for (const account of Object.values(accountMap)) {
    debug(`get extra scrap for ${account.accountNumber} with ${account.txns.length} transactions`, month.format('YYYY-MM'));
    const txns = [];
    for (const txnsChunk of (0, _arrays.chunk)(account.txns, RATE_LIMIT.TRANSACTIONS_BATCH_SIZE)) {
      debug(`processing chunk of ${txnsChunk.length} transactions for account ${account.accountNumber}`);
      const updatedTxns = await Promise.all(txnsChunk.map(t => getExtraScrapTransaction(page, options, month, account.index, t)));
      await (0, _waiting.sleep)(RATE_LIMIT.SLEEP_BETWEEN);
      txns.push(...updatedTxns);
    }
    accounts.push({
      ...account,
      txns
    });
  }
  return accounts.reduce((m, x) => ({
    ...m,
    [x.accountNumber]: x
  }), {});
}
async function getAdditionalTransactionInformation(scraperOptions, accountsWithIndex, page, options, allMonths) {
  if (!scraperOptions.additionalTransactionInformation || scraperOptions.optInFeatures?.includes('isracard-amex:skipAdditionalTransactionInformation')) {
    return accountsWithIndex;
  }
  return (0, _waiting.runSerial)(accountsWithIndex.map((a, i) => () => getExtraScrapAccount(page, options, a, allMonths[i])));
}
async function fetchAllTransactions(page, options, companyServiceOptions, startMoment) {
  const fetchStartTime = performance.now();
  const futureMonthsToScrape = options.futureMonthsToScrape ?? 1;
  const allMonths = (0, _dates.default)(startMoment, futureMonthsToScrape);
  debug(`Fetching transactions for ${allMonths.length} months`);
  const results = await (0, _waiting.runSerial)(allMonths.map(monthMoment => () => {
    return fetchTransactions(page, options, companyServiceOptions, startMoment, monthMoment);
  }));
  const finalResult = await getAdditionalTransactionInformation(options, results, page, companyServiceOptions, allMonths);
  const cardBalances = await fetchCardBalances(page, companyServiceOptions.cardListPageUrl);
  const combinedTxns = {};
  finalResult.forEach(result => {
    Object.keys(result).forEach(accountNumber => {
      let txnsForAccount = combinedTxns[accountNumber];
      if (!txnsForAccount) {
        txnsForAccount = [];
        combinedTxns[accountNumber] = txnsForAccount;
      }
      const toBeAddedTxns = result[accountNumber].txns;
      combinedTxns[accountNumber].push(...toBeAddedTxns);
    });
  });
  const accounts = Object.keys(combinedTxns).map(accountNumber => {
    const balance = cardBalances.get(accountNumber);
    debug(`account ${accountNumber} balance ${balance ? 'matched' : 'not matched'}${balance ? `: ${balance.balance}` : ''}`);
    return {
      accountNumber,
      txns: combinedTxns[accountNumber],
      balance: balance?.balance,
      balanceDate: balance?.balanceDate,
      cardFrame: balance?.cardFrame
    };
  });
  debug(`fetchAllTransactions completed in ${performance.now() - fetchStartTime}ms`);
  return {
    success: true,
    accounts
  };
}
class IsracardAmexBaseScraper extends _baseScraperWithBrowser.BaseScraperWithBrowser {
  constructor(options, baseUrl, companyCode) {
    super(options);
    this.baseUrl = baseUrl;
    this.companyCode = companyCode;
    this.servicesUrl = `${baseUrl}/services/ProxyRequestHandler.ashx`;
    this.cardListPageUrl = `${baseUrl}${CARD_LIST_PAGE_PATH}`;
  }
  async login(credentials) {
    const loginStartTime = performance.now();
    await this.page.setRequestInterception(true);
    this.page.on('request', request => {
      if (request.url().includes('detector-dom.min.js')) {
        debug('force abort for request do download detector-dom.min.js resource');
        void request.abort(undefined, _browser.interceptionPriorities.abort);
      } else {
        void request.continue(undefined, _browser.interceptionPriorities.continue);
      }
    });
    await (0, _browser.maskHeadlessUserAgent)(this.page);
    await this.navigateTo(`${this.baseUrl}/personalarea/Login`);
    this.emitProgress(_definitions.ScraperProgressTypes.LoggingIn);
    const validateUrl = `${this.servicesUrl}?reqName=ValidateIdData`;
    const validateRequest = {
      id: credentials.id,
      cardSuffix: credentials.card6Digits,
      countryCode: COUNTRY_CODE,
      idType: ID_TYPE,
      checkLevel: '1',
      companyCode: this.companyCode
    };
    debug('logging in with validate request');
    const validateResult = await (0, _fetch.fetchPostWithinPage)(this.page, validateUrl, validateRequest);
    if (!validateResult || !validateResult.Header || validateResult.Header.Status !== '1' || !validateResult.ValidateIdDataBean) {
      throw new Error('unknown error during login');
    }
    const validateReturnCode = validateResult.ValidateIdDataBean.returnCode;
    debug(`user validate with return code '${validateReturnCode}'`);
    if (validateReturnCode === '1') {
      const {
        userName
      } = validateResult.ValidateIdDataBean;
      const loginUrl = `${this.servicesUrl}?reqName=performLogonI`;
      const request = {
        KodMishtamesh: userName,
        MisparZihuy: credentials.id,
        Sisma: credentials.password,
        cardSuffix: credentials.card6Digits,
        countryCode: COUNTRY_CODE,
        idType: ID_TYPE
      };
      debug('user login started');
      const loginResult = await (0, _fetch.fetchPostWithinPage)(this.page, loginUrl, request);
      debug(`user login with status '${loginResult?.status}'`, loginResult);
      if (loginResult && loginResult.status === '1') {
        this.emitProgress(_definitions.ScraperProgressTypes.LoginSuccess);
        debug(`Login completed in ${performance.now() - loginStartTime}ms`);
        return {
          success: true
        };
      }
      if (loginResult && loginResult.status === '3') {
        this.emitProgress(_definitions.ScraperProgressTypes.ChangePassword);
        return {
          success: false,
          errorType: _errors.ScraperErrorTypes.ChangePassword
        };
      }
      this.emitProgress(_definitions.ScraperProgressTypes.LoginFailed);
      return {
        success: false,
        errorType: _errors.ScraperErrorTypes.InvalidPassword
      };
    }
    if (validateReturnCode === '4') {
      this.emitProgress(_definitions.ScraperProgressTypes.ChangePassword);
      return {
        success: false,
        errorType: _errors.ScraperErrorTypes.ChangePassword
      };
    }
    this.emitProgress(_definitions.ScraperProgressTypes.LoginFailed);
    return {
      success: false,
      errorType: _errors.ScraperErrorTypes.InvalidPassword
    };
  }
  async fetchData() {
    const defaultStartMoment = (0, _moment.default)().subtract(1, 'years');
    const startDate = this.options.startDate || defaultStartMoment.toDate();
    const startMoment = _moment.default.max(defaultStartMoment, (0, _moment.default)(startDate));
    return fetchAllTransactions(this.page, this.options, {
      servicesUrl: this.servicesUrl,
      companyCode: this.companyCode,
      cardListPageUrl: this.cardListPageUrl
    }, startMoment);
  }
}
var _default = exports.default = IsracardAmexBaseScraper;
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfbW9tZW50IiwiX2ludGVyb3BSZXF1aXJlRGVmYXVsdCIsInJlcXVpcmUiLCJfY29uc3RhbnRzIiwiX2RlZmluaXRpb25zIiwiX2Jyb3dzZXIiLCJfZGF0ZXMiLCJfZGVidWciLCJfZmV0Y2giLCJfYXJyYXlzIiwiX3RyYW5zYWN0aW9ucyIsIl93YWl0aW5nIiwiX3RyYW5zYWN0aW9uczIiLCJfYmFzZVNjcmFwZXJXaXRoQnJvd3NlciIsIl9lcnJvcnMiLCJlIiwiX19lc01vZHVsZSIsImRlZmF1bHQiLCJSQVRFX0xJTUlUIiwiU0xFRVBfQkVUV0VFTiIsIlRSQU5TQUNUSU9OU19CQVRDSF9TSVpFIiwiQ09VTlRSWV9DT0RFIiwiSURfVFlQRSIsIklOU1RBTExNRU5UU19LRVlXT1JEIiwiREFURV9GT1JNQVQiLCJCQUxBTkNFX0RBVEVfT1VUUFVUX0ZPUk1BVCIsIkNBUkRfTElTVF9QQUdFX1BBVEgiLCJDQVJEX0xJU1RfQkFMQU5DRV9SRUFEWV9NQVJLRVJTIiwiQ0FSRF9TVUZGSVhfUEFUVEVSTiIsIkFNRVhfQ0FSRF9TRUNUSU9OX1NFUEFSQVRPUiIsIlJlZ0V4cCIsIkFNRVhfQ0FSRF9CQUxBTkNFX1BBVFRFUk4iLCJJU1JBQ0FSRF9DQVJEX0JBTEFOQ0VfUEFUVEVSTiIsIklTUkFDQVJEX0NBUkRfQkFMQU5DRV9EQVRFX1BBVFRFUk4iLCJkZWJ1ZyIsImdldERlYnVnIiwicGFyc2VDYXJkTGlzdEJhbGFuY2VzIiwicGFnZVRleHQiLCJiYWxhbmNlcyIsIk1hcCIsImNhcmRTZWN0aW9ucyIsInNwbGl0Iiwic2xpY2UiLCJmb3JFYWNoIiwiY2FyZFNlY3Rpb24iLCJjYXJkU3VmZml4IiwibWF0Y2giLCJiYWxhbmNlTWF0Y2giLCJiYWxhbmNlIiwiTnVtYmVyIiwicmVwbGFjZSIsImNhcmRGcmFtZSIsImJhbGFuY2VEYXRlIiwibW9tZW50IiwiaXNGaW5pdGUiLCJpc1ZhbGlkIiwic2V0IiwiZm9ybWF0IiwiaXNyYWNhcmRCYWxhbmNlRGF0ZXMiLCJtYXRjaEFsbCIsIm1hcCIsImRhdGUiLCJ1bmlxdWVJc3JhY2FyZEJhbGFuY2VEYXRlcyIsIlNldCIsImZhbGxiYWNrSXNyYWNhcmRCYWxhbmNlRGF0ZSIsImxlbmd0aCIsInVuZGVmaW5lZCIsImlzcmFjYXJkQ2FyZHMiLCJpc3JhY2FyZENhcmQiLCJjYXJkRnJhbWVWYWx1ZSIsInJlbWFpbmluZ0NyZWRpdFZhbHVlIiwiY2FyZEJhbGFuY2VEYXRlVmFsdWUiLCJyZW1haW5pbmdDcmVkaXQiLCJjYW5Vc2VGYWxsYmFja0JhbGFuY2VEYXRlIiwiYmFsYW5jZURhdGVWYWx1ZSIsImZvcm1hdHRlZEJhbGFuY2VEYXRlIiwiZ2V0QWNjb3VudHNVcmwiLCJzZXJ2aWNlc1VybCIsIm1vbnRoTW9tZW50IiwiYmlsbGluZ0RhdGUiLCJ1cmwiLCJVUkwiLCJzZWFyY2hQYXJhbXMiLCJ0b1N0cmluZyIsImZldGNoQWNjb3VudHMiLCJwYWdlIiwic3RhcnRUaW1lIiwicGVyZm9ybWFuY2UiLCJub3ciLCJkYXRhVXJsIiwicmFuZG9tRGVsYXkiLCJkYXRhUmVzdWx0IiwiZmV0Y2hHZXRXaXRoaW5QYWdlIiwiSGVhZGVyIiwiU3RhdHVzIiwiRGFzaGJvYXJkTW9udGhCZWFuIiwiY2FyZHNDaGFyZ2VzIiwiY2FyZENoYXJnZSIsImluZGV4IiwicGFyc2VJbnQiLCJjYXJkSW5kZXgiLCJhY2NvdW50TnVtYmVyIiwiY2FyZE51bWJlciIsInByb2Nlc3NlZERhdGUiLCJ0b0lTT1N0cmluZyIsImdldFRyYW5zYWN0aW9uc1VybCIsIm1vbnRoIiwieWVhciIsIm1vbnRoU3RyIiwiY29udmVydEN1cnJlbmN5IiwiY3VycmVuY3lTdHIiLCJTSEVLRUxfQ1VSUkVOQ1lfS0VZV09SRCIsIkFMVF9TSEVLRUxfQ1VSUkVOQ1kiLCJTSEVLRUxfQ1VSUkVOQ1kiLCJnZXRJbnN0YWxsbWVudHNJbmZvIiwidHhuIiwibW9yZUluZm8iLCJpbmNsdWRlcyIsIm1hdGNoZXMiLCJudW1iZXIiLCJ0b3RhbCIsImdldFRyYW5zYWN0aW9uVHlwZSIsIlRyYW5zYWN0aW9uVHlwZXMiLCJJbnN0YWxsbWVudHMiLCJOb3JtYWwiLCJjb252ZXJ0VHJhbnNhY3Rpb25zIiwidHhucyIsIm9wdGlvbnMiLCJmaWx0ZXJlZFR4bnMiLCJmaWx0ZXIiLCJkZWFsU3VtVHlwZSIsInZvdWNoZXJOdW1iZXJSYXR6Iiwidm91Y2hlck51bWJlclJhdHpPdXRib3VuZCIsImlzT3V0Ym91bmQiLCJkZWFsU3VtT3V0Ym91bmQiLCJ0eG5EYXRlU3RyIiwiZnVsbFB1cmNoYXNlRGF0ZU91dGJvdW5kIiwiZnVsbFB1cmNoYXNlRGF0ZSIsInR4bk1vbWVudCIsImN1cnJlbnRQcm9jZXNzZWREYXRlIiwiZnVsbFBheW1lbnREYXRlIiwicmVzdWx0IiwidHlwZSIsImlkZW50aWZpZXIiLCJvcmlnaW5hbEFtb3VudCIsImRlYWxTdW0iLCJvcmlnaW5hbEN1cnJlbmN5IiwiY3VycmVudFBheW1lbnRDdXJyZW5jeSIsImN1cnJlbmN5SWQiLCJjaGFyZ2VkQW1vdW50IiwicGF5bWVudFN1bU91dGJvdW5kIiwicGF5bWVudFN1bSIsImNoYXJnZWRDdXJyZW5jeSIsImRlc2NyaXB0aW9uIiwiZnVsbFN1cHBsaWVyTmFtZU91dGJvdW5kIiwiZnVsbFN1cHBsaWVyTmFtZUhlYiIsIm1lbW8iLCJpbnN0YWxsbWVudHMiLCJzdGF0dXMiLCJUcmFuc2FjdGlvblN0YXR1c2VzIiwiQ29tcGxldGVkIiwiaW5jbHVkZVJhd1RyYW5zYWN0aW9uIiwicmF3VHJhbnNhY3Rpb24iLCJnZXRSYXdUcmFuc2FjdGlvbiIsImZldGNoVHJhbnNhY3Rpb25zIiwiY29tcGFueVNlcnZpY2VPcHRpb25zIiwic3RhcnRNb21lbnQiLCJhY2NvdW50cyIsIkNhcmRzVHJhbnNhY3Rpb25zTGlzdEJlYW4iLCJhY2NvdW50VHhucyIsImFjY291bnQiLCJ0eG5Hcm91cHMiLCJDdXJyZW50Q2FyZFRyYW5zYWN0aW9ucyIsImFsbFR4bnMiLCJ0eG5Hcm91cCIsInR4bklzcmFlbCIsInB1c2giLCJ0eG5BYnJvYWQiLCJjb21iaW5lSW5zdGFsbG1lbnRzIiwiZml4SW5zdGFsbG1lbnRzIiwib3V0cHV0RGF0YSIsImVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZSIsImZpbHRlck9sZFRyYW5zYWN0aW9ucyIsImZldGNoQ2FyZEJhbGFuY2VzIiwiY2FyZExpc3RQYWdlVXJsIiwiZ290byIsIndhaXRVbnRpbCIsIndhaXRGb3JGdW5jdGlvbiIsIm1hcmtlcnMiLCJzb21lIiwibWFya2VyIiwiZG9jdW1lbnQiLCJib2R5IiwiaW5uZXJUZXh0IiwiZXZhbHVhdGUiLCJzaXplIiwiZXJyb3IiLCJnZXRFeHRyYVNjcmFwVHJhbnNhY3Rpb24iLCJhY2NvdW50SW5kZXgiLCJ0cmFuc2FjdGlvbiIsImRhdGEiLCJyYXdDYXRlZ29yeSIsIlBpcnRleUlza2FfMjA0QmVhbiIsInNlY3RvciIsImNhdGVnb3J5IiwidHJpbSIsImdldEV4dHJhU2NyYXBBY2NvdW50IiwiYWNjb3VudE1hcCIsIk9iamVjdCIsInZhbHVlcyIsInR4bnNDaHVuayIsImNodW5rIiwidXBkYXRlZFR4bnMiLCJQcm9taXNlIiwiYWxsIiwidCIsInNsZWVwIiwicmVkdWNlIiwibSIsIngiLCJnZXRBZGRpdGlvbmFsVHJhbnNhY3Rpb25JbmZvcm1hdGlvbiIsInNjcmFwZXJPcHRpb25zIiwiYWNjb3VudHNXaXRoSW5kZXgiLCJhbGxNb250aHMiLCJhZGRpdGlvbmFsVHJhbnNhY3Rpb25JbmZvcm1hdGlvbiIsIm9wdEluRmVhdHVyZXMiLCJydW5TZXJpYWwiLCJhIiwiaSIsImZldGNoQWxsVHJhbnNhY3Rpb25zIiwiZmV0Y2hTdGFydFRpbWUiLCJmdXR1cmVNb250aHNUb1NjcmFwZSIsImdldEFsbE1vbnRoTW9tZW50cyIsInJlc3VsdHMiLCJmaW5hbFJlc3VsdCIsImNhcmRCYWxhbmNlcyIsImNvbWJpbmVkVHhucyIsImtleXMiLCJ0eG5zRm9yQWNjb3VudCIsInRvQmVBZGRlZFR4bnMiLCJnZXQiLCJzdWNjZXNzIiwiSXNyYWNhcmRBbWV4QmFzZVNjcmFwZXIiLCJCYXNlU2NyYXBlcldpdGhCcm93c2VyIiwiY29uc3RydWN0b3IiLCJiYXNlVXJsIiwiY29tcGFueUNvZGUiLCJsb2dpbiIsImNyZWRlbnRpYWxzIiwibG9naW5TdGFydFRpbWUiLCJzZXRSZXF1ZXN0SW50ZXJjZXB0aW9uIiwib24iLCJyZXF1ZXN0IiwiYWJvcnQiLCJpbnRlcmNlcHRpb25Qcmlvcml0aWVzIiwiY29udGludWUiLCJtYXNrSGVhZGxlc3NVc2VyQWdlbnQiLCJuYXZpZ2F0ZVRvIiwiZW1pdFByb2dyZXNzIiwiU2NyYXBlclByb2dyZXNzVHlwZXMiLCJMb2dnaW5nSW4iLCJ2YWxpZGF0ZVVybCIsInZhbGlkYXRlUmVxdWVzdCIsImlkIiwiY2FyZDZEaWdpdHMiLCJjb3VudHJ5Q29kZSIsImlkVHlwZSIsImNoZWNrTGV2ZWwiLCJ2YWxpZGF0ZVJlc3VsdCIsImZldGNoUG9zdFdpdGhpblBhZ2UiLCJWYWxpZGF0ZUlkRGF0YUJlYW4iLCJFcnJvciIsInZhbGlkYXRlUmV0dXJuQ29kZSIsInJldHVybkNvZGUiLCJ1c2VyTmFtZSIsImxvZ2luVXJsIiwiS29kTWlzaHRhbWVzaCIsIk1pc3BhclppaHV5IiwiU2lzbWEiLCJwYXNzd29yZCIsImxvZ2luUmVzdWx0IiwiTG9naW5TdWNjZXNzIiwiQ2hhbmdlUGFzc3dvcmQiLCJlcnJvclR5cGUiLCJTY3JhcGVyRXJyb3JUeXBlcyIsIkxvZ2luRmFpbGVkIiwiSW52YWxpZFBhc3N3b3JkIiwiZmV0Y2hEYXRhIiwiZGVmYXVsdFN0YXJ0TW9tZW50Iiwic3VidHJhY3QiLCJzdGFydERhdGUiLCJ0b0RhdGUiLCJtYXgiLCJfZGVmYXVsdCIsImV4cG9ydHMiXSwic291cmNlcyI6WyIuLi8uLi9zcmMvc2NyYXBlcnMvYmFzZS1pc3JhY2FyZC1hbWV4LnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCBtb21lbnQsIHsgdHlwZSBNb21lbnQgfSBmcm9tICdtb21lbnQnO1xyXG5pbXBvcnQgeyB0eXBlIFBhZ2UgfSBmcm9tICdwdXBwZXRlZXInO1xyXG5pbXBvcnQgeyBBTFRfU0hFS0VMX0NVUlJFTkNZLCBTSEVLRUxfQ1VSUkVOQ1ksIFNIRUtFTF9DVVJSRU5DWV9LRVlXT1JEIH0gZnJvbSAnLi4vY29uc3RhbnRzJztcclxuaW1wb3J0IHsgU2NyYXBlclByb2dyZXNzVHlwZXMgfSBmcm9tICcuLi9kZWZpbml0aW9ucyc7XHJcbmltcG9ydCB7IGludGVyY2VwdGlvblByaW9yaXRpZXMsIG1hc2tIZWFkbGVzc1VzZXJBZ2VudCB9IGZyb20gJy4uL2hlbHBlcnMvYnJvd3Nlcic7XHJcbmltcG9ydCBnZXRBbGxNb250aE1vbWVudHMgZnJvbSAnLi4vaGVscGVycy9kYXRlcyc7XHJcbmltcG9ydCB7IGdldERlYnVnIH0gZnJvbSAnLi4vaGVscGVycy9kZWJ1Zyc7XHJcbmltcG9ydCB7IGZldGNoR2V0V2l0aGluUGFnZSwgZmV0Y2hQb3N0V2l0aGluUGFnZSB9IGZyb20gJy4uL2hlbHBlcnMvZmV0Y2gnO1xyXG5pbXBvcnQgeyBjaHVuayB9IGZyb20gJy4uL2hlbHBlcnMvYXJyYXlzJztcclxuaW1wb3J0IHsgZmlsdGVyT2xkVHJhbnNhY3Rpb25zLCBmaXhJbnN0YWxsbWVudHMsIGdldFJhd1RyYW5zYWN0aW9uIH0gZnJvbSAnLi4vaGVscGVycy90cmFuc2FjdGlvbnMnO1xyXG5pbXBvcnQgeyByYW5kb21EZWxheSwgcnVuU2VyaWFsLCBzbGVlcCB9IGZyb20gJy4uL2hlbHBlcnMvd2FpdGluZyc7XHJcbmltcG9ydCB7XHJcbiAgVHJhbnNhY3Rpb25TdGF0dXNlcyxcclxuICBUcmFuc2FjdGlvblR5cGVzLFxyXG4gIHR5cGUgVHJhbnNhY3Rpb24sXHJcbiAgdHlwZSBUcmFuc2FjdGlvbkluc3RhbGxtZW50cyxcclxuICB0eXBlIFRyYW5zYWN0aW9uc0FjY291bnQsXHJcbn0gZnJvbSAnLi4vdHJhbnNhY3Rpb25zJztcclxuaW1wb3J0IHsgQmFzZVNjcmFwZXJXaXRoQnJvd3NlciB9IGZyb20gJy4vYmFzZS1zY3JhcGVyLXdpdGgtYnJvd3Nlcic7XHJcbmltcG9ydCB7IFNjcmFwZXJFcnJvclR5cGVzIH0gZnJvbSAnLi9lcnJvcnMnO1xyXG5pbXBvcnQgeyB0eXBlIFNjcmFwZXJPcHRpb25zLCB0eXBlIFNjcmFwZXJTY3JhcGluZ1Jlc3VsdCB9IGZyb20gJy4vaW50ZXJmYWNlJztcclxuXHJcbmNvbnN0IFJBVEVfTElNSVQgPSB7XHJcbiAgU0xFRVBfQkVUV0VFTjogMjUwMCwgLy8gU3dlZXQgc3BvdDogMi41cyBiYXNlIGRlbGF5IChyYW5kb21pemVkIHVwIHRvIDNzKVxyXG4gIFRSQU5TQUNUSU9OU19CQVRDSF9TSVpFOiAxMCxcclxufSBhcyBjb25zdDtcclxuXHJcbmNvbnN0IENPVU5UUllfQ09ERSA9ICcyMTInO1xyXG5jb25zdCBJRF9UWVBFID0gJzEnO1xyXG5jb25zdCBJTlNUQUxMTUVOVFNfS0VZV09SRCA9ICfXqtep15zXldedJztcclxuXHJcbmNvbnN0IERBVEVfRk9STUFUID0gJ0REL01NL1lZWVknO1xyXG5jb25zdCBCQUxBTkNFX0RBVEVfT1VUUFVUX0ZPUk1BVCA9ICdZWVlZLU1NLUREW1RdSEg6bW06c3MnO1xyXG5cclxuY29uc3QgQ0FSRF9MSVNUX1BBR0VfUEFUSCA9ICcvcGVyc29uYWxhcmVhL2NhcmRsaXN0Lz9XZWJQYWdlPXRydWUnO1xyXG5jb25zdCBDQVJEX0xJU1RfQkFMQU5DRV9SRUFEWV9NQVJLRVJTID0gWyfXoteR15XXqCDXm9eo15jXmdehINep157Xodeq15nXmdedINeRJywgJ9eg15XXqteoINec16DXmdem15XXnDonXTtcclxuY29uc3QgQ0FSRF9TVUZGSVhfUEFUVEVSTiA9ICcoXFxcXGR7NH0pJztcclxuY29uc3QgQU1FWF9DQVJEX1NFQ1RJT05fU0VQQVJBVE9SID0gbmV3IFJlZ0V4cCgn16LXkdeV16gg15vXqNeY15nXoSDXqdee16HXqteZ15nXnSDXkVxcXFxzKicpO1xyXG5jb25zdCBBTUVYX0NBUkRfQkFMQU5DRV9QQVRURVJOID1cclxuICAv16DXmdem15zXqiDXoteTINeb15RcXHMqKFtcXGQsLl0rKVxccyooPzrigqopP1xccyrXnteq15XXmiDXnteh15LXqNeqINeU15DXqdeo15DXmVxccyooW1xcZCwuXSspLio/16DXm9eV158g15zXqteQ16jXmdeaXFxzKjo/W1xcc10qKFxcZHsyfVsvXFwuXFwtXVxcZHsyfVsvXFwuXFwtXVxcZHs0fSkvcztcclxuY29uc3QgSVNSQUNBUkRfQ0FSRF9CQUxBTkNFX1BBVFRFUk4gPSBuZXcgUmVnRXhwKFxyXG4gIGAke0NBUkRfU1VGRklYX1BBVFRFUk59W1xcXFxzXFxcXFNdKj/Xnteh15LXqNeqOlxcXFxzKuKCqj9cXFxccyooW1xcXFxkLC5dKylbXFxcXHNcXFxcU10qP9eg15XXqteoINec16DXmdem15XXnDpcXFxccyrigqo/XFxcXHMqKFtcXFxcZCwuXSspYCxcclxuICAnZycsXHJcbik7XHJcbmNvbnN0IElTUkFDQVJEX0NBUkRfQkFMQU5DRV9EQVRFX1BBVFRFUk4gPSAv15zXl9eZ15XXkSDXkS0oXFxkezJ9Wy8uXFwtXVxcZHsyfSkvO1xyXG5cclxuY29uc3QgZGVidWcgPSBnZXREZWJ1ZygnYmFzZS1pc3JhY2FyZC1hbWV4Jyk7XHJcblxyXG50eXBlIENvbXBhbnlTZXJ2aWNlT3B0aW9ucyA9IHtcclxuICBzZXJ2aWNlc1VybDogc3RyaW5nO1xyXG4gIGNvbXBhbnlDb2RlOiBzdHJpbmc7XHJcbiAgY2FyZExpc3RQYWdlVXJsOiBzdHJpbmc7XHJcbn07XHJcblxyXG50eXBlIFNjcmFwZWRBY2NvdW50c1dpdGhJbmRleCA9IFJlY29yZDxzdHJpbmcsIFRyYW5zYWN0aW9uc0FjY291bnQgJiB7IGluZGV4OiBudW1iZXIgfT47XHJcblxyXG5pbnRlcmZhY2UgU2NyYXBlZFRyYW5zYWN0aW9uIHtcclxuICBkZWFsU3VtVHlwZTogc3RyaW5nO1xyXG4gIHZvdWNoZXJOdW1iZXJSYXR6T3V0Ym91bmQ6IHN0cmluZztcclxuICB2b3VjaGVyTnVtYmVyUmF0ejogc3RyaW5nO1xyXG4gIG1vcmVJbmZvPzogc3RyaW5nO1xyXG4gIGRlYWxTdW1PdXRib3VuZDogYm9vbGVhbjtcclxuICBjdXJyZW5jeUlkOiBzdHJpbmc7XHJcbiAgY3VycmVudFBheW1lbnRDdXJyZW5jeTogc3RyaW5nO1xyXG4gIGRlYWxTdW06IG51bWJlcjtcclxuICBmdWxsUGF5bWVudERhdGU/OiBzdHJpbmc7XHJcbiAgZnVsbFB1cmNoYXNlRGF0ZT86IHN0cmluZztcclxuICBmdWxsUHVyY2hhc2VEYXRlT3V0Ym91bmQ/OiBzdHJpbmc7XHJcbiAgZnVsbFN1cHBsaWVyTmFtZUhlYjogc3RyaW5nO1xyXG4gIGZ1bGxTdXBwbGllck5hbWVPdXRib3VuZDogc3RyaW5nO1xyXG4gIHBheW1lbnRTdW06IG51bWJlcjtcclxuICBwYXltZW50U3VtT3V0Ym91bmQ6IG51bWJlcjtcclxufVxyXG5cclxuaW50ZXJmYWNlIFNjcmFwZWRBY2NvdW50IHtcclxuICBpbmRleDogbnVtYmVyO1xyXG4gIGFjY291bnROdW1iZXI6IHN0cmluZztcclxuICBwcm9jZXNzZWREYXRlOiBzdHJpbmc7XHJcbn1cclxuXHJcbmludGVyZmFjZSBTY3JhcGVkTG9naW5WYWxpZGF0aW9uIHtcclxuICBIZWFkZXI6IHtcclxuICAgIFN0YXR1czogc3RyaW5nO1xyXG4gIH07XHJcbiAgVmFsaWRhdGVJZERhdGFCZWFuPzoge1xyXG4gICAgdXNlck5hbWU/OiBzdHJpbmc7XHJcbiAgICByZXR1cm5Db2RlOiBzdHJpbmc7XHJcbiAgfTtcclxufVxyXG5cclxuaW50ZXJmYWNlIFNjcmFwZWRBY2NvdW50c1dpdGhpblBhZ2VSZXNwb25zZSB7XHJcbiAgSGVhZGVyOiB7XHJcbiAgICBTdGF0dXM6IHN0cmluZztcclxuICB9O1xyXG4gIERhc2hib2FyZE1vbnRoQmVhbj86IHtcclxuICAgIGNhcmRzQ2hhcmdlczoge1xyXG4gICAgICBjYXJkSW5kZXg6IHN0cmluZztcclxuICAgICAgY2FyZE51bWJlcjogc3RyaW5nO1xyXG4gICAgICBiaWxsaW5nRGF0ZTogc3RyaW5nO1xyXG4gICAgfVtdO1xyXG4gIH07XHJcbn1cclxuXHJcbmludGVyZmFjZSBTY3JhcGVkQ3VycmVudENhcmRUcmFuc2FjdGlvbnMge1xyXG4gIHR4bklzcmFlbD86IFNjcmFwZWRUcmFuc2FjdGlvbltdO1xyXG4gIHR4bkFicm9hZD86IFNjcmFwZWRUcmFuc2FjdGlvbltdO1xyXG59XHJcblxyXG5pbnRlcmZhY2UgU2NyYXBlZFRyYW5zYWN0aW9uRGF0YSB7XHJcbiAgSGVhZGVyPzoge1xyXG4gICAgU3RhdHVzOiBzdHJpbmc7XHJcbiAgfTtcclxuICBQaXJ0ZXlJc2thXzIwNEJlYW4/OiB7XHJcbiAgICBzZWN0b3I6IHN0cmluZztcclxuICB9O1xyXG5cclxuICBDYXJkc1RyYW5zYWN0aW9uc0xpc3RCZWFuPzogUmVjb3JkPFxyXG4gICAgc3RyaW5nLFxyXG4gICAge1xyXG4gICAgICBDdXJyZW50Q2FyZFRyYW5zYWN0aW9uczogU2NyYXBlZEN1cnJlbnRDYXJkVHJhbnNhY3Rpb25zW107XHJcbiAgICB9XHJcbiAgPjtcclxufVxyXG5cclxudHlwZSBTY3JhcGVkQ2FyZEJhbGFuY2UgPSB7XHJcbiAgYmFsYW5jZTogbnVtYmVyO1xyXG4gIGJhbGFuY2VEYXRlPzogc3RyaW5nO1xyXG4gIGNhcmRGcmFtZTogbnVtYmVyO1xyXG59O1xyXG5cclxuZXhwb3J0IGZ1bmN0aW9uIHBhcnNlQ2FyZExpc3RCYWxhbmNlcyhwYWdlVGV4dDogc3RyaW5nKTogTWFwPHN0cmluZywgU2NyYXBlZENhcmRCYWxhbmNlPiB7XHJcbiAgY29uc3QgYmFsYW5jZXMgPSBuZXcgTWFwPHN0cmluZywgU2NyYXBlZENhcmRCYWxhbmNlPigpO1xyXG4gIGNvbnN0IGNhcmRTZWN0aW9ucyA9IHBhZ2VUZXh0LnNwbGl0KEFNRVhfQ0FSRF9TRUNUSU9OX1NFUEFSQVRPUikuc2xpY2UoMSk7XHJcblxyXG4gIGNhcmRTZWN0aW9ucy5mb3JFYWNoKGNhcmRTZWN0aW9uID0+IHtcclxuICAgIGNvbnN0IGNhcmRTdWZmaXggPSBjYXJkU2VjdGlvbi5tYXRjaChuZXcgUmVnRXhwKGBeJHtDQVJEX1NVRkZJWF9QQVRURVJOfWApKT8uWzFdO1xyXG4gICAgY29uc3QgYmFsYW5jZU1hdGNoID0gY2FyZFNlY3Rpb24ubWF0Y2goQU1FWF9DQVJEX0JBTEFOQ0VfUEFUVEVSTik7XHJcbiAgICBpZiAoIWNhcmRTdWZmaXggfHwgIWJhbGFuY2VNYXRjaCkge1xyXG4gICAgICByZXR1cm47XHJcbiAgICB9XHJcblxyXG4gICAgY29uc3QgYmFsYW5jZSA9IE51bWJlcihiYWxhbmNlTWF0Y2hbMV0ucmVwbGFjZSgvLC9nLCAnJykpO1xyXG4gICAgY29uc3QgY2FyZEZyYW1lID0gTnVtYmVyKGJhbGFuY2VNYXRjaFsyXS5yZXBsYWNlKC8sL2csICcnKSk7XHJcbiAgICBjb25zdCBiYWxhbmNlRGF0ZSA9IG1vbWVudChiYWxhbmNlTWF0Y2hbM10ucmVwbGFjZSgvWy4tXS9nLCAnLycpLCBEQVRFX0ZPUk1BVCwgdHJ1ZSk7XHJcbiAgICBpZiAoIU51bWJlci5pc0Zpbml0ZShiYWxhbmNlKSB8fCAhTnVtYmVyLmlzRmluaXRlKGNhcmRGcmFtZSkgfHwgIWJhbGFuY2VEYXRlLmlzVmFsaWQoKSkge1xyXG4gICAgICByZXR1cm47XHJcbiAgICB9XHJcblxyXG4gICAgYmFsYW5jZXMuc2V0KGNhcmRTdWZmaXgsIHtcclxuICAgICAgYmFsYW5jZTogLWJhbGFuY2UsXHJcbiAgICAgIGJhbGFuY2VEYXRlOiBiYWxhbmNlRGF0ZS5mb3JtYXQoQkFMQU5DRV9EQVRFX09VVFBVVF9GT1JNQVQpLFxyXG4gICAgICBjYXJkRnJhbWUsXHJcbiAgICB9KTtcclxuICB9KTtcclxuXHJcbiAgY29uc3QgaXNyYWNhcmRCYWxhbmNlRGF0ZXMgPSBbLi4ucGFnZVRleHQubWF0Y2hBbGwobmV3IFJlZ0V4cChJU1JBQ0FSRF9DQVJEX0JBTEFOQ0VfREFURV9QQVRURVJOLCAnZycpKV0ubWFwKFxyXG4gICAgKFssIGRhdGVdKSA9PiBkYXRlLFxyXG4gICk7XHJcbiAgY29uc3QgdW5pcXVlSXNyYWNhcmRCYWxhbmNlRGF0ZXMgPSBbLi4ubmV3IFNldChpc3JhY2FyZEJhbGFuY2VEYXRlcyldO1xyXG4gIGNvbnN0IGZhbGxiYWNrSXNyYWNhcmRCYWxhbmNlRGF0ZSA9XHJcbiAgICB1bmlxdWVJc3JhY2FyZEJhbGFuY2VEYXRlcy5sZW5ndGggPT09IDEgPyB1bmlxdWVJc3JhY2FyZEJhbGFuY2VEYXRlc1swXSA6IHVuZGVmaW5lZDtcclxuICBjb25zdCBpc3JhY2FyZENhcmRzID0gWy4uLnBhZ2VUZXh0Lm1hdGNoQWxsKElTUkFDQVJEX0NBUkRfQkFMQU5DRV9QQVRURVJOKV07XHJcblxyXG4gIGZvciAoY29uc3QgaXNyYWNhcmRDYXJkIG9mIGlzcmFjYXJkQ2FyZHMpIHtcclxuICAgIGNvbnN0IFssIGNhcmRTdWZmaXgsIGNhcmRGcmFtZVZhbHVlLCByZW1haW5pbmdDcmVkaXRWYWx1ZV0gPSBpc3JhY2FyZENhcmQ7XHJcbiAgICBjb25zdCBjYXJkQmFsYW5jZURhdGVWYWx1ZSA9IGlzcmFjYXJkQ2FyZFswXS5tYXRjaChJU1JBQ0FSRF9DQVJEX0JBTEFOQ0VfREFURV9QQVRURVJOKT8uWzFdO1xyXG4gICAgY29uc3QgY2FyZEZyYW1lID0gTnVtYmVyKGNhcmRGcmFtZVZhbHVlLnJlcGxhY2UoLywvZywgJycpKTtcclxuICAgIGNvbnN0IHJlbWFpbmluZ0NyZWRpdCA9IE51bWJlcihyZW1haW5pbmdDcmVkaXRWYWx1ZS5yZXBsYWNlKC8sL2csICcnKSk7XHJcbiAgICAvLyBDYW5jZWxsZWQgY2FyZHMgaGF2ZSBubyB1c2FibGUgZnJhbWUgYW5kIHNob3VsZCBub3QgaW5oZXJpdCBhbm90aGVyIGNhcmQncyBkYXRlLlxyXG4gICAgY29uc3QgY2FuVXNlRmFsbGJhY2tCYWxhbmNlRGF0ZSA9IGNhcmRGcmFtZSA+IDA7XHJcbiAgICAvLyBTb21lIGFjdGl2ZSBjYXJkcyBvbWl0IHRoZSBkYXRlIGZyb20gdGhlaXIgb3duIGJsb2NrIGJ1dCBzaGFyZSBvbmUgcGFnZS1sZXZlbCBiaWxsaW5nIGRhdGUuXHJcbiAgICBjb25zdCBiYWxhbmNlRGF0ZVZhbHVlID1cclxuICAgICAgY2FyZEJhbGFuY2VEYXRlVmFsdWUgPz8gKGNhblVzZUZhbGxiYWNrQmFsYW5jZURhdGUgPyBmYWxsYmFja0lzcmFjYXJkQmFsYW5jZURhdGUgOiB1bmRlZmluZWQpO1xyXG4gICAgY29uc3QgYmFsYW5jZURhdGUgPSBiYWxhbmNlRGF0ZVZhbHVlID8gbW9tZW50KGJhbGFuY2VEYXRlVmFsdWUucmVwbGFjZSgvWy4tXS9nLCAnLycpLCAnREQvTU0nLCB0cnVlKSA6IHVuZGVmaW5lZDtcclxuICAgIGlmICghTnVtYmVyLmlzRmluaXRlKGNhcmRGcmFtZSkgfHwgIU51bWJlci5pc0Zpbml0ZShyZW1haW5pbmdDcmVkaXQpIHx8IChiYWxhbmNlRGF0ZSAmJiAhYmFsYW5jZURhdGUuaXNWYWxpZCgpKSkge1xyXG4gICAgICBjb250aW51ZTtcclxuICAgIH1cclxuXHJcbiAgICBjb25zdCBiYWxhbmNlID0gcmVtYWluaW5nQ3JlZGl0IC0gY2FyZEZyYW1lO1xyXG4gICAgY29uc3QgZm9ybWF0dGVkQmFsYW5jZURhdGUgPSBiYWxhbmNlRGF0ZT8uZm9ybWF0KEJBTEFOQ0VfREFURV9PVVRQVVRfRk9STUFUKTtcclxuICAgIGJhbGFuY2VzLnNldChjYXJkU3VmZml4LCB7XHJcbiAgICAgIGJhbGFuY2UsXHJcbiAgICAgIGNhcmRGcmFtZSxcclxuICAgICAgLi4uKGZvcm1hdHRlZEJhbGFuY2VEYXRlID8geyBiYWxhbmNlRGF0ZTogZm9ybWF0dGVkQmFsYW5jZURhdGUgfSA6IHt9KSxcclxuICAgIH0pO1xyXG4gIH1cclxuXHJcbiAgcmV0dXJuIGJhbGFuY2VzO1xyXG59XHJcblxyXG5mdW5jdGlvbiBnZXRBY2NvdW50c1VybChzZXJ2aWNlc1VybDogc3RyaW5nLCBtb250aE1vbWVudDogTW9tZW50KSB7XHJcbiAgY29uc3QgYmlsbGluZ0RhdGUgPSBtb250aE1vbWVudC5mb3JtYXQoJ1lZWVktTU0tREQnKTtcclxuICBjb25zdCB1cmwgPSBuZXcgVVJMKHNlcnZpY2VzVXJsKTtcclxuICB1cmwuc2VhcmNoUGFyYW1zLnNldCgncmVxTmFtZScsICdEYXNoYm9hcmRNb250aCcpO1xyXG4gIHVybC5zZWFyY2hQYXJhbXMuc2V0KCdhY3Rpb25Db2RlJywgJzAnKTtcclxuICB1cmwuc2VhcmNoUGFyYW1zLnNldCgnYmlsbGluZ0RhdGUnLCBiaWxsaW5nRGF0ZSk7XHJcbiAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2Zvcm1hdCcsICdKc29uJyk7XHJcbiAgcmV0dXJuIHVybC50b1N0cmluZygpO1xyXG59XHJcblxyXG5hc3luYyBmdW5jdGlvbiBmZXRjaEFjY291bnRzKHBhZ2U6IFBhZ2UsIHNlcnZpY2VzVXJsOiBzdHJpbmcsIG1vbnRoTW9tZW50OiBNb21lbnQpOiBQcm9taXNlPFNjcmFwZWRBY2NvdW50W10+IHtcclxuICBjb25zdCBzdGFydFRpbWUgPSBwZXJmb3JtYW5jZS5ub3coKTtcclxuICBjb25zdCBkYXRhVXJsID0gZ2V0QWNjb3VudHNVcmwoc2VydmljZXNVcmwsIG1vbnRoTW9tZW50KTtcclxuXHJcbiAgZGVidWcoYGZldGNoaW5nIGFjY291bnRzIGZvciAke21vbnRoTW9tZW50LmZvcm1hdCgnWVlZWS1NTScpfSBmcm9tICR7ZGF0YVVybH1gKTtcclxuICBhd2FpdCByYW5kb21EZWxheShSQVRFX0xJTUlULlNMRUVQX0JFVFdFRU4sIFJBVEVfTElNSVQuU0xFRVBfQkVUV0VFTiArIDUwMCk7XHJcbiAgY29uc3QgZGF0YVJlc3VsdCA9IGF3YWl0IGZldGNoR2V0V2l0aGluUGFnZTxTY3JhcGVkQWNjb3VudHNXaXRoaW5QYWdlUmVzcG9uc2U+KHBhZ2UsIGRhdGFVcmwpO1xyXG4gIGRlYnVnKGBGZXRjaCBmb3IgJHttb250aE1vbWVudC5mb3JtYXQoJ1lZWVktTU0nKX0gY29tcGxldGVkIGluICR7cGVyZm9ybWFuY2Uubm93KCkgLSBzdGFydFRpbWV9bXNgKTtcclxuXHJcbiAgaWYgKGRhdGFSZXN1bHQgJiYgZGF0YVJlc3VsdC5IZWFkZXI/LlN0YXR1cyA9PT0gJzEnICYmIGRhdGFSZXN1bHQuRGFzaGJvYXJkTW9udGhCZWFuKSB7XHJcbiAgICBjb25zdCB7IGNhcmRzQ2hhcmdlcyB9ID0gZGF0YVJlc3VsdC5EYXNoYm9hcmRNb250aEJlYW47XHJcbiAgICBpZiAoY2FyZHNDaGFyZ2VzKSB7XHJcbiAgICAgIHJldHVybiBjYXJkc0NoYXJnZXMubWFwKGNhcmRDaGFyZ2UgPT4ge1xyXG4gICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICBpbmRleDogcGFyc2VJbnQoY2FyZENoYXJnZS5jYXJkSW5kZXgsIDEwKSxcclxuICAgICAgICAgIGFjY291bnROdW1iZXI6IGNhcmRDaGFyZ2UuY2FyZE51bWJlcixcclxuICAgICAgICAgIHByb2Nlc3NlZERhdGU6IG1vbWVudChjYXJkQ2hhcmdlLmJpbGxpbmdEYXRlLCBEQVRFX0ZPUk1BVCkudG9JU09TdHJpbmcoKSxcclxuICAgICAgICB9O1xyXG4gICAgICB9KTtcclxuICAgIH1cclxuICB9XHJcbiAgcmV0dXJuIFtdO1xyXG59XHJcblxyXG5mdW5jdGlvbiBnZXRUcmFuc2FjdGlvbnNVcmwoc2VydmljZXNVcmw6IHN0cmluZywgbW9udGhNb21lbnQ6IE1vbWVudCkge1xyXG4gIGNvbnN0IG1vbnRoID0gbW9udGhNb21lbnQubW9udGgoKSArIDE7XHJcbiAgY29uc3QgeWVhciA9IG1vbnRoTW9tZW50LnllYXIoKTtcclxuICBjb25zdCBtb250aFN0ciA9IG1vbnRoIDwgMTAgPyBgMCR7bW9udGh9YCA6IG1vbnRoLnRvU3RyaW5nKCk7XHJcbiAgY29uc3QgdXJsID0gbmV3IFVSTChzZXJ2aWNlc1VybCk7XHJcbiAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ3JlcU5hbWUnLCAnQ2FyZHNUcmFuc2FjdGlvbnNMaXN0Jyk7XHJcbiAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ21vbnRoJywgbW9udGhTdHIpO1xyXG4gIHVybC5zZWFyY2hQYXJhbXMuc2V0KCd5ZWFyJywgYCR7eWVhcn1gKTtcclxuICB1cmwuc2VhcmNoUGFyYW1zLnNldCgncmVxdWlyZWREYXRlJywgJ04nKTtcclxuICByZXR1cm4gdXJsLnRvU3RyaW5nKCk7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGNvbnZlcnRDdXJyZW5jeShjdXJyZW5jeVN0cjogc3RyaW5nKSB7XHJcbiAgaWYgKGN1cnJlbmN5U3RyID09PSBTSEVLRUxfQ1VSUkVOQ1lfS0VZV09SRCB8fCBjdXJyZW5jeVN0ciA9PT0gQUxUX1NIRUtFTF9DVVJSRU5DWSkge1xyXG4gICAgcmV0dXJuIFNIRUtFTF9DVVJSRU5DWTtcclxuICB9XHJcbiAgcmV0dXJuIGN1cnJlbmN5U3RyO1xyXG59XHJcblxyXG5mdW5jdGlvbiBnZXRJbnN0YWxsbWVudHNJbmZvKHR4bjogU2NyYXBlZFRyYW5zYWN0aW9uKTogVHJhbnNhY3Rpb25JbnN0YWxsbWVudHMgfCB1bmRlZmluZWQge1xyXG4gIGlmICghdHhuLm1vcmVJbmZvIHx8ICF0eG4ubW9yZUluZm8uaW5jbHVkZXMoSU5TVEFMTE1FTlRTX0tFWVdPUkQpKSB7XHJcbiAgICByZXR1cm4gdW5kZWZpbmVkO1xyXG4gIH1cclxuICBjb25zdCBtYXRjaGVzID0gdHhuLm1vcmVJbmZvLm1hdGNoKC9cXGQrL2cpO1xyXG4gIGlmICghbWF0Y2hlcyB8fCBtYXRjaGVzLmxlbmd0aCA8IDIpIHtcclxuICAgIHJldHVybiB1bmRlZmluZWQ7XHJcbiAgfVxyXG5cclxuICByZXR1cm4ge1xyXG4gICAgbnVtYmVyOiBwYXJzZUludChtYXRjaGVzWzBdLCAxMCksXHJcbiAgICB0b3RhbDogcGFyc2VJbnQobWF0Y2hlc1sxXSwgMTApLFxyXG4gIH07XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGdldFRyYW5zYWN0aW9uVHlwZSh0eG46IFNjcmFwZWRUcmFuc2FjdGlvbikge1xyXG4gIHJldHVybiBnZXRJbnN0YWxsbWVudHNJbmZvKHR4bikgPyBUcmFuc2FjdGlvblR5cGVzLkluc3RhbGxtZW50cyA6IFRyYW5zYWN0aW9uVHlwZXMuTm9ybWFsO1xyXG59XHJcblxyXG5mdW5jdGlvbiBjb252ZXJ0VHJhbnNhY3Rpb25zKFxyXG4gIHR4bnM6IFNjcmFwZWRUcmFuc2FjdGlvbltdLFxyXG4gIHByb2Nlc3NlZERhdGU6IHN0cmluZyxcclxuICBvcHRpb25zPzogU2NyYXBlck9wdGlvbnMsXHJcbik6IFRyYW5zYWN0aW9uW10ge1xyXG4gIGNvbnN0IGZpbHRlcmVkVHhucyA9IHR4bnMuZmlsdGVyKFxyXG4gICAgdHhuID0+XHJcbiAgICAgIHR4bi5kZWFsU3VtVHlwZSAhPT0gJzEnICYmIHR4bi52b3VjaGVyTnVtYmVyUmF0eiAhPT0gJzAwMDAwMDAwMCcgJiYgdHhuLnZvdWNoZXJOdW1iZXJSYXR6T3V0Ym91bmQgIT09ICcwMDAwMDAwMDAnLFxyXG4gICk7XHJcblxyXG4gIHJldHVybiBmaWx0ZXJlZFR4bnMubWFwKHR4biA9PiB7XHJcbiAgICBjb25zdCBpc091dGJvdW5kID0gdHhuLmRlYWxTdW1PdXRib3VuZDtcclxuICAgIGNvbnN0IHR4bkRhdGVTdHIgPSBpc091dGJvdW5kID8gdHhuLmZ1bGxQdXJjaGFzZURhdGVPdXRib3VuZCA6IHR4bi5mdWxsUHVyY2hhc2VEYXRlO1xyXG4gICAgY29uc3QgdHhuTW9tZW50ID0gbW9tZW50KHR4bkRhdGVTdHIsIERBVEVfRk9STUFUKTtcclxuXHJcbiAgICBjb25zdCBjdXJyZW50UHJvY2Vzc2VkRGF0ZSA9IHR4bi5mdWxsUGF5bWVudERhdGVcclxuICAgICAgPyBtb21lbnQodHhuLmZ1bGxQYXltZW50RGF0ZSwgREFURV9GT1JNQVQpLnRvSVNPU3RyaW5nKClcclxuICAgICAgOiBwcm9jZXNzZWREYXRlO1xyXG4gICAgY29uc3QgcmVzdWx0OiBUcmFuc2FjdGlvbiA9IHtcclxuICAgICAgdHlwZTogZ2V0VHJhbnNhY3Rpb25UeXBlKHR4biksXHJcbiAgICAgIGlkZW50aWZpZXI6IHBhcnNlSW50KGlzT3V0Ym91bmQgPyB0eG4udm91Y2hlck51bWJlclJhdHpPdXRib3VuZCA6IHR4bi52b3VjaGVyTnVtYmVyUmF0eiwgMTApLFxyXG4gICAgICBkYXRlOiB0eG5Nb21lbnQudG9JU09TdHJpbmcoKSxcclxuICAgICAgcHJvY2Vzc2VkRGF0ZTogY3VycmVudFByb2Nlc3NlZERhdGUsXHJcbiAgICAgIG9yaWdpbmFsQW1vdW50OiBpc091dGJvdW5kID8gLXR4bi5kZWFsU3VtT3V0Ym91bmQgOiAtdHhuLmRlYWxTdW0sXHJcbiAgICAgIG9yaWdpbmFsQ3VycmVuY3k6IGNvbnZlcnRDdXJyZW5jeSh0eG4uY3VycmVudFBheW1lbnRDdXJyZW5jeSA/PyB0eG4uY3VycmVuY3lJZCksXHJcbiAgICAgIGNoYXJnZWRBbW91bnQ6IGlzT3V0Ym91bmQgPyAtdHhuLnBheW1lbnRTdW1PdXRib3VuZCA6IC10eG4ucGF5bWVudFN1bSxcclxuICAgICAgY2hhcmdlZEN1cnJlbmN5OiBjb252ZXJ0Q3VycmVuY3kodHhuLmN1cnJlbmN5SWQpLFxyXG4gICAgICBkZXNjcmlwdGlvbjogaXNPdXRib3VuZCA/IHR4bi5mdWxsU3VwcGxpZXJOYW1lT3V0Ym91bmQgOiB0eG4uZnVsbFN1cHBsaWVyTmFtZUhlYixcclxuICAgICAgbWVtbzogdHhuLm1vcmVJbmZvIHx8ICcnLFxyXG4gICAgICBpbnN0YWxsbWVudHM6IGdldEluc3RhbGxtZW50c0luZm8odHhuKSB8fCB1bmRlZmluZWQsXHJcbiAgICAgIHN0YXR1czogVHJhbnNhY3Rpb25TdGF0dXNlcy5Db21wbGV0ZWQsXHJcbiAgICB9O1xyXG5cclxuICAgIGlmIChvcHRpb25zPy5pbmNsdWRlUmF3VHJhbnNhY3Rpb24pIHtcclxuICAgICAgcmVzdWx0LnJhd1RyYW5zYWN0aW9uID0gZ2V0UmF3VHJhbnNhY3Rpb24odHhuKTtcclxuICAgIH1cclxuXHJcbiAgICByZXR1cm4gcmVzdWx0O1xyXG4gIH0pO1xyXG59XHJcblxyXG5hc3luYyBmdW5jdGlvbiBmZXRjaFRyYW5zYWN0aW9ucyhcclxuICBwYWdlOiBQYWdlLFxyXG4gIG9wdGlvbnM6IFNjcmFwZXJPcHRpb25zLFxyXG4gIGNvbXBhbnlTZXJ2aWNlT3B0aW9uczogQ29tcGFueVNlcnZpY2VPcHRpb25zLFxyXG4gIHN0YXJ0TW9tZW50OiBNb21lbnQsXHJcbiAgbW9udGhNb21lbnQ6IE1vbWVudCxcclxuKTogUHJvbWlzZTxTY3JhcGVkQWNjb3VudHNXaXRoSW5kZXg+IHtcclxuICBjb25zdCBzdGFydFRpbWUgPSBwZXJmb3JtYW5jZS5ub3coKTtcclxuICBjb25zdCBhY2NvdW50cyA9IGF3YWl0IGZldGNoQWNjb3VudHMocGFnZSwgY29tcGFueVNlcnZpY2VPcHRpb25zLnNlcnZpY2VzVXJsLCBtb250aE1vbWVudCk7XHJcbiAgY29uc3QgZGF0YVVybCA9IGdldFRyYW5zYWN0aW9uc1VybChjb21wYW55U2VydmljZU9wdGlvbnMuc2VydmljZXNVcmwsIG1vbnRoTW9tZW50KTtcclxuXHJcbiAgZGVidWcoYGZldGNoaW5nIHRyYW5zYWN0aW9ucyBmb3IgJHttb250aE1vbWVudC5mb3JtYXQoJ1lZWVktTU0nKX0gZnJvbSAke2RhdGFVcmx9YCk7XHJcbiAgYXdhaXQgcmFuZG9tRGVsYXkoUkFURV9MSU1JVC5TTEVFUF9CRVRXRUVOLCBSQVRFX0xJTUlULlNMRUVQX0JFVFdFRU4gKyA1MDApO1xyXG4gIGNvbnN0IGRhdGFSZXN1bHQgPSBhd2FpdCBmZXRjaEdldFdpdGhpblBhZ2U8U2NyYXBlZFRyYW5zYWN0aW9uRGF0YT4ocGFnZSwgZGF0YVVybCk7XHJcbiAgZGVidWcoYEZldGNoIGZvciAke21vbnRoTW9tZW50LmZvcm1hdCgnWVlZWS1NTScpfSBjb21wbGV0ZWQgaW4gJHtwZXJmb3JtYW5jZS5ub3coKSAtIHN0YXJ0VGltZX1tc2ApO1xyXG5cclxuICBpZiAoZGF0YVJlc3VsdCAmJiBkYXRhUmVzdWx0LkhlYWRlcj8uU3RhdHVzID09PSAnMScgJiYgZGF0YVJlc3VsdC5DYXJkc1RyYW5zYWN0aW9uc0xpc3RCZWFuKSB7XHJcbiAgICBjb25zdCBhY2NvdW50VHhuczogU2NyYXBlZEFjY291bnRzV2l0aEluZGV4ID0ge307XHJcbiAgICBhY2NvdW50cy5mb3JFYWNoKGFjY291bnQgPT4ge1xyXG4gICAgICBjb25zdCB0eG5Hcm91cHM6IFNjcmFwZWRDdXJyZW50Q2FyZFRyYW5zYWN0aW9uc1tdIHwgdW5kZWZpbmVkID1cclxuICAgICAgICBkYXRhUmVzdWx0LkNhcmRzVHJhbnNhY3Rpb25zTGlzdEJlYW4/LltgSW5kZXgke2FjY291bnQuaW5kZXh9YF0/LkN1cnJlbnRDYXJkVHJhbnNhY3Rpb25zO1xyXG4gICAgICBpZiAodHhuR3JvdXBzKSB7XHJcbiAgICAgICAgbGV0IGFsbFR4bnM6IFRyYW5zYWN0aW9uW10gPSBbXTtcclxuICAgICAgICB0eG5Hcm91cHMuZm9yRWFjaCh0eG5Hcm91cCA9PiB7XHJcbiAgICAgICAgICBpZiAodHhuR3JvdXAudHhuSXNyYWVsKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHR4bnMgPSBjb252ZXJ0VHJhbnNhY3Rpb25zKHR4bkdyb3VwLnR4bklzcmFlbCwgYWNjb3VudC5wcm9jZXNzZWREYXRlLCBvcHRpb25zKTtcclxuICAgICAgICAgICAgYWxsVHhucy5wdXNoKC4uLnR4bnMpO1xyXG4gICAgICAgICAgfVxyXG4gICAgICAgICAgaWYgKHR4bkdyb3VwLnR4bkFicm9hZCkge1xyXG4gICAgICAgICAgICBjb25zdCB0eG5zID0gY29udmVydFRyYW5zYWN0aW9ucyh0eG5Hcm91cC50eG5BYnJvYWQsIGFjY291bnQucHJvY2Vzc2VkRGF0ZSwgb3B0aW9ucyk7XHJcbiAgICAgICAgICAgIGFsbFR4bnMucHVzaCguLi50eG5zKTtcclxuICAgICAgICAgIH1cclxuICAgICAgICB9KTtcclxuXHJcbiAgICAgICAgaWYgKCFvcHRpb25zLmNvbWJpbmVJbnN0YWxsbWVudHMpIHtcclxuICAgICAgICAgIGFsbFR4bnMgPSBmaXhJbnN0YWxsbWVudHMoYWxsVHhucyk7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGlmIChvcHRpb25zLm91dHB1dERhdGE/LmVuYWJsZVRyYW5zYWN0aW9uc0ZpbHRlckJ5RGF0ZSA/PyB0cnVlKSB7XHJcbiAgICAgICAgICBhbGxUeG5zID0gZmlsdGVyT2xkVHJhbnNhY3Rpb25zKGFsbFR4bnMsIHN0YXJ0TW9tZW50LCBvcHRpb25zLmNvbWJpbmVJbnN0YWxsbWVudHMgfHwgZmFsc2UpO1xyXG4gICAgICAgIH1cclxuICAgICAgICBhY2NvdW50VHhuc1thY2NvdW50LmFjY291bnROdW1iZXJdID0ge1xyXG4gICAgICAgICAgYWNjb3VudE51bWJlcjogYWNjb3VudC5hY2NvdW50TnVtYmVyLFxyXG4gICAgICAgICAgaW5kZXg6IGFjY291bnQuaW5kZXgsXHJcbiAgICAgICAgICB0eG5zOiBhbGxUeG5zLFxyXG4gICAgICAgIH07XHJcbiAgICAgIH1cclxuICAgIH0pO1xyXG4gICAgcmV0dXJuIGFjY291bnRUeG5zO1xyXG4gIH1cclxuXHJcbiAgcmV0dXJuIHt9O1xyXG59XHJcblxyXG5hc3luYyBmdW5jdGlvbiBmZXRjaENhcmRCYWxhbmNlcyhwYWdlOiBQYWdlLCBjYXJkTGlzdFBhZ2VVcmw6IHN0cmluZyk6IFByb21pc2U8TWFwPHN0cmluZywgU2NyYXBlZENhcmRCYWxhbmNlPj4ge1xyXG4gIHRyeSB7XHJcbiAgICBkZWJ1Zyhgb3BlbmluZyBjYXJkIGJhbGFuY2UgcGFnZSAke2NhcmRMaXN0UGFnZVVybH1gKTtcclxuXHJcbiAgICBhd2FpdCBwYWdlLmdvdG8oY2FyZExpc3RQYWdlVXJsLCB7IHdhaXRVbnRpbDogJ2RvbWNvbnRlbnRsb2FkZWQnIH0pO1xyXG4gICAgZGVidWcoYGNhcmQgYmFsYW5jZSBwYWdlIGxvYWRlZCBhdCAke3BhZ2UudXJsKCl9YCk7XHJcbiAgICBhd2FpdCBwYWdlLndhaXRGb3JGdW5jdGlvbihcclxuICAgICAgKG1hcmtlcnM6IHN0cmluZ1tdKSA9PiBtYXJrZXJzLnNvbWUobWFya2VyID0+IGRvY3VtZW50LmJvZHkuaW5uZXJUZXh0LmluY2x1ZGVzKG1hcmtlcikpLFxyXG4gICAgICB7fSxcclxuICAgICAgQ0FSRF9MSVNUX0JBTEFOQ0VfUkVBRFlfTUFSS0VSUyxcclxuICAgICk7XHJcbiAgICBjb25zdCBiYWxhbmNlcyA9IHBhcnNlQ2FyZExpc3RCYWxhbmNlcyhhd2FpdCBwYWdlLmV2YWx1YXRlKCgpID0+IGRvY3VtZW50LmJvZHkuaW5uZXJUZXh0KSk7XHJcbiAgICBkZWJ1ZyhgcGFyc2VkIGNhcmQgYmFsYW5jZXMgZm9yICR7YmFsYW5jZXMuc2l6ZX0gY2FyZHMgZnJvbSBjYXJkIGxpc3QgcGFnZWApO1xyXG4gICAgcmV0dXJuIGJhbGFuY2VzO1xyXG4gIH0gY2F0Y2ggKGVycm9yKSB7XHJcbiAgICBkZWJ1ZyhgZmFpbGVkIHRvIGZldGNoIGNhcmQgYmFsYW5jZXMgZnJvbSAke2NhcmRMaXN0UGFnZVVybH1gLCBlcnJvcik7XHJcbiAgICByZXR1cm4gbmV3IE1hcCgpO1xyXG4gIH1cclxufVxyXG5cclxuYXN5bmMgZnVuY3Rpb24gZ2V0RXh0cmFTY3JhcFRyYW5zYWN0aW9uKFxyXG4gIHBhZ2U6IFBhZ2UsXHJcbiAgb3B0aW9uczogQ29tcGFueVNlcnZpY2VPcHRpb25zLFxyXG4gIG1vbnRoOiBNb21lbnQsXHJcbiAgYWNjb3VudEluZGV4OiBudW1iZXIsXHJcbiAgdHJhbnNhY3Rpb246IFRyYW5zYWN0aW9uLFxyXG4pOiBQcm9taXNlPFRyYW5zYWN0aW9uPiB7XHJcbiAgY29uc3QgdXJsID0gbmV3IFVSTChvcHRpb25zLnNlcnZpY2VzVXJsKTtcclxuICB1cmwuc2VhcmNoUGFyYW1zLnNldCgncmVxTmFtZScsICdQaXJ0ZXlJc2thXzIwNCcpO1xyXG4gIHVybC5zZWFyY2hQYXJhbXMuc2V0KCdDYXJkSW5kZXgnLCBhY2NvdW50SW5kZXgudG9TdHJpbmcoKSk7XHJcbiAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ3Nob3ZhclJhdHonLCB0cmFuc2FjdGlvbi5pZGVudGlmaWVyIS50b1N0cmluZygpKTtcclxuICB1cmwuc2VhcmNoUGFyYW1zLnNldCgnbW9lZENoaXV2JywgbW9udGguZm9ybWF0KCdNTVlZWVknKSk7XHJcblxyXG4gIGRlYnVnKGBmZXRjaGluZyBleHRyYSBzY3JhcCBmb3IgdHJhbnNhY3Rpb24gJHt0cmFuc2FjdGlvbi5pZGVudGlmaWVyfSBmb3IgbW9udGggJHttb250aC5mb3JtYXQoJ1lZWVktTU0nKX1gKTtcclxuICBjb25zdCBkYXRhID0gYXdhaXQgZmV0Y2hHZXRXaXRoaW5QYWdlPFNjcmFwZWRUcmFuc2FjdGlvbkRhdGE+KHBhZ2UsIHVybC50b1N0cmluZygpKTtcclxuICBpZiAoIWRhdGEpIHtcclxuICAgIHJldHVybiB0cmFuc2FjdGlvbjtcclxuICB9XHJcblxyXG4gIGNvbnN0IHJhd0NhdGVnb3J5ID0gZGF0YS5QaXJ0ZXlJc2thXzIwNEJlYW4/LnNlY3RvciA/PyAnJztcclxuICByZXR1cm4ge1xyXG4gICAgLi4udHJhbnNhY3Rpb24sXHJcbiAgICBjYXRlZ29yeTogcmF3Q2F0ZWdvcnkudHJpbSgpLFxyXG4gICAgcmF3VHJhbnNhY3Rpb246IGdldFJhd1RyYW5zYWN0aW9uKGRhdGEsIHRyYW5zYWN0aW9uKSxcclxuICB9O1xyXG59XHJcblxyXG5hc3luYyBmdW5jdGlvbiBnZXRFeHRyYVNjcmFwQWNjb3VudChcclxuICBwYWdlOiBQYWdlLFxyXG4gIG9wdGlvbnM6IENvbXBhbnlTZXJ2aWNlT3B0aW9ucyxcclxuICBhY2NvdW50TWFwOiBTY3JhcGVkQWNjb3VudHNXaXRoSW5kZXgsXHJcbiAgbW9udGg6IG1vbWVudC5Nb21lbnQsXHJcbik6IFByb21pc2U8U2NyYXBlZEFjY291bnRzV2l0aEluZGV4PiB7XHJcbiAgY29uc3QgYWNjb3VudHM6IFNjcmFwZWRBY2NvdW50c1dpdGhJbmRleFtzdHJpbmddW10gPSBbXTtcclxuICBmb3IgKGNvbnN0IGFjY291bnQgb2YgT2JqZWN0LnZhbHVlcyhhY2NvdW50TWFwKSkge1xyXG4gICAgZGVidWcoXHJcbiAgICAgIGBnZXQgZXh0cmEgc2NyYXAgZm9yICR7YWNjb3VudC5hY2NvdW50TnVtYmVyfSB3aXRoICR7YWNjb3VudC50eG5zLmxlbmd0aH0gdHJhbnNhY3Rpb25zYCxcclxuICAgICAgbW9udGguZm9ybWF0KCdZWVlZLU1NJyksXHJcbiAgICApO1xyXG4gICAgY29uc3QgdHhuczogVHJhbnNhY3Rpb25bXSA9IFtdO1xyXG4gICAgZm9yIChjb25zdCB0eG5zQ2h1bmsgb2YgY2h1bmsoYWNjb3VudC50eG5zLCBSQVRFX0xJTUlULlRSQU5TQUNUSU9OU19CQVRDSF9TSVpFKSkge1xyXG4gICAgICBkZWJ1ZyhgcHJvY2Vzc2luZyBjaHVuayBvZiAke3R4bnNDaHVuay5sZW5ndGh9IHRyYW5zYWN0aW9ucyBmb3IgYWNjb3VudCAke2FjY291bnQuYWNjb3VudE51bWJlcn1gKTtcclxuICAgICAgY29uc3QgdXBkYXRlZFR4bnMgPSBhd2FpdCBQcm9taXNlLmFsbChcclxuICAgICAgICB0eG5zQ2h1bmsubWFwKHQgPT4gZ2V0RXh0cmFTY3JhcFRyYW5zYWN0aW9uKHBhZ2UsIG9wdGlvbnMsIG1vbnRoLCBhY2NvdW50LmluZGV4LCB0KSksXHJcbiAgICAgICk7XHJcbiAgICAgIGF3YWl0IHNsZWVwKFJBVEVfTElNSVQuU0xFRVBfQkVUV0VFTik7XHJcbiAgICAgIHR4bnMucHVzaCguLi51cGRhdGVkVHhucyk7XHJcbiAgICB9XHJcbiAgICBhY2NvdW50cy5wdXNoKHsgLi4uYWNjb3VudCwgdHhucyB9KTtcclxuICB9XHJcblxyXG4gIHJldHVybiBhY2NvdW50cy5yZWR1Y2UoKG0sIHgpID0+ICh7IC4uLm0sIFt4LmFjY291bnROdW1iZXJdOiB4IH0pLCB7fSk7XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGdldEFkZGl0aW9uYWxUcmFuc2FjdGlvbkluZm9ybWF0aW9uKFxyXG4gIHNjcmFwZXJPcHRpb25zOiBTY3JhcGVyT3B0aW9ucyxcclxuICBhY2NvdW50c1dpdGhJbmRleDogU2NyYXBlZEFjY291bnRzV2l0aEluZGV4W10sXHJcbiAgcGFnZTogUGFnZSxcclxuICBvcHRpb25zOiBDb21wYW55U2VydmljZU9wdGlvbnMsXHJcbiAgYWxsTW9udGhzOiBtb21lbnQuTW9tZW50W10sXHJcbik6IFByb21pc2U8U2NyYXBlZEFjY291bnRzV2l0aEluZGV4W10+IHtcclxuICBpZiAoXHJcbiAgICAhc2NyYXBlck9wdGlvbnMuYWRkaXRpb25hbFRyYW5zYWN0aW9uSW5mb3JtYXRpb24gfHxcclxuICAgIHNjcmFwZXJPcHRpb25zLm9wdEluRmVhdHVyZXM/LmluY2x1ZGVzKCdpc3JhY2FyZC1hbWV4OnNraXBBZGRpdGlvbmFsVHJhbnNhY3Rpb25JbmZvcm1hdGlvbicpXHJcbiAgKSB7XHJcbiAgICByZXR1cm4gYWNjb3VudHNXaXRoSW5kZXg7XHJcbiAgfVxyXG4gIHJldHVybiBydW5TZXJpYWwoYWNjb3VudHNXaXRoSW5kZXgubWFwKChhLCBpKSA9PiAoKSA9PiBnZXRFeHRyYVNjcmFwQWNjb3VudChwYWdlLCBvcHRpb25zLCBhLCBhbGxNb250aHNbaV0pKSk7XHJcbn1cclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGZldGNoQWxsVHJhbnNhY3Rpb25zKFxyXG4gIHBhZ2U6IFBhZ2UsXHJcbiAgb3B0aW9uczogU2NyYXBlck9wdGlvbnMsXHJcbiAgY29tcGFueVNlcnZpY2VPcHRpb25zOiBDb21wYW55U2VydmljZU9wdGlvbnMsXHJcbiAgc3RhcnRNb21lbnQ6IE1vbWVudCxcclxuKSB7XHJcbiAgY29uc3QgZmV0Y2hTdGFydFRpbWUgPSBwZXJmb3JtYW5jZS5ub3coKTtcclxuICBjb25zdCBmdXR1cmVNb250aHNUb1NjcmFwZSA9IG9wdGlvbnMuZnV0dXJlTW9udGhzVG9TY3JhcGUgPz8gMTtcclxuICBjb25zdCBhbGxNb250aHMgPSBnZXRBbGxNb250aE1vbWVudHMoc3RhcnRNb21lbnQsIGZ1dHVyZU1vbnRoc1RvU2NyYXBlKTtcclxuICBkZWJ1ZyhgRmV0Y2hpbmcgdHJhbnNhY3Rpb25zIGZvciAke2FsbE1vbnRocy5sZW5ndGh9IG1vbnRoc2ApO1xyXG5cclxuICBjb25zdCByZXN1bHRzOiBTY3JhcGVkQWNjb3VudHNXaXRoSW5kZXhbXSA9IGF3YWl0IHJ1blNlcmlhbChcclxuICAgIGFsbE1vbnRocy5tYXAobW9udGhNb21lbnQgPT4gKCkgPT4ge1xyXG4gICAgICByZXR1cm4gZmV0Y2hUcmFuc2FjdGlvbnMocGFnZSwgb3B0aW9ucywgY29tcGFueVNlcnZpY2VPcHRpb25zLCBzdGFydE1vbWVudCwgbW9udGhNb21lbnQpO1xyXG4gICAgfSksXHJcbiAgKTtcclxuXHJcbiAgY29uc3QgZmluYWxSZXN1bHQgPSBhd2FpdCBnZXRBZGRpdGlvbmFsVHJhbnNhY3Rpb25JbmZvcm1hdGlvbihcclxuICAgIG9wdGlvbnMsXHJcbiAgICByZXN1bHRzLFxyXG4gICAgcGFnZSxcclxuICAgIGNvbXBhbnlTZXJ2aWNlT3B0aW9ucyxcclxuICAgIGFsbE1vbnRocyxcclxuICApO1xyXG4gIGNvbnN0IGNhcmRCYWxhbmNlcyA9IGF3YWl0IGZldGNoQ2FyZEJhbGFuY2VzKHBhZ2UsIGNvbXBhbnlTZXJ2aWNlT3B0aW9ucy5jYXJkTGlzdFBhZ2VVcmwpO1xyXG4gIGNvbnN0IGNvbWJpbmVkVHhuczogUmVjb3JkPHN0cmluZywgVHJhbnNhY3Rpb25bXT4gPSB7fTtcclxuXHJcbiAgZmluYWxSZXN1bHQuZm9yRWFjaChyZXN1bHQgPT4ge1xyXG4gICAgT2JqZWN0LmtleXMocmVzdWx0KS5mb3JFYWNoKGFjY291bnROdW1iZXIgPT4ge1xyXG4gICAgICBsZXQgdHhuc0ZvckFjY291bnQgPSBjb21iaW5lZFR4bnNbYWNjb3VudE51bWJlcl07XHJcbiAgICAgIGlmICghdHhuc0ZvckFjY291bnQpIHtcclxuICAgICAgICB0eG5zRm9yQWNjb3VudCA9IFtdO1xyXG4gICAgICAgIGNvbWJpbmVkVHhuc1thY2NvdW50TnVtYmVyXSA9IHR4bnNGb3JBY2NvdW50O1xyXG4gICAgICB9XHJcbiAgICAgIGNvbnN0IHRvQmVBZGRlZFR4bnMgPSByZXN1bHRbYWNjb3VudE51bWJlcl0udHhucztcclxuICAgICAgY29tYmluZWRUeG5zW2FjY291bnROdW1iZXJdLnB1c2goLi4udG9CZUFkZGVkVHhucyk7XHJcbiAgICB9KTtcclxuICB9KTtcclxuXHJcbiAgY29uc3QgYWNjb3VudHMgPSBPYmplY3Qua2V5cyhjb21iaW5lZFR4bnMpLm1hcChhY2NvdW50TnVtYmVyID0+IHtcclxuICAgIGNvbnN0IGJhbGFuY2UgPSBjYXJkQmFsYW5jZXMuZ2V0KGFjY291bnROdW1iZXIpO1xyXG4gICAgZGVidWcoXHJcbiAgICAgIGBhY2NvdW50ICR7YWNjb3VudE51bWJlcn0gYmFsYW5jZSAke2JhbGFuY2UgPyAnbWF0Y2hlZCcgOiAnbm90IG1hdGNoZWQnfSR7YmFsYW5jZSA/IGA6ICR7YmFsYW5jZS5iYWxhbmNlfWAgOiAnJ31gLFxyXG4gICAgKTtcclxuICAgIHJldHVybiB7XHJcbiAgICAgIGFjY291bnROdW1iZXIsXHJcbiAgICAgIHR4bnM6IGNvbWJpbmVkVHhuc1thY2NvdW50TnVtYmVyXSxcclxuICAgICAgYmFsYW5jZTogYmFsYW5jZT8uYmFsYW5jZSxcclxuICAgICAgYmFsYW5jZURhdGU6IGJhbGFuY2U/LmJhbGFuY2VEYXRlLFxyXG4gICAgICBjYXJkRnJhbWU6IGJhbGFuY2U/LmNhcmRGcmFtZSxcclxuICAgIH07XHJcbiAgfSk7XHJcblxyXG4gIGRlYnVnKGBmZXRjaEFsbFRyYW5zYWN0aW9ucyBjb21wbGV0ZWQgaW4gJHtwZXJmb3JtYW5jZS5ub3coKSAtIGZldGNoU3RhcnRUaW1lfW1zYCk7XHJcblxyXG4gIHJldHVybiB7XHJcbiAgICBzdWNjZXNzOiB0cnVlLFxyXG4gICAgYWNjb3VudHMsXHJcbiAgfTtcclxufVxyXG5cclxudHlwZSBTY3JhcGVyU3BlY2lmaWNDcmVkZW50aWFscyA9IHsgaWQ6IHN0cmluZzsgcGFzc3dvcmQ6IHN0cmluZzsgY2FyZDZEaWdpdHM6IHN0cmluZyB9O1xyXG5jbGFzcyBJc3JhY2FyZEFtZXhCYXNlU2NyYXBlciBleHRlbmRzIEJhc2VTY3JhcGVyV2l0aEJyb3dzZXI8U2NyYXBlclNwZWNpZmljQ3JlZGVudGlhbHM+IHtcclxuICBwcml2YXRlIGJhc2VVcmw6IHN0cmluZztcclxuXHJcbiAgcHJpdmF0ZSBjb21wYW55Q29kZTogc3RyaW5nO1xyXG5cclxuICBwcml2YXRlIHNlcnZpY2VzVXJsOiBzdHJpbmc7XHJcblxyXG4gIHByaXZhdGUgY2FyZExpc3RQYWdlVXJsOiBzdHJpbmc7XHJcblxyXG4gIGNvbnN0cnVjdG9yKG9wdGlvbnM6IFNjcmFwZXJPcHRpb25zLCBiYXNlVXJsOiBzdHJpbmcsIGNvbXBhbnlDb2RlOiBzdHJpbmcpIHtcclxuICAgIHN1cGVyKG9wdGlvbnMpO1xyXG5cclxuICAgIHRoaXMuYmFzZVVybCA9IGJhc2VVcmw7XHJcbiAgICB0aGlzLmNvbXBhbnlDb2RlID0gY29tcGFueUNvZGU7XHJcbiAgICB0aGlzLnNlcnZpY2VzVXJsID0gYCR7YmFzZVVybH0vc2VydmljZXMvUHJveHlSZXF1ZXN0SGFuZGxlci5hc2h4YDtcclxuICAgIHRoaXMuY2FyZExpc3RQYWdlVXJsID0gYCR7YmFzZVVybH0ke0NBUkRfTElTVF9QQUdFX1BBVEh9YDtcclxuICB9XHJcblxyXG4gIGFzeW5jIGxvZ2luKGNyZWRlbnRpYWxzOiBTY3JhcGVyU3BlY2lmaWNDcmVkZW50aWFscyk6IFByb21pc2U8U2NyYXBlclNjcmFwaW5nUmVzdWx0PiB7XHJcbiAgICBjb25zdCBsb2dpblN0YXJ0VGltZSA9IHBlcmZvcm1hbmNlLm5vdygpO1xyXG4gICAgYXdhaXQgdGhpcy5wYWdlLnNldFJlcXVlc3RJbnRlcmNlcHRpb24odHJ1ZSk7XHJcbiAgICB0aGlzLnBhZ2Uub24oJ3JlcXVlc3QnLCByZXF1ZXN0ID0+IHtcclxuICAgICAgaWYgKHJlcXVlc3QudXJsKCkuaW5jbHVkZXMoJ2RldGVjdG9yLWRvbS5taW4uanMnKSkge1xyXG4gICAgICAgIGRlYnVnKCdmb3JjZSBhYm9ydCBmb3IgcmVxdWVzdCBkbyBkb3dubG9hZCBkZXRlY3Rvci1kb20ubWluLmpzIHJlc291cmNlJyk7XHJcbiAgICAgICAgdm9pZCByZXF1ZXN0LmFib3J0KHVuZGVmaW5lZCwgaW50ZXJjZXB0aW9uUHJpb3JpdGllcy5hYm9ydCk7XHJcbiAgICAgIH0gZWxzZSB7XHJcbiAgICAgICAgdm9pZCByZXF1ZXN0LmNvbnRpbnVlKHVuZGVmaW5lZCwgaW50ZXJjZXB0aW9uUHJpb3JpdGllcy5jb250aW51ZSk7XHJcbiAgICAgIH1cclxuICAgIH0pO1xyXG5cclxuICAgIGF3YWl0IG1hc2tIZWFkbGVzc1VzZXJBZ2VudCh0aGlzLnBhZ2UpO1xyXG5cclxuICAgIGF3YWl0IHRoaXMubmF2aWdhdGVUbyhgJHt0aGlzLmJhc2VVcmx9L3BlcnNvbmFsYXJlYS9Mb2dpbmApO1xyXG5cclxuICAgIHRoaXMuZW1pdFByb2dyZXNzKFNjcmFwZXJQcm9ncmVzc1R5cGVzLkxvZ2dpbmdJbik7XHJcblxyXG4gICAgY29uc3QgdmFsaWRhdGVVcmwgPSBgJHt0aGlzLnNlcnZpY2VzVXJsfT9yZXFOYW1lPVZhbGlkYXRlSWREYXRhYDtcclxuICAgIGNvbnN0IHZhbGlkYXRlUmVxdWVzdCA9IHtcclxuICAgICAgaWQ6IGNyZWRlbnRpYWxzLmlkLFxyXG4gICAgICBjYXJkU3VmZml4OiBjcmVkZW50aWFscy5jYXJkNkRpZ2l0cyxcclxuICAgICAgY291bnRyeUNvZGU6IENPVU5UUllfQ09ERSxcclxuICAgICAgaWRUeXBlOiBJRF9UWVBFLFxyXG4gICAgICBjaGVja0xldmVsOiAnMScsXHJcbiAgICAgIGNvbXBhbnlDb2RlOiB0aGlzLmNvbXBhbnlDb2RlLFxyXG4gICAgfTtcclxuICAgIGRlYnVnKCdsb2dnaW5nIGluIHdpdGggdmFsaWRhdGUgcmVxdWVzdCcpO1xyXG4gICAgY29uc3QgdmFsaWRhdGVSZXN1bHQgPSBhd2FpdCBmZXRjaFBvc3RXaXRoaW5QYWdlPFNjcmFwZWRMb2dpblZhbGlkYXRpb24+KHRoaXMucGFnZSwgdmFsaWRhdGVVcmwsIHZhbGlkYXRlUmVxdWVzdCk7XHJcbiAgICBpZiAoXHJcbiAgICAgICF2YWxpZGF0ZVJlc3VsdCB8fFxyXG4gICAgICAhdmFsaWRhdGVSZXN1bHQuSGVhZGVyIHx8XHJcbiAgICAgIHZhbGlkYXRlUmVzdWx0LkhlYWRlci5TdGF0dXMgIT09ICcxJyB8fFxyXG4gICAgICAhdmFsaWRhdGVSZXN1bHQuVmFsaWRhdGVJZERhdGFCZWFuXHJcbiAgICApIHtcclxuICAgICAgdGhyb3cgbmV3IEVycm9yKCd1bmtub3duIGVycm9yIGR1cmluZyBsb2dpbicpO1xyXG4gICAgfVxyXG5cclxuICAgIGNvbnN0IHZhbGlkYXRlUmV0dXJuQ29kZSA9IHZhbGlkYXRlUmVzdWx0LlZhbGlkYXRlSWREYXRhQmVhbi5yZXR1cm5Db2RlO1xyXG4gICAgZGVidWcoYHVzZXIgdmFsaWRhdGUgd2l0aCByZXR1cm4gY29kZSAnJHt2YWxpZGF0ZVJldHVybkNvZGV9J2ApO1xyXG4gICAgaWYgKHZhbGlkYXRlUmV0dXJuQ29kZSA9PT0gJzEnKSB7XHJcbiAgICAgIGNvbnN0IHsgdXNlck5hbWUgfSA9IHZhbGlkYXRlUmVzdWx0LlZhbGlkYXRlSWREYXRhQmVhbjtcclxuXHJcbiAgICAgIGNvbnN0IGxvZ2luVXJsID0gYCR7dGhpcy5zZXJ2aWNlc1VybH0/cmVxTmFtZT1wZXJmb3JtTG9nb25JYDtcclxuICAgICAgY29uc3QgcmVxdWVzdCA9IHtcclxuICAgICAgICBLb2RNaXNodGFtZXNoOiB1c2VyTmFtZSxcclxuICAgICAgICBNaXNwYXJaaWh1eTogY3JlZGVudGlhbHMuaWQsXHJcbiAgICAgICAgU2lzbWE6IGNyZWRlbnRpYWxzLnBhc3N3b3JkLFxyXG4gICAgICAgIGNhcmRTdWZmaXg6IGNyZWRlbnRpYWxzLmNhcmQ2RGlnaXRzLFxyXG4gICAgICAgIGNvdW50cnlDb2RlOiBDT1VOVFJZX0NPREUsXHJcbiAgICAgICAgaWRUeXBlOiBJRF9UWVBFLFxyXG4gICAgICB9O1xyXG4gICAgICBkZWJ1ZygndXNlciBsb2dpbiBzdGFydGVkJyk7XHJcbiAgICAgIGNvbnN0IGxvZ2luUmVzdWx0ID0gYXdhaXQgZmV0Y2hQb3N0V2l0aGluUGFnZTx7IHN0YXR1czogc3RyaW5nIH0+KHRoaXMucGFnZSwgbG9naW5VcmwsIHJlcXVlc3QpO1xyXG4gICAgICBkZWJ1ZyhgdXNlciBsb2dpbiB3aXRoIHN0YXR1cyAnJHtsb2dpblJlc3VsdD8uc3RhdHVzfSdgLCBsb2dpblJlc3VsdCk7XHJcblxyXG4gICAgICBpZiAobG9naW5SZXN1bHQgJiYgbG9naW5SZXN1bHQuc3RhdHVzID09PSAnMScpIHtcclxuICAgICAgICB0aGlzLmVtaXRQcm9ncmVzcyhTY3JhcGVyUHJvZ3Jlc3NUeXBlcy5Mb2dpblN1Y2Nlc3MpO1xyXG4gICAgICAgIGRlYnVnKGBMb2dpbiBjb21wbGV0ZWQgaW4gJHtwZXJmb3JtYW5jZS5ub3coKSAtIGxvZ2luU3RhcnRUaW1lfW1zYCk7XHJcbiAgICAgICAgcmV0dXJuIHsgc3VjY2VzczogdHJ1ZSB9O1xyXG4gICAgICB9XHJcblxyXG4gICAgICBpZiAobG9naW5SZXN1bHQgJiYgbG9naW5SZXN1bHQuc3RhdHVzID09PSAnMycpIHtcclxuICAgICAgICB0aGlzLmVtaXRQcm9ncmVzcyhTY3JhcGVyUHJvZ3Jlc3NUeXBlcy5DaGFuZ2VQYXNzd29yZCk7XHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgIHN1Y2Nlc3M6IGZhbHNlLFxyXG4gICAgICAgICAgZXJyb3JUeXBlOiBTY3JhcGVyRXJyb3JUeXBlcy5DaGFuZ2VQYXNzd29yZCxcclxuICAgICAgICB9O1xyXG4gICAgICB9XHJcblxyXG4gICAgICB0aGlzLmVtaXRQcm9ncmVzcyhTY3JhcGVyUHJvZ3Jlc3NUeXBlcy5Mb2dpbkZhaWxlZCk7XHJcbiAgICAgIHJldHVybiB7XHJcbiAgICAgICAgc3VjY2VzczogZmFsc2UsXHJcbiAgICAgICAgZXJyb3JUeXBlOiBTY3JhcGVyRXJyb3JUeXBlcy5JbnZhbGlkUGFzc3dvcmQsXHJcbiAgICAgIH07XHJcbiAgICB9XHJcblxyXG4gICAgaWYgKHZhbGlkYXRlUmV0dXJuQ29kZSA9PT0gJzQnKSB7XHJcbiAgICAgIHRoaXMuZW1pdFByb2dyZXNzKFNjcmFwZXJQcm9ncmVzc1R5cGVzLkNoYW5nZVBhc3N3b3JkKTtcclxuICAgICAgcmV0dXJuIHtcclxuICAgICAgICBzdWNjZXNzOiBmYWxzZSxcclxuICAgICAgICBlcnJvclR5cGU6IFNjcmFwZXJFcnJvclR5cGVzLkNoYW5nZVBhc3N3b3JkLFxyXG4gICAgICB9O1xyXG4gICAgfVxyXG5cclxuICAgIHRoaXMuZW1pdFByb2dyZXNzKFNjcmFwZXJQcm9ncmVzc1R5cGVzLkxvZ2luRmFpbGVkKTtcclxuICAgIHJldHVybiB7XHJcbiAgICAgIHN1Y2Nlc3M6IGZhbHNlLFxyXG4gICAgICBlcnJvclR5cGU6IFNjcmFwZXJFcnJvclR5cGVzLkludmFsaWRQYXNzd29yZCxcclxuICAgIH07XHJcbiAgfVxyXG5cclxuICBhc3luYyBmZXRjaERhdGEoKSB7XHJcbiAgICBjb25zdCBkZWZhdWx0U3RhcnRNb21lbnQgPSBtb21lbnQoKS5zdWJ0cmFjdCgxLCAneWVhcnMnKTtcclxuICAgIGNvbnN0IHN0YXJ0RGF0ZSA9IHRoaXMub3B0aW9ucy5zdGFydERhdGUgfHwgZGVmYXVsdFN0YXJ0TW9tZW50LnRvRGF0ZSgpO1xyXG4gICAgY29uc3Qgc3RhcnRNb21lbnQgPSBtb21lbnQubWF4KGRlZmF1bHRTdGFydE1vbWVudCwgbW9tZW50KHN0YXJ0RGF0ZSkpO1xyXG5cclxuICAgIHJldHVybiBmZXRjaEFsbFRyYW5zYWN0aW9ucyhcclxuICAgICAgdGhpcy5wYWdlLFxyXG4gICAgICB0aGlzLm9wdGlvbnMsXHJcbiAgICAgIHtcclxuICAgICAgICBzZXJ2aWNlc1VybDogdGhpcy5zZXJ2aWNlc1VybCxcclxuICAgICAgICBjb21wYW55Q29kZTogdGhpcy5jb21wYW55Q29kZSxcclxuICAgICAgICBjYXJkTGlzdFBhZ2VVcmw6IHRoaXMuY2FyZExpc3RQYWdlVXJsLFxyXG4gICAgICB9LFxyXG4gICAgICBzdGFydE1vbWVudCxcclxuICAgICk7XHJcbiAgfVxyXG59XHJcblxyXG5leHBvcnQgZGVmYXVsdCBJc3JhY2FyZEFtZXhCYXNlU2NyYXBlcjtcclxuIl0sIm1hcHBpbmdzIjoiOzs7Ozs7O0FBQUEsSUFBQUEsT0FBQSxHQUFBQyxzQkFBQSxDQUFBQyxPQUFBO0FBRUEsSUFBQUMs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