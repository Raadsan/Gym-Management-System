"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FieldConfig } from "@/lib/resources/types";
import { cn } from "@/lib/utils";

export function ResourceFormFields({
  fields,
  values,
  dynamicOptions,
  onChange,
}: {
  fields: FieldConfig[];
  values: Record<string, string>;
  dynamicOptions: Record<string, FieldConfig["options"]>;
  onChange: (key: string, value: string) => void;
}) {
  const displayFields = fields.filter((f) => f.readOnly);
  const inputFields = fields.filter((f) => !f.readOnly);

  const sections: { title?: string; items: FieldConfig[] }[] = [];
  for (const field of inputFields) {
    const title = field.section;
    const last = sections[sections.length - 1];
    if (last && last.title === title) {
      last.items.push(field);
    } else {
      sections.push({ title, items: [field] });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {displayFields.length > 0 ? (
        <div className="grid gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:grid-cols-2">
          {displayFields.map((field) => (
            <ReadOnlyField
              key={field.key}
              label={field.label}
              value={values[field.key]}
            />
          ))}
        </div>
      ) : null}

      {sections.map((section, si) => (
        <div key={section.title ?? `section-${si}`} className="flex flex-col gap-4">
          {section.title ? (
            <p className="border-b border-border pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {section.title}
            </p>
          ) : null}
          {section.items.map((field) => (
            <ResourceFormField
              key={field.key}
              field={field}
              options={dynamicOptions[field.key] ?? field.options}
              value={values[field.key] ?? ""}
              onChange={(v) => onChange(field.key, v)}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function ReadOnlyField({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-foreground">
        {value?.trim() ? value : "—"}
      </p>
    </div>
  );
}

export function ResourceFormField({
  field,
  options,
  value,
  onChange,
}: {
  field: FieldConfig;
  options?: FieldConfig["options"];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `field-${field.key}`;
  const selectOptions = options ?? field.options;

  if (field.readOnly) {
    return <ReadOnlyField label={field.label} value={value} />;
  }

  const label = (
    <Label htmlFor={id} className="text-sm font-medium">
      {field.label}
      {field.required ? (
        <span className="ml-0.5 text-destructive" aria-hidden>
          *
        </span>
      ) : null}
    </Label>
  );

  if (field.type === "select" && selectOptions) {
    return (
      <div className="grid gap-2">
        {label}
        <Select
          value={value}
          onValueChange={onChange}
        >
          <SelectTrigger id={id} className="h-10 w-full rounded-lg bg-background">
            <SelectValue placeholder={field.placeholder ?? "Select…"}>
              {(selected) => {
                if (!selected) return null;
                return (
                  selectOptions.find((o) => o.value === selected)?.label ?? null
                );
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {selectOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value} label={opt.label}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {field.hint ? (
          <p className="text-xs text-muted-foreground">{field.hint}</p>
        ) : null}
      </div>
    );
  }

  if (field.type === "textarea") {
    return (
      <div className="grid gap-2">
        {label}
        <textarea
          id={id}
          className="min-h-24 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          value={value}
          required={field.required}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        {field.hint ? (
          <p className="text-xs text-muted-foreground">{field.hint}</p>
        ) : null}
      </div>
    );
  }

  if (field.inputPrefix) {
    return (
      <div className="grid gap-2">
        {label}
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
            {field.inputPrefix}
          </span>
          <Input
            id={id}
            type={field.type === "number" ? "number" : "text"}
            min={field.type === "number" ? 0 : undefined}
            step={field.type === "number" ? "0.01" : undefined}
            className="h-10 pl-8"
            value={value}
            required={field.required}
            placeholder={field.placeholder}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
        {field.hint ? (
          <p className="text-xs text-muted-foreground">{field.hint}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      {label}
      <Input
        id={id}
        className="h-10"
        type={
          field.type === "number"
            ? "number"
            : field.type === "email"
              ? "email"
              : field.type === "date"
                ? "date"
                : "text"
        }
        value={value}
        required={field.required}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      {field.hint ? (
        <p className="text-xs text-muted-foreground">{field.hint}</p>
      ) : null}
    </div>
  );
}

export function ResourceViewFields({
  fields,
  values,
}: {
  fields: FieldConfig[];
  values: Record<string, string>;
}) {
  return (
    <dl className="flex flex-col gap-4">
      {fields.map((field) => (
        <div
          key={field.key}
          className={cn(
            "rounded-lg border border-border/80 bg-muted/30 px-3 py-2.5",
            field.readOnly && "bg-transparent"
          )}
        >
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {field.label}
          </dt>
          <dd className="mt-1 text-sm font-medium text-foreground">
            {values[field.key]?.trim() ? values[field.key] : "—"}
          </dd>
        </div>
      ))}
    </dl>
  );
}