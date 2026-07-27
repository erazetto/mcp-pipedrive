import type { PipedriveClient } from '../../pipedrive-client.js';
import { CreateDealFieldSchema } from '../../schemas/field.js';

export function getCreateDealFieldTool(client: PipedriveClient) {
  return {
    'fields_create_deal_field': {
      description: `Create a new custom field for deals.

Creates a custom field that will be available on all deals in your Pipedrive account.

Field types available:
- varchar: Short text (up to 255 characters)
- text: Long text (unlimited)
- double: Numeric value (decimal)
- int: Integer number
- monetary: Money value with currency
- date: Date picker (YYYY-MM-DD)
- enum: Single-choice dropdown
- set: Multiple-choice checkboxes
- user: Pipedrive user selector
- org: Organization selector
- people: Person selector
- phone: Phone number field
- time: Time picker (HH:MM:SS)
- address: Full address with components

For enum/set fields, provide options array:
{ "name": "Status", "field_type": "enum", "options": [{"label": "Active"}, {"label": "Inactive"}] }

Common use cases:
- Text field: { "name": "Contract ID", "field_type": "varchar" }
- Number field: { "name": "Quantity", "field_type": "int" }
- Dropdown: { "name": "Priority", "field_type": "enum", "options": [{"label": "High"}, {"label": "Medium"}, {"label": "Low"}] }
- Multi-select: { "name": "Features", "field_type": "set", "options": [{"label": "Feature A"}, {"label": "Feature B"}] }
- Date field: { "name": "Contract Date", "field_type": "date" }`,
      inputSchema: {
        type: 'object' as const,
        properties: {
          name: { type: 'string', description: 'Name of the custom field (required)' },
          field_type: {
            type: 'string',
            description: 'Type of field: varchar, text, double, int, monetary, date, enum, set, user, org, people, phone, time, address',
            enum: ['varchar', 'text', 'double', 'int', 'monetary', 'date', 'enum', 'set', 'user', 'org', 'people', 'phone', 'time', 'timerange', 'daterange', 'address', 'varchar_auto'],
          },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', description: 'Display label for the option' },
              },
              required: ['label'],
            },
            description: 'Options for enum/set fields. Each option needs a label.',
          },
          add_visible_flag: {
            type: 'boolean',
            description: 'Whether the field is visible in the UI (default: true)',
            default: true,
          },
        },
        required: ['name', 'field_type'],
      },
      handler: async (args: unknown) => {
        const validated = CreateDealFieldSchema.parse(args);
        return client.post('/dealFields', validated);
      },
    },
  };
}
