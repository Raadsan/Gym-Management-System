export type FieldType = "text" | "number" | "textarea" | "select" | "date" | "email";

export type FieldOption = { label: string; value: string };

export type FieldConfig = {
  key: string;
  label: string;
  type?: FieldType;
  options?: FieldOption[];
  /** Loaded when the form opens (e.g. plans, training types). */
  loadOptions?: () => Promise<FieldOption[]>;
  required?: boolean;
  showInTable?: boolean;
  hideOnCreate?: boolean;
  hideOnEdit?: boolean;
  /** Shown in the form but never submitted (e.g. plan name on edit). */
  readOnly?: boolean;
  /** e.g. "$" for currency fields */
  inputPrefix?: string;
  /** Group label above a block of fields */
  section?: string;
  placeholder?: string;
  hint?: string;
};

export type ResourceConfig = {
  id: string;
  title: string;
  description?: string;
  fields: FieldConfig[];
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  list: () => Promise<Record<string, unknown>[]>;
  create?: (body: Record<string, unknown>) => Promise<unknown>;
  update?: (id: string, body: Record<string, unknown>) => Promise<unknown>;
  remove?: (id: string) => Promise<unknown>;
};