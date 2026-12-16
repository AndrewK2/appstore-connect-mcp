/**
 * App Store Connect API Client
 * Real implementation using Apple's App Store Connect API
 */

import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

export interface AppStoreConfig {
  keyId: string;
  issuerId: string;
  privateKey: string;
  bundleId: string;
  appStoreId?: string;
}

export interface AppInfo {
  id: string;
  name: string;
  bundleId: string;
  sku?: string;
  primaryLocale?: string;
  contentRightsDeclaration?: string;
}

export interface AppStoreVersionLocalization {
  id: string;
  locale: string;
  description?: string;
  keywords?: string;
  promotionalText?: string;
  whatsNew?: string;
  supportUrl?: string;
  marketingUrl?: string;
}

export interface AppInfoLocalizations {
  appInfoId: string;
  state?: string;
  localizations: {
    id: string;
    locale: string;
    name?: string;
    subtitle?: string;
    privacyPolicyUrl?: string;
    privacyChoicesUrl?: string;
    privacyPolicyText?: string;
  }[];
}

export interface SubscriptionInfo {
  id: string;
  name: string;
  productId: string;
  state: string;
  subscriptionPeriod?: string;
  groupLevel?: number;
  familySharable?: boolean;
  reviewNote?: string;
  localizations: { locale: string; name?: string; description?: string; state?: string }[];
  reviewScreenshot?: { fileName?: string; state?: string; errors?: string[] } | null;
  prices: { territory: string; currency?: string; customerPrice?: string; proceeds?: string; startDate?: string }[];
  availability?: { availableInNewTerritories?: boolean; territoryCount: number } | null;
  problems: string[];
}

export interface SubscriptionGroupInfo {
  id: string;
  referenceName: string;
  localizations: { locale: string; name?: string; customAppName?: string; state?: string }[];
  subscriptions: SubscriptionInfo[];
}

export interface ScreenshotSet {
  locale: string;
  displayType: string;
  screenshots: {
    id: string;
    fileName?: string;
    width?: number;
    height?: number;
    state?: string;
    url?: string;
  }[];
}

export interface UploadScreenshotsResult {
  locale: string;
  displayType: string;
  screenshotSetId: string;
  createdSet: boolean;
  deleted: string[];
  uploaded: { id: string; fileName: string; state?: string; errors?: string[] }[];
  order: string[];
}

/** Most screenshots a screenshot set can hold. */
const MAX_SCREENSHOTS_PER_SET = 10;
const SCREENSHOT_EXTENSIONS = ['.png', '.jpg', '.jpeg'];

export interface SalesData {
  date: string;
  revenue: number;
  currency: string;
  transactionCount: number;
  units: number;
}

export interface AppStoreVersion {
  id: string;
  versionString: string;
  platform: string;
  appStoreState: string;
  appVersionState?: string;
  releaseType?: string;
  earliestReleaseDate?: string;
  copyright?: string;
  createdDate: string;
  /** The build attached to the version for review; null when none is selected. */
  build?: { id: string; version: string; processingState?: string; uploadedDate?: string } | null;
}

export class AppStoreConnectClient {
  private config: AppStoreConfig;
  private baseUrl = 'https://api.appstoreconnect.apple.com';

  constructor(config: AppStoreConfig) {
    // Check if private key is base64 encoded and trim whitespace
    let privateKey = config.privateKey.trim();
    if (!privateKey.includes('BEGIN PRIVATE KEY')) {
      // Try to decode from base64
      try {
        const decoded = Buffer.from(privateKey, 'base64').toString('utf-8').trim();
        if (decoded.includes('BEGIN PRIVATE KEY')) {
          privateKey = decoded;
        }
      } catch (e) {
        // Not base64, use as is
      }
    }
    
    this.config = {
      ...config,
      privateKey
    };
  }

  /**
   * Generate JWT token for App Store Connect API authentication
   */
  private generateToken(): string {
    try {
      const payload = {
        iss: this.config.issuerId,
        exp: Math.floor(Date.now() / 1000) + (10 * 60), // 10 minutes: Apple rejects tokens valid for 19-20 minutes
        aud: 'appstoreconnect-v1'
      };

      console.log('Generating JWT with issuer:', this.config.issuerId);
      console.log('Key ID:', this.config.keyId);
      
      const token = jwt.sign(payload, this.config.privateKey, {
        algorithm: 'ES256',
        header: {
          alg: 'ES256',
          kid: this.config.keyId,  // ✅ CORRECT: 'kid' in header
          typ: 'JWT'
        }
      });
      
      console.log('JWT generated successfully');
      return token;
    } catch (error: any) {
      console.error('Failed to generate JWT:', error.message);
      throw new Error(`JWT generation failed: ${error.message}`);
    }
  }

  /**
   * Make authenticated request to App Store Connect API
   */
  private async makeRequest(endpoint: string, options?: {
    method?: string;
    body?: any;
  }): Promise<any> {
    const token = this.generateToken();
    const url = `${this.baseUrl}${endpoint}`;
    
    console.log(`Making ${options?.method || 'GET'} request to: ${url}`);
    
    const response = await fetch(url, {
      method: options?.method || 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: options?.body ? JSON.stringify(options.body) : undefined,
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`API Error Response (${response.status}):`, errorText);
      
      // Try to parse error as JSON for better error messages
      try {
        const errorJson = JSON.parse(errorText);
        const errorMessage = errorJson.errors?.[0]?.detail || errorJson.errors?.[0]?.title || errorText;
        throw new Error(`App Store API error: ${response.status} - ${errorMessage}`);
      } catch (parseError) {
        throw new Error(`App Store API error: ${response.status} ${response.statusText} - ${errorText}`);
      }
    }

    // DELETE and relationship PATCH answer 204 with no body.
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  }

