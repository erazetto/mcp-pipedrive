import type { PipedriveClient } from '../../pipedrive-client.js';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { logger } from '../../utils/logger.js';

// Account configuration interface
export interface Account {
  name: string;
  token: string;
  description?: string;
}

export interface AccountsConfig {
  accounts: Record<string, Account>;
  default: string;
}

// Account manager state
export interface AccountManagerState {
  config: AccountsConfig;
  activeAccountId: string;
  configPath: string;
}

// Get the accounts config file path
export function getAccountsConfigPath(): string {
  return path.join(os.homedir(), '.pipedrive-accounts.json');
}

// Load accounts from file
export function loadAccountsConfig(): AccountsConfig | null {
  const configPath = getAccountsConfigPath();

  if (!fs.existsSync(configPath)) {
    logger.debug('No accounts config file found', { path: configPath });
    return null;
  }

  try {
    const content = fs.readFileSync(configPath, 'utf-8');
    const config = JSON.parse(content) as AccountsConfig;
    logger.info('Loaded accounts config', {
      accountCount: Object.keys(config.accounts).length,
      defaultAccount: config.default
    });
    return config;
  } catch (error) {
    logger.error('Failed to load accounts config', error as Error);
    return null;
  }
}

// Save accounts config to file
export function saveAccountsConfig(config: AccountsConfig): boolean {
  const configPath = getAccountsConfigPath();

  try {
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
    logger.info('Saved accounts config', { path: configPath });
    return true;
  } catch (error) {
    logger.error('Failed to save accounts config', error as Error);
    return false;
  }
}

/**
 * Get all account management tools for the MCP server
 *
 * These tools allow managing multiple Pipedrive accounts:
 * - accounts_list: List all configured accounts
 * - accounts_current: Show currently active account
 * - accounts_switch: Switch to a different account
 * - accounts_add: Add a new account
 * - accounts_remove: Remove an account
 */
