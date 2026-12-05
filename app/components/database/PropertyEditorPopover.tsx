"use client";

import { useState } from "react";
import { Icon } from "../../assets/icons";
import {
  type DatabasePropertySchema,
  type DatabasePropertyType,
  EDITABLE_PROPERTY_TYPES,
  NOTION_COLOR_PILL_CLASS,
  OPTION_COLOR_PALETTE,
  PROPERTY_TYPE_LABELS,
  type SelectOption,
} from "../../lib/database-types";
import { createId } from "../../lib/docs-utils";

interface PropertyEditorFormProps {
  prop: DatabasePropertySchema;
  isTitleProp: boolean;
  onUpdate: (
    patch: Partial<
      Pick<DatabasePropertySchema, "name" | "type" | "options" | "numberFormat">
    >
  ) => void;
  onToggleSort?: () => void;
  onHideInView?: () => void;
  onDelete?: () => void;
  onClose?: () => void;
}

/** Inline form for editing a database field's name, type, options, number format, and actions. */
export function PropertyEditorForm({
  prop,
  isTitleProp,
  onUpdate,
  onToggleSort,
  onHideInView,
  onDelete,
  onClose,
}: PropertyEditorFormProps) {
  const [nameDraft, setNameDraft] = useState(prop.name);
  const [newOptionName, setNewOptionName] = useState("");

  const commitName = () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== prop.name) {
      onUpdate({ name: trimmed });
    } else if (!trimmed) {
      setNameDraft(prop.name);
    }
  };

  const options = prop.options ?? [];

  const handleAddOption = () => {
    const trimmed = newOptionName.trim();
    if (!trimmed) return;
    if (options.some((o) => o.name.toLowerCase() === trimmed.toLowerCase())) {
      setNewOptionName("");
      return;
    }
    const nextOption: SelectOption = {
      id: createId(),
      name: trimmed,
      color: OPTION_COLOR_PALETTE[options.length % OPTION_COLOR_PALETTE.length],
    };
    onUpdate({ options: [...options, nextOption] });
    setNewOptionName("");
  };

  const handleCycleOptionColor = (optId: string) => {
    const next = options.map((opt) => {
      if (opt.id !== optId) return opt;
      const idx = OPTION_COLOR_PALETTE.indexOf(opt.color);
      const nextColor =
        OPTION_COLOR_PALETTE[(idx + 1) % OPTION_COLOR_PALETTE.length];
      return { ...opt, color: nextColor };
    });
    onUpdate({ options: next });
  };

  const handleRenameOption = (optId: string, nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    const next = options.map((opt) =>
      opt.id === optId ? { ...opt, name: trimmed } : opt
    );
    onUpdate({ options: next });
  };

  const handleRemoveOption = (optId: string) => {
    onUpdate({ options: options.filter((opt) => opt.id !== optId) });
  };

  return (
    <div className="space-y-2.5 p-2 text-xs">
      {/* Field Name */}
      <div className="space-y-1">
        <label className="block text-[11px] font-medium text-muted">
          Field name
        </label>
        <input
          type="text"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.currentTarget.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitName();
              onClose?.();
            } else if (e.key === "Escape") {
              setNameDraft(prop.name);
              onClose?.();
            }
          }}
          className="h-7 w-full rounded border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:bg-canvas focus:outline-none"
        />
      </div>

      {/* Field Type */}
      <div className="space-y-1">
        <label className="block text-[11px] font-medium text-muted">
          Field type
        </label>
        {isTitleProp ? (
          <div className="flex h-7 items-center rounded border border-border/70 bg-surface/60 px-2 text-xs text-muted">
            Title (primary field)
          </div>
        ) : (
          <select
            aria-label="Field type"
            value={prop.type}
            onChange={(e) =>
              onUpdate({
                type: e.currentTarget.value as DatabasePropertyType,
              })
            }
            className="h-7 w-full rounded border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:bg-canvas focus:outline-none"
          >
            {EDITABLE_PROPERTY_TYPES.map((item) => (
              <option key={item.type} value={item.type}>
                {item.label}
              </option>
            ))}
            {!EDITABLE_PROPERTY_TYPES.some((i) => i.type === prop.type) && (
              <option value={prop.type}>
                {PROPERTY_TYPE_LABELS[prop.type] ?? prop.type}
              </option>
            )}
          </select>
        )}
      </div>

      {/* Number Format */}
      {prop.type === "number" && (
        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-muted">
            Number format
          </label>
          <select
            aria-label="Number format"
            value={prop.numberFormat ?? "number"}
            onChange={(e) =>
              onUpdate({
                numberFormat: e.currentTarget.value as
                  | "number"
                  | "number_with_commas"
                  | "percent",
              })
            }
            className="h-7 w-full rounded border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:bg-canvas focus:outline-none"
          >
            <option value="number">Number</option>
            <option value="number_with_commas">Number with commas</option>
            <option value="percent">Percent</option>
          </select>
        </div>
      )}

      {/* Select / Multi-select Options */}
      {(prop.type === "select" || prop.type === "multi_select") && (
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-muted">
            Options
          </span>
          {options.length > 0 && (
            <div className="max-h-36 space-y-1 overflow-y-auto pe-0.5">
              {options.map((opt) => (
                <div
                  key={opt.id}
                  className="flex items-center gap-1 rounded bg-surface/60 px-1 py-0.5"
                >
                  <button
                    type="button"
                    title="Change option color"
                    onClick={() => handleCycleOptionColor(opt.id)}
                    className={`size-4 shrink-0 rounded-sm border border-border/50 ${NOTION_COLOR_PILL_CLASS[opt.color]}`}
                  />
                  <input
                    type="text"
                    aria-label={`Option ${opt.name}`}
                    defaultValue={opt.name}
                    onBlur={(e) =>
                      handleRenameOption(opt.id, e.currentTarget.value)
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleRenameOption(opt.id, e.currentTarget.value);
                      }
                    }}
                    className="h-6 min-w-0 flex-1 bg-transparent px-1 text-xs text-foreground focus:bg-canvas focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label={`Remove option ${opt.name}`}
                    onClick={() => handleRemoveOption(opt.id)}
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted hover:bg-secondary hover:text-danger"
                  >
                    <Icon name="x" className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1">
            <input
              type="text"
              placeholder="Add option…"
              value={newOptionName}
              onChange={(e) => setNewOptionName(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddOption();
                }
              }}
              className="h-7 min-w-0 flex-1 rounded border border-border bg-surface px-2 text-xs text-foreground placeholder:text-muted/60 focus:border-primary focus:bg-canvas focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddOption}
              className="inline-flex h-7 items-center rounded border border-border bg-surface px-2 text-xs font-medium text-foreground hover:bg-secondary"
            >
              Add
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      {(onToggleSort || (!isTitleProp && (onHideInView || onDelete))) && (
        <div className="space-y-0.5 border-t border-border pt-2">
          {onToggleSort && (
            <button
              type="button"
              onClick={() => {
                onToggleSort();
                onClose?.();
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-xs text-foreground hover:bg-secondary"
            >
              <Icon name="sort" className="size-3.5 text-muted" />
              <span>Sort by this field</span>
            </button>
          )}
          {!isTitleProp && onHideInView && (
            <button
              type="button"
              onClick={() => {
                onHideInView();
                onClose?.();
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-xs text-foreground hover:bg-secondary"
            >
              <Icon name="x" className="size-3.5 text-muted" />
              <span>Hide in view</span>
            </button>
          )}
          {!isTitleProp && onDelete && (
            <button
              type="button"
              onClick={() => {
                onDelete();
                onClose?.();
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-xs text-danger hover:bg-danger/10"
            >
              <Icon name="trash" className="size-3.5" />
              <span>Delete field</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface AddPropertyFormProps {
  onAdd: (name: string, type: DatabasePropertyType) => void;
  onCancel?: () => void;
}

/** Compact form for creating a new database field with a name and type. */
export function AddPropertyForm({ onAdd, onCancel }: AddPropertyFormProps) {
  const [name, setName] = useState("");
  const [type, setType] = useState<DatabasePropertyType>("text");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAdd(name.trim() || PROPERTY_TYPE_LABELS[type], type);
    setName("");
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5 p-2 text-xs">
      <div className="space-y-1">
        <label className="block text-[11px] font-medium text-muted">
          Field name
        </label>
        <input
          type="text"
          autoFocus
          placeholder="e.g. Priority, Owner, Due date"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onCancel?.();
            }
          }}
          className="h-7 w-full rounded border border-border bg-surface px-2 text-xs text-foreground placeholder:text-muted/60 focus:border-primary focus:bg-canvas focus:outline-none"
        />
      </div>

      <div className="space-y-1">
        <label className="block text-[11px] font-medium text-muted">
          Field type
        </label>
        <select
          aria-label="New field type"
          value={type}
          onChange={(e) =>
            setType(e.currentTarget.value as DatabasePropertyType)
          }
          className="h-7 w-full rounded border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:bg-canvas focus:outline-none"
        >
          {EDITABLE_PROPERTY_TYPES.map((item) => (
            <option key={item.type} value={item.type}>
              {item.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-end gap-1.5 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-7 items-center rounded px-2 text-xs text-muted hover:bg-secondary hover:text-foreground"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="primary inline-flex h-7 items-center rounded px-2.5 text-xs font-medium"
        >
          Add field
        </button>
      </div>
    </form>
  );
}
