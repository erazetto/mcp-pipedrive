#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

import { PipedriveClient } from './pipedrive-client.js';
import { logger } from './utils/logger.js';
import { handleToolError } from './utils/error-handler.js';
import { metricsCollector } from './utils/metrics.js';
import {
  PROJECTION_ARG_NAMES,
  PROJECTION_SCHEMA_PROPERTIES,
  hasProjection,
  projectResult,
} from './utils/projection.js';

// Import account management
import {
  getAccountTools,
  loadAccountsConfig,
  type AccountManagerState,
  type AccountsConfig,
} from './tools/accounts/index.js';

// Import all tool functions
import { getDealTools } from './tools/deals/index.js';
import { getPersonTools } from './tools/persons/index.js';
import { getOrganizationTools } from './tools/organizations/index.js';
import { getActivityTools } from './tools/activities/index.js';
import { getFileTools } from './tools/files/index.js';
import { getSearchTools } from './tools/search/index.js';
import { getPipelineTools } from './tools/pipelines/index.js';
import { getNoteTools } from './tools/notes/index.js';
import { getFieldTools } from './tools/fields/index.js';
import { getSystemTools } from './tools/system/index.js';
import { getProductTools } from './tools/products/index.js';
import { getLeadTools } from './tools/leads/index.js';
import { getUserTools } from './tools/users/index.js';
import { getRoleTools } from './tools/roles/index.js';
import { getWebhookTools } from './tools/webhooks/index.js';
import { getFilterTools } from './tools/filters/index.js';
import { getProjectTools } from './tools/projects/index.js';
import { getProjectTemplateTools } from './tools/project-templates/index.js';
import { getGoalTools } from './tools/goals/index.js';
import { getTaskTools } from './tools/tasks/index.js';
import { getActivityTypeTools } from './tools/activity-types/index.js';
import { getCallLogTools } from './tools/call-logs/index.js';
import { getMailboxTools } from './tools/mailbox/index.js';
import { getTeamsTools } from './tools/teams/index.js';
import { getOrganizationRelationshipsTools } from './tools/org-relationships/index.js';
import { getPermissionSetTools } from './tools/permission-sets/index.js';
import { getChannelTools } from './tools/channels/index.js';
import { getMeetingTools } from './tools/meetings/index.js';

// Import resources and prompts
import { setupResources } from './resources/index.js';
import { setupPrompts } from './prompts/index.js';

// Tool type definition
interface Tool {
  name?: string; // Optional since deals tools don't include name in the object
  description: string;
  inputSchema: {
    type: string;
    properties: Record<string, unknown>;
    required?: readonly string[] | string[];
  };
  handler: (args: unknown) => Promise<unknown>;
}

// Load accounts configuration (multi-account support)
const accountsConfig: AccountsConfig | null = loadAccountsConfig();

// Initialize account manager state
const accountManagerState: AccountManagerState = {
  config: accountsConfig!,
  activeAccountId: accountsConfig?.default || '',
  configPath: '',
};

// Determine API token: prefer accounts file, fallback to env var
let API_TOKEN: string;

if (accountsConfig && accountsConfig.default && accountsConfig.accounts[accountsConfig.default]) {
  // Use token from accounts file
  API_TOKEN = accountsConfig.accounts[accountsConfig.default].token;
  logger.info('Using API token from accounts config', {
    activeAccount: accountsConfig.default,
    accountName: accountsConfig.accounts[accountsConfig.default].name,
  });
} else if (process.env.PIPEDRIVE_API_TOKEN) {
  // Fallback to environment variable
  API_TOKEN = process.env.PIPEDRIVE_API_TOKEN;
  logger.info('Using API token from environment variable');
} else {
  console.error('Error: No Pipedrive API token found');
  console.error('');
  console.error('Option 1: Create ~/.pipedrive-accounts.json with your accounts');
  console.error('Option 2: Set PIPEDRIVE_API_TOKEN environment variable');
  console.error('');
  console.error('Get your API token from: https://app.pipedrive.com/settings/api');
  process.exit(1);
}

// Initialize client
const client = new PipedriveClient(API_TOKEN);

// Read-only mode
const READ_ONLY = process.env.PIPEDRIVE_READ_ONLY === 'true';