export function getAccountTools(client: PipedriveClient, state: AccountManagerState) {
  return {
    'accounts_list': {
      description: `List all configured Pipedrive accounts.

Returns a list of all accounts in ~/.pipedrive-accounts.json without exposing tokens.

Each account includes:
- id: Account identifier (used for switching)
- name: Display name
- description: Optional description
- isActive: Whether this is the currently active account
- isDefault: Whether this is the default account

Use this to see available accounts before switching.`,
      inputSchema: {
        type: 'object' as const,
        properties: {},
        required: [],
      },
      handler: async () => {
        if (!state.config) {
          return {
            success: false,
            error: 'No accounts configured. Create ~/.pipedrive-accounts.json first.',
          };
        }

        const accounts = Object.entries(state.config.accounts).map(([id, account]) => ({
          id,
          name: account.name,
          description: account.description || '',
          isActive: id === state.activeAccountId,
          isDefault: id === state.config.default,
        }));

        return {
          success: true,
          activeAccount: state.activeAccountId,
          accounts,
        };
      },
    },

    'accounts_current': {
      description: `Get information about the currently active Pipedrive account.

Returns:
- id: Account identifier
- name: Display name
- description: Optional description
- tokenMasked: Masked API token (first 4 + last 4 chars)

Use this to verify which account is currently active before performing operations.`,
      inputSchema: {
        type: 'object' as const,
        properties: {},
        required: [],
      },
      handler: async () => {
        if (!state.config) {
          return {
            success: false,
            error: 'No accounts configured',
            usingEnvToken: true,
          };
        }

        const account = state.config.accounts[state.activeAccountId];
        if (!account) {
          return {
            success: false,
            error: `Active account '${state.activeAccountId}' not found in config`,
          };
        }

        return {
          success: true,
          account: {
            id: state.activeAccountId,
            name: account.name,
            description: account.description || '',
            tokenMasked: client.getApiTokenMasked(),
          },
        };
      },
    },

    'accounts_switch': {
      description: `Switch to a different Pipedrive account.

Switches the active API token to the specified account. The cache is automatically
cleared to prevent data leakage between accounts.

Parameters:
- account_id: The ID of the account to switch to (from accounts_list)

After switching:
- All subsequent API calls will use the new account's token
- Cache is cleared to avoid mixing data from different accounts
- Use system_get_current_user to verify the switch was successful

Common use cases:
- Switch between your own account and client accounts
- Work on multiple Pipedrive instances in one session`,
      inputSchema: {
        type: 'object' as const,
        properties: {
          account_id: {
            type: 'string',
            description: 'The ID of the account to switch to',
          },
        },
        required: ['account_id'],
      },
      handler: async (args: unknown) => {
        if (!state.config) {
          return {
            success: false,
            error: 'No accounts configured',
          };
        }

        const { account_id } = args as { account_id: string };
        const account = state.config.accounts[account_id];

        if (!account) {
          return {
            success: false,
            error: `Account '${account_id}' not found`,
            availableAccounts: Object.keys(state.config.accounts),
          };
        }

        const previousAccount = state.activeAccountId;

        // Update state and client
        state.activeAccountId = account_id;
        client.setApiToken(account.token);

        logger.info('Switched Pipedrive account', {
          from: previousAccount,
          to: account_id,
        });

        return {
          success: true,
          previousAccount,
          currentAccount: {
            id: account_id,
            name: account.name,
            description: account.description || '',
          },
          message: `Switched from '${previousAccount}' to '${account_id}'. Cache cleared.`,
        };
      },
    },

    'accounts_add': {
      description: `Add a new Pipedrive account to the configuration.

Adds a new account to ~/.pipedrive-accounts.json for future use.

Parameters:
- account_id: Unique identifier for this account (e.g., "cliente-abc")
- name: Display name (e.g., "Cliente ABC Corp")
- token: Pipedrive API token
- description: Optional description

Security:
- The config file is saved with permissions 600 (owner read/write only)
- Tokens are never displayed in tool outputs

After adding:
- Use accounts_switch to switch to the new account
- Use accounts_list to verify it was added`,
      inputSchema: {
        type: 'object' as const,
        properties: {
          account_id: {
            type: 'string',
            description: 'Unique identifier for this account (lowercase, no spaces)',
          },
          name: {
            type: 'string',
            description: 'Display name for this account',
          },
          token: {
            type: 'string',
            description: 'Pipedrive API token',
          },
          description: {
            type: 'string',
            description: 'Optional description',
          },
        },
        required: ['account_id', 'name', 'token'],
      },
      handler: async (args: unknown) => {
        const { account_id, name, token, description } = args as { account_id: string; name: string; token: string; description?: string };

        // Validate account_id format
        if (!/^[a-z0-9-_]+$/.test(account_id)) {
          return {
            success: false,
            error: 'account_id must be lowercase alphanumeric with dashes or underscores only',
          };
        }

        // Initialize config if needed
        if (!state.config) {
          state.config = {
            accounts: {},
            default: account_id,
          };
        }

        // Check if account already exists
        if (state.config.accounts[account_id]) {
          return {
            success: false,
            error: `Account '${account_id}' already exists. Use a different ID or remove it first.`,
          };
        }

        // Add the account
        state.config.accounts[account_id] = {
          name,
          token,
          description: description || '',
        };

        // Save to file
        if (!saveAccountsConfig(state.config)) {
          return {
            success: false,
            error: 'Failed to save config file',
          };
        }

        logger.info('Added new Pipedrive account', { accountId: account_id, name });

        return {
          success: true,
          message: `Account '${account_id}' added successfully`,
          account: {
            id: account_id,
            name,
            description: description || '',
          },
          hint: `Use accounts_switch with account_id='${account_id}' to switch to this account`,
        };
      },
    },

    'accounts_remove': {
      description: `Remove a Pipedrive account from the configuration.

Removes an account from ~/.pipedrive-accounts.json.

Parameters:
- account_id: The ID of the account to remove

Restrictions:
- Cannot remove the currently active account (switch first)
- Cannot remove the last account in the config

After removing:
- The account will no longer appear in accounts_list
- The token is removed from the config file`,
      inputSchema: {
        type: 'object' as const,
        properties: {
          account_id: {
            type: 'string',
            description: 'The ID of the account to remove',
          },
        },
        required: ['account_id'],
      },
      handler: async (args: unknown) => {
        if (!state.config) {
          return {
            success: false,
            error: 'No accounts configured',
          };
        }

        const { account_id } = args as { account_id: string };

        // Check if account exists
        if (!state.config.accounts[account_id]) {
          return {
            success: false,
            error: `Account '${account_id}' not found`,
            availableAccounts: Object.keys(state.config.accounts),
          };
        }

        // Cannot remove active account
        if (account_id === state.activeAccountId) {
          return {
            success: false,
            error: `Cannot remove the currently active account. Switch to another account first.`,
          };
        }

        // Cannot remove last account
        if (Object.keys(state.config.accounts).length === 1) {
          return {
            success: false,
            error: 'Cannot remove the last account. Add another account first.',
          };
        }

        // Remove the account
        const removedAccount = state.config.accounts[account_id];
        delete state.config.accounts[account_id];

        // Update default if needed
        if (state.config.default === account_id) {
          state.config.default = Object.keys(state.config.accounts)[0];
          logger.info('Updated default account', { newDefault: state.config.default });
        }

        // Save to file
        if (!saveAccountsConfig(state.config)) {
          // Restore on failure
          state.config.accounts[account_id] = removedAccount;
          return {
            success: false,
            error: 'Failed to save config file',
          };
        }

        logger.info('Removed Pipedrive account', { accountId: account_id });

        return {
          success: true,
          message: `Account '${account_id}' removed successfully`,
          remainingAccounts: Object.keys(state.config.accounts),
        };
      },
    },
  };
}
