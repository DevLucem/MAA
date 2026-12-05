"use client";

import { useRef, useState } from "react";
import { Icon } from "../assets/icons";
import { PROPERTY_TYPE_LABELS } from "../lib/database-types";
import { useDocs } from "../lib/docs-store";
import type { Doc } from "../lib/docs-utils";
import { useDismissible } from "../lib/use-dismissible";
import { PropertyCellInput } from "./database/PropertyCellInput";
import {
  AddPropertyForm,
  PropertyEditorForm,
} from "./database/PropertyEditorPopover";

/** Editable Notion properties block displayed beneath the page title for database items. */
export function PagePropertiesPanel({ doc }: { doc: Doc }) {
  const {
    getDatabase,
    updateDocProperty,
    addDatabaseProperty,
    updateDatabaseProperty,
    deleteDatabaseProperty,
  } = useDocs();
  const [editingPropId, setEditingPropId] = useState<string | null>(null);
  const [addingField, setAddingField] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useDismissible(Boolean(editingPropId || addingField), [popoverRef], () => {
    setEditingPropId(null);
    setAddingField(false);
  });

  if (!doc.databaseId) return null;

  const db = getDatabase(doc.databaseId);
  if (!db) return null;

  const nonTitleProps = db.properties.filter(
    (prop) => prop.id !== db.titlePropertyId && prop.type !== "title"
  );
  if (nonTitleProps.length === 0 && db.locked) return null;

  return (
    <section
      aria-label={`${db.title} properties`}
      className="mb-6 rounded-lg border border-border/70 bg-surface/40 px-3 py-2"
    >
      <dl className="divide-y divide-border/50">
        {nonTitleProps.map((prop) => (
          <div
            key={prop.id}
            className="relative flex flex-col gap-1 py-1.5 sm:flex-row sm:items-center sm:gap-4"
          >
            <dt className="w-36 shrink-0 text-xs font-medium text-muted">
              {db.locked ? (
                <span>{prop.name}</span>
              ) : (
                <button
                  type="button"
                  title={`${prop.name} (${PROPERTY_TYPE_LABELS[prop.type]}) — click to edit field`}
                  onClick={() => {
                    setAddingField(false);
                    setEditingPropId((prev) =>
                      prev === prop.id ? null : prop.id
                    );
                  }}
                  className="inline-flex max-w-full items-center gap-1 rounded px-1 py-0.5 text-start hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span className="truncate">{prop.name}</span>
                </button>
              )}
              {editingPropId === prop.id && !db.locked && (
                <div
                  ref={popoverRef}
                  role="dialog"
                  aria-label={`Edit ${prop.name} field`}
                  className="absolute start-0 top-full z-30 mt-1 w-64 rounded-lg border border-border bg-canvas shadow-xl"
                >
                  <PropertyEditorForm
                    key={prop.id}
                    prop={prop}
                    isTitleProp={false}
                    onUpdate={(patch) =>
                      updateDatabaseProperty(db.id, prop.id, patch)
                    }
                    onDelete={() => {
                      deleteDatabaseProperty(db.id, prop.id);
                      setEditingPropId(null);
                    }}
                    onClose={() => setEditingPropId(null)}
                  />
                </div>
              )}
            </dt>
            <dd className="min-w-0 flex-1">
              <PropertyCellInput
                row={doc}
                db={db}
                prop={prop}
                locked={db.locked}
                onUpdateProperty={updateDocProperty}
              />
            </dd>
          </div>
        ))}
      </dl>

      {!db.locked && (
        <div className="relative mt-1 border-t border-border/50 pt-1.5">
          <button
            type="button"
            onClick={() => {
              setEditingPropId(null);
              setAddingField((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-muted hover:bg-secondary hover:text-foreground"
          >
            <Icon name="plus" className="size-3.5" />
            <span>Add field</span>
          </button>

          {addingField && (
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Add database field"
              className="absolute start-0 top-full z-30 mt-1 w-64 rounded-lg border border-border bg-canvas shadow-xl"
            >
              <AddPropertyForm
                onAdd={(name, type) => {
                  addDatabaseProperty(db.id, name, type);
                  setAddingField(false);
                }}
                onCancel={() => setAddingField(false)}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