  /**
   * List all apps in App Store Connect
   */
  async listApps(): Promise<AppInfo[]> {
    try {
      const data = await this.makeRequest('/v1/apps');
      
      return data.data?.map((app: any) => ({
        id: app.id,
        name: app.attributes.name,
        bundleId: app.attributes.bundleId,
        sku: app.attributes.sku,
        primaryLocale: app.attributes.primaryLocale,
      })) || [];
    } catch (error: any) {
      console.error('Error listing apps:', error);
      throw new Error(`Failed to fetch apps from Apple Store Connect: ${error.message}`);
    }
  }

  /**
   * Get detailed information about a specific app
   */
  async getAppInfo(appId: string): Promise<AppInfo | null> {
    try {
      const data = await this.makeRequest(`/v1/apps/${appId}`);
      const app = data.data;
      
      if (!app) return null;

      return {
        id: app.id,
        name: app.attributes.name,
        bundleId: app.attributes.bundleId,
        sku: app.attributes.sku,
        primaryLocale: app.attributes.primaryLocale,
        contentRightsDeclaration: app.attributes.contentRightsDeclaration,
      };
    } catch (error: any) {
      console.error('Error getting app info:', error);
      throw new Error(`Failed to fetch app info from Apple Store Connect: ${error.message}`);
    }
  }

  /**
   * Get sales reports for a specific date
   */
  async getSalesData(date?: string): Promise<SalesData> {
    const targetDate = date || new Date().toISOString().split('T')[0];
    
    try {
      const endpoint = `/v1/salesReports?filter[frequency]=DAILY&filter[reportDate]=${targetDate}&filter[reportType]=SALES&filter[vendorNumber]=${this.config.issuerId}`;
      const data = await this.makeRequest(endpoint);
      
      // Calculate totals from sales report
      const totalRevenue = data.data?.reduce((sum: number, item: any) => {
        return sum + (parseFloat(item.attributes?.proceeds || 0));
      }, 0) || 0;

      const totalUnits = data.data?.reduce((sum: number, item: any) => {
        return sum + (parseInt(item.attributes?.units || 0));
      }, 0) || 0;

      return {
        date: targetDate,
        revenue: totalRevenue,
        currency: 'USD',
        transactionCount: data.data?.length || 0,
        units: totalUnits,
      };
    } catch (error: any) {
      console.error('Error getting sales data:', error);
      throw new Error(`Failed to fetch sales data from Apple Store Connect: ${error.message}`);
    }
  }

  /**
   * Get app analytics data
   */
  async getAnalytics(appId: string): Promise<any> {
    try {
      // Note: Analytics API might require different endpoints or permissions
      const endpoint = `/v1/apps/${appId}/analyticsReportRequests`;
      return await this.makeRequest(endpoint);
    } catch (error: any) {
      console.error('Error getting analytics:', error);
      throw new Error(`Failed to fetch analytics from Apple Store Connect: ${error.message}`);
    }
  }

  /**
   * Get build information (TestFlight builds)
   */
  async getBuilds(appId: string, limit = 20): Promise<{ builds: any[]; total?: number }> {
    try {
      // /v1/apps/{id}/builds can't sort, so ask /v1/builds for the newest first.
      // A build's own `version` is its build number (CFBundleVersion); the
      // marketing version (CFBundleShortVersionString) lives on its preReleaseVersion.
      const pageSize = Math.min(Math.max(Math.floor(limit) || 20, 1), 200);
      const endpoint =
        `/v1/builds?filter[app]=${encodeURIComponent(appId)}&sort=-uploadedDate&limit=${pageSize}` +
        `&include=preReleaseVersion` +
        `&fields[builds]=version,uploadedDate,expirationDate,expired,processingState,preReleaseVersion` +
        `&fields[preReleaseVersions]=version,platform`;
      const data = await this.makeRequest(endpoint);

      const preReleaseVersions = new Map<string, any>(
        (data.included || [])
          .filter((item: any) => item.type === 'preReleaseVersions')
          .map((item: any) => [item.id, item.attributes])
      );

      const builds = data.data?.map((build: any) => {
        const preRelease = preReleaseVersions.get(build.relationships?.preReleaseVersion?.data?.id);
        return {
          id: build.id,
          version: preRelease?.version,
          platform: preRelease?.platform,
          buildNumber: build.attributes.version,
          processingState: build.attributes.processingState,
          uploadedDate: build.attributes.uploadedDate,
          expirationDate: build.attributes.expirationDate,
          expired: build.attributes.expired,
        };
      }) || [];
      return { builds, total: data.meta?.paging?.total };
    } catch (error: any) {
      console.error('Error getting builds:', error);
      throw new Error(`Failed to fetch builds from Apple Store Connect: ${error.message}`);
    }
  }

  /**
   * List all app store versions for an app
   */
  async listAppStoreVersions(appId: string): Promise<AppStoreVersion[]> {
    try {
      const endpoint = `/v1/apps/${appId}/appStoreVersions?include=build`;
      const response = await this.makeRequest(endpoint);
      const builds = new Map<string, any>();
      for (const item of response.included || []) {
        if (item.type === 'builds') builds.set(item.id, item);
      }

      return response.data?.map((version: any) => {
        const buildRef = version.relationships?.build?.data;
        const build = buildRef ? builds.get(buildRef.id) : undefined;
        return {
        id: version.id,
        versionString: version.attributes.versionString,
        platform: version.attributes.platform,
        appStoreState: version.attributes.appStoreState,
        appVersionState: version.attributes.appVersionState,
        releaseType: version.attributes.releaseType,
        earliestReleaseDate: version.attributes.earliestReleaseDate,
        copyright: version.attributes.copyright,
        createdDate: version.attributes.createdDate,
        build: buildRef
          ? {
              id: buildRef.id,
              version: build?.attributes?.version,
              processingState: build?.attributes?.processingState,
              uploadedDate: build?.attributes?.uploadedDate,
            }
          : null,
      };
      }) || [];
    } catch (error: any) {
      console.error('Error listing app store versions:', error);
      throw new Error(`Failed to fetch app store versions from Apple Store Connect: ${error.message}`);
    }
  }