// Toolset filtering
const enabledToolsets = process.env.PIPEDRIVE_TOOLSETS
  ? process.env.PIPEDRIVE_TOOLSETS.split(',').map((t) => t.trim())
  : [
      'accounts',  // Multi-account management (always first for visibility)
      'deals',
      'persons',
      'organizations',
      'activities',
      'files',
      'search',
      'pipelines',
      'notes',
      'fields',
      'system',
      'products',
      'leads',
      'users',
      'roles',
      'webhooks',
      'filters',
      'projects',
      'project_templates',
      'goals',
      'tasks',
      'activity_types',
      'call_logs',
      'mailbox',
      'teams',
      'org_relationships',
      'permission_sets',
      'channels',
      'meetings',
    ];

// Helper function to convert array of tools to object
function arrayToToolsObject(tools: Tool[]): Record<string, Tool> {
  return tools.reduce(
    (acc, tool) => {
      if (tool.name) {
        acc[tool.name] = tool;
      }
      return acc;
    },
    {} as Record<string, Tool>
  );
}

// Aggregate all tools
const allTools: Record<string, Tool> = {
  ...getAccountTools(client, accountManagerState),  // Multi-account management
  ...getDealTools(client),
  ...arrayToToolsObject(getPersonTools(client)),
  ...arrayToToolsObject(getOrganizationTools(client)),
  ...arrayToToolsObject(getActivityTools(client)),
  ...getFileTools(client),
  ...getSearchTools(client),
  ...getPipelineTools(client),
  ...getNoteTools(client),
  ...getFieldTools(client),
  ...getSystemTools(client),
  ...arrayToToolsObject(getProductTools(client)),
  ...getLeadTools(client),
  ...getUserTools(client),
  ...getRoleTools(client),
  ...getWebhookTools(client),
  ...getFilterTools(client),
  ...arrayToToolsObject(getProjectTools(client)),
  ...arrayToToolsObject(getProjectTemplateTools(client)),
  ...getGoalTools(client),
  ...getTaskTools(client),
  ...getActivityTypeTools(client),
  ...getCallLogTools(client),
  ...arrayToToolsObject(getMailboxTools(client)),
  ...arrayToToolsObject(getTeamsTools(client)),
  ...arrayToToolsObject(getOrganizationRelationshipsTools(client)),
  ...getPermissionSetTools(client),
  ...getChannelTools(client),
  ...getMeetingTools(client),
};

// Helper function to check if a tool name represents a write operation
function isWriteOperation(toolName: string): boolean {
  return (
    toolName.includes('/create') ||
    toolName.includes('_create') ||
    toolName.includes('/update') ||
    toolName.includes('_update') ||
    toolName.includes('/delete') ||
    toolName.includes('_delete') ||
    toolName.includes('/add_') ||
    toolName.includes('_add_') ||
    toolName.includes('/remove_') ||
    toolName.includes('_remove_') ||
    toolName.includes('/upload') ||
    toolName.includes('_upload') ||
    toolName.includes('/duplicate') ||
    toolName.includes('_duplicate') ||
    toolName.includes('/mark_') ||
    toolName.includes('_mark_') ||
    toolName.includes('/attach_') ||
    toolName.includes('_attach_') ||
    toolName.includes('/move_') ||
    toolName.includes('_move_')
  );
}

// Filter by toolset and read-only mode
const tools = Object.fromEntries(
  Object.entries(allTools).filter(([name, _tool]) => {
    const toolset = name.split(/[/_]/)[0];
    if (!enabledToolsets.includes(toolset)) {
      logger.debug('Toolset disabled, skipping tool', { tool: name, toolset });
      return false;
    }

    if (READ_ONLY && isWriteOperation(name)) {
      logger.warn('Skipping write operation in read-only mode', { tool: name });
      return false;
    }

    return true;
  })
);

// Create MCP server
const server = new Server(
  {
    name: 'pipedrive-mcp',
    version: '0.0.0-development',
  },
  {
    capabilities: {
      tools: {},
      resources: {},
      prompts: {},
    },
  }
);

/**
 * Advertise `select` / `compact` on read tools.
 *
 * Injected here rather than in each tool definition so all read tools gain the
 * parameters from one place. Write tools are left alone: projecting the result
 * of a create or update would hide the record the caller just wrote.
 *
 * A tool that already declares a property of the same name keeps its own, so a
 * future upstream parameter cannot be silently shadowed.
 */
