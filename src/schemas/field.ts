import { z } from 'zod';

/**
 * Field types supported by Pipedrive
 */
export const FieldTypeSchema = z.enum([
  'varchar',      // Short text (up to 255 chars)
  'text',         // Long text
  'double',       // Numeric value
  'monetary',     // Money value with currency
  'date',         // Date (YYYY-MM-DD)
  'set',          // Multiple choice (checkboxes)
  'enum',         // Single choice (dropdown)
  'user',         // Pipedrive user reference
  'org',          // Organization reference
  'people',       // Person reference
  'phone',        // Phone number
  'time',         // Time (HH:MM:SS)
  'timerange',    // Time range
  'daterange',    // Date range
  'address',      // Address with components
  'varchar_auto', // Auto-complete text
  'int',          // Integer
]);

export type FieldType = z.infer<typeof FieldTypeSchema>;

/**
 * Schema for field options (used for enum and set field types)
 */
export const FieldOptionSchema = z.object({
  label: z.string().min(1, 'Option label is required').describe('Display label for the option'),
});

/**
 * Base schema for creating any custom field
 */
const BaseCreateFieldSchema = z.object({
  name: z
    .string()
    .min(1, 'Field name is required')
    .max(255, 'Field name cannot exceed 255 characters')
    .describe('Name of the custom field'),
  field_type: FieldTypeSchema.describe('Type of the field'),
  options: z
    .array(FieldOptionSchema)
    .optional()
    .describe('Options for enum/set field types. Each option needs a label.'),
  add_visible_flag: z
    .boolean()
    .optional()
    .default(true)
    .describe('Whether the field is visible in the UI (default: true)'),
});

/**
 * Schema for creating a deal custom field
 */
export const CreateDealFieldSchema = BaseCreateFieldSchema.strict();

export type CreateDealFieldInput = z.infer<typeof CreateDealFieldSchema>;

/**
 * Schema for creating a person custom field
 */
export const CreatePersonFieldSchema = BaseCreateFieldSchema.strict();

export type CreatePersonFieldInput = z.infer<typeof CreatePersonFieldSchema>;

/**
 * Schema for creating an organization custom field
 */
export const CreateOrganizationFieldSchema = BaseCreateFieldSchema.strict();

export type CreateOrganizationFieldInput = z.infer<typeof CreateOrganizationFieldSchema>;

/**
 * Schema for creating a product custom field
 */
export const CreateProductFieldSchema = BaseCreateFieldSchema.strict();

export type CreateProductFieldInput = z.infer<typeof CreateProductFieldSchema>;

/**
 * Schema for show_in_pipelines configuration
 */
export const ShowInPipelinesSchema = z.object({
  show_in_all: z
    .boolean()
    .optional()
    .describe('If true, show in all pipelines. If false, use pipeline_ids.'),
  pipeline_ids: z
    .array(z.number())
    .optional()
    .describe('Array of pipeline IDs where this field should be visible'),
});

/**
 * Schema for updating a deal custom field
 */
export const UpdateDealFieldSchema = z.object({
  id: z
    .number()
    .int()
    .positive()
    .describe('ID of the deal field to update'),
  name: z
    .string()
    .min(1)
    .max(255)
    .optional()
    .describe('New name for the field'),
  options: z
    .array(FieldOptionSchema)
    .optional()
    .describe('New options for enum/set fields. Replaces all existing options.'),
  add_visible_flag: z
    .boolean()
    .optional()
    .describe('Whether the field is visible in the add deal form'),
  show_in_pipelines: ShowInPipelinesSchema
    .optional()
    .describe('Control which pipelines display this field'),
}).strict();

export type UpdateDealFieldInput = z.infer<typeof UpdateDealFieldSchema>;