  /**
   * List beta groups for TestFlight
   */
  async listBetaGroups(appId: string): Promise<any[]> {
    try {
      const endpoint = `/v1/apps/${appId}/betaGroups`;
      const response = await this.makeRequest(endpoint);
      
      return response.data?.map((group: any) => ({
        id: group.id,
        name: group.attributes.name,
        isInternalGroup: group.attributes.isInternalGroup,
        publicLink: group.attributes.publicLink,
        publicLinkEnabled: group.attributes.publicLinkEnabled,
        publicLinkLimit: group.attributes.publicLinkLimit,
        publicLinkLimitEnabled: group.attributes.publicLinkLimitEnabled,
        createdDate: group.attributes.createdDate,
      })) || [];
    } catch (error: any) {
      console.error('Error listing beta groups:', error);
      throw new Error(`Failed to fetch beta groups from Apple Store Connect: ${error.message}`);
    }
  }

  /**
   * Add a tester to a beta group
   */
  async addTesterToBetaGroup(params: {
    groupId: string;
    email: string;
    firstName?: string;
    lastName?: string;
  }): Promise<any> {
    try {
      // First, create or get the beta tester
      const testerBody = {
        data: {
          type: 'betaTesters',
          attributes: {
            email: params.email,
            firstName: params.firstName,
            lastName: params.lastName,
          }
        }
      };

      let testerId: string;
      try {
        const testerResponse = await this.makeRequest('/v1/betaTesters', {
          method: 'POST',
          body: testerBody
        });
        testerId = testerResponse.data.id;
      } catch (error: any) {
        // If tester already exists, find them
        const existingTesters = await this.makeRequest(`/v1/betaTesters?filter[email]=${params.email}`);
        if (existingTesters.data && existingTesters.data.length > 0) {
          testerId = existingTesters.data[0].id;
        } else {
          throw error;
        }
      }

      // Add tester to group
      const addToGroupBody = {
        data: [
          {
            type: 'betaTesters',
            id: testerId
          }
        ]
      };

      await this.makeRequest(`/v1/betaGroups/${params.groupId}/relationships/betaTesters`, {
        method: 'POST',
        body: addToGroupBody
      });

      return {
        success: true,
        testerId,
        groupId: params.groupId,
        email: params.email,
        message: `Successfully added ${params.email} to beta group`,
      };
    } catch (error: any) {
      console.error('Error adding tester to beta group:', error);
      throw new Error(`Failed to add tester to beta group: ${error.message}`);
    }
  }

  /**
   * Update app store version localization (descriptions, keywords, etc.)
   */
  async updateAppStoreVersionLocalization(params: {
    versionId: string;
    locale: string;
    description?: string;
    keywords?: string;
    whatsNew?: string;
    promotionalText?: string;
    supportUrl?: string;
    marketingUrl?: string;
  }): Promise<any> {
    try {
      // First, check if localization exists
      const getEndpoint = `/v1/appStoreVersions/${params.versionId}/appStoreVersionLocalizations`;
      const existingData = await this.makeRequest(getEndpoint);
      
      const existingLocalization = existingData.data?.find(
        (loc: any) => loc.attributes.locale === params.locale
      );

      if (existingLocalization) {
        // Update existing localization
        const updateBody = {
          data: {
            type: 'appStoreVersionLocalizations',
            id: existingLocalization.id,
            attributes: {
              description: params.description,
              keywords: params.keywords,
              whatsNew: params.whatsNew,
              promotionalText: params.promotionalText,
              supportUrl: params.supportUrl,
              marketingUrl: params.marketingUrl,
            }
          }
        };

        const response = await this.makeRequest(
          `/v1/appStoreVersionLocalizations/${existingLocalization.id}`,
          {
            method: 'PATCH',
            body: updateBody
          }
        );

        return {
          id: response.data.id,
          locale: response.data.attributes.locale,
          description: response.data.attributes.description,
          keywords: response.data.attributes.keywords,
          whatsNew: response.data.attributes.whatsNew,
          promotionalText: response.data.attributes.promotionalText,
          supportUrl: response.data.attributes.supportUrl,
          marketingUrl: response.data.attributes.marketingUrl,
        };
      } else {
        // Create new localization
        const createBody = {
          data: {
            type: 'appStoreVersionLocalizations',
            attributes: {
              locale: params.locale,
              description: params.description,
              keywords: params.keywords,
              whatsNew: params.whatsNew,
              promotionalText: params.promotionalText,
              supportUrl: params.supportUrl,
              marketingUrl: params.marketingUrl,
            },
            relationships: {
              appStoreVersion: {
                data: {
                  type: 'appStoreVersions',
                  id: params.versionId
                }
              }
            }
          }
        };

        const response = await this.makeRequest('/v1/appStoreVersionLocalizations', {
          method: 'POST',
          body: createBody
        });

        return {
          id: response.data.id,
          locale: response.data.attributes.locale,
          description: response.data.attributes.description,
          keywords: response.data.attributes.keywords,
          whatsNew: response.data.attributes.whatsNew,
          promotionalText: response.data.attributes.promotionalText,
          supportUrl: response.data.attributes.supportUrl,
          marketingUrl: response.data.attributes.marketingUrl,
        };
      }
    } catch (error: any) {
      console.error('Error updating app store version localization:', error);
      throw new Error(`Failed to update app store version localization: ${error.message}`);
    }
  }

