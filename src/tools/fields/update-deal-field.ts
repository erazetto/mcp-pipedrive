import type { PipedriveClient } from '../../pipedrive-client.js';
import { UpdateDealFieldSchema } from '../../schemas/field.js';

export function getUpdateDealFieldTool(client: PipedriveClient) {
  return {
    'fields_update_deal_field': {
      description: `Update an existing custom field for deals.

Updates a custom field's properties including name, options, visibility, and which pipelines it appears in.

Updatable properties:
- name: Change the field name
- options: Update options for enum/set fields (replaces all options)
- add_visible_flag: Show/hide field in add deal form
- show_in_pipelines: Control which pipelines show this field

show_in_pipelines options:
- { "show_in_all": true } - Show in all pipelines (default)
- { "show_in_all": false, "pipeline_ids": [1, 2] } - Show only in specific pipelines

Common use cases:
- Rename field: { "id": 123, "name": "New Name" }
- Hide from all pipelines: { "id": 123, "show_in_pipelines": { "show_in_all": false, "pipeline_ids": [] } }
- Show only in specific pipelines: { "id": 123, "show_in_pipelines": { "show_in_all": false, "pipeline_ids": [2, 4] } }
- Show in all pipelines: { "id": 123, "show_in_pipelines": { "show_in_all": true } }
- Update dropdown options: { "id": 123, "options": [{"label": "Option A"}, {"label": "Option B"}] }`,
      inputSchema: {
        type: 'object' as const,
        properties: {
          id: {
            type: 'number',
            description: 'ID of the deal field to update (required)'
          },
          name: {
            type: 'string',
            description: 'New name for the field'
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
            description: 'New options for enum/set fields. Replaces all existing options.',
          },
          add_visible_flag: {
            type: 'boolean',
            description: 'Whether the field is visible in the add deal form',
          },
          show_in_pipelines: {
            type: 'object',
            properties: {
              show_in_all: {
                type: 'boolean',
                description: 'If true, show in all pipelines. If false, use pipeline_ids to specify which pipelines.'
              },
              pipeline_ids: {
                type: 'array',
                items: { type: 'number' },
                description: 'Array of pipeline IDs where this field should be visible (only used when show_in_all is false)'
              },
            },
            description: 'Control which pipelines display this field',
          },
        },
        required: ['id'],
      },
      handler: async (args: unknown) => {
        const validated = UpdateDealFieldSchema.parse(args);
        const { id, ...updateData } = validated;
        return client.put(`/dealFields/${id}`, updateData);
      },
    },
  };
}
