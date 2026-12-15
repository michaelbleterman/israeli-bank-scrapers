import { BaseScraperWithBrowser, type LoginOptions } from './base-scraper-with-browser';
import { type ScraperScrapingResult } from './interface';
export type NavigationRaceResult = 'navigated' | 'invalid-password';
/**
 * Cal reports a wrong password with an inline error inside the login iframe, without any navigation, so waiting only
 * for a navigation burns the whole navigation timeout. This races the navigation against a poll of the invalid
 * password error. Errors thrown by the detector (e.g. the login iframe is not present yet) count as "no error".
 * The poll is always stopped once the race settles. A navigation rejection propagates to the caller.
 */
export declare function raceNavigationWithInvalidPassword(navigation: Promise<unknown>, isInvalidPassword: () => Promise<boolean>, pollIntervalMs?: number): Promise<NavigationRaceResult>;
type ScraperSpecificCredentials = {
    username: string;
    password: string;
};
declare class VisaCalScraper extends BaseScraperWithBrowser<ScraperSpecificCredentials> {
    private authorization;
    private authRequestPromise;
    openLoginPopup: () => Promise<never>;
    getCards(): Promise<{
        cardUniqueId: string;
        last4Digits: string;
    }[]>;
    getAuthorizationHeader(): Promise<string>;
    getXSiteId(): Promise<string>;
    getLoginOptions(credentials: ScraperSpecificCredentials): LoginOptions;
    private fetchCardData;
    fetchData(): Promise<ScraperScrapingResult>;
}
export default VisaCalScraper;