  /**
   * Create a new app store version
   */
  async createAppStoreVersion(params: {
    appId: string;
    platform: string;
    versionString: string;
    copyright?: string;
    releaseType?: string;
    earliestReleaseDate?: string;
    buildId?: string;
  }): Promise<AppStoreVersion> {
    try {
      const body = {
        data: {
          type: 'appStoreVersions',
          attributes: {
            platform: params.platform,
            versionString: params.versionString,
            copyright: params.copyright,
            releaseType: params.releaseType || 'MANUAL',
            earliestReleaseDate: params.earliestReleaseDate,
          },
          relationships: {
            app: {
              data: {
                type: 'apps',
                id: params.appId
              }
            }
          }
        }
      };

      // Add build relationship if provided
      if (params.buildId) {
        (body.data.relationships as any).build = {
          data: {
            type: 'builds',
            id: params.buildId
          }
        };
      }

      const response = await this.makeRequest('/v1/appStoreVersions', {
        method: 'POST',
        body
      });

      const version = response.data;
      return {
        id: version.id,
        versionString: version.attributes.versionString,
        platform: version.attributes.platform,
        appStoreState: version.attributes.appStoreState,
        appVersionState: version.attributes.appVersionState,
        releaseType: version.attributes.releaseType,
        earliestReleaseDate: version.attributes.earliestReleaseDate,
        copyright: version.attributes.copyright,
        createdDate: version.attributes.createdDate,
      };
    } catch (error: any) {
      console.error('Error creating app store version:', error);
      throw new Error(`Failed to create app store version: ${error.message}`);
    }
  }

  /**
   * Get customer reviews for an app
   */
  async getCustomerReviews(appId: string, limit: number = 50): Promise<any[]> {
    try {
      const data = await this.makeRequest(`/v1/apps/${appId}/customerReviews?limit=${limit}&sort=-createdDate`);
      
      return data.data?.map((review: any) => ({
        id: review.id,
        rating: review.attributes.rating,
        title: review.attributes.title,
        body: review.attributes.body,
        reviewerNickname: review.attributes.reviewerNickname,
        territory: review.attributes.territory,
        createdDate: review.attributes.createdDate,
        lastModifiedDate: review.attributes.lastModifiedDate
      })) || [];
    } catch (error: any) {
      console.error('Error getting customer reviews:', error);
      throw new Error(`Failed to get customer reviews: ${error.message}`);
    }
  }

  /**
   * Get app pricing information
   */
  async getAppPricing(appId: string): Promise<any> {
    try {
      const data = await this.makeRequest(`/v1/apps/${appId}/appPriceSchedule`);
      
      if (!data.data) return null;

      return {
        id: data.data.id,
        baseTerritory: data.data.attributes?.baseTerritory,
        currency: data.data.attributes?.currency,
        prices: data.included?.map((price: any) => ({
          territory: price.attributes?.territory,
          price: price.attributes?.customerPrice,
          proceeds: price.attributes?.wholesalePrice
        })) || []
      };
    } catch (error: any) {
      console.error('Error getting app pricing:', error);
      throw new Error(`Failed to get app pricing: ${error.message}`);
    }
  }

  /**
   * Get in-app purchases for an app
   */
  async getInAppPurchases(appId: string): Promise<any[]> {
    try {
      const data = await this.makeRequest(`/v1/apps/${appId}/inAppPurchasesV2?limit=200`);
      
      return data.data?.map((iap: any) => ({
        id: iap.id,
        name: iap.attributes.name,
        productId: iap.attributes.productId,
        state: iap.attributes.state,
        inAppPurchaseType: iap.attributes.inAppPurchaseType,
        reviewNote: iap.attributes.reviewNote,
        familySharable: iap.attributes.familySharable,
        contentHosting: iap.attributes.contentHosting,
        availableInAllTerritories: iap.attributes.availableInAllTerritories
      })) || [];
    } catch (error: any) {
      console.error('Error getting in-app purchases:', error);
      throw new Error(`Failed to get in-app purchases: ${error.message}`);
    }
  }

  /**
   * Get the auto-renewable subscriptions of an app, by subscription group: what App Store review
   * needs for each one (localizations, review screenshot, prices, availability). Subscriptions are
   * not part of inAppPurchasesV2, so get_in_app_purchases never lists them.
   */
  async getSubscriptions(appId: string): Promise<SubscriptionGroupInfo[]> {
    try {
      const groups = await this.makeRequest(`/v1/apps/${appId}/subscriptionGroups?limit=50`);
      const result: SubscriptionGroupInfo[] = [];
      for (const group of groups.data || []) {
        const groupLocs = await this.makeRequest(`/v1/subscriptionGroups/${group.id}/subscriptionGroupLocalizations?limit=50`);
        const subs = await this.makeRequest(`/v1/subscriptionGroups/${group.id}/subscriptions?limit=50`);
        const subscriptions: SubscriptionInfo[] = [];
        for (const sub of subs.data || []) {
          subscriptions.push(await this.getSubscriptionDetails(sub));
        }
        result.push({
          id: group.id,
          referenceName: group.attributes?.referenceName,
          localizations: (groupLocs.data || []).map((loc: any) => ({
            locale: loc.attributes?.locale,
            name: loc.attributes?.name ?? undefined,
            customAppName: loc.attributes?.customAppName ?? undefined,
            state: loc.attributes?.state ?? undefined,
          })),
          subscriptions,
        });
      }
      return result;
    } catch (error: any) {
      console.error('Error getting subscriptions:', error);
      throw new Error(`Failed to get subscriptions: ${error.message}`);
    }
  }

