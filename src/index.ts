/**
 * Express-based MCP Server using Official MCP TypeScript SDK
 * Implements Apple Store Connect API tools with proper OAuth authentication
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { HttpTransport } from './transport/HttpTransport.js';
import { AppStoreConnectClient, type AppStoreConfig } from './appstore-client.js';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// Function to get Apple Store config at runtime
function getAppStoreConfig(): AppStoreConfig {
  // Apple Store Connect configuration - handle base64 encoded private key
  let privateKey = process.env.APPLE_PRIVATE_KEY || '';
  if (!privateKey) {
    console.error('❌ APPLE_PRIVATE_KEY environment variable is not set!');
    privateKey = ''; // Prevent crash, will fail when trying to use
  } else {
    privateKey = privateKey.trim();
    console.log('🔑 Private key starts with:', privateKey.substring(0, 30));
    
    // Check if private key is base64 encoded (Vercel stores it this way)
    if (!privateKey.includes('BEGIN PRIVATE KEY')) {
      try {
        const decoded = Buffer.from(privateKey, 'base64').toString('utf-8').trim();
        console.log('📝 Decoded key starts with:', decoded.substring(0, 30));
        if (decoded.includes('BEGIN PRIVATE KEY')) {
          privateKey = decoded;
          console.log('✅ Successfully decoded base64 private key');
        }
      } catch (e) {
        console.error('❌ Failed to decode base64:', e);
        // Not base64, try replacing escaped newlines
        privateKey = privateKey.replace(/\\n/g, '\n');
      }
    } else {
      // Fix any escaped newlines
      privateKey = privateKey.replace(/\\n/g, '\n');
      console.log('✅ Using private key as-is (not base64)');
    }
  }

  const config: AppStoreConfig = {
    keyId: (process.env.APPLE_KEY_ID || '').trim(),
    issuerId: (process.env.APPLE_ISSUER_ID || '').trim(),
    privateKey: privateKey.trim(),
    bundleId: (process.env.APPLE_BUNDLE_ID || '').trim(),
    appStoreId: process.env.APPLE_APP_STORE_ID?.trim(),
  };

  console.log('📱 Apple Store Connect Config:');
  console.log('  Key ID:', config.keyId);
  console.log('  Issuer ID:', config.issuerId);
  console.log('  Bundle ID:', config.bundleId);
  console.log('  Private Key:', privateKey ? 'Loaded' : 'Missing');
  
  return config;
}

/**
 * Create and configure MCP Server with Apple Store Connect tools
 */
