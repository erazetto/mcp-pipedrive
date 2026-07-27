import type { PipedriveClient } from '../../pipedrive-client.js';
import { CreateOrganizationFieldSchema } from '../../schemas/field.js';

export function getCreateOrganizationFieldTool(client: PipedriveClient) {
  return {
    'fields_create_organization_field': {
      description: `Create a new custom field for organizations.

Creates a custom field that will be available on all organizations in your Pipedrive account.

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
{ "name": "Industry", "field_type": "enum", "options": [{"label": "Technology"}, {"label": "Finance"}, {"label": "Healthcare"}] }

Common use cases:
- Text field: { "name": "Website", "field_type": "varchar" }
- Dropdown: { "name": "Company Size", "field_type": "enum", "options": [{"label": "1-10"}, {"label": "11-50"}, {"label": "51-200"}, {"label": "200+"}] }
- Number field: { "name": "Employee Count", "field_type": "int" }`,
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
        const validated = CreateOrganizationFieldSchema.parse(args);
        return client.post('/organizationFields', validated);
      },
    },
  };
}