  private async getSubscriptionDetails(sub: any): Promise<SubscriptionInfo> {
    const a = sub.attributes || {};
    const problems: string[] = [];
    // Each part is read on its own, so one the key may not see doesn't hide the rest.
    const tryRequest = async (endpoint: string, what: string) => {
      try {
        return await this.makeRequest(endpoint);
      } catch (error: any) {
        problems.push(`Couldn't read ${what}: ${error.message}`);
        return null;
      }
    };

    const locs = await tryRequest(`/v1/subscriptions/${sub.id}/subscriptionLocalizations?limit=50`, 'localizations');
    const shot = await tryRequest(`/v1/subscriptions/${sub.id}/appStoreReviewScreenshot`, 'review screenshot');
    const prices = await tryRequest(
      `/v1/subscriptions/${sub.id}/prices?include=subscriptionPricePoint,territory&limit=200`,
      'prices'
    );
    // An include is capped at 50 territories, so the count comes from the relationship's paging total.
    const availability = await tryRequest(
      `/v1/subscriptions/${sub.id}/subscriptionAvailability?include=availableTerritories&limit[availableTerritories]=50`,
      'availability'
    );

    const included = new Map<string, any>();
    for (const item of prices?.included || []) included.set(`${item.type}:${item.id}`, item);

    const shotData = shot?.data;
    return {
      id: sub.id,
      name: a.name,
      productId: a.productId,
      state: a.state,
      subscriptionPeriod: a.subscriptionPeriod ?? undefined,
      groupLevel: a.groupLevel ?? undefined,
      familySharable: a.familySharable ?? undefined,
      reviewNote: a.reviewNote ?? undefined,
      localizations: (locs?.data || []).map((loc: any) => ({
        locale: loc.attributes?.locale,
        name: loc.attributes?.name ?? undefined,
        description: loc.attributes?.description ?? undefined,
        state: loc.attributes?.state ?? undefined,
      })),
      reviewScreenshot: shot === null ? undefined : shotData
        ? {
            fileName: shotData.attributes?.fileName,
            state: shotData.attributes?.assetDeliveryState?.state,
            errors: (shotData.attributes?.assetDeliveryState?.errors || []).map((e: any) => e.description || e.code),
          }
        : null,
      prices: (prices?.data || []).map((price: any) => {
        const point = included.get(`subscriptionPricePoints:${price.relationships?.subscriptionPricePoint?.data?.id}`);
        const territory = included.get(`territories:${price.relationships?.territory?.data?.id}`);
        return {
          territory: territory?.id ?? price.relationships?.territory?.data?.id,
          currency: territory?.attributes?.currency,
          customerPrice: point?.attributes?.customerPrice,
          proceeds: point?.attributes?.proceeds,
          startDate: price.attributes?.startDate ?? undefined,
        };
      }),
      availability: availability === null ? undefined : availability?.data
        ? {
            availableInNewTerritories: availability.data.attributes?.availableInNewTerritories,
            territoryCount: availability.data.relationships?.availableTerritories?.meta?.paging?.total
              ?? availability.data.relationships?.availableTerritories?.data?.length
              ?? 0,
          }
        : null,
      problems,
    };
  }

  /**
   * Get app availability information
   */
  async getAppAvailability(appId: string): Promise<any> {
    try {
      const data = await this.makeRequest(`/v1/apps/${appId}/appAvailabilityV2`);
      
      if (!data.data) return null;

      return {
        id: data.data.id,
        availableInNewTerritories: data.data.attributes?.availableInNewTerritories,
        territories: data.included?.map((territory: any) => territory.attributes?.territory) || []
      };
    } catch (error: any) {
      console.error('Error getting app availability:', error);
      throw new Error(`Failed to get app availability: ${error.message}`);
    }
  }

  /**
   * Get app info details including categories and age rating
   */
  async getAppInfoDetails(appId: string): Promise<any> {
    try {
      // Relationship ids are only filled in for relationships named in include.
      const data = await this.makeRequest(
        `/v1/apps/${appId}/appInfos?include=primaryCategory,primarySubcategoryOne,primarySubcategoryTwo,secondaryCategory,secondarySubcategoryOne,secondarySubcategoryTwo`
      );
      
      if (!data.data?.[0]) return null;

      const appInfo = data.data[0];
      return {
        id: appInfo.id,
        appStoreState: appInfo.attributes?.state ?? appInfo.attributes?.appStoreState,
        appStoreAgeRating: appInfo.attributes?.appStoreAgeRating,
        brazilAgeRating: appInfo.attributes?.brazilAgeRating,
        kidsAgeBand: appInfo.attributes?.kidsAgeBand,
        primaryCategory: appInfo.relationships?.primaryCategory?.data?.id,
        primarySubcategoryOne: appInfo.relationships?.primarySubcategoryOne?.data?.id,
        primarySubcategoryTwo: appInfo.relationships?.primarySubcategoryTwo?.data?.id,
        secondaryCategory: appInfo.relationships?.secondaryCategory?.data?.id,
        secondarySubcategoryOne: appInfo.relationships?.secondarySubcategoryOne?.data?.id,
        secondarySubcategoryTwo: appInfo.relationships?.secondarySubcategoryTwo?.data?.id
      };
    } catch (error: any) {
      console.error('Error getting app info details:', error);
      throw new Error(`Failed to get app info details: ${error.message}`);
    }
  }
  /**
   * Store texts of an app store version, one entry per language
   */
  async getAppStoreVersionLocalizations(versionId: string): Promise<AppStoreVersionLocalization[]> {
    try {
      const data = await this.makeRequest(
        `/v1/appStoreVersions/${versionId}/appStoreVersionLocalizations?limit=200`
      );
      return (data.data || []).map((loc: any) => ({
        id: loc.id,
        locale: loc.attributes.locale,
        description: loc.attributes.description ?? undefined,
        keywords: loc.attributes.keywords ?? undefined,
        promotionalText: loc.attributes.promotionalText ?? undefined,
        whatsNew: loc.attributes.whatsNew ?? undefined,
        supportUrl: loc.attributes.supportUrl ?? undefined,
        marketingUrl: loc.attributes.marketingUrl ?? undefined,
      }));
    } catch (error: any) {
      console.error('Error getting app store version localizations:', error);
      throw new Error(`Failed to get app store version localizations: ${error.message}`);
    }
  }

  /**
   * App name, subtitle and privacy texts per language, for every app info record
   * (the live one and, while a version is being prepared, the editable one)
   */
  async getAppInfoLocalizations(appId: string): Promise<AppInfoLocalizations[]> {
    try {
      const infos = await this.makeRequest(`/v1/apps/${appId}/appInfos`);
      const result: AppInfoLocalizations[] = [];
      for (const info of infos.data || []) {
        const locs = await this.makeRequest(`/v1/appInfos/${info.id}/appInfoLocalizations?limit=200`);
        result.push({
          appInfoId: info.id,
          state: info.attributes?.state ?? info.attributes?.appStoreState,
          localizations: (locs.data || []).map((loc: any) => ({
            id: loc.id,
            locale: loc.attributes.locale,
            name: loc.attributes.name ?? undefined,
            subtitle: loc.attributes.subtitle ?? undefined,
            privacyPolicyUrl: loc.attributes.privacyPolicyUrl ?? undefined,
            privacyChoicesUrl: loc.attributes.privacyChoicesUrl ?? undefined,
            privacyPolicyText: loc.attributes.privacyPolicyText ?? undefined,
          })),
        });
      }
      return result;
    } catch (error: any) {
      console.error('Error getting app info localizations:', error);
      throw new Error(`Failed to get app info localizations: ${error.message}`);
    }
  }

