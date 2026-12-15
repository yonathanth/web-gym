"use client";

import { MOVEMENT_TYPES } from "@gym/shared";
import { useState } from "react";
import { MovementTable } from "../movement-table";
import { PageHeader } from "@/components/ui";
import { Field, Input, Select } from "@/components/ui/field";

export function MovementsView() {
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  return (
    <>
      <PageHeader title="Stock history" subtitle="Every unit in and out, with who did it. Entries can't be changed." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-48">
          <Field label="Type">
            {(p) => (
              <Select {...p} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All movements</option>
                {Object.entries(MOVEMENT_TYPES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="w-44">
          <Field label="From">{(p) => <Input {...p} type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />}</Field>
        </div>
        <div className="w-44">
          <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
      </div>
      <MovementTable filters={{ type, from, to }} />
    </>
  );
}
