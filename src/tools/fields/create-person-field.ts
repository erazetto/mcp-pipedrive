import type { PipedriveClient } from '../../pipedrive-client.js';
import { CreatePersonFieldSchema } from '../../schemas/field.js';

export function getCreatePersonFieldTool(client: PipedriveClient) {
  return {
    'fields_create_person_field': {
      description: `Create a new custom field for persons (contacts).

Creates a custom field that will be available on all persons in your Pipedrive account.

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
{ "name": "Contact Type", "field_type": "enum", "options": [{"label": "Decision Maker"}, {"label": "Influencer"}] }

Common use cases:
- Text field: { "name": "LinkedIn URL", "field_type": "varchar" }
- Dropdown: { "name": "Role", "field_type": "enum", "options": [{"label": "CEO"}, {"label": "CTO"}, {"label": "Manager"}] }
- Date field: { "name": "Birthday", "field_type": "date" }`,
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
        const validated = CreatePersonFieldSchema.parse(args);
        return client.post('/personFields', validated);
      },
    },
  };
}