  /**
   * Update the app name, subtitle or privacy texts of one language. Only the fields given are sent.
   * Without appInfoId it edits the app info record that is not live (the one a version is being
   * prepared with): the live record can't be edited.
   */
  async updateAppInfoLocalization(params: {
    appId: string;
    locale: string;
    appInfoId?: string;
    name?: string;
    subtitle?: string;
    privacyPolicyUrl?: string;
    privacyChoicesUrl?: string;
    privacyPolicyText?: string;
  }): Promise<{ appInfoId: string; state?: string; localization: AppInfoLocalizations['localizations'][number] }> {
    try {
      const { appId, locale, appInfoId, ...fields } = params;
      const attributes = Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined)
      );
      if (Object.keys(attributes).length === 0) {
        throw new Error('Nothing to update: give at least one of name, subtitle, privacyPolicyUrl, privacyChoicesUrl, privacyPolicyText');
      }

      const infos = await this.getAppInfoLocalizations(appId);
      const liveStates = ['READY_FOR_DISTRIBUTION', 'READY_FOR_SALE', 'REPLACED_WITH_NEW_INFO'];
      let info: AppInfoLocalizations | undefined;
      if (appInfoId) {
        info = infos.find((i) => i.appInfoId === appInfoId);
        if (!info) {
          throw new Error(`App info ${appInfoId} not found for app ${appId}`);
        }
      } else {
        const editable = infos.filter((i) => !liveStates.includes(i.state || ''));
        if (editable.length !== 1) {
          throw new Error(
            editable.length === 0
              ? 'No editable app info: create a new app store version first'
              : `Several editable app infos (${editable.map((i) => i.appInfoId).join(', ')}): pass appInfoId`
          );
        }
        info = editable[0];
      }

      const existing = info.localizations.find((loc) => loc.locale === locale);
      const response = existing
        ? await this.makeRequest(`/v1/appInfoLocalizations/${existing.id}`, {
            method: 'PATCH',
            body: { data: { type: 'appInfoLocalizations', id: existing.id, attributes } },
          })
        : await this.makeRequest('/v1/appInfoLocalizations', {
            method: 'POST',
            body: {
              data: {
                type: 'appInfoLocalizations',
                attributes: { locale, ...attributes },
                relationships: { appInfo: { data: { type: 'appInfos', id: info.appInfoId } } },
              },
            },
          });