function inputSchemaWithProjection(name: string, tool: Tool): Tool['inputSchema'] {
  if (isWriteOperation(name)) return tool.inputSchema;

  const existing = tool.inputSchema.properties || {};
  const additions: Record<string, unknown> = {};
  for (const [prop, schema] of Object.entries(PROJECTION_SCHEMA_PROPERTIES)) {
    if (prop in existing) {
      logger.debug('Tool already declares projection property, leaving it untouched', {
        tool: name,
        property: prop,
      });
      continue;
    }
    additions[prop] = schema;
  }
  if (Object.keys(additions).length === 0) return tool.inputSchema;

  return {
    ...tool.inputSchema,
    properties: { ...existing, ...additions },
  };
}

// Register tool handlers
server.setRequestHandler(ListToolsRequestSchema, async () => {
  logger.debug('Listing available tools', { count: Object.keys(tools).length });

  return {
    tools: Object.entries(tools).map(([name, tool]) => ({
      name,
      description: tool.description,
      inputSchema: inputSchemaWithProjection(name, tool),
    })),
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  logger.info('Tool called', { tool: name, hasArgs: !!args });

  const startTime = Date.now();
  let success = true;

  try {
    const tool = tools[name];
    if (!tool) {
      throw new Error(`Unknown tool: ${name}`);
    }

    // Split projection arguments off before the handler sees them. They are
    // server-side response shaping, not Pipedrive query parameters, and passing
    // them through would put unknown keys on the upstream request. Only strip
    // what this server injected: a tool declaring its own `select`/`compact`
    // (see inputSchemaWithProjection) must receive it untouched.
    const rawArgs = (args || {}) as Record<string, unknown>;
    const ownsProperty = (prop: string): boolean =>
      isWriteOperation(name) || prop in (tool.inputSchema.properties || {});

    const handlerArgs: Record<string, unknown> = {};
    const projectionArgs: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rawArgs)) {
      if (PROJECTION_ARG_NAMES.includes(key) && !ownsProperty(key)) {
        projectionArgs[key] = value;
      } else {
        handlerArgs[key] = value;
      }
    }

    const result = await tool.handler(handlerArgs);
    const projected = projectResult(result, projectionArgs);

    // `compact` means compact: pretty-printing re-inflates a payload the caller
    // explicitly asked to shrink.
    const indent = projectionArgs.compact === true ? undefined : 2;
    const text = JSON.stringify(projected, null, indent);

    const duration = Date.now() - startTime;
    logger.info('Tool executed successfully', {
      tool: name,
      duration,
      projected: hasProjection(projectionArgs),
      bytes: text.length,
    });

    return {
      content: [
        {
          type: 'text',
          text,
        },
      ],
    };
  } catch (error) {
    success = false;
    const duration = Date.now() - startTime;
    logger.error('Tool execution failed', error as Error, { tool: name, duration });

    // Record metrics for the tool call
    metricsCollector.recordRequest(name, duration, true);

    return handleToolError(error);
  } finally {
    if (success) {
      const duration = Date.now() - startTime;
      metricsCollector.recordRequest(name, duration, false);
    }
  }
});

// Setup MCP Resources and Prompts
setupResources(server, client);
setupPrompts(server);

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  logger.info('Pipedrive MCP server started', {
    toolCount: Object.keys(tools).length,
    enabledToolsets,
    readOnly: READ_ONLY,
  });

  // Log available tools by category
  const toolsByCategory: Record<string, number> = {};
  Object.keys(tools).forEach((name) => {
    const category = name.split(/[/_]/)[0];
    toolsByCategory[category] = (toolsByCategory[category] || 0) + 1;
  });

  logger.debug('Tools by category', toolsByCategory);
}

// Graceful shutdown
process.on('SIGINT', async () => {
  logger.info('Shutting down gracefully (SIGINT)...');

  // Log final metrics
  const metrics = metricsCollector.getMetrics();
  logger.info('Final metrics', metrics as unknown as Record<string, unknown>);

  process.exit(0);
});

process.on('SIGTERM', async () => {
  logger.info('Shutting down gracefully (SIGTERM)...');

  // Log final metrics
  const metrics = metricsCollector.getMetrics();
  logger.info('Final metrics', metrics as unknown as Record<string, unknown>);

  process.exit(0);
});

// Handle uncaught errors
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled rejection', new Error(String(reason)), {
    promise: String(promise),
  });
  process.exit(1);
});

main().catch((error) => {
  logger.error('Fatal error during startup', error);
  process.exit(1);
});