function createMcpServer(): Server {
  const server = new Server(
    {
      name: 'appstore-connect-server',
      version: '2.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // Initialize Apple Store Connect client
  const appStoreConfig = getAppStoreConfig();
  const appStoreClient = new AppStoreConnectClient(appStoreConfig);

  // List available tools
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: [
        {
          name: 'list_apps',
          description: 'List all apps in App Store Connect',
          inputSchema: {
            type: 'object',
            properties: {},
          },
        },
        {
          name: 'get_app_info',
          description: 'Get detailed information about a specific app',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The App Store Connect app ID',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_sales_data',
          description: 'Get sales and revenue data for a specific date',
          inputSchema: {
            type: 'object',
            properties: {
              date: {
                type: 'string',
                description: 'Date in YYYY-MM-DD format (optional, defaults to today)',
              },
            },
          },
        },
        {
          name: 'get_analytics',
          description: 'Get app analytics data including installs, sessions, and retention',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The App Store Connect app ID',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_builds',
          description: 'Get TestFlight builds for an app, newest upload first, with version, build number and expiry',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The App Store Connect app ID',
              },
              limit: {
                type: 'number',
                description: 'Maximum number of builds to return (default: 20, max: 200)',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'create_app_store_version',
          description: 'Create a new app store version for an app',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
              platform: {
                type: 'string',
                description: 'The platform (IOS, MAC_OS, TV_OS, VISION_OS)',
                enum: ['IOS', 'MAC_OS', 'TV_OS', 'VISION_OS'],
              },
              versionString: {
                type: 'string',
                description: 'Version string in format X.Y or X.Y.Z (e.g., "1.0" or "1.0.0")',
              },
              copyright: {
                type: 'string',
                description: 'Copyright text for this version (optional)',
              },
              releaseType: {
                type: 'string',
                description: 'How the app should be released (optional)',
                enum: ['MANUAL', 'AFTER_APPROVAL', 'SCHEDULED'],
              },
              earliestReleaseDate: {
                type: 'string',
                description: 'ISO 8601 date string for scheduled release (required when releaseType is SCHEDULED)',
              },
              buildId: {
                type: 'string',
                description: 'ID of the build to associate with this version (optional)',
              },
            },
            required: ['appId', 'platform', 'versionString'],
          },
        },
        {
          name: 'list_app_store_versions',
          description: 'List all app store versions for an app',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'update_app_store_version_localization',
          description: 'Update app store version localization (descriptions, keywords, what\'s new)',
          inputSchema: {
            type: 'object',
            properties: {
              versionId: {
                type: 'string',
                description: 'The ID of the app store version',
              },
              locale: {
                type: 'string',
                description: 'The locale code (e.g., "en-US", "es-ES", "fr-FR")',
              },
              description: {
                type: 'string',
                description: 'App description for this locale (4000 chars max)',
              },
              keywords: {
                type: 'string',
                description: 'Keywords for app store search (100 chars max)',
              },
              whatsNew: {
                type: 'string',
                description: 'Release notes / what\'s new text (4000 chars max)',
              },
              promotionalText: {
                type: 'string',
                description: 'Promotional text (170 chars max)',
              },
              supportUrl: {
                type: 'string',
                description: 'Support URL for this locale',
              },
              marketingUrl: {
                type: 'string',
                description: 'Marketing URL for this locale',
              },
            },
            required: ['versionId', 'locale'],
          },
        },
        {
          name: 'list_beta_groups',
          description: 'List all TestFlight beta groups for an app',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'add_tester_to_beta_group',
          description: 'Add a tester to a TestFlight beta group',
          inputSchema: {
            type: 'object',
            properties: {
              groupId: {
                type: 'string',
                description: 'The ID of the beta group',
              },
              email: {
                type: 'string',
                description: 'Email address of the tester',
              },
              firstName: {
                type: 'string',
                description: 'First name of the tester (optional)',
              },
              lastName: {
                type: 'string',
                description: 'Last name of the tester (optional)',
              },
            },
            required: ['groupId', 'email'],
          },
        },
        {
          name: 'get_customer_reviews',
          description: 'Get customer reviews for an app',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
              limit: {
                type: 'number',
                description: 'Maximum number of reviews to return (default: 50)',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_app_pricing',
          description: 'Get app pricing information',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_in_app_purchases',
          description: 'Get in-app purchases for an app',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_subscriptions',
          description: "Get an app's auto-renewable subscriptions by subscription group, with what review needs for each: state, period, localizations, review screenshot, prices per territory and availability. get_in_app_purchases doesn't list subscriptions.",
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
              territories: {
                type: 'array',
                items: { type: 'string' },
                description: 'Territory codes to list prices for (e.g. ["USA", "UKR"]); all when omitted',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_app_availability',
          description: 'Get app availability information',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_app_info_details',
          description: 'Get detailed app info including categories and age rating',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_app_store_version_localizations',
          description: 'Get the store texts of an app store version for every language: description, keywords, promotional text, what\'s new, support and marketing URLs',
          inputSchema: {
            type: 'object',
            properties: {
              versionId: {
                type: 'string',
                description: 'The ID of the app store version (from list_app_store_versions)',
              },
              locale: {
                type: 'string',
                description: 'Only this locale (e.g. "en-US"); all locales when omitted',
              },
            },
            required: ['versionId'],
          },
        },
        {
          name: 'get_app_info_localizations',
          description: 'Get the app name, subtitle and privacy policy URL/text for every language, for each app info record (live and editable)',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'update_app_info_localization',
          description: 'Update the app name, subtitle or privacy policy URL/text of one language (only the fields given change). Edits the app info record being prepared with a new version unless appInfoId names another; the live record can\'t be edited',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
              locale: {
                type: 'string',
                description: 'The locale code (e.g. "en-US", "uk")',
              },
              appInfoId: {
                type: 'string',
                description: 'The app info record to edit (from get_app_info_localizations); the editable one when omitted',
              },
              name: {
                type: 'string',
                description: 'App name (30 chars max)',
              },
              subtitle: {
                type: 'string',
                description: 'Subtitle shown under the name (30 chars max)',
              },
              privacyPolicyUrl: {
                type: 'string',
                description: 'Privacy policy URL',
              },
              privacyChoicesUrl: {
                type: 'string',
                description: 'Privacy choices URL',
              },
              privacyPolicyText: {
                type: 'string',
                description: 'Privacy policy text (tvOS only)',
              },
            },
            required: ['appId', 'locale'],
          },
        },
        {
          name: 'list_screenshots',
          description: 'List the screenshot sets of an app store version per language and display type, with each screenshot\'s file name, size, state and image URL, in display order',
          inputSchema: {
            type: 'object',
            properties: {
              versionId: {
                type: 'string',
                description: 'The ID of the app store version (from list_app_store_versions)',
              },
              locale: {
                type: 'string',
                description: 'Only this locale (e.g. "en-US"); all locales when omitted',
              },
            },
            required: ['versionId'],
          },
        },
        {
          name: 'upload_screenshots',
          description: 'Upload local .png/.jpg screenshots into one screenshot set (language + display type) of an app store version, creating the set if needed. "replace" (default) deletes the set\'s current screenshots first, "append" adds after them; the new ones go in file order (a folder: by file name). The version must still be editable. Waits for Apple to process them and reports each one\'s state',
          inputSchema: {
            type: 'object',
            properties: {
              versionId: {
                type: 'string',
                description: 'The ID of the app store version (from list_app_store_versions)',
              },
              locale: {
                type: 'string',
                description: 'The locale code (e.g. "en-US", "uk")',
              },
              displayType: {
                type: 'string',
                description: 'Screenshot display type, e.g. "APP_IPAD_PRO_3GEN_129" (13" iPad, 2064x2752), "APP_IPHONE_67" (6.9" iPhone)',
              },
              folder: {
                type: 'string',
                description: 'Absolute path of a folder whose .png/.jpg files are uploaded, sorted by file name (instead of files)',
              },
              files: {
                type: 'array',
                items: { type: 'string' },
                description: 'Absolute paths of the files to upload, in display order (instead of folder)',
              },
              mode: {
                type: 'string',
                enum: ['replace', 'append'],
                description: '"replace" (default) removes the set\'s current screenshots; "append" keeps them first',
              },
              waitSeconds: {
                type: 'number',
                description: 'How long to wait for Apple to finish processing the uploads (default 120)',
              },
            },
            required: ['versionId', 'locale', 'displayType'],
          },
        },
        {
          name: 'get_app_review_detail',
          description: 'Get the App Review information of an app store version: contact, sign-in (demo account; the password is never shown, only whether one is set), notes for the reviewer and attachments',
          inputSchema: {
            type: 'object',
            properties: {
              versionId: {
                type: 'string',
                description: 'The ID of the app store version (from list_app_store_versions)',
              },
            },
            required: ['versionId'],
          },
        },
        {
          name: 'get_build_details',
          description: 'Get one build in full: processing state, minimum OS, export compliance (usesNonExemptEncryption and the encryption declaration), TestFlight states, and the app store version it is attached to',
          inputSchema: {
            type: 'object',
            properties: {
              buildId: {
                type: 'string',
                description: 'The build ID (from get_builds or list_app_store_versions)',
              },
            },
            required: ['buildId'],
          },
        },
        {
          name: 'get_age_rating_declaration',
          description: 'Get the age rating questionnaire answers for each app info record (live and editable), with the resulting App Store age rating',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
            },
            required: ['appId'],
          },
        },
        {
          name: 'get_review_submissions',
          description: 'List an app\'s review submissions, newest first, with each one\'s state and the items it holds (app store versions, custom product pages, experiments, events) and their states',
          inputSchema: {
            type: 'object',
            properties: {
              appId: {
                type: 'string',
                description: 'The ID of the app',
              },
              limit: {
                type: 'number',
                description: 'How many submissions to show (default 10)',
              },
            },
            required: ['appId'],
          },
        },
      ],
    };
  });

  // Handle tool calls
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      switch (name) {
        case 'list_apps': {
          const apps = await appStoreClient.listApps();
          return {
            content: [
              {
                type: 'text',
                text: `Found ${apps.length} apps:\n\n${apps
                  .map(
                    (app) =>
                      `• ${app.name} (${app.bundleId})\n  App ID: ${app.id}\n  SKU: ${app.sku || 'N/A'}\n  Primary language: ${app.primaryLocale || 'N/A'}`
                  )
                  .join('\n\n')}`,
              },
            ],
          };
        }

        case 'get_app_info': {
          const { appId } = args as { appId: string };
          const appInfo = await appStoreClient.getAppInfo(appId);
          
          if (!appInfo) {
            return {
              content: [
                {
                  type: 'text',
                  text: `App not found with ID: ${appId}`,
                },
              ],
            };
          }

          return {
            content: [
              {
                type: 'text',
                text: `App Information:
• Name: ${appInfo.name}
• Bundle ID: ${appInfo.bundleId}
• App ID: ${appInfo.id}
• SKU: ${appInfo.sku || 'N/A'}
• Primary language: ${appInfo.primaryLocale || 'N/A'}
• Content rights declaration: ${appInfo.contentRightsDeclaration || 'N/A'}`,
              },
            ],
          };
        }

        case 'get_sales_data': {
          const { date } = args as { date?: string };
          const salesData = await appStoreClient.getSalesData(date);

          return {
            content: [
              {
                type: 'text',
                text: `Sales Data for ${salesData.date}:
• Revenue: ${salesData.currency} ${salesData.revenue.toFixed(2)}
• Units Sold: ${salesData.units}
• Transaction Count: ${salesData.transactionCount}
• Currency: ${salesData.currency}`,
              },
            ],
          };
        }

        case 'get_analytics': {
          const { appId } = args as { appId: string };
          const analytics = await appStoreClient.getAnalytics(appId);

          return {
            content: [
              {
                type: 'text',
                text: `Analytics for App ${appId}:
• Total Installs: ${analytics.installs?.toLocaleString() || 'N/A'}
• Total Sessions: ${analytics.sessions?.toLocaleString() || 'N/A'}
• Active Users: ${analytics.activeUsers?.toLocaleString() || 'N/A'}
• Retention Rates:
  - Day 1: ${((analytics.retention?.day1 || 0) * 100).toFixed(1)}%
  - Day 7: ${((analytics.retention?.day7 || 0) * 100).toFixed(1)}%
  - Day 30: ${((analytics.retention?.day30 || 0) * 100).toFixed(1)}%`,
              },
            ],
          };
        }

        case 'get_builds': {
          const { appId, limit } = args as { appId: string; limit?: number };
          const { builds, total } = await appStoreClient.getBuilds(appId, limit);
          const formatDate = (value?: string) => (value ? new Date(value).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : 'N/A');
          const shown = total !== undefined && total > builds.length ? `${builds.length} newest of ${total}` : `${builds.length}`;

          return {
            content: [
              {
                type: 'text',
                text: `TestFlight Builds for App ${appId} (${shown}, newest first):

${builds
  .map(
    (build, index) =>
      `${index + 1}. Version ${build.version ?? 'N/A'} (Build ${build.buildNumber})${build.platform ? ` - ${build.platform}` : ''}
   • Processing State: ${build.processingState}
   • Uploaded: ${formatDate(build.uploadedDate)}
   • TestFlight: ${build.expired ? 'expired' : `expires ${formatDate(build.expirationDate)}`}
   • Build ID: ${build.id}`
  )
  .join('\n\n')}`,
              },
            ],
          };
        }

        case 'create_app_store_version': {
          const { 
            appId, 
            platform, 
            versionString, 
            copyright, 
            releaseType, 
            earliestReleaseDate,
            buildId 
          } = args as { 
            appId: string;
            platform: string;
            versionString: string;
            copyright?: string;
            releaseType?: string;
            earliestReleaseDate?: string;
            buildId?: string;
          };

          const version = await appStoreClient.createAppStoreVersion({
            appId,
            platform,
            versionString,
            copyright,
            releaseType,
            earliestReleaseDate,
            buildId,
          });

          return {
            content: [
              {
                type: 'text',
                text: `✅ App Store Version Created Successfully:
• Version: ${version.versionString}
• Platform: ${version.platform}
• State: ${version.appStoreState}
• Version State: ${version.appVersionState ?? 'n/a'}
• Release Type: ${version.releaseType || 'MANUAL'}
• Version ID: ${version.id}
${version.earliestReleaseDate ? `• Scheduled Release: ${version.earliestReleaseDate}` : ''}
${version.copyright ? `• Copyright: ${version.copyright}` : ''}
• Created: ${new Date(version.createdDate).toLocaleString()}`,
              },
            ],
          };
        }

        case 'list_app_store_versions': {
          const { appId } = args as { appId: string };
          const versions = await appStoreClient.listAppStoreVersions(appId);

          if (versions.length === 0) {
            return {
              content: [
                {
                  type: 'text',
                  text: `No app store versions found for app ID: ${appId}`,
                },
              ],
            };
          }

          return {
            content: [
              {
                type: 'text',
                text: `📱 App Store Versions for App ${appId}:

${versions
  .map(
    (version, index) =>
      `${index + 1}. Version ${version.versionString}
   • Platform: ${version.platform}
   • State: ${version.appStoreState}
   • Version State: ${version.appVersionState ?? 'n/a'}
   • Release Type: ${version.releaseType || 'MANUAL'}
   • Version ID: ${version.id}
   • Build: ${version.build ? `${version.build.version ?? '?'} [${version.build.processingState ?? '?'}]${version.build.uploadedDate ? `, uploaded ${version.build.uploadedDate}` : ''} (ID: ${version.build.id})` : 'none selected'}
   ${version.earliestReleaseDate ? `• Scheduled: ${new Date(version.earliestReleaseDate).toLocaleDateString()}` : ''}
   ${version.copyright ? `• Copyright: ${version.copyright}` : ''}
   • Created: ${new Date(version.createdDate).toLocaleDateString()}`
  )
  .join('\n\n')}`,
              },
            ],
          };
        }

        case 'update_app_store_version_localization': {
          const {
            versionId,
            locale,
            description,
            keywords,
            whatsNew,
            promotionalText,
            supportUrl,
            marketingUrl,
          } = args as {
            versionId: string;
            locale: string;
            description?: string;
            keywords?: string;
            whatsNew?: string;
            promotionalText?: string;
            supportUrl?: string;
            marketingUrl?: string;
          };

          const localization = await appStoreClient.updateAppStoreVersionLocalization({
            versionId,
            locale,
            description,
            keywords,
            whatsNew,
            promotionalText,
            supportUrl,
            marketingUrl,
          });

          return {
            content: [
              {
                type: 'text',
                text: `✅ App Store Version Localization Updated:
• Version ID: ${versionId}
• Locale: ${locale}
• Localization ID: ${localization.id}
${description ? `• Description: ${description.substring(0, 100)}...` : ''}
${keywords ? `• Keywords: ${keywords}` : ''}
${whatsNew ? `• What's New: ${whatsNew.substring(0, 100)}...` : ''}
${promotionalText ? `• Promotional Text: ${promotionalText}` : ''}
${supportUrl ? `• Support URL: ${supportUrl}` : ''}
${marketingUrl ? `• Marketing URL: ${marketingUrl}` : ''}`,
              },
            ],
          };
        }

        case 'list_beta_groups': {
          const { appId } = args as { appId: string };
          const groups = await appStoreClient.listBetaGroups(appId);

          if (groups.length === 0) {
            return {
              content: [
                {
                  type: 'text',
                  text: `No beta groups found for app ID: ${appId}`,
                },
              ],
            };
          }

          return {
            content: [
              {
                type: 'text',
                text: `🧪 TestFlight Beta Groups for App ${appId}:

${groups
  .map(
    (group, index) =>
      `${index + 1}. ${group.name}
   • Group ID: ${group.id}
   • Type: ${group.isInternalGroup ? 'Internal' : 'External'}
   ${group.publicLinkEnabled ? `• Public Link: ${group.publicLink}` : ''}
   ${group.publicLinkLimitEnabled ? `• Limit: ${group.publicLinkLimit} testers` : ''}
   • Created: ${new Date(group.createdDate).toLocaleDateString()}`
  )
  .join('\n\n')}`,
              },
            ],
          };
        }

        case 'add_tester_to_beta_group': {
          const { groupId, email, firstName, lastName } = args as {
            groupId: string;
            email: string;
            firstName?: string;
            lastName?: string;
          };

          const result = await appStoreClient.addTesterToBetaGroup({
            groupId,
            email,
            firstName,
            lastName,
          });

          return {
            content: [
              {
                type: 'text',
                text: `✅ ${result.message}
• Email: ${result.email}
• Group ID: ${result.groupId}
• Tester ID: ${result.testerId}
${firstName || lastName ? `• Name: ${firstName || ''} ${lastName || ''}` : ''}`,
              },
            ],
          };
        }

        case 'get_customer_reviews': {
          const { appId, limit } = args as {
            appId: string;
            limit?: number;
          };

          const reviews = await appStoreClient.getCustomerReviews(appId, limit || 50);

          return {
            content: [
              {
                type: 'text',
                text: `📝 Customer Reviews for App ${appId}:

${reviews.length === 0 ? 'No reviews found.' : reviews
  .map(
    (review, index) =>
      `${index + 1}. ${review.title || 'Untitled'}
   • Rating: ${'⭐'.repeat(review.rating)}
   • Reviewer: ${review.reviewerNickname}
   • Territory: ${review.territory}
   • Date: ${new Date(review.createdDate).toLocaleDateString()}
   ${review.body ? `• Review: ${review.body.substring(0, 200)}${review.body.length > 200 ? '...' : ''}` : ''}`
  )
  .join('\n\n')}`,
              },
            ],
          };
        }

        case 'get_app_pricing': {
          const { appId } = args as {
            appId: string;
          };

          const pricing = await appStoreClient.getAppPricing(appId);

          return {
            content: [
              {
                type: 'text',
                text: pricing ? `💰 App Pricing for App ${appId}:

• Base Territory: ${pricing.baseTerritory}
• Currency: ${pricing.currency}

${pricing.prices.length === 0 ? 'No pricing data available.' : pricing.prices
  .map(
    (price: any, index: number) =>
      `${index + 1}. ${price.territory}
   • Customer Price: ${price.price}
   • Developer Proceeds: ${price.proceeds}`
  )
  .join('\n\n')}` : `No pricing information found for app ${appId}.`,
              },
            ],
          };
        }

        case 'get_in_app_purchases': {
          const { appId } = args as {
            appId: string;
          };

          const purchases = await appStoreClient.getInAppPurchases(appId);

          return {
            content: [
              {
                type: 'text',
                text: `🛒 In-App Purchases for App ${appId}:

${purchases.length === 0 ? 'No in-app purchases found.' : purchases
  .map(
    (iap, index) =>
      `${index + 1}. ${iap.name}
   • Product ID: ${iap.productId}
   • Type: ${iap.inAppPurchaseType}
   • State: ${iap.state}
   • Family Sharable: ${iap.familySharable ? 'Yes' : 'No'}
   • Available in All Territories: ${iap.availableInAllTerritories ? 'Yes' : 'No'}
   ${iap.reviewNote ? `• Review Note: ${iap.reviewNote}` : ''}`
  )
  .join('\n\n')}`,
              },
            ],
          };
        }

        case 'get_subscriptions': {
          const { appId, territories } = args as { appId: string; territories?: string[] };
          const groups = await appStoreClient.getSubscriptions(appId);
          const wanted = territories?.length ? new Set(territories.map((t) => t.toUpperCase())) : null;

          const formatSub = (sub: any) => {
            const lines = [
              `### ${sub.name} (${sub.productId})`,
              `• State: ${sub.state}`,
              `• Period: ${sub.subscriptionPeriod ?? 'not set'}, level ${sub.groupLevel ?? '?'}, family sharing ${sub.familySharable ? 'on' : 'off'}`,
              `• Review note: ${sub.reviewNote || '(none)'}`,
              `• Localizations: ${sub.localizations.length === 0 ? 'none' : ''}`,
              ...sub.localizations.map((l: any) => `   - ${l.locale} [${l.state ?? '?'}]: ${l.name ?? '(no name)'} - ${l.description ?? '(no description)'}`),
              `• Review screenshot: ${sub.reviewScreenshot === undefined ? 'unknown' : sub.reviewScreenshot === null ? 'MISSING' : `${sub.reviewScreenshot.fileName} [${sub.reviewScreenshot.state ?? '?'}]${sub.reviewScreenshot.errors?.length ? ' errors: ' + sub.reviewScreenshot.errors.join('; ') : ''}`}`,
              `• Availability: ${sub.availability === undefined ? 'unknown' : sub.availability === null ? 'NOT SET' : `${sub.availability.territoryCount} territories, new territories ${sub.availability.availableInNewTerritories ? 'on' : 'off'}`}`,
            ];
            const prices = wanted ? sub.prices.filter((p: any) => wanted.has(String(p.territory).toUpperCase())) : sub.prices;
            lines.push(`• Prices: ${sub.prices.length === 0 ? 'NONE SET' : `${sub.prices.length} price entries${wanted ? `, showing ${[...wanted].join(', ')}` : ''}`}`);
            for (const p of prices) {
              lines.push(`   - ${p.territory}: ${p.customerPrice ?? '?'} ${p.currency ?? ''} (proceeds ${p.proceeds ?? '?'})${p.startDate ? ` from ${p.startDate}` : ''}`);
            }
            for (const problem of sub.problems) lines.push(`⚠️ ${problem}`);
            return lines.join('\n');
          };

          return {
            content: [
              {
                type: 'text',
                text: groups.length === 0
                  ? `No subscription groups found for app ${appId}.`
                  : groups
                      .map(
                        (g) =>
                          `## Group: ${g.referenceName} (${g.id})\n` +
                          `Localizations: ${g.localizations.length === 0 ? 'NONE' : g.localizations.map((l) => `${l.locale} [${l.state ?? '?'}] ${l.name ?? ''}${l.customAppName ? ` / app name "${l.customAppName}"` : ''}`).join('; ')}\n\n` +
                          (g.subscriptions.length === 0 ? 'No subscriptions in this group.' : g.subscriptions.map(formatSub).join('\n\n'))
                      )
                      .join('\n\n'),
              },
            ],
          };
        }

        case 'get_app_availability': {
          const { appId } = args as {
            appId: string;
          };

          const availability = await appStoreClient.getAppAvailability(appId);

          return {
            content: [
              {
                type: 'text',
                text: availability ? `🌍 App Availability for App ${appId}:

• Available in New Territories: ${availability.availableInNewTerritories ? 'Yes' : 'No'}

Available Territories:
${availability.territories.length === 0 ? 'All territories' : availability.territories
  .map((territory: any, index: number) => `${index + 1}. ${territory}`)
  .join('\n')}` : `No availability information found for app ${appId}.`,
              },
            ],
          };
        }

        case 'get_app_info_details': {
          const { appId } = args as {
            appId: string;
          };

          const details = await appStoreClient.getAppInfoDetails(appId);

          return {
            content: [
              {
                type: 'text',
                text: details ? `ℹ️  Detailed App Info for App ${appId}:

• App Store State: ${details.appStoreState}
• Age Rating: ${details.appStoreAgeRating}
${details.brazilAgeRating ? `• Brazil Age Rating: ${details.brazilAgeRating}` : ''}
${details.kidsAgeBand ? `• Kids Age Band: ${details.kidsAgeBand}` : ''}

Categories:
• Primary Category ID: ${details.primaryCategory || 'Not set'}
${details.primarySubcategoryOne ? `• Primary Subcategory 1: ${details.primarySubcategoryOne}` : ''}
${details.primarySubcategoryTwo ? `• Primary Subcategory 2: ${details.primarySubcategoryTwo}` : ''}
${details.secondaryCategory ? `• Secondary Category: ${details.secondaryCategory}` : ''}
${details.secondarySubcategoryOne ? `• Secondary Subcategory 1: ${details.secondarySubcategoryOne}` : ''}
${details.secondarySubcategoryTwo ? `• Secondary Subcategory 2: ${details.secondarySubcategoryTwo}` : ''}` : `No detailed info found for app ${appId}.`,
              },
            ],
          };
        }

        case 'get_app_store_version_localizations': {
          const { versionId, locale } = args as { versionId: string; locale?: string };
          const locs = (await appStoreClient.getAppStoreVersionLocalizations(versionId))
            .filter((loc) => !locale || loc.locale === locale);
          const field = (label: string, value?: string) =>
            `### ${label}\n${value && value.length ? value : '(empty)'}`;

          return {
            content: [
              {
                type: 'text',
                text: locs.length === 0
                  ? `No localizations found for version ${versionId}${locale ? ` and locale ${locale}` : ''}.`
                  : locs
                      .map((loc) =>
                        [
                          `## ${loc.locale} (localization ID: ${loc.id})`,
                          field('Promotional text', loc.promotionalText),
                          field('Description', loc.description),
                          field('Keywords', loc.keywords),
                          field('What\'s new', loc.whatsNew),
                          field('Support URL', loc.supportUrl),
                          field('Marketing URL', loc.marketingUrl),
                        ].join('\n\n')
                      )
                      .join('\n\n---\n\n'),
              },
            ],
          };
        }

        case 'get_app_info_localizations': {
          const { appId } = args as { appId: string };
          const infos = await appStoreClient.getAppInfoLocalizations(appId);

          return {
            content: [
              {
                type: 'text',
                text: infos.length === 0
                  ? `No app info found for app ${appId}.`
                  : infos
                      .map((info) =>
                        `# App info ${info.appInfoId} (state: ${info.state || 'N/A'})\n\n` +
                        info.localizations
                          .map(
                            (loc) =>
                              `## ${loc.locale} (localization ID: ${loc.id})\n` +
                              `• Name: ${loc.name || '(empty)'}\n` +
                              `• Subtitle: ${loc.subtitle || '(empty)'}\n` +
                              `• Privacy policy URL: ${loc.privacyPolicyUrl || '(empty)'}\n` +
                              `• Privacy choices URL: ${loc.privacyChoicesUrl || '(empty)'}` +
                              (loc.privacyPolicyText ? `\n• Privacy policy text: ${loc.privacyPolicyText}` : '')
                          )
                          .join('\n\n')
                      )
                      .join('\n\n---\n\n'),
              },
            ],
          };
        }

        case 'update_app_info_localization': {
          const params = args as {
            appId: string;
            locale: string;
            appInfoId?: string;
            name?: string;
            subtitle?: string;
            privacyPolicyUrl?: string;
            privacyChoicesUrl?: string;
            privacyPolicyText?: string;
          };
          const { appInfoId, state, localization: loc } = await appStoreClient.updateAppInfoLocalization(params);

          return {
            content: [
              {
                type: 'text',
                text:
                  `✅ App Info Localization Updated:\n` +
                  `• App info: ${appInfoId} (state: ${state || 'N/A'})\n` +
                  `• Locale: ${loc.locale} (localization ID: ${loc.id})\n` +
                  `• Name: ${loc.name || '(empty)'}\n` +
                  `• Subtitle: ${loc.subtitle || '(empty)'}\n` +
                  `• Privacy policy URL: ${loc.privacyPolicyUrl || '(empty)'}\n` +
                  `• Privacy choices URL: ${loc.privacyChoicesUrl || '(empty)'}` +
                  (loc.privacyPolicyText ? `\n• Privacy policy text: ${loc.privacyPolicyText}` : ''),
              },
            ],
          };
        }

        case 'list_screenshots': {
          const { versionId, locale } = args as { versionId: string; locale?: string };
          const sets = await appStoreClient.listScreenshots(versionId, locale);

          return {
            content: [
              {
                type: 'text',
                text: sets.length === 0
                  ? `No screenshot sets found for version ${versionId}${locale ? ` and locale ${locale}` : ''}.`
                  : sets
                      .map(
                        (set) =>
                          `## ${set.locale} - ${set.displayType} (${set.screenshots.length} screenshots)\n` +
                          set.screenshots
                            .map(
                              (shot, i) =>
                                `${i + 1}. ${shot.fileName || shot.id} ${shot.width ?? '?'}x${shot.height ?? '?'} [${shot.state || 'N/A'}]\n   ${shot.url || '(no URL yet)'}`
                            )
                            .join('\n')
                      )
                      .join('\n\n'),
              },
            ],
          };
        }

        case 'upload_screenshots': {
          const r = await appStoreClient.uploadScreenshots(
            args as {
              versionId: string;
              locale: string;
              displayType: string;
              files?: string[];
              folder?: string;
              mode?: 'replace' | 'append';
              waitSeconds?: number;
            }
          );
          const failed = r.uploaded.filter((u) => u.state === 'FAILED');
          const pending = r.uploaded.filter((u) => u.state !== 'COMPLETE' && u.state !== 'FAILED');

          return {
            content: [
              {
                type: 'text',
                text:
                  `${failed.length ? '⚠️' : '✅'} Screenshots uploaded: ${r.locale} - ${r.displayType}\n` +
                  `• Screenshot set: ${r.screenshotSetId}${r.createdSet ? ' (created)' : ''}\n` +
                  `• Deleted: ${r.deleted.length}\n` +
                  `• Uploaded: ${r.uploaded.length}${failed.length ? `, failed: ${failed.length}` : ''}${pending.length ? `, still processing: ${pending.length}` : ''}\n` +
                  `• Screenshots in set: ${r.order.length}\n\n` +
                  r.uploaded
                    .map(
                      (u, i) =>
                        `${i + 1}. ${u.fileName} [${u.state || 'N/A'}]` +
                        (u.errors?.length ? `\n   ${u.errors.join('; ')}` : '')
                    )
                    .join('\n'),
              },
            ],
          };
        }

        case 'get_app_review_detail': {
          const { versionId } = args as { versionId: string };
          const d = await appStoreClient.getAppReviewDetail(versionId);
          const text = !d
            ? `No App Review information has been entered for version ${versionId}.`
            : `🧾 App Review information (version ${versionId}):\n` +
              `• Contact: ${[d.contactFirstName, d.contactLastName].filter(Boolean).join(' ') || '(empty)'}\n` +
              `• Phone: ${d.contactPhone || '(empty)'}\n` +
              `• Email: ${d.contactEmail || '(empty)'}\n` +
              `• Sign-in required: ${d.demoAccountRequired === undefined ? 'N/A' : d.demoAccountRequired ? 'yes' : 'no'}` +
              (d.demoAccountRequired
                ? `\n• Demo account: ${d.demoAccountName || '(empty)'} (password ${d.demoAccountPasswordSet ? 'set' : 'NOT set'})`
                : '') +
              `\n• Attachments: ${
                d.attachments.length
                  ? d.attachments.map((x: any) => `${x.fileName} [${x.state || 'N/A'}]`).join(', ')
                  : 'none'
              }\n\n### Notes\n${d.notes || '(empty)'}`;
          return { content: [{ type: 'text', text }] };
        }

        case 'get_build_details': {
          const { buildId } = args as { buildId: string };
          const b = await appStoreClient.getBuildDetails(buildId);
          const yn = (v: any) => (v === undefined || v === null ? 'N/A' : v ? 'yes' : 'no');
          const e = b.encryptionDeclaration;
          const text =
            `🔨 Build ${b.version ?? '?'} (${b.buildNumber}) - ${b.platform ?? ''}\n` +
            `• Build ID: ${b.id}\n` +
            `• Processing: ${b.processingState}${b.expired ? ' (EXPIRED)' : ''}\n` +
            `• Uploaded: ${b.uploadedDate}, TestFlight expires ${b.expirationDate}\n` +
            `• Minimum OS: ${b.minOsVersion ?? 'N/A'}\n` +
            `• Audience: ${b.buildAudienceType ?? 'N/A'}\n` +
            `• Uses non-exempt encryption: ${yn(b.usesNonExemptEncryption)}` +
            (b.usesNonExemptEncryption === undefined ? ' (export compliance not answered yet)' : '') +
            `\n• Encryption declaration: ${
              e
                ? `${e.state} (uses encryption: ${yn(e.usesEncryption)}, exempt: ${yn(e.exempt)}, proprietary: ${yn(e.containsProprietaryCryptography)}, third-party: ${yn(e.containsThirdPartyCryptography)}, French store: ${yn(e.availableOnFrenchStore)})`
                : 'none'
            }\n` +
            `• TestFlight: ${b.testFlight ? `internal ${b.testFlight.internalState}, external ${b.testFlight.externalState}` : 'N/A'}\n` +
            `• Attached to: ${
              b.attachedToVersion
                ? `version ${b.attachedToVersion.versionString} (${b.attachedToVersion.state}, ID ${b.attachedToVersion.id})`
                : 'no app store version'
            }` +
            (b.problems.length ? `\n\n⚠️ ${b.problems.join('\n⚠️ ')}` : '');
          return { content: [{ type: 'text', text }] };
        }

        case 'get_age_rating_declaration': {
          const { appId } = args as { appId: string };
          const decls = await appStoreClient.getAgeRatingDeclarations(appId);
          const text = decls
            .map(
              (d) =>
                `# App info ${d.appInfoId} (state: ${d.state || 'N/A'}, rating: ${d.appStoreAgeRating || 'N/A'})\n` +
                (d.answers
                  ? Object.entries(d.answers)
                      .filter(([, v]) => v !== null && v !== undefined)
                      .map(([k, v]) => `• ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
                      .join('\n')
                  : '(no age rating declaration)')
            )
            .join('\n\n');
          return { content: [{ type: 'text', text: text || 'No app info records found.' }] };
        }

        case 'get_review_submissions': {
          const { appId, limit } = args as { appId: string; limit?: number };
          const subs = await appStoreClient.getReviewSubmissions(appId, limit);
          const text = subs.length === 0
            ? 'No review submissions found.'
            : subs
                .map(
                  (s, i) =>
                    `${i + 1}. ${s.state} - ${s.platform ?? ''}, submitted ${s.submittedDate ?? '(not submitted)'} (ID: ${s.id})\n` +
                    (s.items.length
                      ? s.items.map((it: any) => `   - ${it.type ?? 'item'} ${it.label ?? ''} [${it.state}]`).join('\n')
                      : '   (no items)') +
                    (s.problem ? `\n   ⚠️ ${s.problem}` : '')
                )
                .join('\n\n');
          return { content: [{ type: 'text', text }] };
        }

        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    } catch (error) {
      console.error(`Error executing tool ${name}:`, error);
      return {
        content: [
          {
            type: 'text',
            text: `Error executing ${name}: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  });

  return server;
}

/**
 * Start the MCP server with dual transport support (STDIO + HTTP)
 */
async function main() {
  console.log('🚀 Starting Apple Store Connect MCP Server...');
  
  // Validate required environment variables
  const requiredEnvVars = ['APPLE_KEY_ID', 'APPLE_ISSUER_ID', 'APPLE_PRIVATE_KEY', 'APPLE_BUNDLE_ID'];
  const missing = requiredEnvVars.filter(envVar => !process.env[envVar]);
  
  if (missing.length > 0) {
    console.error('❌ Missing required environment variables:', missing);
    process.exit(1);
  }

  // Create HTTP transport with OAuth (like KMSmcp)
  console.log('🌐 Starting HTTP transport...');
  const httpTransport = new HttpTransport({
    port: parseInt(process.env.PORT || '3001', 10),
    host: process.env.HOST || '0.0.0.0',
    cors: {
      origin: process.env.CORS_ORIGIN || '*',
      credentials: true,
    },
    oauth: process.env.OAUTH_ENABLED === 'true' ? {
      enabled: true,
      issuer: process.env.STYTCH_PROJECT_DOMAIN || 'https://test.stytch.com',
      audience: process.env.STYTCH_PROJECT_ID || 'default-audience',
      jwksUri: process.env.STYTCH_JWKS_URI || `${process.env.STYTCH_PROJECT_DOMAIN || 'https://test.stytch.com'}/.well-known/jwks.json`,
    } : undefined,
  });

  // Set MCP server factory for HTTP transport
  httpTransport.setMcpServerFactory(() => createMcpServer());

  try {
    await httpTransport.start();
    console.log('✅ Apple Store Connect MCP Server is running!');
    console.log(`📱 Bundle ID: ${process.env.APPLE_BUNDLE_ID || 'Not configured'}`);
    console.log(`🔑 OAuth Authentication: ${process.env.OAUTH_ENABLED === 'true' ? 'Enabled' : 'Disabled'}`);
    if (process.env.OAUTH_ENABLED === 'true') {
      console.log(`🔐 OAuth Issuer: ${process.env.STYTCH_PROJECT_DOMAIN || 'https://test.stytch.com'}`);
      console.log(`👥 OAuth Audience: ${process.env.STYTCH_PROJECT_ID}`);
    }
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    console.log('\n🔌 Shutting down gracefully...');
    await httpTransport.stop();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    console.log('\n🔌 Shutting down gracefully...');
    await httpTransport.stop();
    process.exit(0);
  });
}

// Start the server if this file is run directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error('💥 Server crashed:', error);
    process.exit(1);
  });
}

export { createMcpServer };