      const loc = response.data;
      return {
        appInfoId: info.appInfoId,
        state: info.state,
        localization: {
          id: loc.id,
          locale: loc.attributes.locale,
          name: loc.attributes.name ?? undefined,
          subtitle: loc.attributes.subtitle ?? undefined,
          privacyPolicyUrl: loc.attributes.privacyPolicyUrl ?? undefined,
          privacyChoicesUrl: loc.attributes.privacyChoicesUrl ?? undefined,
          privacyPolicyText: loc.attributes.privacyPolicyText ?? undefined,
        },
      };
    } catch (error: any) {
      console.error('Error updating app info localization:', error);
      throw new Error(`Failed to update app info localization: ${error.message}`);
    }
  }

  /**
   * Screenshot sets of an app store version, per language and display type, in display order
   */
  async listScreenshots(versionId: string, locale?: string): Promise<ScreenshotSet[]> {
    try {
      const locs = await this.getAppStoreVersionLocalizations(versionId);
      const result: ScreenshotSet[] = [];
      for (const loc of locs) {
        if (locale && loc.locale !== locale) continue;
        const data = await this.makeRequest(
          `/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets?include=appScreenshots&limit=50&limit[appScreenshots]=50`
        );
        const screenshots = new Map<string, any>();
        for (const item of data.included || []) {
          if (item.type === 'appScreenshots') screenshots.set(item.id, item);
        }
        for (const set of data.data || []) {
          const order: string[] = (set.relationships?.appScreenshots?.data || []).map((r: any) => r.id);
          result.push({
            locale: loc.locale,
            displayType: set.attributes?.screenshotDisplayType,
            screenshots: order.map((id) => {
              const shot = screenshots.get(id);
              const asset = shot?.attributes?.imageAsset;
              return {
                id,
                fileName: shot?.attributes?.fileName,
                width: asset?.width,
                height: asset?.height,
                state: shot?.attributes?.assetDeliveryState?.state,
                url: asset?.templateUrl
                  ? asset.templateUrl
                      .replace('{w}', String(asset.width))
                      .replace('{h}', String(asset.height))
                      .replace('{f}', 'png')
                  : undefined,
              };
            }),
          });
        }
      }
      return result;
    } catch (error: any) {
      console.error('Error listing screenshots:', error);
      throw new Error(`Failed to list screenshots: ${error.message}`);
    }
  }

  /**
   * Upload screenshots into one screenshot set (language + display type) of an app store version.
   * "replace" deletes the set's current screenshots first; "append" adds after them.
   * The new screenshots end up in the order the files are given (a folder: by file name).
   */
  async uploadScreenshots(params: {
    versionId: string;
    locale: string;
    displayType: string;
    files?: string[];
    folder?: string;
    mode?: 'replace' | 'append';
    waitSeconds?: number;
  }): Promise<UploadScreenshotsResult> {
    const mode = params.mode ?? 'replace';
    if (mode !== 'replace' && mode !== 'append') {
      throw new Error(`mode must be "replace" or "append", not "${mode}"`);
    }
    const files = await this.resolveScreenshotFiles(params.files, params.folder);

    const loc = (await this.getAppStoreVersionLocalizations(params.versionId)).find(
      (l) => l.locale === params.locale
    );
    if (!loc) {
      throw new Error(`Version ${params.versionId} has no "${params.locale}" localization`);
    }

    // Find the set for this display type, or create it
    const sets = await this.makeRequest(
      `/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets?include=appScreenshots&limit=50&limit[appScreenshots]=50`
    );
    let set = (sets.data || []).find((s: any) => s.attributes?.screenshotDisplayType === params.displayType);
    const existing: string[] = (set?.relationships?.appScreenshots?.data || []).map((r: any) => r.id);
    const kept = mode === 'append' ? existing : [];
    if (kept.length + files.length > MAX_SCREENSHOTS_PER_SET) {
      throw new Error(
        `A screenshot set holds at most ${MAX_SCREENSHOTS_PER_SET} screenshots: ` +
          `${kept.length} kept + ${files.length} new is too many`
      );
    }

    let createdSet = false;
    if (!set) {
      const created = await this.makeRequest('/v1/appScreenshotSets', {
        method: 'POST',
        body: {
          data: {
            type: 'appScreenshotSets',
            attributes: { screenshotDisplayType: params.displayType },
            relationships: {
              appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: loc.id } },
            },
          },
        },
      });
      set = created.data;
      createdSet = true;
    }

    const deleted: string[] = [];
    if (mode === 'replace') {
      for (const id of existing) {
        await this.makeRequest(`/v1/appScreenshots/${id}`, { method: 'DELETE' });
        deleted.push(id);
      }
    }

    const uploaded: UploadScreenshotsResult['uploaded'] = [];
    for (const file of files) {
      const bytes = await readFile(file);
      const fileName = basename(file);

      // 1. Reserve
      const reservation = await this.makeRequest('/v1/appScreenshots', {
        method: 'POST',
        body: {
          data: {
            type: 'appScreenshots',
            attributes: { fileName, fileSize: bytes.length },
            relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: set.id } } },
          },
        },
      });
      const id: string = reservation.data.id;

      // 2. Upload each part where Apple says (no JWT: the URLs are pre-signed)
      for (const op of reservation.data.attributes.uploadOperations || []) {
        const headers: Record<string, string> = {};
        for (const h of op.requestHeaders || []) headers[h.name] = h.value;
        const part = bytes.subarray(op.offset, op.offset + op.length);
        const res = await fetch(op.url, { method: op.method, headers, body: new Uint8Array(part) });
        if (!res.ok) {
          throw new Error(`Uploading ${fileName} failed: ${res.status} ${res.statusText} - ${await res.text()}`);
        }
      }

      // 3. Commit
      await this.makeRequest(`/v1/appScreenshots/${id}`, {
        method: 'PATCH',
        body: {
          data: {
            type: 'appScreenshots',
            id,
            attributes: { uploaded: true, sourceFileChecksum: createHash('md5').update(bytes).digest('hex') },
          },
        },
      });
      uploaded.push({ id, fileName });
    }

    // 4. Put kept + new in the intended order
    const order = [...kept, ...uploaded.map((u) => u.id)];
    if (order.length > 0) {
      await this.makeRequest(`/v1/appScreenshotSets/${set.id}/relationships/appScreenshots`, {
        method: 'PATCH',
        body: { data: order.map((id) => ({ type: 'appScreenshots', id })) },
      });
    }

    // 5. Wait for Apple to process them (COMPLETE or FAILED)
    const deadline = Date.now() + (params.waitSeconds ?? 120) * 1000;
    for (;;) {
      for (const u of uploaded) {
        if (u.state === 'COMPLETE' || u.state === 'FAILED') continue;
        const shot = await this.makeRequest(`/v1/appScreenshots/${u.id}`);
        const delivery = shot.data?.attributes?.assetDeliveryState;
        u.state = delivery?.state;
        u.errors = (delivery?.errors || []).map((e: any) => e.description || e.code);
      }
      if (uploaded.every((u) => u.state === 'COMPLETE' || u.state === 'FAILED') || Date.now() >= deadline) break;
      await new Promise((r) => setTimeout(r, 3000));
    }

    return {
      locale: params.locale,
      displayType: params.displayType,
      screenshotSetId: set.id,
      createdSet,
      deleted,
      uploaded,
      order,
    };
  }

  private async resolveScreenshotFiles(files?: string[], folder?: string): Promise<string[]> {
    if (!!files?.length === !!folder) {
      throw new Error('Give either files or folder (one of them)');
    }
    const list = folder
      ? (await readdir(folder))
          .filter((f) => SCREENSHOT_EXTENSIONS.includes(extname(f).toLowerCase()))
          .sort((a, b) => a.localeCompare(b, 'en'))
          .map((f) => join(folder, f))
      : files!;
    if (list.length === 0) throw new Error(`No .png/.jpg screenshots in ${folder}`);
    for (const f of list) {
      if (!SCREENSHOT_EXTENSIONS.includes(extname(f).toLowerCase())) throw new Error(`Not a .png/.jpg file: ${f}`);
      if (!(await stat(f)).isFile()) throw new Error(`Not a file: ${f}`);
    }
    return list;
  }

  /** GET that answers null for a 404 (a related record that was never created). */
  private async getOrNull(endpoint: string): Promise<any | null> {
    try {
      return await this.makeRequest(endpoint);
    } catch (error: any) {
      if (/App Store API error: 404/.test(error.message)) return null;
      throw error;
    }
  }

  /**
   * App Review information of an app store version: contact, sign-in (demo account), notes and attachments.
   * The demo account password is never returned, only whether one is set.
   */
  async getAppReviewDetail(versionId: string): Promise<any | null> {
    const data = await this.getOrNull(
      `/v1/appStoreVersions/${versionId}/appStoreReviewDetail?include=appStoreReviewAttachments`
    );
    if (!data?.data) return null;
    const a = data.data.attributes || {};
    return {
      id: data.data.id,
      contactFirstName: a.contactFirstName ?? undefined,
      contactLastName: a.contactLastName ?? undefined,
      contactPhone: a.contactPhone ?? undefined,
      contactEmail: a.contactEmail ?? undefined,
      demoAccountRequired: a.demoAccountRequired ?? undefined,
      demoAccountName: a.demoAccountName ?? undefined,
      demoAccountPasswordSet: !!a.demoAccountPassword,
      notes: a.notes ?? undefined,
      attachments: (data.included || [])
        .filter((i: any) => i.type === 'appStoreReviewAttachments')
        .map((i: any) => ({
          fileName: i.attributes?.fileName,
          fileSize: i.attributes?.fileSize,
          state: i.attributes?.assetDeliveryState?.state,
        })),
    };
  }

  /**
   * One build in full: processing, export compliance (encryption), TestFlight states and the
   * app store version it is attached to. Each part is read on its own, so one failing doesn't hide the rest.
   */
  async getBuildDetails(buildId: string): Promise<any> {
    const problems: string[] = [];
    const tryRequest = async (endpoint: string, what: string) => {
      try {
        return await this.getOrNull(endpoint);
      } catch (error: any) {
        problems.push(`Couldn't read ${what}: ${error.message}`);
        return null;
      }
    };

    const data = await this.makeRequest(`/v1/builds/${buildId}?include=preReleaseVersion,buildBetaDetail`);
    const a = data.data?.attributes || {};
    const included = (type: string) => (data.included || []).find((i: any) => i.type === type)?.attributes;
    const preRelease = included('preReleaseVersions');
    const beta = included('buildBetaDetails');

    const encryption = (await tryRequest(`/v1/builds/${buildId}/appEncryptionDeclaration`, 'encryption declaration'))
      ?.data?.attributes;
    const version = (await tryRequest(`/v1/builds/${buildId}/appStoreVersion`, 'app store version'))?.data;

    return {
      id: buildId,
      version: preRelease?.version,
      platform: preRelease?.platform,
      buildNumber: a.version,
      processingState: a.processingState,
      uploadedDate: a.uploadedDate,
      expirationDate: a.expirationDate,
      expired: a.expired,
      minOsVersion: a.minOsVersion ?? undefined,
      buildAudienceType: a.buildAudienceType ?? undefined,
      usesNonExemptEncryption: a.usesNonExemptEncryption ?? undefined,
      encryptionDeclaration: encryption
        ? {
            state: encryption.appEncryptionDeclarationState,
            usesEncryption: encryption.usesEncryption,
            exempt: encryption.exempt,
            containsProprietaryCryptography: encryption.containsProprietaryCryptography,
            containsThirdPartyCryptography: encryption.containsThirdPartyCryptography,
            availableOnFrenchStore: encryption.availableOnFrenchStore,
          }
        : undefined,
      testFlight: beta
        ? { internalState: beta.internalBuildState, externalState: beta.externalBuildState }
        : undefined,
      attachedToVersion: version
        ? { id: version.id, versionString: version.attributes?.versionString, state: version.attributes?.appStoreState }
        : undefined,
      problems,
    };
  }

  /** The age rating questionnaire answers of each app info record (live and editable). */
  async getAgeRatingDeclarations(appId: string): Promise<any[]> {
    const infos = await this.makeRequest(`/v1/apps/${appId}/appInfos`);
    const result: any[] = [];
    for (const info of infos.data || []) {
      const decl = await this.getOrNull(`/v1/appInfos/${info.id}/ageRatingDeclaration`);
      result.push({
        appInfoId: info.id,
        state: info.attributes?.state ?? info.attributes?.appStoreState,
        appStoreAgeRating: info.attributes?.appStoreAgeRating,
        answers: decl?.data?.attributes ?? null,
      });
    }
    return result;
  }

  /** Review submissions of an app, newest first, with what each one holds and its state. */
  async getReviewSubmissions(appId: string, limit = 10): Promise<any[]> {
    const data = await this.makeRequest(
      `/v1/reviewSubmissions?filter[app]=${encodeURIComponent(appId)}&limit=200`
    );
    const submissions = (data.data || [])
      .sort((x: any, y: any) =>
        String(y.attributes?.submittedDate ?? '9999').localeCompare(String(x.attributes?.submittedDate ?? '9999'))
      )
      .slice(0, Math.max(1, Math.floor(limit) || 10));

    const result: any[] = [];
    for (const sub of submissions) {
      let items: any[] = [];
      let problem: string | undefined;
      try {
        const itemsData = await this.makeRequest(
          `/v1/reviewSubmissions/${sub.id}/items?include=appStoreVersion,appCustomProductPageVersion,appStoreVersionExperiment,appEvent&limit=50`
        );
        const included = new Map<string, any>();
        for (const i of itemsData.included || []) included.set(`${i.type}:${i.id}`, i);
        items = (itemsData.data || []).map((item: any) => {
          const rel = Object.entries(item.relationships || {}).find(([, r]: any) => r?.data)?.[1] as any;
          const target = rel ? included.get(`${rel.data.type}:${rel.data.id}`) : undefined;
          if (!rel) {
            // In-app purchase and subscription items carry no relationship in the public API; their id
            // is base64url of "<submission id>|<item type code>|<target id>", so show the target id.
            const [, typeCode, targetId] = Buffer.from(item.id, 'base64url').toString('utf8').split('|');
            return {
              state: item.attributes?.state,
              type: `other item (type ${typeCode ?? '?'} not exposed by the API)`,
              label: targetId,
            };
          }
          return {
            state: item.attributes?.state,
            type: rel?.data?.type,
            label:
              target?.attributes?.versionString ??
              target?.attributes?.referenceName ??
              target?.attributes?.name ??
              rel?.data?.id,
          };
        });
      } catch (error: any) {
        problem = `Couldn't read items: ${error.message}`;
      }
      result.push({
        id: sub.id,
        platform: sub.attributes?.platform,
        state: sub.attributes?.state,
        submittedDate: sub.attributes?.submittedDate ?? undefined,
        items,
        problem,
      });
    }
    return result;
  }
}